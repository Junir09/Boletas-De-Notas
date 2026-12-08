import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api, clearAuthSession, getAuthToken, migrateLegacyAuthSession, saveAuthSession } from './api';
import LoginAvanzado from './pages/LoginAvanzado';
import logoDefault from './assets/images/logo.png';
import { LoaderCircle } from 'lucide-react';
import { useOperation } from './OperationContext';
import { invalidateResources, useResourceInvalidation } from './resourceInvalidation';
import { loadSystemConfig } from './systemConfig';

const DocenteHome = lazy(() => import('./Docente/DocenteHome'));
const AdminHome = lazy(() => import('./administrador/AdminHome'));
const AlumnosHome = lazy(() => import('./Alumnos/AlumnosHome'));

function PageLoading() {
  return (
    <div className="app-loading" role="status" aria-live="polite">
      <LoaderCircle className="app-loading-spinner" size={22} aria-hidden="true" />
      <span>Cargando sistema...</span>
    </div>
  );
}

const TITULO_BIENVENIDA_PREDETERMINADO = 'Bienvenido al Sistema de Boletas de Notas';
const TITULO_BIENVENIDA_ANTERIOR = 'Bienvenidos Al Sistema de Boletas De Notas';

function identidadDesdeConfiguracion(config) {
  const configuredTitle = String(config.welcomeTitle || '').trim();
  const configuredLogo = String(config.logoDataUrl || '').trim();
  return {
    welcomeTitle: configuredTitle && configuredTitle !== TITULO_BIENVENIDA_ANTERIOR
      ? configuredTitle
      : TITULO_BIENVENIDA_PREDETERMINADO,
    logoUrl: configuredLogo || logoDefault
  };
}

function leerIdentidadCacheada() {
  try {
    const storedConfig = localStorage.getItem('config');
    if (!storedConfig) return null;
    const config = JSON.parse(storedConfig);
    if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
    if (!String(config.welcomeTitle || '').trim() && !String(config.logoDataUrl || '').trim()) return null;
    return identidadDesdeConfiguracion(config);
  } catch (error) {
    console.error('No se pudo cargar la identidad institucional.', error);
    return null;
  }
}

function rutaPorRol(rol) {
  if (rol === 'admin' || rol === 'administrador') return '/administrador';
  if (rol === 'docente') return '/docente';
  if (rol === 'alumno') return '/alumnos';
  return '';
}

function leerSesionGuardada() {
  try {
    migrateLegacyAuthSession();
    const token = getAuthToken();
    const payloadCodificado = token?.split('.')[1];
    if (!token || !payloadCodificado) throw new Error('Token inválido');
    const payloadBytes = Uint8Array.from(
      atob(payloadCodificado.replace(/-/g, '+').replace(/_/g, '/')),
      (character) => character.charCodeAt(0)
    );
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    const ruta = rutaPorRol(payload.role);
    const exp = Number(payload.exp);
    if (!ruta || !Number.isFinite(exp) || exp <= Date.now() / 1000) {
      throw new Error('Sesión inválida o vencida');
    }
    return { token, route: ruta, exp, validated: false };
  } catch {
    clearAuthSession();
    return null;
  }
}

function establecerRutaInicial(session) {
  const route = session?.route || '/';
  if (window.location.pathname !== route) {
    window.history.replaceState(null, '', `${route}${window.location.search}${window.location.hash}`);
  }
  return route;
}

