import React, { useCallback, useEffect, useState } from 'react';
import '../assets/css/docente/reportes.css';
import { api, getAuthDni } from '../api';
import { promedioDeActividades, redondearNota } from './promedios';
import { Download, Filter, UsersRound, TrendingUp, CircleCheck } from 'lucide-react';
import { useOperation } from '../OperationContext';
import { useResourceInvalidation } from '../resourceInvalidation';

const NOTA_MINIMA_APROBATORIA = 11;

const normalizarTexto = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim();

const formatearCurso = (value) => {
  const curso = String(value || '').trim();
  const normalizado = normalizarTexto(curso);
  if (normalizado === 'matematica') return 'Matemática';
  if (normalizado === 'matematicas') return 'Matemáticas';
  return curso.replace(/\beducacion\b/i, 'Educación');
};

const formatearNombreCompleto = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/(^|[\s'’-])([a-záéíóúüñ])/gi, (match, separator, letter) => (
    `${separator}${letter.toUpperCase()}`
  ));

const formatearGrado = (value) => {
  const grado = String(value || '').trim();
  const numero = grado.match(/\d+/);
  if (numero) return `${numero[0]}.°`;
  const ordinales = { primero: 1, segundo: 2, tercero: 3, cuarto: 4, quinto: 5, sexto: 6 };
  const ordinal = Object.keys(ordinales).find((key) => normalizarTexto(grado).startsWith(key));
  return ordinal ? `${ordinales[ordinal]}.°` : grado;
};

const escaparHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[character]));

