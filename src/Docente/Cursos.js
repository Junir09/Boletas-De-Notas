import React, { useState, useRef, useEffect } from 'react';
import '../assets/css/docente/cursos.css';
import { api, getAuthDni } from '../api';
import { ArrowRight, UsersRound } from 'lucide-react';
import { useOperation } from '../OperationContext';

export default function Cursos({ docente = null, cursos = [], loading = false, asignaciones = {}, onIrBoletas }) {
  const runOperation = useOperation();
  const [modalOpen, setModalOpen] = useState(false);
  const [modalAlumnos, setModalAlumnos] = useState([]);
  const [modalLoading, setModalLoading] = useState(false);
  const [cursoActual, setCursoActual] = useState(null);
  const scrollRef = useRef(null);
  const [scrollMax, setScrollMax] = useState(0);
  const [scrollVal, setScrollVal] = useState(0);

  const nombreDocente = String(
    docente?.nombre || `${docente?.nombres || ''} ${docente?.apellidos || ''}`
  ).trim() || 'Docente';

  const normalizar = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  const mostrarNombreCurso = (value) => {
    const nombre = String(value || '');
    const normalizado = normalizar(nombre);
    if (normalizado === 'matematicas') return 'Matemáticas';
    if (normalizado === 'matematica') return 'Matemática';
    return nombre;
  };

  const mostrarGrado = (value) => {
    const nombre = normalizar(value);
    const numero = nombre.match(/\d+/);
    if (numero) return `${numero[0]}.°`;
    const ordinales = { primero: 1, segundo: 2, tercero: 3, cuarto: 4, quinto: 5, sexto: 6 };
    const ordinal = Object.keys(ordinales).find((key) => nombre.startsWith(key));
    return ordinal ? `${ordinales[ordinal]}.°` : String(value || 'Grado');
  };

  const irABoletas = (curso, asignacion) => {
    if (!asignacion || !onIrBoletas) return;
    onIrBoletas({
      cursoId: curso.id,
      cursoNombre: mostrarNombreCurso(curso.nombre),
      gradoId: asignacion.grado_id,
      gradoNombre: mostrarGrado(asignacion.grado),
      seccionId: asignacion.seccion_id,
      seccionNombre: asignacion.seccion
    });
  };

  const verAlumnos = async (curso) => {
    setCursoActual(curso);
    setModalOpen(true);
    setModalLoading(true);
    try {
      const dni = getAuthDni();
      const resp = await fetch(api(`/api/docentes/${dni}/cursos/${curso.id}/estudiantes`));
      const json = await resp.json();
      setModalAlumnos(json.ok && Array.isArray(json.data) ? json.data : []);
    } catch (e) {
      setModalAlumnos([]);
    } finally {
      setModalLoading(false);
    }
  };

  const cerrarModal = () => { setModalOpen(false); setModalAlumnos([]); setCursoActual(null); };
  useEffect(() => {
    const updateScroll = () => {
      if (!scrollRef.current) return;
      const max = Math.max(0, scrollRef.current.scrollWidth - scrollRef.current.clientWidth);
      setScrollMax(max);
      setScrollVal(scrollRef.current.scrollLeft);
    };
    updateScroll();
    window.addEventListener('resize', updateScroll);
    return () => window.removeEventListener('resize', updateScroll);
  }, [modalAlumnos, modalOpen]);
  return (
    <>
      <section className="docente-cursos">
        <header className="docente-cursos-heading">
          <h1>Bienvenido, {nombreDocente}</h1>
          <p>Gestiona tus cursos asignados y consulta sus estudiantes</p>
        </header>

        <div className="docente-cursos-section-heading">
          <h2>Mis cursos</h2>
          {!loading && cursos.length > 0 && (
            <span className="docente-cursos-count">
              {cursos.length} {cursos.length === 1 ? 'curso' : 'cursos'}
            </span>
          )}
        </div>

        {loading && <p className="docente-cursos-status">Cargando cursos asignados...</p>}
        {!loading && cursos.length === 0 && (
          <div className="docente-cursos-empty">
            <h3>No tienes cursos asignados</h3>
            <p>Cuando se te asignen cursos, aparecerán aquí.</p>
          </div>
        )}
        {!loading && cursos.length > 0 && (
          <div className="docente-cursos-grid">
            {cursos.map((curso) => {
              const secciones = Array.isArray(asignaciones[curso.id]) ? asignaciones[curso.id] : [];
              const primeraSeccion = secciones[0];
              const cantidadAlumnos = Math.max(0, Number(curso.alumnos) || 0);
              const alumnosTexto = `${cantidadAlumnos} ${cantidadAlumnos === 1 ? 'alumno registrado' : 'alumnos registrados'}`;
              const descripcion = String(curso.descripcion || '').trim();
              const nombreCurso = mostrarNombreCurso(curso.nombre);

              return (
                <article key={curso.id} className="docente-curso-card">
                  <span className="docente-curso-accent" aria-hidden="true" />
                  <div className="docente-curso-body">
                    <span className="docente-curso-kicker">CURSO</span>
                    <h3>{nombreCurso}</h3>
                    {descripcion && <p className="docente-curso-description">{descripcion}</p>}
                    <button
                      type="button"
                      className="docente-students-badge"
                      onClick={() => runOperation('Cargando alumnos del curso…', () => verAlumnos(curso))}
                      aria-label={`Ver ${alumnosTexto} de ${nombreCurso}`}
                    >
                      <UsersRound size={16} aria-hidden="true" />
                      <span>{alumnosTexto}</span>
                    </button>
                    {secciones.length > 0 && (
                      <div className="docente-sections" aria-label="Secciones asignadas">
                        {secciones.map((asignacion, idx) => {
                          const grado = mostrarGrado(asignacion.grado);
                          const seccion = String(asignacion.seccion || '').trim();
                          const cantidad = Math.max(0, Number(asignacion.alumnos) || 0);
                          const count = `${cantidad} ${cantidad === 1 ? 'alumno' : 'alumnos'}`;
                          const label = `${grado}${seccion ? ` ${seccion}` : ''} · ${count}`;
                          return (
                            <button
                              key={`${asignacion.grado_id}-${asignacion.seccion_id}-${idx}`}
                              type="button"
                              className="docente-section-chip"
                              onClick={() => irABoletas(curso, asignacion)}
                              aria-label={`Gestionar notas: ${label}`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="docente-curso-footer"
                    onClick={() => irABoletas(curso, primeraSeccion)}
                    disabled={!primeraSeccion || !onIrBoletas}
                  >
                    <span>Gestionar notas</span>
                    <ArrowRight size={17} aria-hidden="true" />
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {modalOpen && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{cursoActual ? cursoActual.nombre : 'Estudiantes'}</h3>
              <button className="close" onClick={cerrarModal}>×</button>
            </div>
            <div className="modal-body">
              {modalLoading && <p>Cargando alumnos...</p>}
              {!modalLoading && (
                <div className="estudiantes-table">
                  <div className="table-scroll">
                    <div className={`scroll-area${modalAlumnos.length === 0 ? ' no-alumnos' : ''}`} ref={scrollRef} onScroll={() => setScrollVal(scrollRef.current ? scrollRef.current.scrollLeft : 0)}>
                      <table style={{ width: '100%' }}>
                        <thead>
                          <tr>
                            <th style={{ width: '20%', textAlign: 'left', padding: '14px 16px' }}>DNI</th>
                            <th style={{ width: '40%', textAlign: 'left', padding: '14px 16px' }}>Apellidos</th>
                            <th style={{ width: '40%', textAlign: 'left', padding: '14px 16px' }}>Nombres</th>
                          </tr>
                        </thead>
                        <tbody>
                          {modalAlumnos.map(a => (
                            <tr key={a.dni}>
                              <td>{a.dni}</td>
                              <td>{a.apellidos}</td>
                              <td>{a.nombres}</td>
                            </tr>
                          ))}
                          {modalAlumnos.length === 0 && (
                            <tr><td colSpan={3}>Sin alumnos</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    {scrollMax > 0 && (
                      <div className="scroll-controls">
                        <input
                          type="range"
                          className="scroll-slider"
                          min={0}
                          max={scrollMax}
                          value={scrollVal}
                          onChange={e => {
                            const v = Number(e.target.value);
                            setScrollVal(v);
                            if (scrollRef.current) scrollRef.current.scrollLeft = v;
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
