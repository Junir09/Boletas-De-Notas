import React, { useCallback, useState, useEffect } from 'react';
import { BookOpen, Building2, FileText, BarChart3, LogOut } from 'lucide-react';
import '../assets/css/docente/docentehome.css';
import { api, clearAuthSession, getAuthDni } from '../api';
import logoDefault from '../assets/images/logo.png';
import Cursos from './Cursos';
import Boletas from './Boletas';
import Reportes from './Reportes';
import { useUrlView } from '../useUrlView';
import { useResourceInvalidation } from '../resourceInvalidation';

const DOCENTE_VIEWS = ['cursos', 'boletas', 'reportes'];

function leerSeleccionUrl() {
  const params = new URLSearchParams(window.location.search);
  const cursoId = Number(params.get('cursoId'));
  const gradoId = Number(params.get('gradoId'));
  if (!Number.isInteger(cursoId) || cursoId <= 0 || !Number.isInteger(gradoId) || gradoId <= 0) return null;

  const seccionId = Number(params.get('seccionId'));
  return {
    cursoId,
    gradoId,
    seccionId: Number.isInteger(seccionId) && seccionId > 0 ? seccionId : null
  };
}

function guardarSeleccionUrl(seleccion) {
  const url = new URL(window.location.href);
  ['cursoId', 'gradoId', 'seccionId']
    .forEach((key) => url.searchParams.delete(key));
  if (seleccion) {
    url.searchParams.set('cursoId', String(seleccion.cursoId));
    url.searchParams.set('gradoId', String(seleccion.gradoId));
    if (seleccion.seccionId != null) url.searchParams.set('seccionId', String(seleccion.seccionId));
  }
  window.history.replaceState(null, '', url);
}

function DocenteHome() {
  const [vista, navegarVista] = useUrlView(DOCENTE_VIEWS, 'cursos');
  const [cursos, setCursos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [asignaciones, setAsignaciones] = useState({});
  const [docente, setDocente] = useState(null);
  const [notaSel, setNotaSel] = useState(leerSeleccionUrl);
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

  useEffect(() => {
    cargarInstitucion();
  }, [cargarInstitucion]);

  useResourceInvalidation('institution', cargarInstitucion);

  useEffect(() => {
    if (vista === 'cursos') {
      cargarDocente();
      cargarCursos();
    }
  }, [vista]);

  const cargarDocente = async () => {
    try {
      const dni = getAuthDni();
      if (!dni) return;
      const resp = await fetch(api(`/api/docentes/${dni}`));
      const json = await resp.json();
      if (resp.ok && json.ok && json.data) {
        setDocente(json.data);
        return;
      }
      const respAll = await fetch(api('/api/docentes'));
      const jsonAll = await respAll.json();
      if (respAll.ok && jsonAll.ok && Array.isArray(jsonAll.data)) {
        const found = jsonAll.data.find(d => String(d.dni) === dni);
        if (found) setDocente({ dni: found.dni, nombre: found.nombre || `${found.nombres || ''} ${found.apellidos || ''}`.trim() });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const cargarCursos = async () => {
    setLoading(true);
    try {
      const dni = getAuthDni();
      if (!dni) return;
      const [resp, r2] = await Promise.all([
        fetch(api(`/api/docentes/${dni}/cursos`)),
        fetch(api(`/api/docentes/${dni}/cursos/asignaciones`))
      ]);
      const [json, j2] = await Promise.all([resp.json(), r2.json()]);
      setCursos(json.ok && Array.isArray(json.data) ? json.data : []);
      const list = (r2.ok && j2.ok && Array.isArray(j2.data)) ? j2.data : [];
      const map = {};
      for (const it of list) {
        if (!map[it.curso_id]) map[it.curso_id] = [];
        map[it.curso_id].push({ grado: it.grado, seccion: it.seccion, alumnos: it.alumnos, grado_id: it.grado_id, seccion_id: it.seccion_id });
      }
      setAsignaciones(map);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useResourceInvalidation(['courses', 'assignments', 'teachers'], async () => {
    if (vista !== 'cursos') return;
    await Promise.all([cargarDocente(), cargarCursos()]);
  });

  const cerrarSesion = () => {
    clearAuthSession();
    window.location.href = '/';
  };

  const irABoletas = (seleccion = notaSel) => {
    if (seleccion) {
      setNotaSel(seleccion);
      guardarSeleccionUrl(seleccion);
    }
    navegarVista('boletas');
  };

  const nombreDocente = String(
    docente?.nombre || `${docente?.nombres || ''} ${docente?.apellidos || ''}`
  ).trim() || 'Docente';
  const inicialesDocente = nombreDocente
    .split(/\s+/)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join('')
    .toUpperCase();
  const nombreInstitucionCorto = institucion.nombre.replace(/^Instituci[oó]n\s+Educativa\b/i, 'I. E.');

  return (
    <div className="docente-layout">
      <aside className="docente-sidebar">
        <div className="docente-brand">
          <img src={institucion.logo} alt="" className="docente-brand-logo" />
          <span title={institucion.nombre}>{nombreInstitucionCorto}</span>
          <Building2 size={16} aria-hidden="true" />
        </div>
        <section className="docente-profile" aria-label="Perfil del docente">
          <div className="docente-avatar">{inicialesDocente}</div>
          <div className="docente-profile-copy">
            <strong>{nombreDocente}</strong>
            <span>Docente</span>
          </div>
        </section>
        <nav className="docente-nav" aria-label="Navegación principal">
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
            onClick={() => irABoletas()}
          >
            <FileText size={18} />
            <span>Boletas</span>
          </button>
          <button
            className={vista === 'reportes' ? 'active' : ''}
            aria-current={vista === 'reportes' ? 'page' : undefined}
            onClick={() => navegarVista('reportes')}
          >
            <BarChart3 size={18} />
            <span>Reportes</span>
          </button>
        </nav>
        <div className="docente-sidebar-bottom">
          <button onClick={cerrarSesion} className="docente-logout">
            <LogOut size={18} />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      <main className="docente-content">
        {vista === 'cursos' && (
          <Cursos
            docente={docente}
            cursos={cursos}
            loading={loading}
            asignaciones={asignaciones}
            onIrBoletas={irABoletas}
          />
        )}

        {vista === 'boletas' && notaSel && (<Boletas seleccion={notaSel} />)}
        {vista === 'boletas' && !notaSel && (
          <section className="docente-cursos-empty" role="status">
            <h3>Selecciona un curso</h3>
            <p>Elige un curso y una sección desde “Mis cursos” para consultar sus boletas.</p>
          </section>
        )}

        {vista === 'reportes' && (<Reportes />)}
      </main>
    </div>
  );
}

export default DocenteHome;
