import { api } from './api';
import { BOLETA_DESIGN_STORAGE_KEY } from './boletaDesign';
import { invalidateResources } from './resourceInvalidation';

export function cacheSystemConfig(config) {
  const { boletaDesign, ...institutionConfig } = config;
  localStorage.setItem('config', JSON.stringify(institutionConfig));
  if (boletaDesign && typeof boletaDesign === 'object' && !Array.isArray(boletaDesign)) {
    localStorage.setItem(BOLETA_DESIGN_STORAGE_KEY, JSON.stringify(boletaDesign));
  }
}

export async function loadSystemConfig() {
  const response = await fetch(api('/api/configuracion/sistema'));
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.error || 'No se pudo cargar la configuración del sistema.');
  }
  if (result.data == null) return null;
  if (typeof result.data !== 'object' || Array.isArray(result.data)) {
    throw new Error('La configuración recibida del servidor no tiene un formato válido.');
  }
  cacheSystemConfig(result.data);
  return result.data;
}

export async function saveSystemConfig(config) {
  const response = await fetch(api('/api/configuracion/sistema'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ config })
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.error || 'No se pudo guardar la configuración del sistema.');
  }
  cacheSystemConfig(config);
  invalidateResources(['institution']);
  return config;
}
