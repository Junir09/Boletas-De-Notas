import React, { useCallback, useEffect, useState } from 'react';
import '../assets/css/alumnos/alumnoshome.css';
import { BookOpen, Building2, FileText, LogOut } from 'lucide-react';
import { api, clearAuthSession } from '../api';
import logoDefault from '../assets/images/logo.png';
import Cursos from './Cursos';
import Boletines from './Boletines';
import { useUrlView } from '../useUrlView';
import { useResourceInvalidation } from '../resourceInvalidation';

const ALUMNO_VIEWS = ['cursos', 'boletas'];

function leerCursoUrl() {
  const cursoId = Number(new URLSearchParams(window.location.search).get('curso'));
  return Number.isInteger(cursoId) && cursoId > 0 ? cursoId : 0;
}

function AlumnosHome() {
  const [vista, navegarVista] = useUrlView(ALUMNO_VIEWS, 'cursos');
  const [alumno, setAlumno] = useState(null);
  const [cursos, setCursos] = useState([]);
  const [cursoSel, setCursoSel] = useState(leerCursoUrl);
  const [institucion, setInstitucion] = useState({
    nombre: 'Institución Educativa',
    logo: logoDefault
  });

  const cargarInstitucion = useCallback(() => {
    try {
      const config = JSON.parse(localStorage.getItem('config') || '{}');
      setInstitucion({
        nombre: String(config.institutionName || 'Institución Educativa'),
        logo: config.logoDataUrl || logoDefault
      });
    } catch (error) {
      console.error('No se pudo cargar la identidad de la institución.', error);
    }
  }, []);

  const guardarCursoSel = (id) => {
    const cursoId = Number(id) || 0;
    setCursoSel(cursoId);
    const url = new URL(window.location.href);
    if (cursoId > 0) url.searchParams.set('curso', String(cursoId));
    else url.searchParams.delete('curso');
    window.history.replaceState(null, '', url);
  };

  const irABoletines = (id) => {
    guardarCursoSel(id);
    navegarVista('boletas');
  };

  useEffect(() => {
    cargarInstitucion();
    cargarInicio();
  }, [cargarInstitucion]); // eslint-disable-line react-hooks/exhaustive-deps

  const cerrarSesion = () => {
    clearAuthSession();
    window.location.href = '/';
  };

  const nombreAlumno = `${alumno?.nombres || ''} ${alumno?.apellidos || ''}`.trim() || 'Alumno';
  const iniciales = nombreAlumno.split(/\s+/).slice(0, 2).map((parte) => parte[0]).join('').toUpperCase();

  const cargarInicio = async () => {
    try {
      const response = await fetch(api('/api/alumnos/inicio'));
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo cargar la información del alumno');
      }
      const data = result.data || {};
      const estudiante = data.alumno || null;
      const listaCursos = Array.isArray(data.cursos) ? data.cursos : [];
      setAlumno(estudiante);
      setCursos(listaCursos);
      const cursoSolicitado = listaCursos.find((curso) => String(curso.id) === String(cursoSel));
      guardarCursoSel(cursoSolicitado?.id || listaCursos[0]?.id || 0);
    } catch (error) {
      console.error('No se pudo cargar el inicio del alumno.', error);
      setAlumno(null);
      setCursos([]);
    }
  };

  useResourceInvalidation('institution', cargarInstitucion);
  useResourceInvalidation(['students', 'assignments', 'courses'], cargarInicio);

  return (
    <div className="alumno-layout">
      <aside className="alumno-sidebar">
        <div className="alumno-brand">
          <img src={institucion.logo} alt="" className="alumno-brand-logo" />
          <span>{institucion.nombre}</span>
          <Building2 size={16} aria-hidden="true" />
        </div>
        <section className="alumno-profile" aria-label="Perfil del alumno">
          <div className="alumno-avatar">{iniciales}</div>
          <div className="alumno-profile-copy">
            <strong>{nombreAlumno}</strong>
            <span>Alumno</span>
            <small>{alumno?.grado || 'Grado no asignado'}{alumno?.seccion ? ` · Sección ${alumno.seccion}` : ''}</small>
          </div>
        </section>
        <nav className="alumno-nav" aria-label="Navegación principal">
          <button
            className={vista === 'cursos' ? 'active' : ''}
            aria-current={vista === 'cursos' ? 'page' : undefined}
            onClick={() => navegarVista('cursos')}
          >
            <BookOpen size={18} />
            <span>Mis cursos</span>
          </button>
          <button
            className={vista === 'boletas' ? 'active' : ''}
            aria-current={vista === 'boletas' ? 'page' : undefined}
            onClick={() => navegarVista('boletas')}
          >
            <FileText size={18} />
            <span>Boletas</span>
          </button>
        </nav>
        <div className="alumno-sidebar-bottom">
          <button className="alumno-logout" onClick={cerrarSesion}>
            <LogOut size={18} />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>
      <main className="content alumnos-content">
        {vista === 'cursos' && (
          <Cursos alumno={alumno} cursos={cursos} onIrBoletines={irABoletines} />
        )}

        {vista === 'boletas' && (
          <Boletines alumno={alumno} cursos={cursos} cursoSel={cursoSel} onChangeCursoSel={guardarCursoSel} />
        )}
      </main>
    </div>
  );
}

export default AlumnosHome;
