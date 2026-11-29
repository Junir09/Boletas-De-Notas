import React, { useEffect, useState } from 'react';
import '../assets/css/alumnos/boletines.css';
import { api } from '../api';
import logoDefault from '../assets/images/logo.png';
import { redondearNota } from '../Docente/promedios';
import { ChevronDown, Download, FileDown, Search } from 'lucide-react';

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

const obtenerPeriodoActividad = (actividad) => {
  if (actividad.tipo === 'anual') return { etiqueta: 'Promedio anual', filtro: 'anual' };
  const bimestre = Number(actividad.bimestre);
  if (bimestre >= 1 && bimestre <= 4) {
    return { etiqueta: `${['I', 'II', 'III', 'IV'][bimestre - 1]} Bimestre`, filtro: String(bimestre) };
  }
  return { etiqueta: 'Sin periodo', filtro: 'sin-periodo' };
};

const obtenerNumeroGrado = (value) => {
  const grado = normalizarNombre(value);
  const match = grado.match(/\d+/);
  if (match) return Number(match[0]);
  const ordinal = Object.keys({ primero: 1, segundo: 2, tercero: 3, cuarto: 4, quinto: 5 })
    .find((nombre) => grado.startsWith(nombre));
  return ({ primero: 1, segundo: 2, tercero: 3, cuarto: 4, quinto: 5 })[ordinal] || 0;
};

