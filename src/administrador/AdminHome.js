import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Home, UserPlus, GraduationCap, Users, BookOpen, Settings, LogOut, CalendarDays, Award, FileText } from 'lucide-react';

import RegistrarEstudiantes from './RegistrarEstudiantes';
import RegistrarDocentes from './RegistrarDocentes';
import ListaEstudiantes from './ListaEstudiantes';
import ListaDocentes from './ListaDocentes';
import ConfiguracionSistema from './ConfiguracionSistema';
import Cursos from './Cursos';
import AsignarGrados from './AsignarGrados';
import Graduados from './Graduados';
import DisenoBoleta from './DisenoBoleta';
import { api, clearAuthSession } from '../api';
import logoDefault from '../assets/images/logo.png';
import '../assets/css/admin/sidebar.css';
import '../assets/css/admin/inicio.css';
import { useUrlView } from '../useUrlView';
import { useResourceInvalidation } from '../resourceInvalidation';

const ADMIN_VIEWS = [
  'inicio',
  'registrar_estudiantes',
  'registrar_docentes',
  'lista_estudiantes',
  'lista_docentes',
  'asignar_grados',
  'cursos',
  'config',
  'diseno_boleta',
  'graduados'
];

const ACCESOS_RAPIDOS = [
  {
    vista: 'registrar_estudiantes',
    titulo: 'Registrar Estudiantes',
    descripcion: 'Incorpora estudiantes de forma individual o importa sus datos desde una plantilla.',
    Icono: UserPlus
  },
  {
    vista: 'registrar_docentes',
    titulo: 'Registrar Docentes',
    descripcion: 'Registra docentes y habilita sus credenciales para acceder al sistema.',
    Icono: GraduationCap
  },
  {
    vista: 'lista_estudiantes',
    titulo: 'Lista de Estudiantes',
    descripcion: 'Consulta y administra los datos de los estudiantes registrados.',
    Icono: Users
  },
  {
    vista: 'lista_docentes',
    titulo: 'Lista de Docentes',
    descripcion: 'Consulta la información docente y gestiona sus asignaciones.',
    Icono: Users
  },
  {
    vista: 'asignar_grados',
    titulo: 'Asignar Grados',
    descripcion: 'Organiza a los estudiantes por grado y sección.',
    Icono: GraduationCap
  },
  {
    vista: 'cursos',
    titulo: 'Cursos',
    descripcion: 'Crea y administra los cursos disponibles en el sistema.',
    Icono: BookOpen
  }
];

const normalizarNombreInstitucion = (nombre) => String(nombre || '')
  .trim()
  .replace(/^instituto\s+de\s+educaci[oó]n\b/i, 'Instituto de Educación');

