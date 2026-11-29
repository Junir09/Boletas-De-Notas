import React, { useState, useEffect } from 'react';
import { BookOpen, Building2, FileText, BarChart3, LogOut } from 'lucide-react';
import '../assets/css/docente/docentehome.css';
import { api } from '../api';
import logoDefault from '../assets/images/logo.png';
import Cursos from './Cursos';
import Boletas from './Boletas';
import Reportes from './Reportes';

function DocenteHome() {
  const [vista, setVista] = useState('cursos');
  const [cursos, setCursos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [asignaciones, setAsignaciones] = useState({});
  const [docente, setDocente] = useState(null);
  const [notaSel, setNotaSel] = useState(null);
  const [institucion, setInstitucion] = useState({
    nombre: 'Institución Educativa',
    logo: logoDefault
  });

  useEffect(() => {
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
    if (vista === 'cursos') {
      cargarDocente();
      cargarCursos();
    }
  }, [vista]);

  const cargarDocente = async () => {
    try {
      const dni = localStorage.getItem('dni') || '';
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
      const dni = localStorage.getItem('dni') || '';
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

  const cerrarSesion = () => {
    localStorage.removeItem('dni');
    localStorage.removeItem('authToken');
    window.location.href = '/acceso';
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
            onClick={() => setVista('cursos')}
          >
            <BookOpen size={18} />
            <span>Mis cursos</span>
          </button>
          <button
            className={vista === 'boletas' ? 'active' : ''}
            aria-current={vista === 'boletas' ? 'page' : undefined}
            onClick={() => setVista('boletas')}
          >
            <FileText size={18} />
            <span>Boletas</span>
          </button>
          <button
            className={vista === 'reportes' ? 'active' : ''}
            aria-current={vista === 'reportes' ? 'page' : undefined}
            onClick={() => setVista('reportes')}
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
            onIrBoletas={(sel) => { setNotaSel(sel); setVista('boletas'); }}
          />
        )}

        {vista === 'boletas' && (<Boletas seleccion={notaSel} />)}

        {vista === 'reportes' && (<Reportes />)}
      </main>
    </div>
  );
}

export default DocenteHome;
