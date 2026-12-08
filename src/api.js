import { invalidateApiMutation } from './resourceInvalidation';

const DEFAULT_BASE = process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5000';
export const API_BASE = (process.env.REACT_APP_API_URL && process.env.REACT_APP_API_URL.trim()) || DEFAULT_BASE;
export const api = (path) => {
  if (!path) return API_BASE;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
};

export const getAuthToken = () => {
  try { return sessionStorage.getItem('authToken') || ''; } catch (error) {
    console.error('No se pudo leer la sesión de esta pestaña.', error);
    return '';
  }
};

export const getAuthDni = () => {
  try { return sessionStorage.getItem('dni') || ''; } catch (error) {
    console.error('No se pudo leer el DNI de esta pestaña.', error);
    return '';
  }
};

export const saveAuthSession = (token, dni = '') => {
  if (!token) throw new Error('No se recibió un token de autenticación.');
  sessionStorage.setItem('authToken', token);
  if (dni) sessionStorage.setItem('dni', dni);
  else sessionStorage.removeItem('dni');
};

export const clearAuthSession = () => {
  try {
    sessionStorage.removeItem('authToken');
    sessionStorage.removeItem('dni');
    localStorage.removeItem('authToken');
    localStorage.removeItem('dni');
  } catch (error) {
    console.error('No se pudo limpiar la sesión de esta pestaña.', error);
  }
};

export const migrateLegacyAuthSession = () => {
  try {
    if (!sessionStorage.getItem('authToken')) {
      const legacyToken = localStorage.getItem('authToken');
      const legacyDni = localStorage.getItem('dni');
      if (legacyToken) {
        sessionStorage.setItem('authToken', legacyToken);
        if (legacyDni) sessionStorage.setItem('dni', legacyDni);
      }
    }
    localStorage.removeItem('authToken');
    localStorage.removeItem('dni');
  } catch (error) {
    console.error('No se pudo migrar la sesión a esta pestaña.', error);
  }
};

export const authHeaders = (extra = {}) => {
  const token = getAuthToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
};

const FETCH_WRAPPER_MARKER = Symbol.for('boletas.api.fetch-wrapper');

if (typeof window !== 'undefined' && window.fetch && !window.fetch[FETCH_WRAPPER_MARKER]) {
  const originalFetch = window.fetch.bind(window);
  const wrappedFetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input && input.url;
    const isApiRequest = Boolean(url && url.includes('/api/'));
    const method = String(init.method || (input && input.method) || 'GET').toUpperCase();
    if (isApiRequest) {
      if (method === 'GET') init = { ...init, cache: 'no-store' };
      const token = getAuthToken();
      if (token) {
        const headers = new Headers(init.headers || {});
        headers.set('Authorization', `Bearer ${token}`);
        init = { ...init, headers };
      }
    }
    const response = await originalFetch(input, init);
    if (isApiRequest) invalidateApiMutation(url, method, response.ok);
    return response;
  };
  wrappedFetch[FETCH_WRAPPER_MARKER] = true;
  window.fetch = wrappedFetch;
}