export default function Reportes() {
  const runOperation = useOperation();
  const [cursos, setCursos] = useState([]);
  const [asignaciones, setAsignaciones] = useState({});
  const [cursoId, setCursoId] = useState(0);
  const [gradoId, setGradoId] = useState(0);
  const [seccionId, setSeccionId] = useState(0);
  const [alumnos, setAlumnos] = useState([]);
  const [actividades, setActividades] = useState([]);
  const [notas, setNotas] = useState({});
  const [loading, setLoading] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');
  const [logoPdfUrl, setLogoPdfUrl] = useState('');
  const [nombreInstitucion, setNombreInstitucion] = useState('Institución Educativa');
  const [nombreDocente, setNombreDocente] = useState('Docente responsable');
  const [anioEscolar, setAnioEscolar] = useState(new Date().getFullYear());
  const [busqueda, setBusqueda] = useState('');
  const [notaMinimaAprobatoria, setNotaMinimaAprobatoria] = useState(null);
  const [reporteCargado, setReporteCargado] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

  const cargarIdentidad = useCallback(() => {
    try {
      const cfg = JSON.parse(localStorage.getItem('config') || '{}');
      setNombreInstitucion(String(cfg.institutionName || 'Institución Educativa').trim() || 'Institución Educativa');
      setLogoUrl(String(cfg.logoDataUrl || ''));
      setLogoPdfUrl(String(cfg.logoPdfDataUrl || cfg.logoDataUrl || ''));
    } catch (error) {
      console.error('No se pudo cargar la identidad institucional del reporte.', error);
    }
  }, []);

  useEffect(() => { cargarIdentidad(); }, [cargarIdentidad]);
  useResourceInvalidation('institution', cargarIdentidad);

  const cargarNotaMinima = useCallback(async () => {
    try {
      const response = await fetch(api('/api/periodos-escolares/activo'));
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo cargar la nota mínima aprobatoria');
      }
      const minimum = Number(result.data?.promedio_minimo);
      const year = Number(result.data?.anio);
      setNotaMinimaAprobatoria(Number.isFinite(minimum) ? minimum : null);
      setAnioEscolar(Number.isInteger(year) && year > 0 ? year : new Date().getFullYear());
    } catch (error) {
      console.error('No se pudo cargar la nota mínima aprobatoria para los reportes.', error);
      setNotaMinimaAprobatoria(null);
    }
  }, []);

  useEffect(() => {
    cargarNotaMinima();
  }, [cargarNotaMinima]);

  const cargarBase = useCallback(async () => {
    try {
      const dni = getAuthDni();
      if (!dni) return;
      const teacherResponse = await fetch(api(`/api/docentes/${dni}`));
      const teacherResult = await teacherResponse.json();
      if (!teacherResponse.ok || !teacherResult.ok || !teacherResult.data) {
        throw new Error(teacherResult.error || 'No se pudo cargar el nombre del docente');
      }
      setNombreDocente(String(teacherResult.data.nombre || '').trim() || 'Docente responsable');
      const resp = await fetch(api(`/api/docentes/${dni}/cursos`));
      const json = await resp.json();
      const dataCursos = json.ok && Array.isArray(json.data) ? json.data : [];
      setCursos(dataCursos);
      const r2 = await fetch(api(`/api/docentes/${dni}/cursos/asignaciones`));
      const j2 = await r2.json();
      const list = (r2.ok && j2.ok && Array.isArray(j2.data)) ? j2.data : [];
      const map = {};
      for (const it of list) {
        if (!map[it.curso_id]) map[it.curso_id] = [];
        map[it.curso_id].push({ grado: it.grado, seccion: it.seccion, alumnos: it.alumnos, grado_id: it.grado_id, seccion_id: it.seccion_id });
      }
      setAsignaciones(map);
      return map;
    } catch (e) {
      setCursos([]);
      setAsignaciones({});
      setErrorCarga(e.message || 'No se pudo cargar la información del docente');
      return null;
    }
  }, []);

  useEffect(() => {
    cargarBase();
  }, [cargarBase]);

  const cargarDatos = async (asignacionesActuales = asignaciones) => {
    if (!cursoId) return;
    setLoading(true);
    setErrorCarga('');
    setReporteCargado(false);
    try {
      const dni = getAuthDni();
      const qsAlum = `?${gradoId ? `grado_id=${gradoId}` : ''}${seccionId ? `${gradoId ? '&' : ''}seccion_id=${seccionId}` : ''}`;
      const rA = await fetch(api(`/api/docentes/${dni}/cursos/${cursoId}/estudiantes${qsAlum}`));
      const jA = await rA.json();
      if (!rA.ok || !jA.ok || !Array.isArray(jA.data)) {
        throw new Error(jA.error || 'No se pudieron cargar los alumnos del curso');
      }
      const listAlumnos = jA.data;
      setAlumnos(listAlumnos);
      const contexts = new Map();
      const selectedAssignments = (asignacionesActuales[cursoId] || []).filter((assignment) => (
        (!gradoId || Number(assignment.grado_id) === Number(gradoId))
        && (!seccionId || assignment.seccion_id == null || Number(assignment.seccion_id) === Number(seccionId))
      ));
      for (const assignment of selectedAssignments) {
        const selectedGradeId = Number(assignment.grado_id);
        if (!selectedGradeId) continue;
        contexts.set(`${selectedGradeId}:all`, { gradoId: selectedGradeId, seccionId: null });
        if (assignment.seccion_id != null) {
          const selectedSectionId = Number(assignment.seccion_id);
          contexts.set(`${selectedGradeId}:${selectedSectionId}`, {
            gradoId: selectedGradeId,
            seccionId: selectedSectionId
          });
        }
      }
      if (contexts.size === 0 && gradoId) {
        contexts.set(`${Number(gradoId)}:${seccionId || 'all'}`, {
          gradoId: Number(gradoId),
          seccionId: seccionId || null
        });
      }
      const activityGroups = await Promise.all(Array.from(contexts.values()).map(async (context) => {
        const qsActs = `?curso_id=${cursoId}&grado_id=${context.gradoId}${context.seccionId ? `&seccion_id=${context.seccionId}` : ''}`;
        const response = await fetch(api(`/api/curso-actividades${qsActs}`));
        const result = await response.json();
        if (!response.ok || !result.ok || !Array.isArray(result.data)) {
          throw new Error(result.error || 'No se pudieron cargar las actividades del curso');
        }
        return result.data.map((activity) => ({
          ...activity,
          reporteGradoId: context.gradoId,
          reporteSeccionId: context.seccionId
        }));
      }));
      const listActs = activityGroups.flat();
      setActividades(listActs);
      const notasInicial = {};
      for (const act of listActs) {
        const r = await fetch(api(`/api/actividad-notas?actividad_id=${act.id}`));
        const j = await r.json();
        const m = {};
        if (r.ok && j.ok && Array.isArray(j.data)) {
          for (const row of j.data) {
            m[row.estudiante_dni] = row.nota == null ? '' : (redondearNota(row.nota) ?? '');
          }
        }
        notasInicial[act.id] = m;
      }
      setNotas(notasInicial);
      setReporteCargado(true);
    } catch (e) {
      setAlumnos([]);
      setActividades([]);
      setNotas({});
      setReporteCargado(true);
      setErrorCarga(e.message || 'No se pudo cargar el reporte');
    } finally {
      setLoading(false);
    }
  };

  useResourceInvalidation(['students', 'activities', 'notes', 'school-years', 'assignments', 'courses'], async (invalidated) => {
    let updatedAssignments = asignaciones;
    if (invalidated.has('assignments') || invalidated.has('courses')) {
      updatedAssignments = await cargarBase();
      if (!updatedAssignments) return;
    }
    if (invalidated.has('school-years')) await cargarNotaMinima();
    if (['students', 'activities', 'notes', 'school-years', 'assignments', 'courses']
      .some((resource) => invalidated.has(resource))) await cargarDatos(updatedAssignments);
  });

  const query = normalizarTexto(busqueda);
  const alumnosVisibles = alumnos.filter((alumno) => (
    !query || normalizarTexto(`${alumno.dni} ${alumno.apellidos} ${alumno.nombres}`).includes(query)
  ));
  const asignacionesCurso = asignaciones[cursoId] || [];
  const gradoSeleccionado = asignacionesCurso.find((item) => Number(item.grado_id) === Number(gradoId));
  const seccionSeleccionada = asignacionesCurso.find((item) => Number(item.seccion_id) === Number(seccionId));
  const perteneceAlAlumno = (activity, alumno) => (
    Number(activity.reporteGradoId) === Number(alumno.grado_id)
    && (activity.reporteSeccionId == null || Number(activity.reporteSeccionId) === Number(alumno.seccion_id))
  );
  const actividadesDeBimestre = (bimestre, alumno) => actividades
    .filter((activity) => (
      activity.tipo === 'bimestre'
      && Number(activity.bimestre) === bimestre
      && perteneceAlAlumno(activity, alumno)
    ))
    .map((activity) => Number(activity.id));
  const actividadesAnuales = (alumno) => actividades
    .filter((activity) => activity.tipo === 'anual' && perteneceAlAlumno(activity, alumno))
    .map((activity) => Number(activity.id));
  const filasReporte = alumnosVisibles.map((alumno) => {
    const bimestres = [1, 2, 3, 4].map((bimestre) => (
      promedioDeActividades(actividadesDeBimestre(bimestre, alumno), alumno.dni, notas)
    ));
    const promedioFinal = promedioDeActividades(actividadesAnuales(alumno), alumno.dni, notas);
    const grado = formatearGrado(alumno.grado || gradoSeleccionado?.grado);
    const seccion = String(alumno.seccion || seccionSeleccionada?.seccion || '').trim();
    const estado = promedioFinal == null
      ? 'Pendiente'
      : promedioFinal >= (notaMinimaAprobatoria ?? NOTA_MINIMA_APROBATORIA)
        ? 'Aprobado'
        : 'Desaprobado';
    return {
      dni: alumno.dni,
      nombreCompleto: formatearNombreCompleto(`${alumno.apellidos || ''} ${alumno.nombres || ''}`),
      gradoSeccion: `${grado || '—'} / ${seccion || '—'}`,
      bimestres,
      promedioFinal,
      estado
    };
  });
  const filasConPromedio = filasReporte.filter((row) => row.promedioFinal != null);
  const promedioGeneral = filasConPromedio.length
    ? redondearNota(filasConPromedio.reduce((sum, row) => sum + row.promedioFinal, 0) / filasConPromedio.length)
    : null;
  const aprobados = filasConPromedio.filter((row) => row.estado === 'Aprobado').length;
  const desaprobados = filasConPromedio.filter((row) => row.estado === 'Desaprobado').length;
  const pendientes = filasReporte.filter((row) => row.promedioFinal == null).length;
  const porcentajeAprobados = filasConPromedio.length
    ? Math.round((aprobados / filasConPromedio.length) * 100)
    : null;
  const cabecerasReporte = [
    'DNI',
    'Apellidos y Nombres',
    'Grado / Sección',
    'B1',
    'B2',
    'B3',
    'B4',
    'Promedio Final',
    'Estado'
  ];
  const datosReportePdf = filasReporte.map((row) => [
    row.dni,
    row.nombreCompleto,
    row.gradoSeccion,
    ...row.bimestres.map((grade) => (grade == null ? '—' : grade)),
    row.promedioFinal == null ? '—' : row.promedioFinal,
    row.estado
  ]);
  const gruposReporte = Array.from(filasReporte.reduce((groups, row, index) => {
    const key = row.gradoSeccion || 'Grado/sección no especificados';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ row, values: datosReportePdf[index] });
    return groups;
  }, new Map()).entries()).map(([nombre, rows]) => ({ nombre, rows }));
  const reporteCurso = formatearCurso(cursos.find((course) => Number(course.id) === Number(cursoId))?.nombre);
  const reporteGrado = gradoSeleccionado ? formatearGrado(gradoSeleccionado.grado) : '';
  const reporteSeccion = seccionSeleccionada?.seccion || '';

  const exportPDF = async () => {
    if (filasReporte.length === 0) return;
    const title = `Reporte Consolidado por Curso - ${reporteCurso || 'Curso'}`;
    const fechaGeneracion = new Date();
    const fechaTexto = `${fechaGeneracion.toLocaleDateString('es-PE')} ${fechaGeneracion.toLocaleTimeString('es-PE')}`;
    const criterioAprobacion = `Criterio de aprobación: promedio final mínimo de ${notaMinimaAprobatoria ?? NOTA_MINIMA_APROBATORIA}/20 en escala vigesimal.`;
    const filtroGradoSeccion = `Grado: ${reporteGrado || 'Todos'}   ·   Sección: ${reporteSeccion || 'Todas'}`;
    const resumen = [
      ['Aprobados', aprobados],
      ['Desaprobados', desaprobados],
      ['Pendientes', pendientes],
      ['Promedio general', promedioGeneral == null ? '—' : `${promedioGeneral}/20`]
    ];
    try {
      const { default: jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;
      const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      const W = doc.internal.pageSize.getWidth();
      const H = doc.internal.pageSize.getHeight();

      const dibujarEncabezado = () => {
        doc.setFillColor(248, 250, 253);
        doc.rect(0, 0, W, 124, 'F');
        doc.setDrawColor(224, 231, 240);
        doc.setLineWidth(0.8);
        doc.line(40, 123, W - 40, 123);

        if (logoPdfUrl) {
          try {
            const image = doc.getImageProperties(logoPdfUrl);
            const maxSize = 58;
            const ratio = image.width / image.height;
            const imageWidth = ratio >= 1 ? maxSize : maxSize * ratio;
            const imageHeight = ratio >= 1 ? maxSize / ratio : maxSize;
            doc.addImage(
              logoPdfUrl,
              logoPdfUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG',
              40 + (maxSize - imageWidth) / 2,
              20 + (maxSize - imageHeight) / 2,
              imageWidth,
              imageHeight
            );
          } catch (error) {
            console.warn('No se pudo agregar el logo al reporte PDF.', error);
          }
        }

        doc.setTextColor(39, 55, 80);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text(nombreInstitucion || 'Institución Educativa', 112, 34, { maxWidth: W - 170 });
        doc.setFontSize(17);
        doc.text(title, 112, 59, { maxWidth: W - 155 });
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(94, 108, 128);
        doc.setFontSize(9);
        doc.text(`Año escolar: ${anioEscolar}   ·   ${filtroGradoSeccion}`, 112, 81, { maxWidth: W - 150 });
        doc.text(`Docente: ${nombreDocente}   ·   Generado: ${fechaTexto}   ·   Alumnos: ${filasReporte.length}`, 112, 99, {
          maxWidth: W - 150
        });
      };

      let cursorY = 138;
      for (const group of gruposReporte) {
        if (cursorY + 42 > H - 70) {
          doc.addPage();
          cursorY = 138;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(55, 72, 101);
        doc.text(`${group.nombre}  ·  ${group.rows.length} ${group.rows.length === 1 ? 'alumno' : 'alumnos'}`, 40, cursorY);
        autoTable(doc, {
          head: [cabecerasReporte],
          body: group.rows.map((item) => item.values),
          startY: cursorY + 8,
          styles: { fontSize: 8.5, cellPadding: 5, textColor: [71, 85, 105], lineColor: [229, 234, 241] },
          headStyles: { fillColor: [247, 248, 250], textColor: [55, 65, 81], fontStyle: 'bold' },
          columnStyles: {
            3: { halign: 'center' },
            4: { halign: 'center' },
            5: { halign: 'center' },
            6: { halign: 'center' },
            7: { halign: 'center', fontStyle: 'bold' },
            8: { halign: 'center' }
          },
          margin: { top: 138, left: 40, right: 40, bottom: 54 },
          willDrawPage: dibujarEncabezado,
          didParseCell: ({ section, column, cell }) => {
            if (section === 'head' && column.index === 7) {
              cell.styles.fillColor = [247, 248, 250];
              cell.styles.textColor = [55, 65, 81];
              cell.styles.halign = 'center';
            }
            if (section === 'body' && column.index >= 3 && column.index <= 7) {
              cell.styles.halign = 'center';
              cell.styles.fillColor = [255, 255, 255];
            }
            if (section === 'body' && column.index === 8) {
              cell.styles.halign = 'center';
              cell.styles.fontStyle = 'bold';
              cell.styles.fillColor = [255, 255, 255];
            }
          },
          didDrawCell: ({ section, column, cell }) => {
            if (section !== 'body' || column.index !== 8) return;
            const status = String(cell.raw || '');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            const badgeWidth = Math.min(cell.width - 12, doc.getTextWidth(status) + 16);
            const badgeHeight = Math.min(cell.height - 6, 15);
            const badgeX = cell.x + (cell.width - badgeWidth) / 2;
            const badgeY = cell.y + (cell.height - badgeHeight) / 2;
            const textColor = status === 'Aprobado'
              ? [40, 112, 74]
              : status === 'Desaprobado'
                ? [163, 66, 66]
                : [75, 85, 99];
            doc.setDrawColor(215, 220, 226);
            doc.setFillColor(247, 248, 250);
            doc.roundedRect(badgeX, badgeY, badgeWidth, badgeHeight, 5, 5, 'F');
            doc.setTextColor(...textColor);
            doc.text(status, cell.x + cell.width / 2, cell.y + cell.height / 2 + 2.5, { align: 'center' });
          }
        });
        cursorY = doc.lastAutoTable.finalY + 18;
      }

      if (cursorY + 118 > H - 48) {
        doc.addPage();
        dibujarEncabezado();
        cursorY = 138;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(39, 55, 80);
      doc.text('Resumen del curso', 40, cursorY + 2);
      const cardGap = 9;
      const cardY = cursorY + 12;
      const cardWidth = (W - 80 - cardGap * 3) / 4;
      resumen.forEach(([label, value], index) => {
        const x = 40 + index * (cardWidth + cardGap);
        doc.setFillColor(247, 248, 250);
        doc.setDrawColor(224, 228, 233);
        doc.roundedRect(x, cardY, cardWidth, 42, 5, 5, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(94, 108, 128);
        doc.text(String(label), x + 10, cardY + 15);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(55, 65, 81);
        doc.text(String(value), x + 10, cardY + 33);
      });
      const signatureY = cardY + 78;
      const signatureWidth = 210;
      const signatureX = W - 40 - signatureWidth;
      doc.setDrawColor(111, 126, 148);
      doc.setLineWidth(0.7);
      doc.line(signatureX, signatureY, signatureX + signatureWidth, signatureY);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(55, 72, 101);
      doc.text(nombreDocente, signatureX + signatureWidth / 2, signatureY + 14, { align: 'center', maxWidth: signatureWidth });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(115, 126, 143);
      doc.text('Firma del docente', signatureX + signatureWidth / 2, signatureY + 27, { align: 'center' });

      const pageCount = doc.internal.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        doc.setPage(page);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(115, 126, 143);
        doc.text(criterioAprobacion, 40, H - 32, { maxWidth: W - 80 });
        doc.text('Sistema de Boletas de Notas · Reporte institucional', 40, H - 17);
        doc.text(`Página ${page} de ${pageCount}`, W - 40, H - 17, { align: 'right' });
      }

      const fname = `reporte_consolidado_${reporteCurso || 'curso'}${reporteGrado ? `_${reporteGrado}` : ''}${reporteSeccion ? `_${reporteSeccion}` : ''}.pdf`;
      doc.save(fname);
    } catch (e) {
      console.error('No se pudo generar el PDF; se abrirá la vista de impresión.', e);
      const style = `
        @page{size:A4 landscape;margin:15mm 14mm 20mm;}
        *{box-sizing:border-box;}
        body{margin:0;padding:0 0 16mm;color:#334155;font:10px/1.45 Arial,sans-serif;}
        .report-header{display:flex;align-items:center;gap:16px;padding:0 0 12px;border-bottom:1px solid #dfe6ef;margin-bottom:16px;}
        .report-logo{width:54px;height:54px;object-fit:contain;flex:0 0 54px;}
        .report-brand{min-width:0;}
        .report-institution{margin:0 0 4px;color:#273750;font-size:12px;font-weight:700;}
        .report-title{margin:0 0 7px;color:#1e2d45;font-size:20px;line-height:1.2;}
        .report-meta{display:flex;flex-wrap:wrap;gap:6px 18px;color:#64748b;font-size:9px;}
        .report-group{margin:15px 0 0;break-inside:avoid;}
        .report-group h2{margin:0 0 5px;color:#374865;font-size:11px;}
        table{width:100%;border-collapse:collapse;table-layout:fixed;}
        th,td{border:1px solid #dfe6ef;padding:6px 7px;font-size:9px;text-align:left;overflow-wrap:anywhere;}
        thead{display:table-header-group;}
        thead th{color:#374151;background:#f7f8fa;font-weight:700;}
        td.numeric,th.numeric{text-align:center;}
        td.grade-approved,td.final-grade-approved{color:#28704a;background:#fff;font-weight:600;}
        td.grade-failed,td.final-grade-failed{color:#a34242;background:#fff;font-weight:600;}
        td.grade-empty{color:#667085;background:#fff;}
        .status-badge{display:inline-block;min-width:72px;padding:3px 8px;border:1px solid #d7dce2;border-radius:999px;text-align:center;font-weight:600;background:#f7f8fa;color:#4b5563;}
        .status-approved{background:#f5f8f6;color:#28704a;}
        .status-failed{background:#faf6f6;color:#a34242;}
        .status-pending{background:#f7f8fa;color:#4b5563;}
        .criteria{margin:12px 0 0;color:#64748b;font-size:9px;}
        .report-summary{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin:18px 0 12px;break-inside:avoid;}
        .summary-card{padding:9px 11px;border:1px solid #e0e4e9;border-radius:6px;background:#f7f8fa;color:#344054;}
        .summary-card strong{display:block;margin-top:3px;font-size:14px;}
        .summary-approved,.summary-failed,.summary-pending,.summary-average{color:#344054;background:#f7f8fa;}
        .signature{width:210px;margin:45px 0 0 auto;text-align:center;break-inside:avoid;}
        .signature-line{padding-top:6px;border-top:1px solid #718096;}
        .report-footer{position:fixed;right:0;bottom:-13mm;left:0;display:flex;justify-content:space-between;border-top:1px solid #e8edf3;padding-top:5px;color:#94a3b8;font-size:8px;}
        @media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact;}tr{break-inside:avoid;}.report-header{break-after:avoid;}thead{display:table-header-group;}}
      `;
      const gruposHtml = gruposReporte.map((group) => {
        const rowsHtml = group.rows.map(({ row, values }) => `<tr>${values.map((value, index) => {
          const classes = [];
          if (index >= 3 && index <= 7) classes.push('numeric');
          if (index >= 3 && index <= 7) {
            if (typeof value !== 'number') {
              classes.push('grade-empty');
            } else {
              classes.push(value < NOTA_MINIMA_APROBATORIA
                ? (index === 7 ? 'final-grade-failed' : 'grade-failed')
                : (index === 7 ? 'final-grade-approved' : 'grade-approved'));
            }
          }
          let content = escaparHtml(value);
          if (index === 8) {
            const statusClass = row.estado === 'Aprobado'
              ? 'status-approved'
              : row.estado === 'Desaprobado'
                ? 'status-failed'
                : 'status-pending';
            content = `<span class="status-badge ${statusClass}">${content}</span>`;
          }
          return `<td class="${classes.join(' ')}">${content}</td>`;
        }).join('')}</tr>`).join('');
        return `<section class="report-group"><h2>${escaparHtml(group.nombre)}</h2><table><thead><tr>${cabecerasReporte.map((column, index) => {
          const classes = [];
          if (index >= 3 && index <= 7) classes.push('numeric');
          if (index === 7) classes.push('final-grade');
          return `<th class="${classes.join(' ')}">${escaparHtml(column)}</th>`;
        }).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></section>`;
      }).join('');
      const logoHtml = logoUrl
        ? `<img class="report-logo" src="${escaparHtml(logoUrl)}" alt="">`
        : '';
      const summaryHtml = resumen.map(([label, value], index) => {
        const className = ['summary-approved', 'summary-failed', 'summary-pending', 'summary-average'][index];
        return `<div class="summary-card ${className}">${escaparHtml(label)}<strong>${escaparHtml(value)}</strong></div>`;
      }).join('');
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escaparHtml(title)}</title><style>${style}</style></head><body>
        <header class="report-header">${logoHtml}<div class="report-brand">
          <p class="report-institution">${escaparHtml(nombreInstitucion || 'Institución Educativa')}</p>
          <h1 class="report-title">${escaparHtml(title)}</h1>
          <div class="report-meta"><span>Año escolar: ${escaparHtml(anioEscolar)}</span><span>${escaparHtml(filtroGradoSeccion)}</span><span>Docente: ${escaparHtml(nombreDocente)}</span><span>Generado: ${escaparHtml(fechaTexto)}</span><span>Total alumnos: ${filasReporte.length}</span></div>
        </div></header>
        ${gruposHtml}
        <section class="report-summary"><h2 style="grid-column:1/-1;margin:0">Resumen del curso</h2>${summaryHtml}</section>
        <div class="signature"><div class="signature-line"><strong>${escaparHtml(nombreDocente)}</strong><br>Firma del docente</div></div>
        <p class="criteria">${escaparHtml(criterioAprobacion)}</p>
        <footer class="report-footer"><span>Sistema de Boletas de Notas · Reporte institucional</span><span>${escaparHtml(fechaTexto)}</span></footer>
        </body></html>`;
      const w = window.open('', '_blank');
      if (!w) return;
      w.document.open();
      w.document.write(html);
      w.document.close();
      try { w.focus(); w.print(); } catch (_) {}
    }
  };

  const gradosDisponibles = cursoId
    ? Array.from(new Set(asignacionesCurso.map((assignment) => assignment.grado_id).filter(Boolean)))
    : [];
  const seccionesDisponibles = cursoId
    ? Array.from(new Set(asignacionesCurso
      .filter((assignment) => !gradoId || Number(assignment.grado_id) === Number(gradoId))
      .map((assignment) => assignment.seccion_id)
      .filter(Boolean)))
    : [];

  const limpiarReporte = () => {
    setAlumnos([]);
    setActividades([]);
    setNotas({});
    setBusqueda('');
    setReporteCargado(false);
    setErrorCarga('');
  };

  return (
    <section className="reportes-page">
      <header className="reportes-heading">
        <h1>Reportes</h1>
        <p>Consulta el rendimiento de tus alumnos por curso, grado y sección.</p>
      </header>

      <section className="reportes-filter-card" aria-label="Filtros y exportación">
        <div className="reportes-filter-grid">
          <div className="reportes-filter-field">
            <label htmlFor="report-course">Curso</label>
            <select
              id="report-course"
              value={cursoId || ''}
              onChange={(event) => {
                const nextCourse = Number(event.target.value) || 0;
                setCursoId(nextCourse);
                setGradoId(0);
                setSeccionId(0);
                limpiarReporte();
              }}
            >
              <option value="">Selecciona curso</option>
              {cursos.map((course) => (
                <option key={course.id} value={course.id}>{formatearCurso(course.nombre)}</option>
              ))}
            </select>
          </div>
          <div className="reportes-filter-field">
            <label htmlFor="report-grade">Grado</label>
            <select
              id="report-grade"
              value={gradoId || ''}
              onChange={(event) => {
                setGradoId(Number(event.target.value) || 0);
                setSeccionId(0);
                limpiarReporte();
              }}
              disabled={!cursoId}
            >
              <option value="">Todos</option>
              {gradosDisponibles.map((id) => {
                const name = asignacionesCurso.find((assignment) => Number(assignment.grado_id) === Number(id))?.grado || id;
                return <option key={id} value={id}>{formatearGrado(name)}</option>;
              })}
            </select>
          </div>
          <div className="reportes-filter-field">
            <label htmlFor="report-section">Sección</label>
            <select
              id="report-section"
              value={seccionId || ''}
              onChange={(event) => {
                setSeccionId(Number(event.target.value) || 0);
                limpiarReporte();
              }}
              disabled={!cursoId}
            >
              <option value="">Todas</option>
              {seccionesDisponibles.map((id) => {
                const name = asignacionesCurso.find((assignment) => Number(assignment.seccion_id) === Number(id))?.seccion || id;
                return <option key={id} value={id}>{name}</option>;
              })}
            </select>
          </div>
          <div className="reportes-filter-field reportes-search-field">
            <label htmlFor="report-search">Buscar alumno</label>
            <input
              id="report-search"
              type="search"
              value={busqueda}
              onChange={(event) => setBusqueda(event.target.value)}
              placeholder="Buscar alumno (DNI o nombre)"
              disabled={!reporteCargado}
            />
          </div>
        </div>

        <div className="reportes-filter-actions">
          <button
            type="button"
            className="reportes-button reportes-button-primary"
            onClick={() => runOperation('Cargando reporte…', cargarDatos)}
            disabled={!cursoId || loading}
          >
            <Filter size={16} aria-hidden="true" />
            <span>{loading ? 'Cargando...' : 'Filtrar / Cargar'}</span>
          </button>
          <div className="reportes-export-actions">
            <button
              type="button"
              className="reportes-button reportes-button-outline"
              onClick={() => runOperation('Generando reporte PDF…', exportPDF)}
              disabled={filasReporte.length === 0 || loading}
            >
              <span>Generar PDF</span>
              <Download size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section className="reportes-summary" aria-label="Resumen del reporte">
        <article className="reportes-summary-card">
          <span className="reportes-summary-icon reportes-summary-icon-blue"><UsersRound size={18} aria-hidden="true" /></span>
          <div>
            <span className="reportes-summary-label">Total de alumnos</span>
            <strong>{filasReporte.length}</strong>
            <small>Según los filtros aplicados</small>
          </div>
        </article>
        <article className="reportes-summary-card">
          <span className="reportes-summary-icon reportes-summary-icon-violet"><TrendingUp size={18} aria-hidden="true" /></span>
          <div>
            <span className="reportes-summary-label">Promedio general</span>
            <strong>{promedioGeneral == null ? '—' : promedioGeneral}</strong>
            <small>Promedios finales registrados</small>
          </div>
        </article>
        <article className="reportes-summary-card">
          <span className="reportes-summary-icon reportes-summary-icon-green"><CircleCheck size={18} aria-hidden="true" /></span>
          <div>
            <span className="reportes-summary-label">Porcentaje de aprobados</span>
            <strong>{porcentajeAprobados == null ? '—' : `${porcentajeAprobados}%`}</strong>
            <small>
              {notaMinimaAprobatoria == null
                ? 'Sin nota mínima disponible'
                : `Nota mínima: ${notaMinimaAprobatoria}`}
            </small>
          </div>
        </article>
      </section>

      {errorCarga && <p className="reportes-error" role="alert">{errorCarga}</p>}

      <section className="reportes-table-card" aria-label="Reporte de calificaciones">
        <div className="reportes-table-heading">
          <div>
            <h2>Rendimiento académico</h2>
            <p>Calificaciones por bimestre y promedio final.</p>
          </div>
          {reporteCargado && (
            <span className="reportes-row-count">{filasReporte.length} {filasReporte.length === 1 ? 'alumno' : 'alumnos'}</span>
          )}
        </div>
        <div className="reportes-table-scroll">
          <table className="reportes-table">
            <thead>
              <tr>
                <th className="report-sticky report-sticky-dni" rowSpan={2} scope="col">DNI</th>
                <th className="report-sticky report-sticky-name" rowSpan={2} scope="col">Apellidos y Nombres</th>
                <th className="report-sticky report-sticky-grade" rowSpan={2} scope="col">Grado / Sección</th>
                <th className="report-bimesters-heading" colSpan={4} scope="colgroup">Bimestres (B1 - B4)</th>
                <th rowSpan={2} scope="col">Promedio Final</th>
                <th rowSpan={2} scope="col">Estado</th>
              </tr>
              <tr>
                <th scope="col">B1</th>
                <th scope="col">B2</th>
                <th scope="col">B3</th>
                <th scope="col">B4</th>
              </tr>
            </thead>
            <tbody>
              {filasReporte.map((row) => (
                <tr key={row.dni}>
                  <td className="report-sticky report-sticky-dni">{row.dni}</td>
                  <td className="report-sticky report-sticky-name">{row.nombreCompleto}</td>
                  <td className="report-sticky report-sticky-grade">{row.gradoSeccion}</td>
                  {row.bimestres.map((grade, index) => (
                    <td
                      key={`${row.dni}-b${index + 1}`}
                      className={grade == null
                        ? 'report-grade-empty'
                        : grade >= NOTA_MINIMA_APROBATORIA
                          ? 'report-grade-approved'
                          : 'report-grade-failed'}
                    >
                      {grade == null ? '—' : grade}
                    </td>
                  ))}
                  <td className={`report-final-grade ${row.promedioFinal == null
                    ? 'report-grade-empty'
                    : row.promedioFinal >= NOTA_MINIMA_APROBATORIA
                      ? 'report-grade-approved'
                      : 'report-grade-failed'}`}
                  >
                    {row.promedioFinal == null ? '—' : row.promedioFinal}
                  </td>
                  <td>
                    <span className={`report-status report-status-${normalizarTexto(row.estado).replace(/\s+/g, '-')}`}>
                      {row.estado}
                    </span>
                  </td>
                </tr>
              ))}
              {filasReporte.length === 0 && (
                <tr>
                  <td colSpan={9} className="reportes-empty-cell">
                    {loading
                      ? 'Cargando reporte...'
                      : errorCarga
                        ? 'No se pudo mostrar el reporte.'
                        : !reporteCargado
                          ? 'Selecciona un curso y elige «Filtrar / Cargar» para ver el reporte.'
                          : busqueda
                            ? 'No hay alumnos que coincidan con la búsqueda.'
                            : 'No se encontraron alumnos para los filtros seleccionados.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
