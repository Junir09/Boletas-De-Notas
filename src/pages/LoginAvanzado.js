import React, { useEffect, useRef, useState } from 'react';
import { api, saveAuthSession } from '../api';
import '../assets/css/login.css';
import logoDefault from '../assets/images/logo.png';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useOperation } from '../OperationContext';
import { loadSystemConfig } from '../systemConfig';

function LoginAvanzado({ onSuccess }) {
  const runOperation = useOperation();
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginMode, setLoginMode] = useState('docente');
  const [loading, setLoading] = useState(false);
  const [logoUrl, setLogoUrl] = useState(logoDefault);
  const logoActivationRef = useRef({ clicks: 0, lastClick: 0 });

  useEffect(() => {
    let active = true;
    try {
      const config = JSON.parse(localStorage.getItem('config') || '{}');
      if (config.logoDataUrl) setLogoUrl(config.logoDataUrl);
    } catch (configError) {
      console.error('No se pudo cargar el logotipo institucional.', configError);
    }
    loadSystemConfig()
      .then((config) => {
        if (active && config?.logoDataUrl) setLogoUrl(config.logoDataUrl);
      })
      .catch((configError) => {
        console.error('No se pudo sincronizar el logotipo institucional.', configError);
      });
    return () => { active = false; };
  }, []);

  const cambiarModo = () => {
    setLoginMode((current) => current === 'docente' ? 'administrador' : 'docente');
    setUsuario('');
    setPassword('');
    setError('');
    setShowPassword(false);
  };

  const activarModoDiscreto = () => {
    if (loading) return;
    const now = Date.now();
    const activation = logoActivationRef.current;
    const clicks = now - activation.lastClick > 2000 ? 1 : activation.clicks + 1;
    logoActivationRef.current = { clicks, lastClick: now };
    if (clicks === 5) {
      logoActivationRef.current = { clicks: 0, lastClick: 0 };
      cambiarModo();
    }
  };

  const guardarSesion = (token, dni) => {
    try {
      saveAuthSession(token, dni);
      return true;
    } catch (storageError) {
      console.error('No se pudo guardar la sesión de esta pestaña.', storageError);
      setError('No se pudo guardar la sesión en esta pestaña. Revisa la configuración del navegador.');
      return false;
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;
    const u = usuario.trim();
    const p = password;
    if (!u) {
      setError(loginMode === 'docente' ? 'Ingresa tu DNI' : 'Ingresa tu usuario');
      return;
    }
    if (loginMode === 'docente' && !/^\d{8}$/.test(u)) {
      setError('El DNI debe tener 8 dígitos numéricos');
      return;
    }
    if (!p.trim()) {
      setError('Ingresa tu contraseña');
      return;
    }
    setLoading(true);
    setError('');
    try {
      if (loginMode === 'administrador') {
        const response = await fetch(api('/api/login/admin'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: u, password: p })
        });
        const data = await response.json();
        if (!response.ok || !data.ok) {
          setError(data.error || 'Credenciales de administrador inválidas');
          return;
        }
        if (!guardarSesion(data.token)) return;
        onSuccess('/administrador');
        return;
      }

      const response = await fetch(api('/api/login/docente'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni: u, password: p })
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        setError(data.error || 'Credenciales inválidas');
        return;
      }
      if (!guardarSesion(data.token, u)) return;
      const managementRoles = ['coordinacion', 'secretaria', 'subdireccion'];
      onSuccess(managementRoles.includes(data.role) ? '/administrador' : '/docente');
    } catch (requestError) {
      console.error(requestError);
      setError('No se pudo conectar al servidor');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-wrapper login-wrapper--institution">
      <form className="login-card login-card--institution" onSubmit={(event) => runOperation('Verificando credenciales…', () => handleSubmit(event))} noValidate>
        <header className="login-institution-heading">
          <img
            src={logoUrl}
            alt="Logotipo institucional"
            className="login-institution-logo"
            role="button"
            tabIndex={0}
            onClick={activarModoDiscreto}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                activarModoDiscreto();
              }
            }}
          />
          <span className="login-portal-badge">
            {loginMode === 'docente' ? 'Portal Docente' : 'Portal Administrador'}
          </span>
          <h1>Acceso institucional</h1>
          <p>
            {loginMode === 'docente'
              ? 'Ingresa con tus credenciales de personal docente'
              : 'Ingresa con tus credenciales de administrador'}
          </p>
        </header>

        <div className="field login-institution-field">
          <label htmlFor="institution-user">{loginMode === 'docente' ? 'DNI' : 'Usuario'}</label>
          <input
            id="institution-user"
            type="text"
            value={usuario}
            maxLength={loginMode === 'docente' ? 8 : 64}
            inputMode={loginMode === 'docente' ? 'numeric' : 'text'}
            pattern={loginMode === 'docente' ? '[0-9]{8}' : undefined}
            autoComplete="username"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'institution-login-error' : undefined}
            onChange={(event) => {
              const nextValue = loginMode === 'docente'
                ? event.target.value.replace(/\D/g, '').slice(0, 8)
                : event.target.value;
              setUsuario(nextValue);
              if (error) setError('');
            }}
            placeholder={loginMode === 'docente' ? 'Documento de identidad' : 'Usuario de administrador'}
          />
        </div>

        <div className="field login-institution-field">
          <label htmlFor="institution-password">Contraseña</label>
          <div className="password-input">
            <input
              id="institution-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              autoComplete="current-password"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'institution-login-error' : undefined}
              onChange={(event) => {
                setPassword(event.target.value);
                if (error) setError('');
              }}
              placeholder="Ingresa tu contraseña"
            />
            <button
              type="button"
              className="toggle-eye"
              aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
              onClick={() => setShowPassword(s => !s)}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        <div
          id="institution-login-error"
          className={`login-institution-error${error ? ' is-visible' : ''}`}
          role={error ? 'alert' : undefined}
          aria-live="polite"
        >
          {error || ' '}
        </div>

        <div className="actions login-institution-actions">
          <button type="submit" disabled={loading}>
            {loading ? <Loader2 size={17} className="login-institution-spinner" aria-hidden="true" /> : null}
            <span>{loading ? 'Ingresando...' : 'Acceder'}</span>
          </button>
        </div>

        <div className="login-institution-footer">
          <a href="/">← Volver al inicio</a>
        </div>
      </form>
    </div>
  );
}

export default LoginAvanzado;
