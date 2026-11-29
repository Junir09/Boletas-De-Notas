const DEFAULT_BASE = process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5000';
export const API_BASE = (process.env.REACT_APP_API_URL && process.env.REACT_APP_API_URL.trim()) || DEFAULT_BASE;
export const api = (path) => {
  if (!path) return API_BASE;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
};

export const getAuthToken = () => {
  try { return localStorage.getItem('authToken') || ''; } catch (_) { return ''; }
};

export const authHeaders = (extra = {}) => {
  const token = getAuthToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
};

if (typeof window !== 'undefined' && window.fetch) {
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input && input.url;
    if (url && url.includes('/api/') && getAuthToken()) {
      const headers = new Headers(init.headers || {});
      headers.set('Authorization', `Bearer ${getAuthToken()}`);
      init = { ...init, headers };
    }
    return originalFetch(input, init);
  };
}