function AdminHome() {
  const [vista, ir] = useUrlView(ADMIN_VIEWS, 'inicio');
  const [institucion, setInstitucion] = useState({
    nombre: 'Instituto de Educación',
    logo: logoDefault
  });
  const [metricas, setMetricas] = useState({
    estudiantes: null,
    docentes: null,
    cursos: null,
    anio: null
  });
  const [errorMetricas, setErrorMetricas] = useState('');
  const metricasRequestId = useRef(0);

  useEffect(() => {
    try {
      const config = JSON.parse(localStorage.getItem('config') || '{}');
      setInstitucion({
        nombre: normalizarNombreInstitucion(config.institutionName || 'Instituto de Educación'),
        logo: config.logoDataUrl || logoDefault
      });
    } catch (error) {
      console.error('No se pudo cargar la identidad de la institución.', error);
    }
  }, []);

  useResourceInvalidation('institution', () => {
    try {
      const config = JSON.parse(localStorage.getItem('config') || '{}');
      setInstitucion({
        nombre: normalizarNombreInstitucion(config.institutionName || 'Instituto de Educación'),
        logo: config.logoDataUrl || logoDefault
      });
    } catch (error) {
      console.error('No se pudo actualizar la identidad de la institución.', error);
    }
  });

  const cargarMetricas = useCallback(async () => {
    const requestId = metricasRequestId.current + 1;
    metricasRequestId.current = requestId;
    setErrorMetricas('');
    try {
      const response = await fetch(api('/api/admin/resumen'));
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudieron cargar las métricas');
      }
      if (requestId === metricasRequestId.current) setMetricas(result.data);
    } catch (error) {
      if (requestId !== metricasRequestId.current) return;
      setMetricas({ estudiantes: null, docentes: null, cursos: null, anio: null });
      setErrorMetricas(error.message);
    }
  }, []);

  useEffect(() => {
    if (vista === 'inicio') cargarMetricas();
  }, [vista, cargarMetricas]);

  useResourceInvalidation('admin-summary', () => {
    if (vista === 'inicio') return cargarMetricas();
    return undefined;
  });

  const cerrarSesion = () => {
    clearAuthSession();
    window.location.href = '/';
  };
  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <img src={institucion.logo} alt="" className="admin-brand-logo" />
          <span title={institucion.nombre}>{institucion.nombre}</span>
          <Building2 size={16} aria-hidden="true" />
        </div>

        <section className="admin-profile" aria-label="Perfil del administrador">
          <div className="admin-avatar" aria-hidden="true">AD</div>
          <div className="admin-profile-copy">
            <strong>Administrador</strong>
            <span>Administrador</span>
          </div>
        </section>

        <nav className="admin-nav" aria-label="Navegación principal">
          <button className={vista === 'inicio' ? 'active' : ''} aria-current={vista === 'inicio' ? 'page' : undefined} onClick={() => ir('inicio')}>
            <Home size={18} aria-hidden="true" />
            <span>Inicio</span>
          </button>
          <button className={vista === 'registrar_estudiantes' ? 'active' : ''} aria-current={vista === 'registrar_estudiantes' ? 'page' : undefined} onClick={() => ir('registrar_estudiantes')}>
            <UserPlus size={18} aria-hidden="true" />
            <span>Registrar estudiantes</span>
          </button>
          <button className={vista === 'registrar_docentes' ? 'active' : ''} aria-current={vista === 'registrar_docentes' ? 'page' : undefined} onClick={() => ir('registrar_docentes')}>
            <GraduationCap size={18} aria-hidden="true" />
            <span>Registrar docentes</span>
          </button>
          <button className={vista === 'lista_estudiantes' ? 'active' : ''} aria-current={vista === 'lista_estudiantes' ? 'page' : undefined} onClick={() => ir('lista_estudiantes')}>
            <Users size={18} aria-hidden="true" />
            <span>Lista de estudiantes</span>
          </button>
          <button className={vista === 'lista_docentes' ? 'active' : ''} aria-current={vista === 'lista_docentes' ? 'page' : undefined} onClick={() => ir('lista_docentes')}>
            <Users size={18} aria-hidden="true" />
            <span>Lista de docentes</span>
          </button>
          <button className={vista === 'asignar_grados' ? 'active' : ''} aria-current={vista === 'asignar_grados' ? 'page' : undefined} onClick={() => ir('asignar_grados')}>
            <GraduationCap size={18} aria-hidden="true" />
            <span>Asignar grados</span>
          </button>
          <button className={vista === 'cursos' ? 'active' : ''} aria-current={vista === 'cursos' ? 'page' : undefined} onClick={() => ir('cursos')}>
            <BookOpen size={18} aria-hidden="true" />
            <span>Cursos</span>
          </button>
          <button className={vista === 'config' ? 'active' : ''} aria-current={vista === 'config' ? 'page' : undefined} onClick={() => ir('config')}>
            <Settings size={18} aria-hidden="true" />
            <span>Configuración</span>
          </button>
          <button className={vista === 'diseno_boleta' ? 'active' : ''} aria-current={vista === 'diseno_boleta' ? 'page' : undefined} onClick={() => ir('diseno_boleta')}>
            <FileText size={18} aria-hidden="true" />
            <span>Diseño de boleta</span>
          </button>
          <button className={vista === 'graduados' ? 'active' : ''} aria-current={vista === 'graduados' ? 'page' : undefined} onClick={() => ir('graduados')}>
            <Award size={18} aria-hidden="true" />
            <span>Graduados</span>
          </button>
        </nav>
        <div className="admin-sidebar-bottom">
          <button onClick={cerrarSesion} className="admin-logout">
            <LogOut size={18} aria-hidden="true" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      <main className="admin-content">
        {vista === 'inicio' && (
          <div className="admin-home">
            <header className="admin-home-heading">
              <h1>Panel Administrador</h1>
              <p>Resumen general y accesos rápidos para gestionar tu institución.</p>
            </header>

            <section className="admin-metrics" aria-label="Resumen del sistema">
              <article className="admin-metric-card">
                <span className="admin-metric-icon"><Users size={19} aria-hidden="true" /></span>
                <div><span>Estudiantes registrados</span><strong>{metricas.estudiantes ?? '—'}</strong></div>
              </article>
              <article className="admin-metric-card">
                <span className="admin-metric-icon"><GraduationCap size={19} aria-hidden="true" /></span>
                <div><span>Docentes activos</span><strong>{metricas.docentes ?? '—'}</strong></div>
              </article>
              <article className="admin-metric-card">
                <span className="admin-metric-icon"><BookOpen size={19} aria-hidden="true" /></span>
                <div><span>Cursos</span><strong>{metricas.cursos ?? '—'}</strong></div>
              </article>
              <article className="admin-metric-card">
                <span className="admin-metric-icon"><CalendarDays size={19} aria-hidden="true" /></span>
                <div><span>Año lectivo</span><strong>{metricas.anio || '—'}</strong></div>
              </article>
            </section>

            {errorMetricas && <p className="admin-metrics-error" role="status">{errorMetricas}</p>}

            <section className="admin-shortcuts" aria-labelledby="admin-shortcuts-title">
              <div className="admin-section-heading">
                <div>
                  <h2 id="admin-shortcuts-title">Accesos rápidos</h2>
                  <p>Entra directamente a las tareas más frecuentes.</p>
                </div>
              </div>
              <div className="funciones-grid">
                {ACCESOS_RAPIDOS.map(({ vista: destino, titulo, descripcion, Icono }) => (
                  <button
                    type="button"
                    className="funcion-card"
                    key={destino}
                    onClick={() => ir(destino)}
                  >
                    <span className="funcion-icon"><Icono size={20} aria-hidden="true" /></span>
                    <span className="funcion-card-title">{titulo}</span>
                    <span className="funcion-card-description">{descripcion}</span>
                    <span className="funcion-card-link">Abrir <span aria-hidden="true">→</span></span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
        {vista === 'registrar_estudiantes' && <RegistrarEstudiantes />}
        {vista === 'registrar_docentes' && <RegistrarDocentes />}
        {vista === 'lista_estudiantes' && (
          <ListaEstudiantes onRegister={() => ir('registrar_estudiantes')} />
        )}
        {vista === 'lista_docentes' && (
          <ListaDocentes onRegister={() => ir('registrar_docentes')} />
        )}
        {vista === 'config' && <ConfiguracionSistema />}
        {vista === 'diseno_boleta' && <DisenoBoleta />}
        {vista === 'cursos' && <Cursos />}
        {vista === 'asignar_grados' && <AsignarGrados />}
        {vista === 'graduados' && <Graduados />}
      </main>
    </div>
  );
}

export default AdminHome;
