import React, { useEffect, useRef, useState } from 'react';
import '../assets/css/admin/cursos.css';
import { api } from '../api';
import { Edit, Trash2 } from 'lucide-react';
import { useOperation } from '../OperationContext';

const normalizarTexto = (texto) => String(texto || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

const formatearNombreCurso = (nombre) => {
  const clave = normalizarTexto(nombre);
  if (clave === 'matematica') return 'Matemática';
  if (clave === 'matematicas') return 'Matemáticas';
  return String(nombre || '');
};

const formatearNombreCompetencia = (nombre) => {
  const texto = String(nombre || '').replace(/\s+/g, ' ').trim();
  const clave = normalizarTexto(texto);
  if (clave === 'resuelve problemas de cantidad') return 'Resuelve problemas de cantidad';
  if (clave === 'resuelve problemas de forma, movimiento y localizacion') {
    return 'Resuelve problemas de forma, movimiento y localización';
  }
  const corregido = texto.replace(/\blocalizacion\b/gi, 'localización');
  return corregido ? corregido[0].toLocaleUpperCase('es-PE') + corregido.slice(1) : '';
};

function Cursos() {
  const runOperation = useOperation();
  const [cursosDisponibles, setCursosDisponibles] = useState([]);
  const [cursos, setCursos] = useState([]);
  const [clasificacionesCursos, setClasificacionesCursos] = useState([]);
  const [cursoAreaId, setCursoAreaId] = useState(0);
  const [cursoTransversalId, setCursoTransversalId] = useState(0);
  const [grados, setGrados] = useState([]);
  const [secciones, setSecciones] = useState([]);
  const [asignaciones, setAsignaciones] = useState([]);
  const [selCursoId, setSelCursoId] = useState(0);
  const [selGradoId, setSelGradoId] = useState(0);
  const [selSeccionId, setSelSeccionId] = useState(0);
  const [nombreCurso, setNombreCurso] = useState('');
  const [descripcionCurso, setDescripcionCurso] = useState('');
  const [modal, setModal] = useState({ visible: false, type: 'success', message: '' });
  const [editId, setEditId] = useState(0);
  const [editNombre, setEditNombre] = useState('');
  const [editDescripcion, setEditDescripcion] = useState('');
  const [competenciaCursoId, setCompetenciaCursoId] = useState(0);
  const [competencias, setCompetencias] = useState([]);
  const [competenciasLoading, setCompetenciasLoading] = useState(false);
  const [competenciaNombre, setCompetenciaNombre] = useState('');
  const [editCompetenciaId, setEditCompetenciaId] = useState(0);
  const [editCompetenciaNombre, setEditCompetenciaNombre] = useState('');
  const competenciasRequestId = useRef(0);

  const closeModal = () => setModal({ visible: false, type: 'success', message: '' });

  const cargarDatos = async () => {
    try {
      const [rDisp, rCursos, rClasificaciones] = await Promise.all([
        fetch(api('/api/cursos/disponibles')),
        fetch(api('/api/cursos')),
        fetch(api('/api/cursos/clasificaciones'))
      ]);
      const [jDisp, jCursos, jClasificaciones] = await Promise.all([
        rDisp.json(), rCursos.json(), rClasificaciones.json()
      ]);
      if (
        !rDisp.ok || !jDisp.ok || !Array.isArray(jDisp.data)
        || !rCursos.ok || !jCursos.ok || !Array.isArray(jCursos.data)
        || !rClasificaciones.ok || !jClasificaciones.ok || !Array.isArray(jClasificaciones.data)
      ) {
        throw new Error(jClasificaciones.error || 'No se pudo cargar cursos');
      }
      setCursosDisponibles(jDisp.data);
      setCursos(jCursos.data);
      setClasificacionesCursos(jClasificaciones.data);
      return true;
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo cargar cursos' });
      return false;
    }
  };

  const cargarAsignaciones = async () => {
    try {
      const [rAsignaciones, rGrados, rSecciones] = await Promise.all([
        fetch(api('/api/curso-grado')),
        fetch(api('/api/grados')),
        fetch(api('/api/secciones'))
      ]);
      const [jAsignaciones, jGrados, jSecciones] = await Promise.all([
        rAsignaciones.json(), rGrados.json(), rSecciones.json()
      ]);
      if (
        !rAsignaciones.ok || !jAsignaciones.ok || !Array.isArray(jAsignaciones.data)
        || !rGrados.ok || !jGrados.ok || !Array.isArray(jGrados.data)
        || !rSecciones.ok || !jSecciones.ok || !Array.isArray(jSecciones.data)
      ) {
        throw new Error('No se pudo cargar la asignación de cursos');
      }
      setAsignaciones(jAsignaciones.data);
      setGrados(jGrados.data);
      setSecciones(jSecciones.data);
      return true;
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo cargar la asignación de cursos' });
      return false;
    }
  };

  const cargarCompetencias = async (courseId) => {
    const requestId = competenciasRequestId.current + 1;
    competenciasRequestId.current = requestId;
    if (!courseId) {
      setCompetencias([]);
      setCompetenciasLoading(false);
      return true;
    }
    setCompetenciasLoading(true);
    try {
      const response = await fetch(api(`/api/cursos/${courseId}/competencias`));
      const result = await response.json();
      if (!response.ok || !result.ok || !Array.isArray(result.data)) throw new Error(result.error || 'No se pudieron cargar las competencias');
      if (requestId !== competenciasRequestId.current) return false;
      setCompetencias(result.data);
      return true;
    } catch (e) {
      if (requestId !== competenciasRequestId.current) return false;
      setCompetencias([]);
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudieron cargar las competencias' });
      return false;
    } finally {
      if (requestId === competenciasRequestId.current) setCompetenciasLoading(false);
    }
  };

  useEffect(() => {
    cargarDatos();
    cargarAsignaciones();
  }, []);

  useEffect(() => {
    cargarCompetencias(competenciaCursoId);
  }, [competenciaCursoId]);

  useEffect(() => {
    const onUpdate = () => { cargarDatos(); };
    const onFocus = () => { cargarDatos(); };
    window.addEventListener('cursos-updated', onUpdate);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('cursos-updated', onUpdate);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const crearCurso = async () => {
    const nombre = String(nombreCurso || '').trim();
    const descripcion = String(descripcionCurso || '').trim();
    if (!nombre) { setModal({ visible: true, type: 'error', message: 'Ingresa nombre del curso' }); return; }
    try {
      const resp = await fetch(api('/api/cursos'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre, descripcion: descripcion || null })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) { setModal({ visible: true, type: 'error', message: json.error || 'Error al crear curso' }); return; }
      setNombreCurso(''); setDescripcionCurso('');
      if (!(await cargarDatos())) return;
      setCompetenciaCursoId(Number(json.id));
      setModal({ visible: true, type: 'success', message: 'Curso creado' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: 'No se pudo crear curso' });
    }
  };

  

  const iniciarEdicion = (c) => {
    setEditId(c.id);
    setEditNombre(c.nombre);
    setEditDescripcion(c.descripcion || '');
  };

  const cancelarEdicion = () => {
    setEditId(0);
    setEditNombre('');
    setEditDescripcion('');
  };

  const guardarEdicion = async () => {
    const id = Number(editId || 0);
    const nombre = String(editNombre || '').trim();
    const descripcion = String(editDescripcion || '').trim();
    if (!id || !nombre) { setModal({ visible: true, type: 'error', message: 'Ingresa nombre' }); return; }
    try {
      const resp = await fetch(api(`/api/cursos/${id}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre, descripcion: descripcion || null })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) { setModal({ visible: true, type: 'error', message: json.error || 'Error al actualizar' }); return; }
      if (!(await cargarDatos())) return;
      cancelarEdicion();
      setModal({ visible: true, type: 'success', message: 'Curso actualizado' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: 'No se pudo actualizar' });
    }
  };

  const eliminarCurso = async (id) => {
    const cid = Number(id || 0);
    if (!cid) return;
    try {
      const resp = await fetch(api(`/api/cursos/${cid}`), { method: 'DELETE' });
      const json = await resp.json();
      if (!resp.ok || !json.ok) { setModal({ visible: true, type: 'error', message: json.error || 'Error al eliminar' }); return; }
      if (!(await cargarDatos())) return;
      if (Number(competenciaCursoId) === cid) setCompetenciaCursoId(0);
      setModal({ visible: true, type: 'success', message: 'Curso eliminado' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: 'No se pudo eliminar' });
    }
  };

  const crearAsignacionCursoGrado = async () => {
    const cursoId = Number(selCursoId || 0);
    const gradoId = Number(selGradoId || 0);
    const seccionId = Number(selSeccionId || 0) || null;
    if (!cursoId || !gradoId) {
      setModal({ visible: true, type: 'error', message: 'Selecciona curso y grado' });
      return;
    }
    try {
      const response = await fetch(api('/api/curso-grado'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ curso_id: cursoId, grado_id: gradoId, seccion_id: seccionId })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setModal({ visible: true, type: 'error', message: result.error || 'No se pudo asignar el curso' });
        return;
      }
      setSelCursoId(0);
      setSelGradoId(0);
      setSelSeccionId(0);
      if (!(await cargarAsignaciones())) return;
      setModal({ visible: true, type: 'success', message: 'Curso asignado al grado y sección' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo asignar el curso' });
    }
  };

  const clasificarCurso = async (type, courseId) => {
    const id = Number(courseId || 0);
    if (!id) {
      setModal({ visible: true, type: 'error', message: 'Selecciona un curso para clasificar' });
      return;
    }
    try {
      const response = await fetch(api(`/api/cursos/${id}/clasificacion`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipo: type })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setModal({ visible: true, type: 'error', message: result.error || 'No se pudo clasificar el curso' });
        return;
      }
      if (type === 'area_curricular') setCursoAreaId(0);
      else setCursoTransversalId(0);
      if (!(await cargarDatos())) return;
      setModal({ visible: true, type: 'success', message: 'Curso clasificado correctamente' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo clasificar el curso' });
    }
  };

  const quitarClasificacion = async (courseId) => {
    try {
      const response = await fetch(api(`/api/cursos/${courseId}/clasificacion`), { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setModal({ visible: true, type: 'error', message: result.error || 'No se pudo quitar la clasificación' });
        return;
      }
      if (!(await cargarDatos())) return;
      setModal({ visible: true, type: 'success', message: 'Clasificación quitada' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo quitar la clasificación' });
    }
  };

  const eliminarAsignacion = async (id) => {
    if (!window.confirm('¿Eliminar esta asignación de curso?')) return;
    try {
      const response = await fetch(api(`/api/curso-grado/${id}`), { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setModal({ visible: true, type: 'error', message: result.error || 'No se pudo eliminar la asignación' });
        return;
      }
      if (!(await cargarAsignaciones())) return;
      setModal({ visible: true, type: 'success', message: 'Asignación eliminada' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo eliminar la asignación' });
    }
  };

  const crearCompetencia = async () => {
    const name = formatearNombreCompetencia(competenciaNombre);
    if (!competenciaCursoId || !name) {
      setModal({ visible: true, type: 'error', message: 'Selecciona un curso e ingresa el nombre de la competencia' });
      return;
    }
    if (competencias.length >= 4) {
      setModal({ visible: true, type: 'error', message: 'Cada curso puede tener máximo 4 competencias' });
      return;
    }
    try {
      const response = await fetch(api(`/api/cursos/${competenciaCursoId}/competencias`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: name })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setModal({ visible: true, type: 'error', message: result.error || 'No se pudo crear la competencia' });
        return;
      }
      setCompetenciaNombre('');
      if (!(await cargarCompetencias(competenciaCursoId))) return;
      setModal({ visible: true, type: 'success', message: 'Competencia creada' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo crear la competencia' });
    }
  };

  const iniciarEdicionCompetencia = (competency) => {
    setEditCompetenciaId(Number(competency.id));
    setEditCompetenciaNombre(formatearNombreCompetencia(competency.nombre));
  };

  const cancelarEdicionCompetencia = () => {
    setEditCompetenciaId(0);
    setEditCompetenciaNombre('');
  };

  const guardarCompetencia = async () => {
    const name = formatearNombreCompetencia(editCompetenciaNombre);
    if (!name) {
      setModal({ visible: true, type: 'error', message: 'Ingresa el nombre de la competencia' });
      return;
    }
    try {
      const response = await fetch(api(`/api/cursos/${competenciaCursoId}/competencias/${editCompetenciaId}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: name })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setModal({ visible: true, type: 'error', message: result.error || 'No se pudo actualizar la competencia' });
        return;
      }
      if (!(await cargarCompetencias(competenciaCursoId))) return;
      cancelarEdicionCompetencia();
      setModal({ visible: true, type: 'success', message: 'Competencia actualizada' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo actualizar la competencia' });
    }
  };

  const eliminarCompetencia = async (competency) => {
    const actividadesAsociadas = Math.max(0, Number(competency.actividades_asociadas) || 0);
    const mensajeConfirmacion = actividadesAsociadas > 0
      ? `La competencia "${formatearNombreCompetencia(competency.nombre)}" tiene ${actividadesAsociadas} ${actividadesAsociadas === 1 ? 'actividad' : 'actividades'} asociadas. El sistema no permite eliminarla mientras existan actividades o promedios vinculados. ¿Deseas continuar?`
      : `¿Eliminar la competencia "${formatearNombreCompetencia(competency.nombre)}"?`;
    if (!window.confirm(mensajeConfirmacion)) return;
    try {
      const response = await fetch(api(`/api/cursos/${competenciaCursoId}/competencias/${competency.id}`), { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setModal({ visible: true, type: 'error', message: result.error || 'No se pudo eliminar la competencia' });
        return;
      }
      if (!(await cargarCompetencias(competenciaCursoId))) return;
      setModal({ visible: true, type: 'success', message: 'Competencia eliminada' });
    } catch (e) {
      setModal({ visible: true, type: 'error', message: e.message || 'No se pudo eliminar la competencia' });
    }
  };

  const cursoCompetencia = cursos.find((course) => Number(course.id) === Number(competenciaCursoId));
  const obtenerPlaceholderCompetencia = () => {
    const cursoNormalizado = normalizarTexto(cursoCompetencia?.nombre);
    if (cursoNormalizado.includes('matematica')) return 'Ej. Resuelve problemas de cantidad';
    if (cursoNormalizado.includes('comunicacion')) return 'Ej. Se comunica oralmente en su lengua materna';
    if (cursoNormalizado.includes('ciencia') || cursoNormalizado.includes('tecnologia')) {
      return 'Ej. Indaga mediante métodos científicos para construir conocimientos';
    }
    return `Ej. Competencia relacionada con ${formatearNombreCurso(cursoCompetencia?.nombre)}`;
  };

  return (
    <div className="cursos" data-no-action-modal="true">
      <h2>Gestión de Cursos</h2>
      <div className="course-management-grid">
        <section className="course-create-section course-card">
          <h3>Crear curso</h3>
          <div className="field">
            <label htmlFor="course-name">Nombre del curso</label>
            <input
              id="course-name"
              type="text"
              value={nombreCurso}
              onChange={(e) => setNombreCurso(e.target.value)}
              placeholder="Ej. Matemática, Comunicación o Ciencia y Tecnología"
            />
          </div>
          <div className="field">
            <label htmlFor="course-description">Descripción (opcional)</label>
            <input
              id="course-description"
              type="text"
              value={descripcionCurso}
              onChange={(e) => setDescripcionCurso(e.target.value)}
              placeholder="Descripción"
            />
          </div>
          <div className="actions actions-row">
            <button type="button" onClick={() => runOperation('Creando curso…', crearCurso)}>Crear curso</button>
          </div>
        </section>

        <section className="course-list-section course-card">
          <h3>Lista de cursos disponibles</h3>
          <div className="table">
            <table>
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Descripción</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {cursosDisponibles.map(c => {
                  const enEdicion = editId === c.id;
                  return (
                    <tr key={c.id}>
                      <td>
                        {enEdicion ? (
                          <input type="text" value={editNombre} onChange={(e) => setEditNombre(e.target.value)} />
                        ) : (
                          formatearNombreCurso(c.nombre)
                        )}
                      </td>
                      <td>
                        {enEdicion ? (
                          <input type="text" value={editDescripcion} onChange={(e) => setEditDescripcion(e.target.value)} />
                        ) : (
                          c.descripcion || ''
                        )}
                      </td>
                      <td className="inline-actions">
                        {!enEdicion ? (
                          <button type="button" onClick={() => iniciarEdicion(c)} title="Editar">
                            <Edit size={16} />
                          </button>
                        ) : (
                          <>
                            <button type="button" onClick={() => runOperation('Guardando curso…', guardarEdicion)}>Guardar</button>
                            <button type="button" onClick={cancelarEdicion}>Cancelar</button>
                          </>
                        )}
                        <button type="button" onClick={() => runOperation('Eliminando curso…', () => eliminarCurso(c.id))} title="Eliminar">
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {cursosDisponibles.length === 0 && (
                  <tr>
                    <td colSpan={3} className="table-empty">
                      Aún no hay cursos disponibles. Crea un curso para comenzar.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="course-assignment-section course-card">
        <h3>Asignación de cursos por grado y sección</h3>
        <div className="field-row">
          <div className="field">
            <label htmlFor="assignment-course">Curso</label>
            <select id="assignment-course" value={selCursoId || ''} onChange={(event) => setSelCursoId(Number(event.target.value) || 0)}>
              <option value="">Selecciona curso</option>
              {cursos.map((course) => <option key={course.id} value={course.id}>{formatearNombreCurso(course.nombre)}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="assignment-grade">Grado</label>
            <select id="assignment-grade" value={selGradoId || ''} onChange={(event) => setSelGradoId(Number(event.target.value) || 0)}>
              <option value="">Selecciona grado</option>
              {grados.map((grade) => <option key={grade.id} value={grade.id}>{grade.nombre}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="assignment-section">Sección (opcional)</label>
            <select id="assignment-section" value={selSeccionId || ''} onChange={(event) => setSelSeccionId(Number(event.target.value) || 0)}>
              <option value="">Todas</option>
              {secciones.map((section) => <option key={section.id} value={section.id}>{section.nombre}</option>)}
            </select>
          </div>
        </div>
        <div className="actions">
          <button type="button" onClick={() => runOperation('Asignando curso…', crearAsignacionCursoGrado)}>Asignar curso</button>
        </div>
        <div className="table">
          <table>
            <thead>
              <tr><th>Curso</th><th>Grado</th><th>Sección</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              {asignaciones.map((assignment) => (
                <tr key={assignment.id}>
                  <td>{assignment.curso}</td>
                  <td>{assignment.grado}</td>
                  <td>{assignment.seccion || 'Todas'}</td>
                  <td className="inline-actions">
                    <button
                      type="button"
                      className="btn-delete-assignment"
                      onClick={() => runOperation('Eliminando asignación…', () => eliminarAsignacion(assignment.id))}
                      title={`Eliminar asignación de ${formatearNombreCurso(assignment.curso)}`}
                      aria-label={`Eliminar asignación de ${formatearNombreCurso(assignment.curso)}`}
                    >
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
              {asignaciones.length === 0 && <tr><td colSpan={4}>No hay asignaciones registradas</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="course-classification-section course-card">
        <div>
          <h3>Áreas curriculares y competencias transversales</h3>
          <p>Organiza los cursos que ya creaste. Un curso puede pertenecer a una de estas categorías.</p>
        </div>
        <div className="course-classification-grid">
          {[
            {
              type: 'area_curricular',
              title: 'Áreas curriculares',
              description: 'Clasifica aquí cursos como Matemáticas o Comunicación.',
              label: 'Curso para el área curricular',
              selectedId: cursoAreaId,
              onChange: setCursoAreaId
            },
            {
              type: 'competencia_transversal',
              title: 'Competencias transversales',
              description: 'Clasifica aquí cursos como Tutoría.',
              label: 'Curso para la competencia transversal',
              selectedId: cursoTransversalId,
              onChange: setCursoTransversalId
            }
          ].map((category) => {
            const assignedCourses = clasificacionesCursos.filter((item) => item.tipo === category.type);
            return (
              <div className="course-classification-card" key={category.type}>
                <h4>{category.title}</h4>
                <p>{category.description}</p>
                <div className="course-classification-controls">
                  <div className="field">
                    <label htmlFor={`classification-${category.type}`}>{category.label}</label>
                    <select
                      id={`classification-${category.type}`}
                      value={category.selectedId || ''}
                      onChange={(event) => category.onChange(Number(event.target.value) || 0)}
                    >
                      <option value="">Selecciona un curso</option>
                      {cursos.map((course) => (
                        <option key={course.id} value={course.id}>{formatearNombreCurso(course.nombre)}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => runOperation('Guardando clasificación…', () => clasificarCurso(category.type, category.selectedId))}
                    disabled={!category.selectedId}
                  >
                    Agregar
                  </button>
                </div>
                <div className="table">
                  <table>
                    <thead><tr><th>Curso clasificado</th><th>Acciones</th></tr></thead>
                    <tbody>
                      {assignedCourses.map((course) => (
                        <tr key={course.curso_id}>
                          <td>{formatearNombreCurso(course.nombre)}</td>
                          <td className="inline-actions">
                            <button
                              type="button"
                              className="btn-delete-assignment"
                              onClick={() => runOperation('Quitando clasificación…', () => quitarClasificacion(course.curso_id))}
                              title={`Quitar clasificación de ${formatearNombreCurso(course.nombre)}`}
                              aria-label={`Quitar clasificación de ${formatearNombreCurso(course.nombre)}`}
                            >
                              Quitar
                            </button>
                          </td>
                        </tr>
                      ))}
                      {assignedCourses.length === 0 && (
                        <tr><td colSpan={2} className="table-empty">Aún no hay cursos en esta categoría.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="course-competency-section course-card">
        <h3>Competencias del curso</h3>
        <p>Registra hasta cuatro competencias para cada curso. El docente asignará cada actividad a una competencia.</p>
        <div className="field">
          <label htmlFor="competency-course">Curso</label>
          <select
            id="competency-course"
            value={competenciaCursoId || ''}
            disabled={competenciasLoading}
            onChange={(event) => {
              setCompetenciaCursoId(Number(event.target.value) || 0);
              setCompetenciaNombre('');
              cancelarEdicionCompetencia();
            }}
          >
            <option value="">Selecciona curso</option>
            {cursos.map((course) => <option key={course.id} value={course.id}>{formatearNombreCurso(course.nombre)}</option>)}
          </select>
        </div>
        {competenciasLoading && <p className="competency-loading" role="status" aria-live="polite">Cargando competencias…</p>}
        {competenciaCursoId > 0 && (
          <>
            <div className="competency-limit">{competencias.length}/4 competencias registradas</div>
            <div className="competency-create">
              <div className="field">
                <label htmlFor="competency-name">Nombre de la competencia</label>
                <input
                  id="competency-name"
                  type="text"
                  maxLength="180"
                  value={competenciaNombre}
                  onChange={(event) => setCompetenciaNombre(event.target.value)}
                  placeholder={obtenerPlaceholderCompetencia()}
                />
              </div>
              <button type="button" onClick={() => runOperation('Creando competencia…', crearCompetencia)} disabled={competenciasLoading || competencias.length >= 4}>
                Agregar competencia
              </button>
            </div>
            <div className="table">
              <table>
                <thead><tr><th>#</th><th>Competencia</th><th>Registros asociados</th><th>Acciones</th></tr></thead>
                <tbody>
                  {competencias.map((competency) => (
                    <tr key={competency.id}>
                      <td>{competency.orden}</td>
                      <td>
                        {Number(editCompetenciaId) === Number(competency.id) ? (
                          <input
                            type="text"
                            maxLength="180"
                            value={editCompetenciaNombre}
                            onChange={(event) => setEditCompetenciaNombre(event.target.value)}
                          />
                        ) : formatearNombreCompetencia(competency.nombre)}
                      </td>
                      <td>{competency.actividades_asociadas}</td>
                      <td className="inline-actions">
                        {Number(editCompetenciaId) === Number(competency.id) ? (
                          <>
                            <button type="button" onClick={() => runOperation('Guardando competencia…', guardarCompetencia)} disabled={competenciasLoading}>Guardar</button>
                            <button type="button" onClick={cancelarEdicionCompetencia}>Cancelar</button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="btn-edit-competency"
                              onClick={() => iniciarEdicionCompetencia(competency)}
                              title={`Editar ${formatearNombreCompetencia(competency.nombre)}`}
                              aria-label={`Editar ${formatearNombreCompetencia(competency.nombre)}`}
                            >
                              <Edit size={16} />
                            </button>
                            <button
                              type="button"
                              className="btn-delete-competency"
                              onClick={() => runOperation('Eliminando competencia…', () => eliminarCompetencia(competency))}
                              disabled={competenciasLoading}
                              title={`Eliminar ${formatearNombreCompetencia(competency.nombre)}`}
                              aria-label={`Eliminar ${formatearNombreCompetencia(competency.nombre)}`}
                            >
                              <Trash2 size={16} />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  {competencias.length === 0 && <tr><td colSpan={4}>Este curso aún no tiene competencias</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {modal.visible && (
        <div className="modal-overlay">
          <div className="modal-card">
            <h4>{modal.type === 'success' ? 'Operación exitosa' : 'Error'}</h4>
            <p>{modal.message}</p>
            <div className="modal-actions">
              <button type="button" onClick={closeModal}>OK</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Cursos;
