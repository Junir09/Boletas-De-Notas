import React, { lazy, Suspense, useEffect, useState } from 'react';
import { api } from './api';
import LoginAvanzado from './pages/LoginAvanzado';
import logoDefault from './assets/images/logo.png';
import { LoaderCircle } from 'lucide-react';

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

function App() {
  const [route, setRoute] = useState(window.location.pathname === '/' ? '/' : window.location.pathname);
  const [valor, setValor] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [welcomeTitle, setWelcomeTitle] = useState(TITULO_BIENVENIDA_PREDETERMINADO);
  const [logoUrl, setLogoUrl] = useState(logoDefault);

  const navigate = (path) => {
    window.history.pushState({}, '', path);
    setRoute(path);
  };

  useEffect(() => {
    const handler = () => setRoute(window.location.pathname);
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);

  

  useEffect(() => {
    try {
      const cfg = JSON.parse(localStorage.getItem('config') || '{}');
      if (cfg && typeof cfg === 'object') {
        const configuredTitle = String(cfg.welcomeTitle || '').trim();
        const t = configuredTitle && configuredTitle !== TITULO_BIENVENIDA_ANTERIOR
          ? configuredTitle
          : TITULO_BIENVENIDA_PREDETERMINADO;
        setWelcomeTitle(t);
        document.title = t;
        if (cfg.logoDataUrl) setLogoUrl(String(cfg.logoDataUrl));
      }
    } catch {}
  }, []);

  const validar = () => {
    const v = valor.trim();
    if (v.toLowerCase() === 'acceso') return '';
    if (!v) return 'Ingresa tu DNI';
    const soloDigitos = /^\d{8}$/;
    if (!soloDigitos.test(v)) return 'El DNI debe tener 8 dígitos numéricos';
    return '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const v = valor.trim();
    if (v.toLowerCase() === 'acceso') { setError(''); navigate('/acceso'); return; }
    const msg = validar();
    if (msg) { setError(msg); return; }
    setError('');
    try {
      setLoading(true);
      const resp = await fetch(api('/api/login/alumno'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni: valor.trim() })
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) { setError(data.error || 'DNI inválido'); return; }
      try {
        localStorage.setItem('dni', valor.trim());
        localStorage.setItem('authToken', data.token);
      } catch {}
      navigate('/alumnos');
    } catch (err) {
      console.error(err);
      setError('No se pudo conectar al servidor');
    } finally {
      setLoading(false);
    }
  };

  // Navegación oculta: se retiraron los botones de login

  if (route.startsWith('/docente')) {
    if (!localStorage.getItem('authToken')) return <LoginAvanzado onSuccess={(to) => navigate(to)} />;
    return (
      <Suspense fallback={<PageLoading />}>
        <DocenteHome />
      </Suspense>
    );
  }

  if (route.startsWith('/administrador')) {
    if (!localStorage.getItem('authToken')) return <LoginAvanzado onSuccess={(to) => navigate(to)} />;
    return (
      <Suspense fallback={<PageLoading />}>
        <AdminHome />
      </Suspense>
    );
  }

  if (route.startsWith('/alumnos')) {
    if (!localStorage.getItem('authToken')) return (
      <div className="login-wrapper">
        <div className="login-card">
          <p>Tu sesión expiró. Regresa al inicio para ingresar nuevamente.</p>
          <button type="button" onClick={() => navigate('/')}>Volver al inicio</button>
        </div>
      </div>
    );
    return (
      <Suspense fallback={<PageLoading />}>
        <AlumnosHome />
      </Suspense>
    );
  }

  if (route.startsWith('/acceso')) {
    const onSuccess = (to) => { navigate(to); };
    return (
      <>
        <LoginAvanzado onSuccess={onSuccess} />
      </>
    );
  }

  return (
    <div className="login-wrapper login-wrapper--student">
      <form className="login-card login-card--student" onSubmit={handleSubmit}>
        <div className="login-brand">
          <img src={logoUrl} alt="Logotipo de la institución" className="login-logo" />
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
              const nextValue = event.target.value.slice(0, 8);
              const normalizedValue = nextValue.toLowerCase();
              if (normalizedValue === 'acceso' || 'acceso'.startsWith(normalizedValue)) {
                setValor(normalizedValue);
              } else {
                setValor(nextValue.replace(/\D/g, '').slice(0, 8));
              }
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

        {error && <div className="error" id="student-dni-error" role="alert">{error}</div>}

        <div className="actions">
          <button type="submit" disabled={loading}>
            {loading && <LoaderCircle className="login-spinner" size={18} aria-hidden="true" />}
            <span>{loading ? 'Ingresando...' : 'Ingresar'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export default App;