function App() {
  const runOperation = useOperation();
  const [initialSession] = useState(leerSesionGuardada);
  const [initialIdentity] = useState(leerIdentidadCacheada);
  const [session, setSession] = useState(initialSession);
  const [route, setRoute] = useState(() => establecerRutaInicial(initialSession));
  const [valor, setValor] = useState('');
  const [codigo, setCodigo] = useState('');
  const [modoRegistroCorreo, setModoRegistroCorreo] = useState(false);
  const [codigoInstitucional, setCodigoInstitucional] = useState('');
  const [correoRegistro, setCorreoRegistro] = useState('');
  const [codigoEnviado, setCodigoEnviado] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loginInfo, setLoginInfo] = useState('');
  const [welcomeTitle, setWelcomeTitle] = useState(
    initialIdentity?.welcomeTitle || TITULO_BIENVENIDA_PREDETERMINADO
  );
  const [logoUrl, setLogoUrl] = useState(initialIdentity?.logoUrl || logoDefault);
  const [identityReady, setIdentityReady] = useState(Boolean(initialIdentity));
  const [mostrarLoginInstitucional, setMostrarLoginInstitucional] = useState(false);
  const [authChecking, setAuthChecking] = useState(Boolean(initialSession));
  const logoActivationRef = useRef({ clicks: 0, lastClick: 0 });

  const limpiarSesion = useCallback(() => {
    clearAuthSession();
    window.history.replaceState(null, '', '/');
    setSession(null);
    setRoute('/');
    setAuthChecking(false);
    setMostrarLoginInstitucional(false);
  }, []);

  useEffect(() => {
    if (!session || session.validated) return undefined;
    let active = true;
    setAuthChecking(true);
    const verificarSesion = async () => {
      try {
        const response = await fetch(api('/api/auth/session'));
        const result = await response.json();
        const routeFromServer = rutaPorRol(result.data?.role);
        const exp = Number(result.data?.exp);
        if (!response.ok || !result.ok || !routeFromServer || !Number.isFinite(exp) || exp <= Date.now() / 1000) {
          throw new Error(result.error || 'Sesión inválida o vencida');
        }
        if (active) {
          const currentUrl = new URL(window.location.href);
          if (currentUrl.pathname !== routeFromServer) {
            currentUrl.pathname = routeFromServer;
            currentUrl.search = '';
            currentUrl.hash = '';
          }
          window.history.replaceState(null, '', currentUrl);
          setRoute(routeFromServer);
          setSession({ ...session, route: routeFromServer, exp, validated: true });
          setAuthChecking(false);
        }
      } catch {
        if (active) limpiarSesion();
      }
    };
    verificarSesion();
    return () => { active = false; };
  }, [session, limpiarSesion]);

  useEffect(() => {
    const handler = () => {
      const currentSession = leerSesionGuardada();
      if (!currentSession) {
        limpiarSesion();
        return;
      }
      if (window.location.pathname === currentSession.route) return;
      window.history.replaceState(null, '', currentSession.route);
      setRoute(currentSession.route);
      setAuthChecking(true);
      setSession(currentSession);
    };
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, [limpiarSesion]);

  useEffect(() => {
    if (!session) return undefined;
    const remaining = Math.max(0, session.exp * 1000 - Date.now());
    const timeout = window.setTimeout(limpiarSesion, Math.min(remaining, 2147483647));
    return () => window.clearTimeout(timeout);
  }, [session, limpiarSesion]);

  const cargarIdentidadDesdeCache = useCallback(() => {
    const identity = leerIdentidadCacheada() || {
      welcomeTitle: TITULO_BIENVENIDA_PREDETERMINADO,
      logoUrl: logoDefault
    };
    setWelcomeTitle(identity.welcomeTitle);
    setLogoUrl(identity.logoUrl);
  }, []);

  useEffect(() => {
    if (identityReady) document.title = welcomeTitle;
  }, [identityReady, welcomeTitle]);

  useEffect(() => {
    let active = true;
    loadSystemConfig()
      .then((config) => {
        if (!active) return;
        cargarIdentidadDesdeCache();
        if (config) invalidateResources(['institution']);
      })
      .catch((error) => {
        console.error('No se pudo sincronizar la configuración institucional.', error);
        if (active) cargarIdentidadDesdeCache();
      })
      .finally(() => {
        if (active) setIdentityReady(true);
      });
    return () => { active = false; };
  }, [cargarIdentidadDesdeCache]);

  useEffect(() => {
    let favicon = document.querySelector('link[rel="icon"]');
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.rel = 'icon';
      document.head.appendChild(favicon);
    }
    const imageType = /^data:(image\/[a-z0-9.+-]+);/i.exec(logoUrl);
    favicon.type = imageType ? imageType[1] : 'image/png';
    favicon.href = logoUrl || logoDefault;
  }, [logoUrl]);

  useResourceInvalidation('institution', cargarIdentidadDesdeCache);

  const validar = () => {
    const v = valor.trim();
    if (!v) return 'Ingresa tu DNI';
    const soloDigitos = /^\d{8}$/;
    if (!soloDigitos.test(v)) return 'El DNI debe tener 8 dígitos numéricos';
    return '';
  };

  const solicitarCodigo = async () => {
    setError('');
    setLoginInfo('');
    setLoading(true);
    try {
      const response = await fetch(api('/api/login/alumno'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni: valor.trim() })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo solicitar el código.');
      }
      if (result.requires_registration) {
        setModoRegistroCorreo(true);
        setCodigoEnviado(false);
        setCodigo('');
        setCodigoInstitucional('');
        setCorreoRegistro('');
        setLoginInfo(result.message || 'Registra tu correo con el código institucional entregado por la institución.');
        return;
      }
      setCodigo('');
      setCodigoEnviado(true);
      setLoginInfo(result.message || 'Si el DNI tiene un correo registrado, enviaremos un código de acceso.');
    } catch (requestError) {
      setError(requestError.message || 'No se pudo conectar al servidor');
    } finally {
      setLoading(false);
    }
  };

  const solicitarCodigoRegistro = async () => {
    setError('');
    setLoginInfo('');
    setLoading(true);
    try {
      const response = await fetch(api('/api/login/alumno/registro'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dni: valor.trim(),
          codigo_registro: codigoInstitucional.trim(),
          email: correoRegistro.trim()
        })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo iniciar el registro del correo.');
      }
      setCodigo('');
      setCodigoEnviado(true);
      setLoginInfo(result.message || 'Revisa el correo que ingresaste para obtener el código de verificación.');
    } catch (requestError) {
      setError(requestError.message || 'No se pudo conectar al servidor');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (modoRegistroCorreo && !codigoEnviado) {
      const dniError = validar();
      if (dniError) { setError(dniError); return; }
      if (!/^\d{10}$/.test(codigoInstitucional)) {
        setError('Ingresa el código institucional de 10 dígitos');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoRegistro.trim())) {
        setError('Ingresa un correo electrónico válido');
        return;
      }
      await solicitarCodigoRegistro();
      return;
    }
    if (!codigoEnviado) {
      const msg = validar();
      if (msg) { setError(msg); return; }
      await solicitarCodigo();
      return;
    }
    if (!/^\d{6}$/.test(codigo)) {
      setError('Ingresa el código de 6 dígitos que recibiste por correo');
      return;
    }
    setError('');
    setLoginInfo('');
    try {
      setLoading(true);
      const resp = await fetch(api(modoRegistroCorreo
        ? '/api/login/alumno/registro/verificar'
        : '/api/login/alumno/verificar'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni: valor.trim(), codigo: codigo.trim() })
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) { setError(data.error || 'DNI inválido'); return; }
      try {
        saveAuthSession(data.token, valor.trim());
      } catch (storageError) {
        console.error('No se pudo guardar la sesión de esta pestaña.', storageError);
        setError('No se pudo guardar la sesión en esta pestaña. Revisa la configuración del navegador.');
        return;
      }
      manejarLoginExitoso();
    } catch (err) {
      console.error(err);
      setError('No se pudo conectar al servidor');
    } finally {
      setLoading(false);
    }
  };

  const manejarLoginExitoso = () => {
    const authenticatedSession = leerSesionGuardada();
    if (!authenticatedSession) {
      limpiarSesion();
      return;
    }
    window.history.replaceState(null, '', authenticatedSession.route);
    setSession(authenticatedSession);
    setRoute(authenticatedSession.route);
    setAuthChecking(true);
    setMostrarLoginInstitucional(false);
  };

  const activarLoginInstitucional = () => {
    const now = Date.now();
    const activation = logoActivationRef.current;
    const clicks = now - activation.lastClick > 2000 ? 1 : activation.clicks + 1;
    logoActivationRef.current = { clicks, lastClick: now };
    if (clicks === 5) {
      logoActivationRef.current = { clicks: 0, lastClick: 0 };
      setMostrarLoginInstitucional(true);
    }
  };

  if (authChecking || !identityReady) return <PageLoading />;

  if (route === '/docente' && session?.validated) {
    return (
      <Suspense fallback={<PageLoading />}>
        <DocenteHome />
      </Suspense>
    );
  }

  if (route === '/administrador' && session?.validated) {
    return (
      <Suspense fallback={<PageLoading />}>
        <AdminHome />
      </Suspense>
    );
  }

  if (route === '/alumnos' && session?.validated) {
    return (
      <Suspense fallback={<PageLoading />}>
        <AlumnosHome />
      </Suspense>
    );
  }

  if (mostrarLoginInstitucional) {
    return <LoginAvanzado onSuccess={manejarLoginExitoso} />;
  }

  return (
    <div className="login-wrapper login-wrapper--student">
      <form className="login-card login-card--student" onSubmit={(event) => runOperation('Procesando acceso…', () => handleSubmit(event))}>
        <div className="login-brand">
          <img
            src={logoUrl}
            alt="Logotipo de la institución"
            className="login-logo"
            role="button"
            tabIndex={0}
            onClick={activarLoginInstitucional}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                activarLoginInstitucional();
              }
            }}
          />
        </div>
        <header className="login-heading">
          <h1>{welcomeTitle}</h1>
          <p>Consulta tus notas y descarga tus boletas</p>
        </header>

        <div className="field">
          <label htmlFor="student-dni">DNI</label>
          <input
            id="student-dni"
            type="text"
            value={valor}
            onChange={(event) => {
              const nextValue = event.target.value.replace(/\D/g, '').slice(0, 8);
              setValor(nextValue);
              setModoRegistroCorreo(false);
              setCodigoEnviado(false);
              setCodigo('');
              setCodigoInstitucional('');
              setCorreoRegistro('');
              setLoginInfo('');
              if (error) setError('');
            }}
            placeholder="Documento de identidad"
            inputMode="numeric"
            maxLength={8}
            autoComplete="off"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'student-dni-error' : undefined}
          />
        </div>

        {modoRegistroCorreo && (
          <>
            <div className="field">
              <label htmlFor="student-enrollment-code">Código institucional de 10 dígitos</label>
              <input
                id="student-enrollment-code"
                type="text"
                value={codigoInstitucional}
                onChange={(event) => {
                  setCodigoInstitucional(event.target.value.replace(/\D/g, '').slice(0, 10));
                  setCodigoEnviado(false);
                  setCodigo('');
                  if (error) setError('');
                }}
                placeholder="Código entregado por la institución"
                inputMode="numeric"
                maxLength={10}
                autoComplete="off"
                required
                readOnly={codigoEnviado}
              />
            </div>
            <div className="field">
              <label htmlFor="student-registration-email">Tu correo electrónico</label>
              <input
                id="student-registration-email"
                type="email"
                value={correoRegistro}
                onChange={(event) => {
                  setCorreoRegistro(event.target.value);
                  setCodigoEnviado(false);
                  setCodigo('');
                  if (error) setError('');
                }}
                placeholder="nombre@correo.com"
                autoComplete="email"
                required
                readOnly={codigoEnviado}
              />
            </div>
          </>
        )}

        {codigoEnviado && (
          <>
            <div className="field">
              <label htmlFor="student-email-code">
                {modoRegistroCorreo ? 'Código enviado al correo que ingresaste' : 'Código enviado al correo registrado'}
              </label>
              <input
                id="student-email-code"
                type="text"
                value={codigo}
                onChange={(event) => {
                  setCodigo(event.target.value.replace(/\D/g, '').slice(0, 6));
                  if (error) setError('');
                }}
                placeholder="Código de 6 dígitos"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'student-dni-error' : undefined}
              />
            </div>
            <div className="login-resend-row">
              <button
                type="button"
                className="login-resend-code"
                onClick={() => runOperation('Enviando código…', modoRegistroCorreo ? solicitarCodigoRegistro : solicitarCodigo)}
                disabled={loading}
              >
                Enviar otro código
              </button>
            </div>
          </>
        )}

        {loginInfo && <div className="login-info" role="status">{loginInfo}</div>}
        {error && <div className="error" id="student-dni-error" role="alert">{error}</div>}

        <div className="actions">
          <button type="submit" disabled={loading}>
            {loading && <LoaderCircle className="login-spinner" size={18} aria-hidden="true" />}
            <span>{loading
              ? (codigoEnviado ? 'Verificando…' : 'Enviando código…')
              : (modoRegistroCorreo
                ? (codigoEnviado ? 'Verificar correo' : 'Enviar código')
                : 'Acceder')}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export default App;