export default function Boletines({ alumno, cursos, cursoSel, onChangeCursoSel }) {
  const [actividades, setActividades] = useState([]);
  const [notas, setNotas] = useState({});
  const [loading, setLoading] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');
  const [boletaStatus, setBoletaStatus] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtroPeriodo, setFiltroPeriodo] = useState('todos');

  const notaALetra = (notaNum) => {
    if (notaNum == null || isNaN(notaNum)) return '-';
    const n = Math.round(Number(notaNum));
    if (n === 20) return 'S+';
    if (n === 19) return 'S';
    if (n === 18) return 'A+';
    if (n === 17) return 'A';
    if (n === 16) return 'B+';
    if (n === 15) return 'B';
    if (n === 14) return 'C+';
    if (n === 13) return 'C';
    if (n === 12) return 'D';
    if (n === 11) return 'F';
    return '-F';
  };

  const descargarPDFFormal = async ({ titulo, intro, aniosPorGrado, filas, estadosFinales, nombreArchivo }) => {
    const config = JSON.parse(localStorage.getItem('config') || '{}');
    const nombreInstitucion = String(config.institutionName || 'Institución Educativa');
    const codigoModular = String(config.modularCode || 'No configurado');
    const director = String(config.directorName || 'Director/a (por configurar)');
    const marcaTiempo = Date.now().toString(36).toUpperCase();
    const codigoReporte = `INF-${marcaTiempo}`;
    const serie = `SER-${marcaTiempo}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const fechaEmision = new Date();
    const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
    const QRCode = (await import('qrcode')).default;
    const [qrReporte, qrSerie] = await Promise.all([
      QRCode.toDataURL(`REPORTE:${codigoReporte}`, { errorCorrectionLevel: 'M', margin: 0, width: 96 }),
      QRCode.toDataURL(`SERIE:${serie}`, { errorCorrectionLevel: 'M', margin: 0, width: 96 })
    ]);
    const { default: jsPDF } = await import('jspdf');
    const autoTable = (await import('jspdf-autotable')).default;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const gradeColumns = [1, 2, 3, 4, 5];
    const dibujarMarcaAgua = () => {
      doc.setTextColor(229, 233, 236);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(34);
      doc.text(nombreInstitucion.toUpperCase(), W / 2, (112 + H - 115) / 2, {
        align: 'center',
        angle: -18,
        maxWidth: W - 100
      });
    };

    doc.setProperties({ title: `${titulo} - ${nombreAlumno}` });
    dibujarMarcaAgua();
    doc.setDrawColor(154, 163, 170);
    doc.setLineWidth(0.7);
    doc.rect(24, 18, W - 48, H - 30);
    if (logoUrl) {
      try {
        const format = logoUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
        doc.addImage(logoUrl, format, 36, 28, 42, 42);
      } catch (_) {}
    }
    doc.setTextColor(45, 55, 65);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(nombreInstitucion.toUpperCase(), 84, 45, { maxWidth: 150 });
    doc.setFontSize(13);
    doc.text(titulo, W / 2, 36, { align: 'center' });
    doc.setFontSize(9);
    doc.text('EDUCACIÓN BÁSICA REGULAR · NIVEL SECUNDARIA', W / 2, 51, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('REPORTE INFORMATIVO INSTITUCIONAL', W / 2, 64, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.text('CÓDIGO INTERNO', W - 156, 35, { align: 'right' });
    doc.setFontSize(9);
    doc.text(codigoReporte, W - 36, 50, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(doc.splitTextToSize(intro, W - 72), 36, 86);

    const metadataStyles = { fillColor: [241, 243, 245], fontStyle: 'bold', textColor: [44, 54, 64] };
    const courseRows = [];
    for (let offset = 0; offset < filas.length; offset += 12) {
      const batch = filas.slice(offset, offset + 12);
      batch.forEach((row, index) => {
        const cells = [];
        if (index === 0) {
          cells.push({
            content: 'CURSOS\nREGISTRADOS',
            rowSpan: batch.length,
            styles: { fillColor: [232, 236, 239], fontStyle: 'bold', textColor: [44, 54, 64], valign: 'middle', halign: 'center' }
          });
        }
        cells.push(row.nombre);
        cells.push(...gradeColumns.map((grade) => row.calificaciones[grade] || '—'));
        courseRows.push(cells);
      });
    }
    const tableBody = [
      [
        { content: 'AÑO LECTIVO', colSpan: 2, styles: metadataStyles },
        ...gradeColumns.map((grade) => String(aniosPorGrado[grade] || '—'))
      ],
      [
        { content: 'CÓDIGO MODULAR DE LA IE', colSpan: 2, styles: metadataStyles },
        { content: codigoModular, colSpan: 5, styles: { halign: 'center' } }
      ],
      ...courseRows
    ];
    if (estadosFinales) {
      tableBody.push([
        { content: 'SITUACIÓN FINAL', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [241, 243, 245] } },
        ...estadosFinales.map((status) => ({ content: status, styles: { fontStyle: 'bold', fillColor: [241, 243, 245] } }))
      ]);
    }

    autoTable(doc, {
      head: [[
        'SECCIÓN',
        'CURSO / COMPETENCIA',
        '1.°',
        '2.°',
        '3.°',
        '4.°',
        '5.°'
      ]],
      body: tableBody,
      startY: 112,
      margin: { left: 30, right: 30, top: 112, bottom: 115 },
      tableWidth: W - 60,
      theme: 'plain',
      styles: {
        font: 'helvetica',
        fontSize: 6.5,
        cellPadding: 3,
        textColor: [35, 40, 45],
        lineColor: [185, 191, 196],
        lineWidth: 0.35,
        valign: 'middle',
        halign: 'center'
      },
      headStyles: { fillColor: [222, 227, 231], textColor: [35, 40, 45], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 76, halign: 'center' },
        1: { cellWidth: W - 60 - 76 - 5 * 92, halign: 'left' },
        2: { cellWidth: 92 },
        3: { cellWidth: 92 },
        4: { cellWidth: 92 },
        5: { cellWidth: 92 },
        6: { cellWidth: 92 }
      },
      showHead: 'everyPage',
      willDrawPage: (data) => {
        if (data.pageNumber > 1) dibujarMarcaAgua();
        doc.setDrawColor(154, 163, 170);
        doc.rect(24, 18, W - 48, H - 30);
        if (data.pageNumber > 1) {
          doc.setFontSize(8);
          doc.text(`${titulo} · ${nombreAlumno}`, 32, 38);
        }
      },
      didDrawPage: () => {
        doc.setTextColor(90, 96, 101);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        doc.text('Documento informativo de la institución; no sustituye al certificado oficial emitido por MINEDU.', 30, H - 21, { maxWidth: W - 60 });
        doc.text('Para validar estos datos, solicite confirmación directamente a la institución educativa.', 30, H - 11, { maxWidth: W - 60 });
      }
    });

    doc.setPage(doc.internal.getNumberOfPages());
    doc.setFont('helvetica', 'normal');
    doc.setDrawColor(125, 132, 138);
    doc.setTextColor(95, 102, 108);
    doc.setFontSize(6.5);
    doc.text(`Fecha de emisión: ${fechaEmision.toLocaleDateString('es-PE')}`, W - 30, H - 101, { align: 'right' });
    doc.text(`Hora de emisión: ${fechaEmision.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`, W - 30, H - 90, { align: 'right' });
    doc.addImage(qrReporte, 'PNG', 32, H - 87, 36, 36);
    doc.addImage(qrSerie, 'PNG', 76, H - 87, 36, 36);
    doc.setFontSize(6);
    doc.text(`N.° ${serie}`, 32, H - 43, { maxWidth: 105 });
    const sealY = H - 56;
    doc.setFontSize(5);
    doc.circle(W - 173, sealY, 16, 'S');
    doc.text('SELLO I.E.', W - 173, sealY + 2, { align: 'center' });
    doc.line(W - 145, sealY, W - 30, sealY);
    doc.setFontSize(7);
    doc.text(director, W - 87, sealY + 12, { align: 'center', maxWidth: 110 });
    doc.text('Director/a', W - 87, sealY + 21, { align: 'center' });
    doc.save(nombreArchivo);
  };

  useEffect(() => {
    const loadLogo = async () => {
      try {
        const cfg = JSON.parse(localStorage.getItem('config') || '{}');
        if (cfg.logoDataUrl) {
          setLogoUrl(cfg.logoDataUrl);
        } else {
          // Cargar logo por defecto
          const resp = await fetch(logoDefault);
          const blob = await resp.blob();
          const reader = new FileReader();
          reader.onloadend = () => setLogoUrl(reader.result);
          reader.readAsDataURL(blob);
        }
      } catch (_) {}
    };
    loadLogo();
  }, []);

  useEffect(() => {
    if (alumno && cursoSel) cargarBoletas(cursoSel);
  }, [alumno, cursoSel]); // eslint-disable-line react-hooks/exhaustive-deps

  const cargarBoletas = async (cursoId) => {
    if (!alumno || !cursoId) return;
    setLoading(true);
    try {
      let gradoId = alumno.grado_id || 0;
      let seccionId = (alumno.seccion_id != null ? alumno.seccion_id : null);
      const norm = (s) => String(s || '').trim().toUpperCase();
      if (!gradoId) {
        try {
          const rG = await fetch(api('/api/grados'));
          const jG = await rG.json();
          const grados = (rG.ok && jG.ok && Array.isArray(jG.data)) ? jG.data : [];
          const ordinalToNum = { 'PRIMERO':1,'SEGUNDO':2,'TERCERO':3,'CUARTO':4,'QUINTO':5,'SEXTO':6 };
          const raw = norm(alumno.grado);
          const m = raw.match(/\d+/);
          const num = m ? Number(m[0]) : (ordinalToNum[raw] || 0);
          if (num) {
            const name1 = `${num}°`;
            const g1 = (grados || []).find(g => norm(g.nombre) === norm(name1));
            gradoId = g1 ? g1.id : ((grados || []).find(g => norm(g.nombre).includes(String(num)))?.id || 0);
          } else {
            gradoId = (grados || []).find(g => norm(g.nombre) === raw)?.id || 0;
          }
        } catch (_) {}
      }
      if (seccionId == null) {
        try {
          const rS = await fetch(api('/api/secciones'));
          const jS = await rS.json();
          const secciones = (rS.ok && jS.ok && Array.isArray(jS.data)) ? jS.data : [];
          const rawS = norm(alumno.seccion);
          if (rawS) {
            const s = (secciones || []).find(x => norm(x.nombre) === rawS);
            seccionId = s ? s.id : null;
          }
        } catch (_) {}
      }
      const qsActs = `?curso_id=${cursoId}&grado_id=${gradoId}` + (seccionId ? `&seccion_id=${seccionId}` : '');
      const rB = await fetch(api(`/api/curso-actividades${qsActs}`));
      const jB = await rB.json();
      const listActs = (rB.ok && jB.ok && Array.isArray(jB.data)) ? jB.data : [];
      setActividades(listActs);
      const notasInicial = {};
      const dni = String(alumno.dni);
      for (const act of listActs) {
        const r = await fetch(api(`/api/actividad-notas?actividad_id=${act.id}`));
        const j = await r.json();
        const m = {};
        if (r.ok && j.ok && Array.isArray(j.data)) {
          const row = j.data.find(row => String(row.estudiante_dni) === dni);
          if (row) m[dni] = row.nota == null ? '' : (redondearNota(row.nota) ?? '');
        }
        notasInicial[act.id] = m;
      }
      setNotas(notasInicial);
    } catch (e) {
      setActividades([]); setNotas({});
    } finally { setLoading(false); }
  };

  const exportPDFActividad = async (act) => {
    if (!alumno || !cursoSel || !act) return;
    const cursoObj = cursos.find(c => c.id === cursoSel) || {};
    const cursoNom = cursoObj.nombre || '';
    const v = (notas[act.id] && notas[act.id][alumno.dni]) !== undefined ? notas[act.id][alumno.dni] : '';
    const nota = v === '' || v == null ? null : redondearNota(v);
    const grado = obtenerNumeroGrado(alumno.grado);
    const periodo = act.tipo === 'actividad'
      ? `${act.bimestre || ''}.° bimestre · ${act.nombre}`
      : act.nombre;
    const grupo = {
      nombre: `${cursoNom}${act.competencia_nombre ? ` — ${act.competencia_nombre}` : ''} · ${periodo}`,
      calificaciones: grado ? { [grado]: nota == null ? '—' : String(nota) } : {}
    };
    const anio = act.anio || new Date().getFullYear();
    setBoletaStatus('');
    setLoading(true);
    try {
      await descargarPDFFormal({
        titulo: 'BOLETA POR ACTIVIDAD',
        intro: `Calificación de ${cursoNom} correspondiente a ${periodo}, para ${alumno.apellidos} ${alumno.nombres}, DNI N.° ${alumno.dni}.`,
        aniosPorGrado: grado ? { [grado]: String(anio) } : {},
        filas: [grupo],
        nombreArchivo: `boleta_actividad_${alumno.dni}_${act.id}.pdf`
      });
    } catch (error) {
      setBoletaStatus(error.message || 'No se pudo generar la boleta de actividad.');
    } finally {
      setLoading(false);
    }
  };

  const exportPDFCurso = async () => {
    if (!alumno || !cursoSel || actividades.length === 0) return;
    const cursoObj = cursos.find(c => c.id === cursoSel) || {};
    const cursoNom = cursoObj.nombre || '';
    const grade = obtenerNumeroGrado(alumno.grado);
    const anioReporte = actividades
      .map((activity) => Number(activity.anio))
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
      .pop() || new Date().getFullYear();
    const grupos = actividades.map((activity) => {
      const raw = notas[activity.id] && notas[activity.id][alumno.dni];
      const nota = raw === '' || raw == null ? null : redondearNota(raw);
      const detalle = activity.tipo === 'anual'
        ? 'Promedio anual'
        : activity.tipo === 'bimestre'
          ? `Promedio del bimestre ${activity.bimestre}`
          : `Actividad: ${activity.nombre} · Bimestre ${activity.bimestre || '—'}`;
      const nombre = `${cursoNom}${activity.competencia_nombre ? ` — ${activity.competencia_nombre}` : ''} · ${detalle}`;
      return {
        nombre,
        calificaciones: grade
          ? { [grade]: nota == null ? '—' : String(nota) }
          : {}
      };
    });
    try {
      await descargarPDFFormal({
        titulo: 'BOLETA POR CURSO',
        intro: `Registro de actividades y promedios de ${cursoNom} para ${alumno.apellidos} ${alumno.nombres}, DNI N.° ${alumno.dni}.`,
        aniosPorGrado: grade ? { [grade]: String(anioReporte) } : {},
        filas: grupos,
        nombreArchivo: `boleta_curso_${alumno.dni}_${cursoSel}.pdf`
      });
    } catch (error) {
      setBoletaStatus(error.message || 'No se pudo generar la boleta del curso.');
    } finally {
      setLoading(false);
    }
  };

  const exportPDFAnual = async () => {
    if (!alumno) return;
    setLoading(true);
    setBoletaStatus('');
    try {
      const response = await fetch(api('/api/boleta-anual'));
      const result = await response.json();
      if (!response.ok || !result.ok || !Array.isArray(result.data)) {
        throw new Error(result.error || 'No se pudo cargar el historial anual del estudiante.');
      }

      const registros = result.data.map((record) => {
        const grado = obtenerNumeroGrado(record.grado);
        const nota = record.nota == null ? null : Number(record.nota);
        return {
          ...record,
          grado,
          anio: Number(record.anio),
          nota: Number.isFinite(nota) ? redondearNota(nota) : null,
          promedio_minimo: Number(record.promedio_minimo)
        };
      }).filter((record) => (
        record.grado >= 1
        && record.grado <= 5
        && Number.isFinite(record.anio)
        && String(record.curso || '').trim()
      ));

      if (!registros.length) {
        setBoletaStatus('Aún no hay promedios anuales registrados para emitir la boleta.');
        return;
      }

      const grupos = new Map();
      for (const record of registros) {
        const nombreCurso = String(record.curso).trim();
        const competencia = String(record.competencia || '').trim();
        const key = `${normalizarNombre(nombreCurso)}|${normalizarNombre(competencia)}`;
        if (!grupos.has(key)) {
          grupos.set(key, { curso: nombreCurso, competencia, calificaciones: {} });
        }
        const grupo = grupos.get(key);
        const existing = grupo.calificaciones[record.grado];
        if (!existing || record.anio >= existing.anio) {
          grupo.calificaciones[record.grado] = {
            nota: record.nota,
            anio: record.anio,
            promedio_minimo: record.promedio_minimo
          };
        }
      }

      const filas = [...grupos.values()].map((group) => ({
        nombre: group.competencia ? `${group.curso} — ${group.competencia}` : group.curso,
        calificaciones: Object.fromEntries(Object.entries(group.calificaciones).map(([grado, item]) => [
          grado,
          item.nota != null ? String(item.nota) : '—'
        ]))
      }));

      const estadosFinales = [1, 2, 3, 4, 5].map((grado) => {
        const notasGrado = [...grupos.values()]
          .map((group) => group.calificaciones[grado])
          .filter(Boolean);
        if (!notasGrado.length) return '—';
        if (notasGrado.some((item) => item.nota == null || !Number.isFinite(item.promedio_minimo))) {
          return 'PENDIENTE';
        }
        return notasGrado.every((item) => item.nota >= item.promedio_minimo)
          ? 'APROBADO'
          : 'DESAPROBADO';
      });
      const aniosPorGrado = {};
      registros.forEach((record) => {
        if (!aniosPorGrado[record.grado] || record.anio > Number(aniosPorGrado[record.grado])) {
          aniosPorGrado[record.grado] = String(record.anio);
        }
      });
      const gradosRegistrados = [...new Set(registros.map((record) => record.grado))]
        .sort((a, b) => a - b)
        .map((grado) => `${grado}.°`)
        .join(', ');
      const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
      const intro = `Se emite el presente reporte informativo de ${nombreAlumno}, DNI N.° ${alumno.dni || '—'}, con calificaciones anuales registradas en los grados ${gradosRegistrados}.`;
      await descargarPDFFormal({
        titulo: 'BOLETA ANUAL DE CALIFICACIONES',
        intro,
        aniosPorGrado,
        filas,
        estadosFinales,
        nombreArchivo: `boleta_anual_informativa_${alumno.dni || 'estudiante'}.pdf`
      });
    } catch (error) {
      setBoletaStatus(error.message || 'No se pudo generar la boleta anual.');
    } finally {
      setLoading(false);
    }
  };

  const exportPDFTodosCursos = async () => {
    if (!alumno || !Array.isArray(cursos) || cursos.length === 0) return;
    setBoletaStatus('');
    setLoading(true);
    try {
      const anio = String(new Date().getFullYear());

      const summaryRows = [];
      let anioReporte = anio;

      // Iterar sobre todos los cursos para calcular promedios
      for (const cursoObj of cursos) {
        // Lógica para obtener gradoId y seccionId (reutilizada)
        let gradoId = alumno.grado_id || 0;
        let seccionId = (alumno.seccion_id != null ? alumno.seccion_id : null);
        const norm = (s) => String(s || '').trim().toUpperCase();
        
        if (!gradoId) {
          try {
            const rG = await fetch(api('/api/grados'));
            const jG = await rG.json();
            const grados = (rG.ok && jG.ok && Array.isArray(jG.data)) ? jG.data : [];
            const ordinalToNum = { 'PRIMERO':1,'SEGUNDO':2,'TERCERO':3,'CUARTO':4,'QUINTO':5,'SEXTO':6 };
            const raw = norm(alumno.grado);
            const m = raw.match(/\d+/);
            const num = m ? Number(m[0]) : (ordinalToNum[raw] || 0);
            if (num) {
              const name1 = `${num}°`;
              const g1 = (grados || []).find(g => norm(g.nombre) === norm(name1));
              gradoId = g1 ? g1.id : ((grados || []).find(g => norm(g.nombre).includes(String(num)))?.id || 0);
            } else {
              gradoId = (grados || []).find(g => norm(g.nombre) === raw)?.id || 0;
            }
          } catch (_) {}
        }
        if (seccionId == null) {
          try {
            const rS = await fetch(api('/api/secciones'));
            const jS = await rS.json();
            const secciones = (rS.ok && jS.ok && Array.isArray(jS.data)) ? jS.data : [];
            const rawS = norm(alumno.seccion);
            if (rawS) {
              const s = (secciones || []).find(x => norm(x.nombre) === rawS);
              seccionId = s ? s.id : null;
            }
          } catch (_) {}
        }

        const qsActs = `?curso_id=${cursoObj.id}&grado_id=${gradoId}` + (seccionId ? `&seccion_id=${seccionId}` : '');
        try {
          const rB = await fetch(api(`/api/curso-actividades${qsActs}`));
          const jB = await rB.json();
          const listActs = (rB.ok && jB.ok && Array.isArray(jB.data)) ? jB.data : [];
          const aniosCurso = listActs.map((activity) => Number(activity.anio)).filter(Number.isFinite);
          if (aniosCurso.length) anioReporte = String(Math.max(...aniosCurso));
          
          const annualActivities = listActs.filter((activity) => activity.tipo === 'anual');
          const bimestreActivities = listActs.filter((activity) => activity.tipo === 'bimestre');
          const summaryGroups = annualActivities.length
            ? annualActivities.map((activity) => ({ competencia: activity.competencia_nombre, annual: activity, periods: [activity] }))
            : Array.from(bimestreActivities.reduce((groups, activity) => {
              const key = String(activity.competencia_id || 'sin-competencia');
              if (!groups.has(key)) groups.set(key, { competencia: activity.competencia_nombre, periods: [] });
              groups.get(key).periods.push(activity);
              return groups;
            }, new Map()).values());

          if (!summaryGroups.length) {
            const rCompetencias = await fetch(api(`/api/cursos/${cursoObj.id}/competencias`));
            const jCompetencias = await rCompetencias.json();
            if (rCompetencias.ok && jCompetencias.ok && Array.isArray(jCompetencias.data)) {
              summaryGroups.push(...jCompetencias.data.map((competency) => ({ competencia: competency.nombre, periods: [] })));
            }
          }
          if (!summaryGroups.length) summaryGroups.push({ competencia: '-', periods: [] });

          for (const group of summaryGroups) {
            const periodValues = [];
            for (const activity of group.periods) {
              try {
                const response = await fetch(api(`/api/actividad-notas?actividad_id=${activity.id}`));
                const result = await response.json();
                const raw = (response.ok && result.ok && Array.isArray(result.data))
                  ? (result.data.find((row) => String(row.estudiante_dni) === String(alumno.dni))?.nota ?? null)
                  : null;
                const grade = raw != null ? Number(raw) : null;
                periodValues.push(Number.isFinite(grade) ? redondearNota(grade) : null);
              } catch (_) {}
            }
            const average = group.annual && periodValues.length === 1
              ? periodValues[0]
              : group.periods.length === 4 && periodValues.length === 4
                ? redondearNota(periodValues.reduce((total, value) => total + (value || 0), 0) / 4)
                : null;
            summaryRows.push([
              cursoObj.nombre,
              group.competencia || '-',
              average != null ? String(redondearNota(average)) : '-',
              average != null ? notaALetra(average) : '-',
              group.annual?.anio || group.periods[0]?.anio || anioReporte
            ]);
          }
        } catch (_) {
          summaryRows.push([cursoObj.nombre, '-', '-', '-', anioReporte]);
        }
      }

      const grado = obtenerNumeroGrado(alumno.grado);
      const filas = summaryRows.map(([curso, competencia, promedio, letra]) => ({
        nombre: `${curso} — ${competencia}`,
        calificaciones: grado ? {
          [grado]: promedio !== '-' ? `${promedio} (${letra})` : '—'
        } : {}
      }));
      const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
      await descargarPDFFormal({
        titulo: 'RESUMEN ANUAL DE CURSOS',
        intro: `Resumen anual de calificaciones de ${nombreAlumno}, DNI N.° ${alumno.dni || '—'}, correspondiente al grado ${alumno.grado || '—'}${alumno.seccion ? `, sección ${alumno.seccion}` : ''}.`,
        aniosPorGrado: grado ? { [grado]: anioReporte } : {},
        filas,
        nombreArchivo: `boletin_${alumno.dni || 'alumno'}_resumen_cursos.pdf`
      });
    } catch (error) {
      setBoletaStatus(error.message || 'No se pudo generar el resumen de cursos.');
    } finally {
      setLoading(false);
    }
  };

  const busquedaNormalizada = normalizarNombre(busqueda);
  const actividadesFiltradas = actividades.filter((actividad) => {
    const periodo = obtenerPeriodoActividad(actividad);
    const coincideTexto = !busquedaNormalizada
      || normalizarNombre(`${actividad.nombre} ${periodo.etiqueta}`).includes(busquedaNormalizada);
    const coincidePeriodo = filtroPeriodo === 'todos'
      || (filtroPeriodo === 'anual' && actividad.tipo === 'anual')
      || (filtroPeriodo === 'sin-periodo' && periodo.filtro === 'sin-periodo')
      || periodo.filtro === filtroPeriodo;
    return coincideTexto && coincidePeriodo;
  });

  return (
    <div className="boletas-view">
      <header className="boletas-heading">
        <div>
          <h1>Boletas</h1>
          <p>Consulta y descarga tus evaluaciones y boletas.</p>
        </div>
      </header>

      <section className="boletas-toolbar" aria-label="Curso y descargas">
        <div className="boletas-course-filter">
          <label htmlFor="boletas-course-select">Curso</label>
          <div className="boletas-select-wrap">
            <select
              id="boletas-course-select"
              value={cursoSel || ''}
              onChange={(event) => onChangeCursoSel && onChangeCursoSel(Number(event.target.value) || 0)}
            >
              {cursos.map((curso) => (
                <option key={curso.id} value={curso.id}>{mostrarNombreCurso(curso.nombre)}</option>
              ))}
            </select>
            <ChevronDown size={17} aria-hidden="true" />
          </div>
        </div>
        <div className="boletas-export-actions">
          <button className="boletas-button boletas-button-primary" onClick={exportPDFAnual} disabled={!alumno || loading}>
            <Download size={16} aria-hidden="true" />
            <span>Boleta anual (PDF)</span>
          </button>
          <button className="boletas-button boletas-button-outline" onClick={exportPDFCurso} disabled={actividades.length === 0 || loading}>
            <Download size={16} aria-hidden="true" />
            <span>PDF del curso</span>
          </button>
          <button className="boletas-button boletas-button-outline" onClick={exportPDFTodosCursos} disabled={!cursos || cursos.length === 0 || loading}>
            <Download size={16} aria-hidden="true" />
            <span>Resumen de cursos</span>
          </button>
        </div>
      </section>

      {boletaStatus && <p className="boletas-status" role="status">{boletaStatus}</p>}

      <section className="boletas-card" aria-labelledby="boletas-table-title">
        <div className="boletas-card-header">
          <div>
            <h2 id="boletas-table-title">Actividades y evaluaciones</h2>
            <p>{actividadesFiltradas.length} {actividadesFiltradas.length === 1 ? 'registro' : 'registros'}</p>
          </div>
          <div className="boletas-table-filters">
            <label className="boletas-search">
              <Search size={17} aria-hidden="true" />
              <span className="visually-hidden">Buscar actividad o evaluación</span>
              <input
                type="search"
                placeholder="Buscar actividad..."
                value={busqueda}
                onChange={(event) => setBusqueda(event.target.value)}
              />
            </label>
            <label className="boletas-period-filter">
              <span className="visually-hidden">Filtrar por período</span>
              <select value={filtroPeriodo} onChange={(event) => setFiltroPeriodo(event.target.value)}>
                <option value="todos">Todos los períodos</option>
                <option value="1">I Bimestre</option>
                <option value="2">II Bimestre</option>
                <option value="3">III Bimestre</option>
                <option value="4">IV Bimestre</option>
                <option value="anual">Promedio anual</option>
                <option value="sin-periodo">Sin periodo</option>
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </label>
          </div>
        </div>
        <div className="boletas-table-scroll">
          <table className="boletas-table">
              <thead>
                <tr>
                  <th>Actividad / Evaluación</th>
                  <th>Período</th>
                  <th>Nota / Estado</th>
                  <th className="boletas-action-heading">Acción</th>
                </tr>
              </thead>
              <tbody>
                {actividadesFiltradas.map((actividad) => {
                  const rawNota = notas[actividad.id]?.[String(alumno?.dni)];
                  const nota = rawNota === '' || rawNota == null ? null : Number(rawNota);
                  const tieneNota = Number.isFinite(nota);
                  const promedioMinimo = actividad.promedio_minimo == null || actividad.promedio_minimo === ''
                    ? NaN
                    : Number(actividad.promedio_minimo);
                  const tieneMinimo = Number.isFinite(promedioMinimo);
                  const periodo = obtenerPeriodoActividad(actividad);
                  const claseNota = !tieneNota
                    ? 'is-pending'
                    : !tieneMinimo
                      ? 'is-recorded'
                      : nota >= promedioMinimo
                        ? 'is-approved'
                        : 'is-below';
                  return (
                    <tr key={actividad.id}>
                      <td className="boletas-activity-name">{actividad.nombre}</td>
                      <td><span className="boletas-period-chip">{periodo.etiqueta}</span></td>
                      <td>
                        <span className={`boletas-grade-badge ${claseNota}`}>
                          {tieneNota ? redondearNota(nota) : 'Pendiente'}
                        </span>
                      </td>
                      <td className="boletas-action-cell">
                        <button
                          className="boletas-download-row"
                          onClick={() => exportPDFActividad(actividad)}
                          disabled={loading}
                          aria-label={`Descargar PDF de ${actividad.nombre}`}
                        >
                          <FileDown size={16} aria-hidden="true" />
                          <span>Descargar PDF</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {actividadesFiltradas.length === 0 && (
                  <tr>
                    <td className="boletas-empty-state" colSpan={4}>
                      {loading && actividades.length === 0
                        ? 'Cargando evaluaciones...'
                        : actividades.length === 0
                          ? 'Todavía no hay evaluaciones para este curso.'
                          : 'No hay actividades que coincidan con los filtros.'}
                    </td>
                  </tr>
                )}
              </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
