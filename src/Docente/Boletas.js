import React, { useEffect, useState, useRef, useCallback } from 'react';
import '../assets/css/docente/boletas.css';
import { api, getAuthDni } from '../api';
import { agruparActividadesPorCompetencia, promedioAnual, promedioDeActividades, redondearNota } from './promedios';
import { Calculator, LoaderCircle, Plus, Save, Trash2 } from 'lucide-react';
import { useOperation } from '../OperationContext';

const nombresBimestres = ['Primer', 'Segundo', 'Tercer', 'Cuarto'];

const formatearEtiqueta = (value) => {
  const corregido = String(value || '').trim()
    .replace(/\beducacion\b/gi, (word) => (word[0] === word[0].toUpperCase() ? 'Educación' : 'educación'))
    .replace(/\blocalizacion\b/gi, (word) => (word[0] === word[0].toUpperCase() ? 'Localización' : 'localización'));
  return corregido
    ? corregido[0].toLocaleUpperCase('es-PE') + corregido.slice(1)
    : '';
};

export default function Boletas({ seleccion }) {
  const runOperation = useOperation();
  const [alumnos, setAlumnos] = useState([]);
  const [actividades, setActividades] = useState([]);
  const [notas, setNotas] = useState({});
  const [notasEditadas, setNotasEditadas] = useState({});
  const [loading, setLoading] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [modalActionLoading, setModalActionLoading] = useState(false);
  const [actividadSel, setActividadSel] = useState(null);
  const [bimestreSel, setBimestreSel] = useState(1);
  const [schoolYearPeriod, setSchoolYearPeriod] = useState(null);
  const [competencias, setCompetencias] = useState([]);
  const [competenciaSel, setCompetenciaSel] = useState('');
  const [promOpen, setPromOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [promLinks, setPromLinks] = useState({});

  // Estados para Modales (Reemplazo de alerts/prompts)
  const [alertInfo, setAlertInfo] = useState({ open: false, title: 'Mensaje', msg: '' });
  const [addActOpen, setAddActOpen] = useState(false);
  const [addActName, setAddActName] = useState('');

  // Tooltip Historial
  const [hoveredInfo, setHoveredInfo] = useState(null); // { loading, data, x, y }
  const hoverTimeoutRef = useRef(null);

  const cargarAlumnos = useCallback(async () => {
    setLoading(true);
    try {
      const dni = getAuthDni();
      const qs = `?grado_id=${seleccion.gradoId}` + (seleccion.seccionId ? `&seccion_id=${seleccion.seccionId}` : '');
      const resp = await fetch(api(`/api/docentes/${dni}/cursos/${seleccion.cursoId}/estudiantes${qs}`));
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
        throw new Error(json.error || 'No se pudieron cargar los estudiantes del curso');
      }
      setAlumnos(json.data);
      return true;
    } catch (e) {
      setAlertInfo({
        open: true,
        title: 'No se pudieron cargar los estudiantes',
        msg: e.message || 'Inténtalo nuevamente.'
      });
      return false;
    } finally {
      setLoading(false);
    }
  }, [seleccion]);

  const cargarActividades = useCallback(async () => {
    try {
      const qs = `?curso_id=${seleccion.cursoId}&grado_id=${seleccion.gradoId}` + (seleccion.seccionId ? `&seccion_id=${seleccion.seccionId}` : '');
      const competenciesResponse = await fetch(api(`/api/cursos/${seleccion.cursoId}/competencias`));
      const competenciesResult = await competenciesResponse.json();
      if (!competenciesResponse.ok || !competenciesResult.ok || !Array.isArray(competenciesResult.data)) {
        throw new Error(competenciesResult.error || 'No se pudieron cargar las competencias del curso');
      }
      setCompetencias(competenciesResult.data);
      setCompetenciaSel((current) => (
        competenciesResult.data.some((competency) => String(competency.id) === String(current))
          ? current
          : String(competenciesResult.data[0]?.id || '')
      ));
      const periodResponse = await fetch(api('/api/periodos-escolares/activo'));
      const periodResult = await periodResponse.json();
      if (!periodResponse.ok || !periodResult.ok) throw new Error(periodResult.error || 'No se pudo cargar el calendario escolar');
      setSchoolYearPeriod(periodResult.data || null);
      const resp = await fetch(api(`/api/curso-actividades${qs}`));
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
        throw new Error(json.error || 'No se pudieron cargar las actividades');
      }
      const list = json.data;
      setActividades(list);
      setActividadSel((current) => list.some((activity) => Number(activity.id) === Number(current))
        ? current
        : (list[0] ? Number(list[0].id) : null));
      const notasInicial = {};
      for (const act of list) {
        const r = await fetch(api(`/api/actividad-notas?actividad_id=${act.id}`));
        const j = await r.json();
        const m = {};
        if (!r.ok || !j.ok || !Array.isArray(j.data)) {
          throw new Error(j.error || `No se pudieron cargar las notas de ${act.nombre}`);
        }
        for (const row of j.data) {
          m[row.estudiante_dni] = row.nota == null ? '' : (redondearNota(row.nota) ?? '');
        }
        notasInicial[act.id] = m;
      }
      setNotas(notasInicial);
      setNotasEditadas({});

      // Cargar dependencias de promedios
      const rD = await fetch(api(`/api/promedio-detalle${qs}`));
      const jD = await rD.json();
      const links = {};
      if (!rD.ok || !jD.ok || !Array.isArray(jD.data)) {
        throw new Error(jD.error || 'No se pudieron cargar las dependencias de promedios');
      }
      for (const row of jD.data) {
        const pid = Number(row.promedio_id);
        const aid = Number(row.actividad_id);
        if (pid && aid) {
          if (!links[pid]) links[pid] = [];
          links[pid].push(aid);
        }
      }
      setPromLinks(links);
      return true;
    } catch (e) {
      setSchoolYearPeriod(null);
      setCompetencias([]);
      setCompetenciaSel('');
      setActividades([]);
      setNotas({});
      setNotasEditadas({});
      setPromLinks({});
      setAlertInfo({
        open: true,
        title: 'No se pudieron actualizar los datos',
        msg: e.message || 'No se pudieron consultar los datos actuales del curso.'
      });
      return false;
    }
  }, [seleccion]);

  useEffect(() => {
    if (!seleccion || !seleccion.cursoId || !seleccion.gradoId) return;
    cargarAlumnos();
    cargarActividades();
  }, [seleccion, cargarAlumnos, cargarActividades]);

  const actividadesDelBimestre = actividades.filter((activity) => (
    activity.tipo === 'actividad' && Number(activity.bimestre) === bimestreSel
  ));
  const promediosDelBimestre = actividades.filter((activity) => (
    activity.tipo === 'bimestre' && Number(activity.bimestre) === bimestreSel
  ));
  const promediosAnuales = actividades.filter((activity) => activity.tipo === 'anual');
  const actividadesSinCompetencia = actividades.filter((activity) => (
    activity.tipo === 'actividad'
    && activity.competencia_id == null
    && (activity.bimestre == null || Number(activity.bimestre) === bimestreSel)
  ));
  const actividadSinCompetenciaSeleccionada = actividadesSinCompetencia.find(
    (activity) => Number(activity.id) === Number(actividadSel)
  );
  const actividadesVisibles = [
    ...actividadesDelBimestre,
    ...promediosDelBimestre,
    ...(bimestreSel === 4 ? promediosAnuales : []),
    ...actividadesSinCompetencia
  ];
  const cantidadActividades = actividades.filter((activity) => (
    activity.tipo === 'actividad' && Number(activity.bimestre) === bimestreSel
  )).length;
  const numerosActividades = new Map(
    actividadesVisibles
      .filter((activity) => activity.tipo === 'actividad')
      .map((activity, index) => [Number(activity.id), index + 1])
  );
  const textoCantidadActividades = `${cantidadActividades} ${cantidadActividades === 1 ? 'actividad registrada' : 'actividades registradas'}`;
  const periodoBimestreActual = schoolYearPeriod?.bimestres?.find((period) => Number(period.numero) === bimestreSel);
  const bimestreBloqueado = !schoolYearPeriod
    || Boolean(schoolYearPeriod.cerrado)
    || !periodoBimestreActual
    || !Boolean(periodoBimestreActual.activo)
    || Boolean(periodoBimestreActual.cerrado);
  const anioBloqueado = !schoolYearPeriod || Boolean(schoolYearPeriod.cerrado);
  const notaMinimaAprobatoria = Number(schoolYearPeriod?.promedio_minimo);
  const claseNota = (value) => {
    const nota = value === '' || value == null ? NaN : Number(value);
    if (!Number.isFinite(nota) || !Number.isFinite(notaMinimaAprobatoria)) return '';
    return nota >= notaMinimaAprobatoria ? ' nota-aprobada' : ' nota-desaprobada';
  };

  const agregarActividad = () => {
    if (bimestreBloqueado || !competenciaSel) return;
    setAddActName('');
    setAddActOpen(true);
  };

  const confirmarAgregarActividad = async () => {
    if (modalActionLoading || !addActName.trim() || bimestreBloqueado || !competenciaSel) return;
    setModalActionLoading(true);
    try {
      const resp = await fetch(api('/api/curso-actividades'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          curso_id: seleccion.cursoId,
          grado_id: seleccion.gradoId,
          seccion_id: seleccion.seccionId,
          nombre: addActName.trim(),
          tipo: 'actividad',
          bimestre: bimestreSel,
          competencia_id: Number(competenciaSel)
        })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setAlertInfo({
          open: true,
          title: 'No se pudo crear la actividad',
          msg: json.error || 'Verifica que el curso esté asignado a tu usuario e inténtalo nuevamente.'
        });
        return;
      }
      const newActivity = {
        id: Number(json.id),
        nombre: addActName.trim(),
        tipo: 'actividad',
        bimestre: bimestreSel,
        competencia_id: Number(competenciaSel),
        competencia_nombre: competencias.find((competency) => Number(competency.id) === Number(competenciaSel))?.nombre || ''
      };
      setActividades((current) => [...current, newActivity]);
      setActividadSel(json.id);
      setAddActName('');
      setAddActOpen(false);
      await cargarActividades();
    } catch (e) {
      setAlertInfo({
        open: true,
        title: 'Error de conexión',
        msg: 'No se pudo conectar con el servidor para crear la actividad.'
      });
    } finally {
      setModalActionLoading(false);
    }
  };

  const asignarCompetenciaActividad = async () => {
    if (!actividadSinCompetenciaSeleccionada || bimestreBloqueado || !competenciaSel) return;
    try {
      const response = await fetch(api(`/api/curso-actividades/${actividadSinCompetenciaSeleccionada.id}/bimestre`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bimestre: Number(actividadSinCompetenciaSeleccionada.bimestre || bimestreSel),
          competencia_id: Number(competenciaSel)
        })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setAlertInfo({ open: true, title: 'No se pudo asignar', msg: result.error || 'No se pudo asignar una competencia a la actividad' });
        return;
      }
      setActividades((current) => current.map((activity) => (
        Number(activity.id) === Number(actividadSinCompetenciaSeleccionada.id)
          ? {
            ...activity,
            bimestre: Number(actividadSinCompetenciaSeleccionada.bimestre || bimestreSel),
            competencia_id: Number(competenciaSel),
            competencia_nombre: competencias.find((competency) => Number(competency.id) === Number(competenciaSel))?.nombre || ''
          }
          : activity
      )));
      await cargarActividades();
    } catch (error) {
      setAlertInfo({ open: true, title: 'Error de conexión', msg: error.message || 'No se pudo asignar una competencia a la actividad' });
    }
  };

  const abrirPromedios = () => {
    setPromOpen(true);
  };

  const calcularPromedio = async () => {
    if (modalActionLoading) return;
    if (bimestreBloqueado) return;
    if (!competencias.length) {
      setAlertInfo({ open: true, title: 'Sin competencias', msg: 'El administrador debe registrar al menos una competencia para este curso.' });
      return;
    }
    if (!actividadesDelBimestre.length) {
      setAlertInfo({ open: true, title: 'Atención', msg: 'Agrega al menos una actividad de este bimestre' });
      return;
    }
    const createdIds = [];
    const nextActivities = [...actividades];
    const nextNotes = { ...notas };
    const nextLinks = { ...promLinks };
    setModalActionLoading(true);
    try {
      const activitiesByCompetency = agruparActividadesPorCompetencia(competencias, actividadesDelBimestre, bimestreSel);
      for (const group of activitiesByCompetency) {
        const competency = competencias.find((item) => Number(item.id) === group.competencia_id);
        const competenceId = Number(competency.id);
        const sourceIds = group.actividades.map((activity) => Number(activity.id));
        const averageName = `Promedio ${nombresBimestres[bimestreSel - 1]} Bimestre`;
        let average = nextActivities.find((activity) => (
          activity.tipo === 'bimestre'
          && Number(activity.bimestre) === bimestreSel
          && Number(activity.competencia_id) === competenceId
        ));
        let averageId = average ? Number(average.id) : 0;
        if (!averageId) {
          const response = await fetch(api('/api/curso-actividades'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              curso_id: seleccion.cursoId,
              grado_id: seleccion.gradoId,
              seccion_id: seleccion.seccionId,
              competencia_id: competenceId,
              nombre: averageName,
              tipo: 'bimestre',
              bimestre: bimestreSel
            })
          });
          const result = await response.json();
          if (!response.ok || !result.ok || !result.id) {
            throw new Error(result.error || `No se pudo crear el promedio de ${competency.nombre}`);
          }
          averageId = Number(result.id);
          createdIds.push(averageId);
          average = {
            id: averageId,
            nombre: averageName,
            tipo: 'bimestre',
            bimestre: bimestreSel,
            competencia_id: competenceId,
            competencia_nombre: competency.nombre
          };
          nextActivities.push(average);
        }

        const averageNotes = Object.fromEntries(alumnos.map((student) => [
          student.dni,
          promedioDeActividades(sourceIds, student.dni, nextNotes)
        ]));
        const notesResponse = await fetch(api('/api/actividad-notas/bulk'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actividad_id: averageId,
            notas: alumnos.map((student) => ({ dni: student.dni, nota: averageNotes[student.dni] }))
          })
        });
        const notesResult = await notesResponse.json();
        if (!notesResponse.ok || !notesResult.ok) {
          throw new Error(notesResult.error || `No se pudo guardar el promedio de ${competency.nombre}`);
        }
        nextNotes[averageId] = averageNotes;

        if (sourceIds.length) {
          const linksResponse = await fetch(api('/api/promedio-detalle'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ promedio_id: averageId, actividades_ids: sourceIds })
          });
          const linksResult = await linksResponse.json();
          if (!linksResponse.ok || !linksResult.ok) {
            throw new Error(linksResult.error || `No se pudieron asociar las notas de ${competency.nombre}`);
          }
        }
        nextLinks[averageId] = sourceIds;
      }

      for (const competency of competencias) {
        const competenceId = Number(competency.id);
        const quarterIds = nextActivities
          .filter((activity) => activity.tipo === 'bimestre' && Number(activity.competencia_id) === competenceId)
          .sort((a, b) => Number(a.bimestre) - Number(b.bimestre))
          .map((activity) => Number(activity.id));
        if (quarterIds.length !== 4) continue;

        const annualName = 'Promedio Anual';
        let annual = nextActivities.find((activity) => (
          activity.tipo === 'anual' && Number(activity.competencia_id) === competenceId
        ));
        let annualId = annual ? Number(annual.id) : 0;
        if (!annualId) {
          const response = await fetch(api('/api/curso-actividades'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              curso_id: seleccion.cursoId,
              grado_id: seleccion.gradoId,
              seccion_id: seleccion.seccionId,
              competencia_id: competenceId,
              nombre: annualName,
              tipo: 'anual'
            })
          });
          const result = await response.json();
          if (!response.ok || !result.ok || !result.id) {
            throw new Error(result.error || `No se pudo crear el promedio anual de ${competency.nombre}`);
          }
          annualId = Number(result.id);
          createdIds.push(annualId);
          annual = {
            id: annualId,
            nombre: annualName,
            tipo: 'anual',
            bimestre: null,
            competencia_id: competenceId,
            competencia_nombre: competency.nombre
          };
          nextActivities.push(annual);
        }

        const annualNotes = Object.fromEntries(alumnos.map((student) => [
            student.dni,
            promedioAnual(quarterIds, student.dni, nextNotes)
        ]));
        const annualNotesResponse = await fetch(api('/api/actividad-notas/bulk'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actividad_id: annualId,
            notas: alumnos.map((student) => ({ dni: student.dni, nota: annualNotes[student.dni] }))
          })
        });
        const annualNotesJson = await annualNotesResponse.json();
        if (!annualNotesResponse.ok || !annualNotesJson.ok) {
          throw new Error(annualNotesJson.error || `No se pudieron guardar las notas anuales de ${competency.nombre}`);
        }
        nextNotes[annualId] = annualNotes;
        const annualLinksResponse = await fetch(api('/api/promedio-detalle'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ promedio_id: annualId, actividades_ids: quarterIds })
        });
        const annualLinksJson = await annualLinksResponse.json();
        if (!annualLinksResponse.ok || !annualLinksJson.ok) {
          throw new Error(annualLinksJson.error || `No se pudieron asociar los promedios bimestrales de ${competency.nombre}`);
        }
        nextLinks[annualId] = quarterIds;
      }
      setPromLinks(nextLinks);
      setNotas(nextNotes);
      setPromOpen(false);
      await cargarActividades();
    } catch (e) {
      let cleanupFailed = false;
      for (const id of createdIds.reverse()) {
        try {
          const response = await fetch(api(`/api/curso-actividades/${id}`), { method: 'DELETE' });
          const result = await response.json();
          if (!response.ok || !result.ok) cleanupFailed = true;
        } catch (_) {
          cleanupFailed = true;
        }
      }
      await cargarActividades();
      setAlertInfo({
        open: true,
        title: 'Error',
        msg: `${e.message || 'Error calculando promedio'}${cleanupFailed ? ' No se pudo revertir completamente el promedio; revisa las boletas antes de volver a intentarlo.' : ''}`
      });
    } finally {
      setModalActionLoading(false);
    }
  };

  const esPromedioPorNombre = (nombre) => {
    const s = String(nombre || '').trim().toUpperCase();
    if (!s) return false;
    if (s.includes('PROMEDIO')) return true;
    return /^UNIDAD\s*\d+$/i.test(s);
  };

  const onChangeNota = (actividadId, dni, val) => {
    // Validar solo números y punto decimal
    if (!/^\d*\.?\d*$/.test(val)) return;

    // Validar rango 0-20
    if (val !== '') {
      const n = parseFloat(val);
      if (n > 20) val = '20';
    }

    if (String(notas[actividadId]?.[dni] ?? '') !== String(val)) {
      setNotasEditadas((previous) => ({ ...previous, [`${actividadId}:${dni}`]: true }));
    }
    setNotas(prev => {
      const next = { ...prev, [actividadId]: { ...(prev[actividadId] || {}), [dni]: val } };
      const queue = [Number(actividadId)];
      const processed = new Set();
      while (queue.length) {
        const sourceId = queue.shift();
        if (processed.has(sourceId)) continue;
        processed.add(sourceId);
        for (const [pid, srcs] of Object.entries(promLinks)) {
          if (!srcs.map(Number).includes(sourceId)) continue;
          const parentId = Number(pid);
          const parent = actividades.find((activity) => Number(activity.id) === parentId);
          const average = parent && parent.tipo === 'anual'
            ? promedioAnual(srcs, dni, next)
            : promedioDeActividades(srcs, dni, next);
          next[parentId] = { ...(next[parentId] || {}), [dni]: average };
          queue.push(parentId);
        }
      }
      return next;
    });
  };

  const guardarNotas = async () => {
    if (savingNotes) return;
    if (bimestreBloqueado) {
      setAlertInfo({ open: true, title: 'Bimestre bloqueado', msg: 'El bimestre está desactivado o cerrado; no se pueden guardar notas.' });
      return;
    }
    setSavingNotes(true);
    try {
      const editableActivities = actividades.filter((activity) => (
        activity.tipo === 'actividad' && Number(activity.bimestre) === bimestreSel && activity.competencia_id != null
      ));
      for (const act of editableActivities) {
        const m = notas[act.id] || {};
        const payload = [];
        for (const a of alumnos) {
          const v = m[a.dni];
          if (v !== undefined) payload.push({ dni: a.dni, nota: v === '' ? null : redondearNota(v) });
        }
        if (payload.length > 0) {
          const response = await fetch(api('/api/actividad-notas/bulk'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ actividad_id: act.id, notas: payload })
          });
          const result = await response.json();
          if (!response.ok || !result.ok) throw new Error(result.error || `No se pudieron guardar las notas de ${act.nombre}`);
        }
      }
      setNotasEditadas({});
      if (!(await cargarActividades())) return;
      setAlertInfo({ open: true, title: 'Éxito', msg: 'Notas guardadas correctamente' });
    } catch (error) {
      setAlertInfo({ open: true, title: 'Error al guardar', msg: error.message || 'No se pudieron guardar las notas' });
    } finally {
      setSavingNotes(false);
    }
  };

  const confirmarEliminarActividad = async () => {
    if (modalActionLoading) return;
    if (!actividadSel) { setDelOpen(false); return; }
    if (bimestreBloqueado) { setDelOpen(false); return; }

    let deletionSucceeded = false;
    setModalActionLoading(true);
    try {
      const resp = await fetch(api(`/api/curso-actividades/${actividadSel}`), { method: 'DELETE' });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'No se pudo eliminar la actividad');
      }
      deletionSucceeded = true;

        // Simulación de estado para recálculo en cascada
        const currentNotas = { ...notas };
        const changesToSave = {}; // { pid: payload[] }
        let queue = [actividadSel];
        const processed = new Set();

        let head = 0;
        while(head < queue.length) {
          const changedId = queue[head++];
          if (processed.has(changedId) && changedId !== actividadSel) continue;
          if (changedId !== actividadSel) processed.add(changedId);

          for (const [pidStr, srcs] of Object.entries(promLinks)) {
            const pid = Number(pidStr);
            if (srcs.includes(changedId)) {
              // Filtrar la actividad eliminada (si es la que se eliminó)
              const effectiveSrcs = srcs.filter(id => id !== actividadSel);
              
              const newVals = {};
              let hasChanges = false;
              const parent = actividades.find((activity) => Number(activity.id) === pid);
              
              for (const a of alumnos) {
                const prom = parent && parent.tipo === 'anual'
                  ? promedioAnual(effectiveSrcs, a.dni, currentNotas)
                  : promedioDeActividades(effectiveSrcs, a.dni, currentNotas);
                
                newVals[a.dni] = prom;
                
                const prev = (currentNotas[pid] && currentNotas[pid][a.dni]);
                if (prev !== prom) hasChanges = true;
              }
              
              // Si hubo cambios o es dependencia directa del eliminado (para asegurar consistencia)
              if (hasChanges || changedId === actividadSel) {
                const payload = [];
                for (const [dni, nota] of Object.entries(newVals)) {
                   payload.push({ dni, nota });
                }
                changesToSave[pid] = payload;
                currentNotas[pid] = newVals;
                if (!queue.includes(pid)) queue.push(pid);
              }
            }
          }
        }

        // Guardar todos los cambios acumulados
        for (const [pid, payload] of Object.entries(changesToSave)) {
           if (payload.length > 0) {
            const response = await fetch(api('/api/actividad-notas/bulk'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ actividad_id: Number(pid), notas: payload })
            });
            const result = await response.json();
            if (!response.ok || !result.ok) {
              throw new Error(result.error || 'No se pudieron actualizar los promedios relacionados');
            }
           }
        }

        delete currentNotas[actividadSel];
        setActividades((current) => current.filter((activity) => Number(activity.id) !== Number(actividadSel)));
        setNotas(currentNotas);
        setPromLinks((current) => Object.fromEntries(
          Object.entries(current)
            .filter(([promedioId]) => Number(promedioId) !== Number(actividadSel))
            .map(([promedioId, sourceIds]) => [
              promedioId,
              sourceIds.filter((sourceId) => Number(sourceId) !== Number(actividadSel))
            ])
        ));
        setDelOpen(false);
        await cargarActividades();
    } catch (e) {
      setDelOpen(false);
      if (deletionSucceeded) await cargarActividades();
      setAlertInfo({
        open: true,
        title: 'No se pudo completar la actualización',
        msg: e.message || 'La actividad se eliminó, pero no se pudieron actualizar sus notas relacionadas.'
      });
    } finally {
      setModalActionLoading(false);
    }
  };

  const focusInput = (actividadId, dni) => {
    const el = document.getElementById(`nota-${actividadId}-${dni}`);
    if (el) el.focus();
  };

  const handleMouseEnterNota = (e, actividadId, dni) => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    
    const rect = e.target.getBoundingClientRect();
    const x = rect.left;
    const y = rect.bottom + 5;

    // Mostrar loading inmediatamente
    setHoveredInfo({ loading: true, data: null, x, y });

    hoverTimeoutRef.current = setTimeout(async () => {
      try {
        const resp = await fetch(api(`/api/actividad-notas/historial?actividad_id=${actividadId}&dni=${dni}`));
        const json = await resp.json();
        if (resp.ok && json.ok) {
           setHoveredInfo(prev => prev ? { ...prev, loading: false, data: json.data } : null);
        } else {
           setHoveredInfo(prev => prev ? { ...prev, loading: false, error: true } : null);
        }
      } catch (err) {
        setHoveredInfo(prev => prev ? { ...prev, loading: false, error: true } : null);
      }
    }, 300); // Pequeño delay para evitar peticiones si pasa rápido el mouse
  };

  const handleMouseLeaveNota = () => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    setHoveredInfo(null);
  };

  const formatDate = (ts) => {
    if (!ts) return '-';
    return new Date(ts).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <section className="notas-page">
      <header className="notas-page-header">
        <h1>Registro de notas</h1>
      </header>

      <div className="notas-form">
        <div className="notas-filter-grid">
          <div className="notas-filter-field bimestre-controls">
            <label htmlFor="bimestre-select">Bimestre</label>
            <div className="bimestre-filter-row">
              <select
                id="bimestre-select"
                value={bimestreSel}
                onChange={(e) => {
                  const nextBimestre = Number(e.target.value);
                  setBimestreSel(nextBimestre);
                  const nextVisible = actividades.filter((activity) => (
                    (activity.tipo === 'actividad' && (activity.bimestre == null || Number(activity.bimestre) === nextBimestre))
                    || (activity.tipo === 'bimestre' && Number(activity.bimestre) === nextBimestre)
                    || (nextBimestre === 4 && activity.tipo === 'anual')
                  ));
                  setActividadSel(nextVisible[0] ? Number(nextVisible[0].id) : null);
                }}
              >
                {nombresBimestres.map((nombre, index) => (
                  <option key={index + 1} value={index + 1}>{nombre} Bimestre</option>
                ))}
              </select>
              <span className={`bimestre-lock-status${bimestreBloqueado ? ' is-locked' : ''}`}>
                {!schoolYearPeriod
                  ? 'Sin año activo'
                  : periodoBimestreActual?.cerrado
                    ? 'Bimestre cerrado'
                    : !periodoBimestreActual?.activo
                      ? 'Bimestre desactivado'
                      : 'Bimestre activo'}
              </span>
              <span className="bimestre-status">{textoCantidadActividades}</span>
            </div>
          </div>

          <div className="notas-filter-field competency-controls">
            <label htmlFor="competency-select">Competencia</label>
            <select
              id="competency-select"
              value={competenciaSel}
              onChange={(event) => setCompetenciaSel(event.target.value)}
              disabled={!competencias.length || bimestreBloqueado}
            >
              <option value="">Selecciona una competencia</option>
              {competencias.map((competency) => (
                <option key={competency.id} value={competency.id}>{formatearEtiqueta(competency.nombre)}</option>
              ))}
            </select>
            {!competencias.length && (
              <span className="competency-empty-message">El administrador aún no registra competencias para este curso.</span>
            )}
          </div>

          <div className="notas-filter-field activity-controls">
            <label htmlFor="activity-select">Actividad</label>
            <select
              id="activity-select"
              value={actividadSel || ''}
              onChange={(event) => setActividadSel(Number(event.target.value) || null)}
            >
              <option value="">Selecciona una actividad</option>
              {actividadesVisibles.map((activity) => {
                const numero = numerosActividades.get(Number(activity.id));
                const nombre = formatearEtiqueta(activity.nombre);
                const label = numero
                  ? `Actividad ${numero} · ${nombre}`
                  : nombre;
                const competencia = formatearEtiqueta(activity.competencia_nombre || 'Sin competencia');
                return (
                  <option key={activity.id} value={activity.id}>
                    {`${label}${activity.bimestre == null && activity.tipo === 'actividad' ? ' (Sin bimestre)' : ''} — ${competencia}`}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {bimestreBloqueado && schoolYearPeriod && (
          <p className="bimestre-locked-message">Este bimestre está bloqueado. Puedes consultar las notas, pero no agregar ni modificar actividades o calificaciones.</p>
        )}

        <div className="notas-actions">
          <div className="notas-actions-group">
            <button
              type="button"
              className="notas-action-button notas-action-secondary"
              onClick={agregarActividad}
              disabled={loading || bimestreBloqueado || !competenciaSel}
            >
              <Plus size={16} aria-hidden="true" />
              <span>Nueva actividad</span>
            </button>
            {actividadSinCompetenciaSeleccionada && (
              <button
                type="button"
                className="notas-action-button notas-action-secondary"
                onClick={() => runOperation('Asignando competencia…', asignarCompetenciaActividad)}
                disabled={loading || bimestreBloqueado || !competenciaSel}
              >
                Asignar competencia
              </button>
            )}
            <button
              type="button"
              className="notas-action-button notas-action-danger"
              onClick={() => setDelOpen(true)}
              disabled={!actividadesVisibles.some((activity) => Number(activity.id) === Number(actividadSel)) || loading || bimestreBloqueado}
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>Eliminar actividad</span>
            </button>
          </div>
          <div className="notas-actions-group notas-actions-right">
            <button
              type="button"
              className="notas-action-button notas-action-calculate"
              onClick={abrirPromedios}
              disabled={actividadesDelBimestre.length === 0 || !competencias.length || loading || bimestreBloqueado}
            >
              <Calculator size={16} aria-hidden="true" />
              <span>{promediosDelBimestre.length ? 'Actualizar promedios' : 'Calcular promedios'}</span>
            </button>
            <button
              type="button"
              className="notas-action-button notas-action-primary"
              onClick={() => runOperation('Guardando notas…', guardarNotas)}
              disabled={loading || savingNotes || bimestreBloqueado}
              aria-busy={savingNotes}
            >
              {savingNotes
                ? <LoaderCircle size={16} className="notas-save-spinner" aria-hidden="true" />
                : <Save size={16} aria-hidden="true" />}
              <span>{savingNotes ? 'Guardando...' : 'Guardar notas'}</span>
            </button>
          </div>
        </div>

        {bimestreSel === 4 && promediosAnuales.length > 0 && (
          <p className="annual-average-status">
            Promedios anuales por competencia: {promediosAnuales.map((activity) => formatearEtiqueta(activity.competencia_nombre || activity.nombre)).join(' · ')}
          </p>
        )}
        <div className="estudiantes-table notas-table">
          <div className="table-scroll">
            <div className={`scroll-area${actividadesVisibles.length === 0 ? ' no-activities' : ''}`} onScroll={() => setHoveredInfo(null)}>
              <table className="notas-grade-table">
                <thead>
                  <tr>
                    <th className="sticky-col sticky-col-1">DNI</th>
                    <th>Apellidos</th>
                    <th>Nombres</th>
                    {actividadesVisibles.map((activity) => {
                      const numero = numerosActividades.get(Number(activity.id));
                      return (
                        <th key={activity.id}>
                          {numero && <span className="activity-number">Actividad {numero}</span>}
                          <span className="activity-name">{formatearEtiqueta(activity.nombre)}</span>
                          <small className="competency-column">
                            {formatearEtiqueta(activity.competencia_nombre || 'Sin competencia')}
                          </small>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {alumnos.map((a, rowIndex) => (
                    <tr key={a.dni}>
                      <td className="sticky-col sticky-col-1">{a.dni}</td>
                      <td>{a.apellidos}</td>
                      <td>{a.nombres}</td>
                      {actividadesVisibles.map((activity) => (
                        <td key={activity.id + ':' + a.dni}>
                          <input
                            id={`nota-${activity.id}-${a.dni}`}
                            type="text"
                            inputMode="decimal"
                            aria-label={`Nota de ${a.nombres} ${a.apellidos} en ${formatearEtiqueta(activity.nombre)}`}
                            value={(notas[activity.id] && notas[activity.id][a.dni]) !== undefined ? notas[activity.id][a.dni] : ''}
                            onChange={e => onChangeNota(activity.id, a.dni, e.target.value)}
                            onBlur={e => {
                              const value = e.target.value;
                              if (value !== '') {
                                const rounded = redondearNota(value);
                                onChangeNota(activity.id, a.dni, rounded == null ? '' : String(rounded));
                              }
                            }}
                            className={`nota-input${claseNota(notas[activity.id]?.[a.dni])}${notasEditadas[`${activity.id}:${a.dni}`] ? ' nota-editada' : ''}`}
                            disabled={bimestreBloqueado || Boolean(promLinks[activity.id]) || activity.tipo === 'bimestre' || activity.tipo === 'anual' || !activity.competencia_id || (activity.bimestre == null && (activity.tipo === 'actividad' || esPromedioPorNombre(activity.nombre))) || (activity.tipo === 'actividad' && Number(activity.bimestre) !== bimestreSel) || anioBloqueado}
                            autoComplete="off"
                            onMouseEnter={(e) => handleMouseEnterNota(e, activity.id, a.dni)}
                            onMouseLeave={handleMouseLeaveNota}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const next = alumnos[rowIndex + 1];
                                if (next) focusInput(activity.id, next.dni);
                              }
                            }}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                  {alumnos.length === 0 && (
                    <tr><td colSpan={3 + actividadesVisibles.length}>Sin alumnos</td></tr>
                  )}
                  {alumnos.length > 0 && actividadesVisibles.length === 0 && (
                    <tr><td colSpan={3}>Aún no hay actividades para este bimestre</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {promOpen && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{promediosDelBimestre.length ? 'Actualizar promedios por competencia' : 'Crear promedios por competencia'}</h3>
              <button className="close" onClick={() => setPromOpen(false)} disabled={modalActionLoading}>×</button>
            </div>
            <div className="modal-body">
              <p>
                Se calculará un promedio independiente por cada competencia del {nombresBimestres[bimestreSel - 1].toLowerCase()} bimestre usando
                {' '}{actividadesDelBimestre.length} {actividadesDelBimestre.length === 1 ? 'actividad' : 'actividades'}.
                Se promedian únicamente las notas registradas en las actividades asignadas a cada competencia.
              </p>
              <div style={{ marginTop: 16, display: 'flex', gap: 12 }}>
                <button className="btn-primary" onClick={() => runOperation('Calculando promedios…', calcularPromedio)} disabled={loading || modalActionLoading || bimestreBloqueado}>
                  {modalActionLoading ? 'Guardando…' : 'Calcular y guardar'}
                </button>
                <button className="btn-secondary" onClick={() => setPromOpen(false)} disabled={modalActionLoading}>Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {delOpen && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div className="modal-header">
              <h3>Confirmar eliminación</h3>
              <button className="close" onClick={() => setDelOpen(false)} disabled={modalActionLoading}>×</button>
            </div>
            <div className="modal-body">
              <p>¿Eliminar la actividad seleccionada y sus notas?</p>
              <div style={{ marginTop: 16, display: 'flex', gap: 12 }}>
                <button className="btn-danger" onClick={() => runOperation('Eliminando actividad…', confirmarEliminarActividad)} disabled={modalActionLoading}>
                  {modalActionLoading ? 'Eliminando…' : 'Eliminar'}
                </button>
                <button className="btn-secondary" onClick={() => setDelOpen(false)} disabled={modalActionLoading}>Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Alerta Genérica */}
      {alertInfo.open && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{alertInfo.title}</h3>
              <button className="close" onClick={() => setAlertInfo({ ...alertInfo, open: false })}>×</button>
            </div>
            <div className="modal-body">
              <p>{alertInfo.msg}</p>
              <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn-primary" onClick={() => setAlertInfo({ ...alertInfo, open: false })}>Aceptar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Agregar Actividad */}
      {addActOpen && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div className="modal-header">
              <h3>Nueva actividad</h3>
              <button className="close" onClick={() => setAddActOpen(false)} disabled={modalActionLoading}>×</button>
            </div>
            <div className="modal-body">
              <p style={{ marginBottom: 8 }}>Nombre de la actividad/práctica:</p>
              <input 
                type="text" 
                value={addActName} 
                onChange={e => setAddActName(e.target.value)}
                autoFocus
                onKeyDown={e => e.key === 'Enter' && confirmarAgregarActividad()}
                placeholder="Ej. Práctica 1"
              />
              <div style={{ marginTop: 16, display: 'flex', gap: 12 }}>
                <button className="btn-primary" onClick={() => runOperation('Agregando actividad…', confirmarAgregarActividad)} disabled={modalActionLoading || !addActName.trim()}>
                  {modalActionLoading ? 'Creando…' : 'Crear'}
                </button>
                <button className="btn-secondary" onClick={() => setAddActOpen(false)} disabled={modalActionLoading}>Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tooltip Historial */}
      {hoveredInfo && (
        <div className="history-tooltip" style={{ top: hoveredInfo.y, left: hoveredInfo.x }}>
          <h4>Historial de Cambios</h4>
          {hoveredInfo.loading ? (
            <div style={{ padding: 10, textAlign: 'center', color: '#666' }}>Cargando...</div>
          ) : !hoveredInfo.data ? (
            <div style={{ padding: 10, textAlign: 'center', color: '#666' }}>Sin información</div>
          ) : (
            <>
              <div className="meta-row">
                <span>Nota Creada:</span>
                <span>{formatDate(hoveredInfo.data.nota_created_at)}</span>
              </div>
              <div className="meta-row">
                <span>Últ. Modificación:</span>
                <span>{formatDate(hoveredInfo.data.nota_updated_at)}</span>
              </div>
              
              <div className="history-list">
                {hoveredInfo.data.historial && hoveredInfo.data.historial.length > 0 ? (
                  hoveredInfo.data.historial.map((h, i) => (
                    <div key={i} className="history-item">
                       <span className="history-date">{formatDate(h.fecha)}</span>
                       <span>
                         <span className="history-val">{h.valor_anterior ?? '-'}</span>
                         {' ➔ '}
                         <span className="history-val">{h.valor_nuevo ?? '-'}</span>
                       </span>
                    </div>
                  ))
                ) : (
                  <div style={{ padding: '8px 0', fontSize: '0.8rem', color: '#888', fontStyle: 'italic' }}>
                    Sin cambios registrados
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
