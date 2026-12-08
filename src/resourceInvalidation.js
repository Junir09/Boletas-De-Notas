import { useEffect, useRef } from 'react';

const listeners = new Set();
let activeBatches = 0;
const pendingResources = new Set();
const invalidationChannel = typeof BroadcastChannel === 'function'
  ? new BroadcastChannel('boletas-resource-invalidation')
  : null;

const invalidationRules = [
  [/\/api\/(?:estudiantes|docentes)\/[^/]+\/(?:codigo-registro|password)(?:\/|$)/, ['credentials']],
  [/\/api\/estudiantes-graduados(?:\/|$)/, ['graduates', 'students', 'admin-summary']],
  [/\/api\/estudiantes-masivo(?:\/|$)/, ['students', 'admin-summary']],
  [/\/api\/estudiantes(?:\/|$)/, ['students', 'assignments', 'admin-summary']],
  [/\/api\/docentes(?:\/|$)/, ['teachers', 'assignments', 'admin-summary']],
  [/\/api\/asignaciones(?:\/|$)/, ['assignments', 'courses', 'teachers']],
  [/\/api\/curso-grado(?:\/|$)/, ['assignments', 'courses']],
  [/\/api\/cursos(?:\/|$)/, ['courses', 'competencies', 'assignments', 'admin-summary']],
  [/\/api\/grados(?:\/|$)/, ['grades', 'students', 'assignments']],
  [/\/api\/secciones(?:\/|$)/, ['sections', 'students', 'assignments']],
  [/\/api\/periodos-escolares(?:\/|$)/, ['school-years', 'activities', 'reports', 'admin-summary']],
  [/\/api\/curso-actividades(?:\/|$)/, ['activities', 'notes', 'reports']],
  [/\/api\/actividad-notas(?:\/|$)/, ['notes', 'reports']],
  [/\/api\/promedio-detalle(?:\/|$)/, ['activities', 'notes', 'reports']],
  [/\/api\/boleta-anual(?:\/|$)/, ['report-cards', 'graduates', 'students']],
  [/\/api\/configuracion\/correo(?:\/|$)/, ['email-settings']]
];

export function resourcesForMutation(url) {
  let pathname;
  try {
    pathname = new URL(url, window.location.origin).pathname;
  } catch (error) {
    console.error('No se pudo identificar el recurso modificado por la solicitud.', error);
    return [];
  }

  return invalidationRules.find(([pattern]) => pattern.test(pathname))?.[1] || [];
}

export function invalidateApiMutation(url, method, succeeded) {
  if (!succeeded || method === 'GET' || method === 'HEAD') return;
  invalidateResources(resourcesForMutation(url));
}

function notifyInvalidatedResources(invalidated) {
  if (!invalidated.size) return;
  for (const listener of [...listeners]) {
    try {
      listener(invalidated);
    } catch (error) {
      console.error('Falló una suscripción de actualización de datos.', error);
    }
  }
}

function publishInvalidatedResources(invalidated) {
  notifyInvalidatedResources(invalidated);
  invalidationChannel?.postMessage({ resources: [...invalidated] });
}

invalidationChannel?.addEventListener('message', (event) => {
  if (Array.isArray(event.data?.resources)) {
    notifyInvalidatedResources(new Set(event.data.resources));
  }
});

export function beginResourceInvalidationBatch() {
  activeBatches += 1;
}

export function endResourceInvalidationBatch() {
  activeBatches = Math.max(0, activeBatches - 1);
  if (activeBatches > 0 || !pendingResources.size) return;
  const invalidated = new Set(pendingResources);
  pendingResources.clear();
  publishInvalidatedResources(invalidated);
}

export function invalidateResources(resources) {
  const invalidated = new Set(Array.isArray(resources) ? resources : [resources]);
  invalidated.delete('');
  invalidated.delete(null);
  invalidated.delete(undefined);
  if (!invalidated.size) return;

  if (activeBatches > 0) {
    invalidated.forEach((resource) => pendingResources.add(resource));
    return;
  }

  publishInvalidatedResources(invalidated);
}

export function subscribeToResourceInvalidation(resources, callback) {
  const subscribedResources = new Set(Array.isArray(resources) ? resources : [resources]);
  const listener = (invalidated) => {
    if ([...subscribedResources].some((resource) => invalidated.has(resource))) {
      callback(invalidated);
    }
  };
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useResourceInvalidation(resources, onInvalidate) {
  const callbackRef = useRef(onInvalidate);
  callbackRef.current = onInvalidate;
  const resourceKey = (Array.isArray(resources) ? resources : [resources])
    .filter(Boolean)
    .sort()
    .join('|');

  useEffect(() => subscribeToResourceInvalidation(
    resourceKey.split('|').filter(Boolean),
    (invalidated) => {
      Promise.resolve().then(() => callbackRef.current(invalidated)).catch((error) => {
        console.error('No se pudieron actualizar los datos invalidados.', error);
      });
    }
  ), [resourceKey]);
}
