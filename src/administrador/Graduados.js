import React, { useEffect, useState } from 'react';
import { Download, Trash2, Award, AlertTriangle } from 'lucide-react';
import { api } from '../api';
import '../assets/css/admin/graduados.css';
import { useOperation } from '../OperationContext';

const mostrarNombreInstitucion = () => {
  try {
    const config = JSON.parse(localStorage.getItem('config') || '{}');
    return config.institutionName || 'Institución Educativa';
  } catch (_) {
    return 'Institución Educativa';
  }
};

function Graduados() {
  const runOperation = useOperation();
  const [graduados, setGraduados] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [graduadoPendiente, setGraduadoPendiente] = useState(null);
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState('');

  const cargar = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(api('/api/estudiantes-graduados'));
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'No se pudieron cargar los graduados');
      setGraduados(Array.isArray(result.data) ? result.data : []);
    } catch (e) {
      setError(e.message || 'No se pudieron cargar los graduados');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { cargar(); }, []);

  useEffect(() => {
    if (!graduadoPendiente) return undefined;
    const manejarTecla = (event) => {
      if (event.key === 'Escape' && !eliminando) setGraduadoPendiente(null);
    };
    window.addEventListener('keydown', manejarTecla);
    return () => window.removeEventListener('keydown', manejarTecla);
  }, [graduadoPendiente, eliminando]);

  const confirmarEliminacion = async () => {
    if (!graduadoPendiente || eliminando) return;
    setEliminando(true);
    setErrorEliminar('');
    try {
      const response = await fetch(api(`/api/estudiantes-graduados/${graduadoPendiente.id}`), { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'No se pudo eliminar');
      setMensaje('Graduado eliminado.');
      setGraduadoPendiente(null);
      await cargar();
    } catch (e) {
      setErrorEliminar(e.message || 'No se pudo eliminar');
    } finally {
      setEliminando(false);
    }
  };

  const descargarCertificado = async (graduado) => {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable')
    ]);
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const datos = graduado.datos || {};
    const institucion = mostrarNombreInstitucion();
    const nombre = `${graduado.nombres} ${graduado.apellidos}`.trim();
    const cursos = Array.isArray(datos.cursos) ? datos.cursos : [];

    doc.setDrawColor(125, 132, 138);
    doc.setLineWidth(0.8);
    doc.rect(24, 24, W - 48, doc.internal.pageSize.getHeight() - 48);
    doc.setTextColor(39, 50, 67);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(institucion.toUpperCase(), W / 2, 58, { align: 'center', maxWidth: W - 90 });
    doc.setFontSize(11);
    doc.text('CERTIFICADO ANUAL DE ESTUDIOS', W / 2, 86, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Año lectivo: ${graduado.anio}`, W / 2, 112, { align: 'center' });
    doc.setFontSize(11);
    doc.text(`Se certifica que ${nombre}, DNI N.° ${graduado.dni}, concluyó el 5.° grado`, 42, 150, { maxWidth: W - 84 });
    doc.text(`Sección: ${graduado.seccion || '—'}  ·  Promedio final: ${graduado.promedio_final ?? '—'}  ·  Situación: APROBADO`, 42, 170, { maxWidth: W - 84 });

    const filas = [];
    cursos.forEach((curso) => {
      const competencias = Array.isArray(curso.competencias) ? curso.competencias : [];
      if (competencias.length === 0) {
        filas.push([
          { content: curso.curso, styles: { fontStyle: 'bold' } },
          'Promedio del área',
          String(curso.nota ?? '—')
        ]);
      } else {
        competencias.forEach((competencia, index) => {
          filas.push([
            index === 0
              ? { content: curso.curso, rowSpan: competencias.length, styles: { fontStyle: 'bold', valign: 'middle' } }
              : '',
            competencia.competencia,
            String(competencia.nota ?? '—')
          ]);
        });
      }
    });

    autoTable(doc, {
      head: [['Área / Curso', 'Competencia', 'Nota']],
      body: filas.length ? filas : [['—', 'Sin registros', '—']],
      startY: 190,
      margin: { left: 42, right: 42 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 5, textColor: [47, 57, 72], lineColor: [190, 196, 204] },
      headStyles: { fillColor: [226, 232, 240], textColor: [39, 50, 67], fontStyle: 'bold', halign: 'center' },
      columnStyles: { 0: { cellWidth: 150, halign: 'left' }, 1: { halign: 'left' }, 2: { cellWidth: 60, halign: 'center' } }
    });

    const H = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('Certificado informativo emitido por el sistema de la institución educativa.', 42, H - 42);
    doc.save(`certificado_anual_${graduado.dni}_${graduado.anio}.pdf`);
  };

  return (
    <div className="graduados-page">
      <header className="graduados-heading">
        <div>
          <h2>Graduados</h2>
          <p>Estudiantes que aprobaron el 5.° grado y sus certificados anuales.</p>
        </div>
      </header>
      {mensaje && <p className="graduados-status" role="status">{mensaje}</p>}
      {loading && <p>Cargando graduados...</p>}
      {error && <p className="graduados-error" role="alert">{error}</p>}
      {!loading && !error && (
        <div className="graduados-card">
          <table className="graduados-table">
            <thead>
              <tr><th>DNI</th><th>Estudiante</th><th>Año</th><th>Sección</th><th>Promedio</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              {graduados.map((graduado) => (
                <tr key={graduado.id}>
                  <td>{graduado.dni}</td>
                  <td>{graduado.apellidos} {graduado.nombres}</td>
                  <td>{graduado.anio}</td>
                  <td>{graduado.seccion || '—'}</td>
                  <td>{graduado.promedio_final ?? '—'}</td>
                  <td className="graduados-actions">
                    <button type="button" onClick={() => runOperation('Generando certificado…', () => descargarCertificado(graduado))} title="Descargar certificado anual" aria-label={`Descargar certificado de ${graduado.nombres} ${graduado.apellidos}`}>
                      <Download size={16} /> PDF
                    </button>
                    <button type="button" className="graduados-delete" onClick={() => { setGraduadoPendiente(graduado); setErrorEliminar(''); }} title="Eliminar graduado" aria-label={`Eliminar a ${graduado.nombres} ${graduado.apellidos}`}>
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
              {graduados.length === 0 && (
                <tr><td colSpan={6} className="graduados-empty"><Award size={20} /> Aún no hay estudiantes graduados.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {graduadoPendiente && (
        <div className="graduados-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !eliminando) setGraduadoPendiente(null);
        }}>
          <section
            className="graduados-delete-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="graduados-delete-title"
            aria-describedby="graduados-delete-description"
          >
            <span className="graduados-delete-icon" aria-hidden="true"><AlertTriangle size={22} /></span>
            <h2 id="graduados-delete-title">Eliminar graduado</h2>
            <p id="graduados-delete-description">
              ¿Deseas quitar a <strong>{graduadoPendiente.nombres} {graduadoPendiente.apellidos}</strong> de la lista de graduados?
              Esta acción elimina el registro de graduación, pero no las calificaciones históricas del estudiante.
            </p>
            {errorEliminar && <p className="graduados-delete-error" role="alert">{errorEliminar}</p>}
            <div className="graduados-delete-actions">
              <button type="button" className="graduados-cancel" onClick={() => setGraduadoPendiente(null)} disabled={eliminando} autoFocus>
                Cancelar
              </button>
              <button type="button" className="graduados-confirm-delete" onClick={() => runOperation('Eliminando graduado…', confirmarEliminacion)} disabled={eliminando}>
                {eliminando ? 'Eliminando…' : 'Sí, eliminar'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default Graduados;
