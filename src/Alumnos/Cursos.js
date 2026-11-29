import React from 'react';
import { ArrowRight, UserRound } from 'lucide-react';
import '../assets/css/alumnos/cursos.css';

const normalizarNombre = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const mostrarNombreCurso = (value) => {
  const nombre = String(value || '');
  const normalizado = normalizarNombre(nombre);
  if (normalizado === 'matematica') return 'Matemática';
  if (normalizado === 'matematicas') return 'Matemáticas';
  return nombre;
};

const mostrarGrado = (value) => {
  const nombre = normalizarNombre(value);
  const numero = nombre.match(/\d+/);
  if (numero) return `${numero[0]}.°`;
  const ordinales = { primero: 1, segundo: 2, tercero: 3, cuarto: 4, quinto: 5, sexto: 6 };
  const ordinal = Object.keys(ordinales).find((key) => nombre.startsWith(key));
  return ordinal ? `${ordinales[ordinal]}.°` : String(value || 'Grado');
};

export default function Cursos({ alumno, cursos, onIrBoletines }) {
  const listaCursos = Array.isArray(cursos) ? cursos : [];
  const grado = mostrarGrado(alumno?.grado);
  const seccion = String(alumno?.seccion || '').trim();
  const gradoBadge = alumno?.grado ? `${grado}${seccion ? ` ${seccion}` : ''}` : '—';
  const anioLectivo = new Date().getFullYear();
  const saludo = alumno?.nombres
    ? `Bienvenido, ${alumno.nombres}`
    : 'Bienvenido';

  return (
    <section className="alumno-cursos">
      <header className="cursos-heading">
        <div>
          <h1>{saludo}</h1>
          <p>{alumno?.grado ? `${grado} Grado` : 'Grado no asignado'} · Sección {seccion || '—'} · Año lectivo {anioLectivo}</p>
        </div>
      </header>

      <div className="cursos-section-heading">
        <div>
          <h2>Mis cursos</h2>
          <p>Accede a las notas y actividades de cada curso.</p>
        </div>
        {listaCursos.length > 0 && (
          <span className="cursos-count">
            {listaCursos.length} {listaCursos.length === 1 ? 'curso' : 'cursos'}
          </span>
        )}
      </div>

      {listaCursos.length === 0 ? (
        <div className="cursos-empty-state">
          <h3>Aún no tienes cursos asignados</h3>
          <p>Cuando se te asignen cursos, aparecerán aquí.</p>
        </div>
      ) : (
        <div className="cursos-grid">
          {listaCursos.map((curso) => {
            const docentes = Array.isArray(curso.docentes)
              ? curso.docentes.map((docente) => typeof docente === 'string' ? docente : docente?.nombre).filter(Boolean)
              : [];
            const nombreDocente = docentes.length ? docentes.join(', ') : 'Docente por asignar';
            const nombreCurso = mostrarNombreCurso(curso.nombre);

            return (
              <button
                key={curso.id}
                type="button"
                className="curso-card"
                onClick={() => onIrBoletines && onIrBoletines(curso.id)}
                aria-label={`Ver notas y actividades de ${nombreCurso}`}
              >
                <span className="curso-card-accent" aria-hidden="true" />
                <span className="curso-card-body">
                  <span className="curso-card-meta">
                    <span className="curso-card-kicker">CURSO</span>
                    <span className="curso-grade-badge">{gradoBadge}</span>
                  </span>
                  <span className="curso-card-title">{nombreCurso}</span>
                  <span className="curso-teacher">
                    <UserRound size={16} aria-hidden="true" />
                    <span>{nombreDocente}</span>
                  </span>
                </span>
                <span className="curso-card-footer">
                  <span>Ver notas y actividades</span>
                  <ArrowRight size={17} aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
