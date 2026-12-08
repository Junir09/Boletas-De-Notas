import React, { useCallback, useEffect, useState } from 'react';
import '../assets/css/alumnos/boletines.css';
import { api } from '../api';
import logoDefault from '../assets/images/logo.png';
import { redondearNota } from '../Docente/promedios';
import { ChevronDown, Download, FileDown, Search } from 'lucide-react';
import { useOperation } from '../OperationContext';
import { useResourceInvalidation } from '../resourceInvalidation';
import { readBoletaDesign } from '../boletaDesign';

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

const obtenerSeccionCurso = (clasificacion) => (
  clasificacion === 'competencia_transversal'
    ? 'COMPETENCIAS TRANSVERSALES'
    : 'ÁREAS CURRICULARES'
);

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

const obtenerAnioEscolarActivo = async () => {
  const response = await fetch(api('/api/periodos-escolares/activo'));
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.error || 'No se pudo consultar el año escolar activo.');
  }
  return Number(result.data?.anio) || new Date().getFullYear();
};

const obtenerCursosAprobadosAnteriores = async (cursoId) => {
  const query = cursoId ? `?curso_id=${encodeURIComponent(cursoId)}` : '';
  const response = await fetch(api(`/api/boleta-anual/cursos-aprobados${query}`));
  const result = await response.json();
  if (!response.ok || !result.ok || !Array.isArray(result.data)) {
    throw new Error(result.error || 'No se pudieron cargar los cursos aprobados de años anteriores.');
  }
  return result.data;
};

const obtenerNotaDelEstudiante = async (actividadId, dni) => {
  const response = await fetch(api(`/api/actividad-notas?actividad_id=${actividadId}`));
  const result = await response.json();
  if (!response.ok || !result.ok || !Array.isArray(result.data)) {
    throw new Error(result.error || 'No se pudo cargar una calificación del curso.');
  }
  const row = result.data.find((item) => String(item.estudiante_dni) === String(dni));
  if (!row || row.nota == null) return null;
  const nota = redondearNota(Number(row.nota));
  if (!Number.isFinite(nota)) throw new Error('Una calificación del curso no tiene un valor válido.');
  return nota;
};

export default function Boletines({ alumno, cursos, cursoSel, onChangeCursoSel }) {
  const runOperation = useOperation();
  const [actividades, setActividades] = useState([]);
  const [notas, setNotas] = useState({});
  const [loading, setLoading] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');
  const [boletaStatus, setBoletaStatus] = useState('');
  const [boletasArchivadas, setBoletasArchivadas] = useState([]);
  const [archivosLoading, setArchivosLoading] = useState(false);
  const [archivosError, setArchivosError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtroPeriodo, setFiltroPeriodo] = useState('todos');

  const descargarPDFFormal = async ({
    titulo,
    intro,
    aniosPorGrado,
    filas,
    estadosFinales,
    nombreArchivo,
    gradeColumns = [1, 2, 3, 4, 5],
    columnasTabla,
    anchosColumnasTabla = [],
    alineacionesTabla = []
  }) => {
    const config = JSON.parse(localStorage.getItem('config') || '{}');
    const design = readBoletaDesign();
    const nombreInstitucion = String(config.institutionName || 'Institución Educativa');
    const codigoModular = String(config.modularCode || 'No configurado');
    const director = String(config.directorName || 'Director/a (por configurar)');
    const firmaDirector = String(config.directorSignatureDataUrl || '');
    const accentRgb = design.accentColor.match(/^#[0-9a-f]{6}$/i)
      ? design.accentColor.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16))
      : [38, 55, 70];
    const accentLightRgb = accentRgb.map((component) => Math.round(component + (255 - component) * 0.9));
    const marcaTiempo = Date.now().toString(36).toUpperCase();
    const codigoReporte = `INF-${marcaTiempo}`;
    const serie = `SER-${marcaTiempo}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const fechaEmision = new Date();
    const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
    const QRCode = (await import('qrcode')).default;
    const [qrReporte, qrSerie] = design.showInternalCodes
      ? await Promise.all([
        QRCode.toDataURL(`REPORTE:${codigoReporte}`, { errorCorrectionLevel: 'M', margin: 0, width: 96 }),
        QRCode.toDataURL(`SERIE:${serie}`, { errorCorrectionLevel: 'M', margin: 0, width: 96 })
      ])
      : [null, null];
    const { default: jsPDF } = await import('jspdf');
    const autoTable = (await import('jspdf-autotable')).default;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const gradeColumnsPdf = gradeColumns;
    const dibujarMarcaAgua = () => {
      if (!design.showWatermark) return;
      if (design.watermarkImageDataUrl) {
        const imageProperties = doc.getImageProperties(design.watermarkImageDataUrl);
        const maxWidth = W * 0.7;
        const maxHeight = H * 0.55;
        const scale = Math.min(maxWidth / imageProperties.width, maxHeight / imageProperties.height);
        const imageWidth = imageProperties.width * scale;
        const imageHeight = imageProperties.height * scale;
        doc.setGState(new doc.GState({ opacity: 0.07 }));
        doc.addImage(
          design.watermarkImageDataUrl,
          'PNG',
          (W - imageWidth) / 2,
          (H - imageHeight) / 2,
          imageWidth,
          imageHeight
        );
        doc.setGState(new doc.GState({ opacity: 1 }));
        return;
      }
      if (!design.showInstitutionName) return;
      doc.setTextColor(245, 247, 248);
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
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.7);
    doc.rect(24, 18, W - 48, H - 30);
    if (design.showLogo && logoUrl) {
      try {
        const format = logoUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
        doc.addImage(logoUrl, format, 36, 28, 42, 42);
      } catch (_) {}
    }
    doc.setTextColor(...accentRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    if (design.showInstitutionName) {
      doc.text(nombreInstitucion.toUpperCase(), 84, 45, { maxWidth: 150 });
    }
    doc.setFontSize(13);
    doc.text(titulo, W / 2, 36, { align: 'center' });
    if (design.showSchoolLevel && design.schoolLevelText.trim()) {
      doc.setFontSize(9);
      doc.text(design.schoolLevelText.trim().toUpperCase(), W / 2, 51, {
        align: 'center',
        maxWidth: W - 100
      });
    }
    if (design.headerLabel.trim()) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.text(design.headerLabel.trim().toUpperCase(), W / 2, 64, { align: 'center' });
    }
    if (design.showInternalCodes) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.text('CÓDIGO INTERNO', W - 156, 35, { align: 'right' });
      doc.setFontSize(9);
      doc.text(codigoReporte, W - 36, 50, { align: 'right' });
    }

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(45, 55, 65);
    doc.setFontSize(8);
    doc.text(doc.splitTextToSize(intro, W - 72), 36, 86);

    const metadataStyles = { fillColor: accentLightRgb, fontStyle: 'bold', textColor: accentRgb };
    const courseRows = [];
    const tablaPersonalizada = Array.isArray(columnasTabla) && columnasTabla.length > 0;
    if (!tablaPersonalizada) {
      const filasPorSeccion = new Map();
      filas.forEach((row) => {
        const seccion = row.seccion || 'ÁREAS CURRICULARES';
        if (!filasPorSeccion.has(seccion)) filasPorSeccion.set(seccion, []);
        filasPorSeccion.get(seccion).push(row);
      });
      filasPorSeccion.forEach((seccionRows, seccion) => {
        const cursosAgrupados = new Map();
        seccionRows.forEach((row) => {
          let curso = String(row.curso || '').trim();
          let competencia = String(row.competencia || '').trim();
          if (!curso) {
            const partes = String(row.nombre || '').split(/\s+—\s+/);
            curso = partes.length > 1 ? partes[0].trim() : 'Curso';
            competencia = partes.length > 1 ? partes.slice(1).join(' — ').trim() : String(row.nombre || '').trim();
          }
          curso = mostrarNombreCurso(curso);
          if (!cursosAgrupados.has(curso)) cursosAgrupados.set(curso, []);
          cursosAgrupados.get(curso).push({ row, competencia });
        });

        let primeraFilaSeccion = true;
        cursosAgrupados.forEach((competencias, curso) => {
          competencias.forEach(({ row, competencia }, competenciaIndex) => {
            const cells = [];
            if (primeraFilaSeccion) {
              cells.push({
                content: seccion.replace(/\s+/g, '\n'),
                rowSpan: seccionRows.length,
                styles: { fillColor: accentLightRgb, fontStyle: 'bold', textColor: accentRgb, valign: 'middle', halign: 'center' }
              });
              primeraFilaSeccion = false;
            } else {
              cells.push('');
            }
            if (competenciaIndex === 0) {
              cells.push({
                content: curso,
                rowSpan: competencias.length,
                styles: { fontStyle: 'bold', valign: 'middle', halign: 'center', fillColor: accentLightRgb }
              });
            } else {
              cells.push('');
            }
            cells.push(competencia || 'Sin competencia registrada');
            cells.push(...gradeColumnsPdf.map((grade) => row.calificaciones[grade] ?? '—'));
            courseRows.push(cells);
          });
        });
      });
    }
    const tableBody = tablaPersonalizada
      ? filas.map((row) => (
        row.groupLabel
          ? [{ content: row.groupLabel, colSpan: columnasTabla.length, styles: metadataStyles }]
          : row.cells
      ))
      : [
        [
          { content: 'AÑO LECTIVO', colSpan: 3, styles: metadataStyles },
          ...gradeColumnsPdf.map((grade) => String(aniosPorGrado[grade] || '—'))
        ],
        ...(design.showModularCode ? [[
          { content: 'CÓDIGO MODULAR DE LA IE', colSpan: 3, styles: metadataStyles },
          { content: codigoModular, colSpan: gradeColumnsPdf.length, styles: { halign: 'center' } }
        ]] : []),
        ...courseRows
      ];
    if (!tablaPersonalizada && estadosFinales) {
      tableBody.push([
        { content: 'SITUACIÓN FINAL', colSpan: 3, styles: { fontStyle: 'bold', fillColor: accentLightRgb } },
        ...estadosFinales.filter((_, index) => gradeColumnsPdf.includes(index + 1)).map((status) => ({ content: status, styles: { fontStyle: 'bold', fillColor: accentLightRgb } }))
      ]);
    }

    autoTable(doc, {
      head: [tablaPersonalizada ? columnasTabla : [
        'SECCIÓN',
        'ÁREA / CURSO',
        'COMPETENCIA',
        ...gradeColumnsPdf.map((grade) => `${grade}.°`)
      ]],
      body: tableBody,
      startY: 112,
      margin: { left: 30, right: 30, top: 112, bottom: 115 },
      tableWidth: tablaPersonalizada ? 'auto' : W - 60,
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
      headStyles: { fillColor: accentLightRgb, textColor: accentRgb, fontStyle: 'bold' },
      columnStyles: tablaPersonalizada
        ? Object.fromEntries(columnasTabla.map((_, index) => [index, {
          cellWidth: anchosColumnasTabla[index],
          halign: alineacionesTabla[index] || 'left'
        }]))
        : {
          0: { cellWidth: 76, halign: 'center' },
          1: { cellWidth: 170, halign: 'center' },
          2: { cellWidth: W - 60 - 76 - 170 - gradeColumnsPdf.length * 92, halign: 'left' },
          ...Object.fromEntries(gradeColumnsPdf.map((_, index) => [index + 3, { cellWidth: 92 }]))
        },
      showHead: 'everyPage',
      willDrawPage: (data) => {
        if (data.pageNumber > 1) dibujarMarcaAgua();
        doc.setDrawColor(...accentRgb);
        doc.rect(24, 18, W - 48, H - 30);
        if (data.pageNumber > 1) {
          doc.setFontSize(8);
          doc.setTextColor(...accentRgb);
          doc.text(`${titulo} · ${nombreAlumno}`, 32, 38);
        }
      },
      didDrawPage: () => {
        if (design.showFooter) {
          doc.setTextColor(90, 96, 101);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6);
          [design.footerNote1, design.footerNote2]
            .map((note) => note.trim())
            .filter(Boolean)
            .forEach((note, index) => {
              doc.text(note, 30, H - 26 + index * 10, { maxWidth: W - 60 });
            });
        }
      }
    });

    doc.setPage(doc.internal.getNumberOfPages());
    doc.setFont('helvetica', 'normal');
    doc.setDrawColor(...accentRgb);
    doc.setTextColor(95, 102, 108);
    doc.setFontSize(6.5);
    if (design.showIssueDate) {
      doc.text(`Fecha de emisión: ${fechaEmision.toLocaleDateString('es-PE')}`, W - 30, H - 112, { align: 'right' });
      doc.text(`Hora de emisión: ${fechaEmision.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`, W - 30, H - 101, { align: 'right' });
    }
    if (design.showInternalCodes) {
      doc.addImage(qrReporte, 'PNG', 32, H - 96, 36, 36);
      doc.addImage(qrSerie, 'PNG', 76, H - 96, 36, 36);
      doc.setFontSize(6);
      doc.text(`N.° ${serie}`, 32, H - 43, { maxWidth: 105 });
    }
    if (design.showDirectorSignature) {
      const signatureY = H - 56;
      doc.line(W - 145, signatureY, W - 30, signatureY);
      if (firmaDirector) {
        const firmaProperties = doc.getImageProperties(firmaDirector);
        const boxWidth = 110;
        const boxHeight = 24;
        const firmaRatio = firmaProperties.width / firmaProperties.height;
        let firmaWidth = boxWidth;
        let firmaHeight = boxHeight;
        if (firmaRatio > boxWidth / boxHeight) {
          firmaHeight = boxWidth / firmaRatio;
        } else {
          firmaWidth = boxHeight * firmaRatio;
        }
        doc.addImage(
          firmaDirector,
          'PNG',
          W - 87 - firmaWidth / 2,
          H - 82 + (boxHeight - firmaHeight) / 2,
          firmaWidth,
          firmaHeight
        );
      }
      doc.setFontSize(7);
      doc.text(director, W - 87, signatureY + 12, { align: 'center', maxWidth: 110 });
      doc.text('Director/a', W - 87, signatureY + 21, { align: 'center' });
    }
    doc.save(nombreArchivo);
  };

  const cargarLogo = useCallback(async () => {
    try {
      const cfg = JSON.parse(localStorage.getItem('config') || '{}');
      if (cfg.logoDataUrl) {
        setLogoUrl(cfg.logoPdfDataUrl || cfg.logoDataUrl);
        return;
      }
      const response = await fetch(logoDefault);
      const blob = await response.blob();
      const reader = new FileReader();
      reader.onloadend = () => setLogoUrl(reader.result);
      reader.readAsDataURL(blob);
    } catch (error) {
      console.error('No se pudo cargar el logo institucional de la boleta.', error);
    }
  }, []);

  useEffect(() => { cargarLogo(); }, [cargarLogo]);
  useResourceInvalidation('institution', cargarLogo);

  useEffect(() => {
    if (alumno && cursoSel) cargarBoletas(cursoSel);
  }, [alumno, cursoSel]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let active = true;
    const cargarBoletasArchivadas = async () => {
      if (!alumno?.dni) {
        setBoletasArchivadas([]);
        setArchivosError('');
        return;
      }
      setBoletasArchivadas([]);
      setArchivosLoading(true);
      setArchivosError('');
      try {
        const response = await fetch(api('/api/boleta-anual/archivos'));
        const result = await response.json();
        if (!response.ok || !result.ok || !Array.isArray(result.data)) {
          throw new Error(result.error || 'No se pudieron cargar los años archivados');
        }
        if (active) setBoletasArchivadas(result.data);
      } catch (error) {
        if (active) setArchivosError(error.message || 'No se pudieron cargar los años archivados');
      } finally {
        if (active) setArchivosLoading(false);
      }
    };
    cargarBoletasArchivadas();
    return () => { active = false; };
  }, [alumno?.dni]);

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
      if (!rB.ok || !jB.ok) {
        throw new Error(jB.error || 'No se pudieron cargar las actividades del curso');
      }
      const listActs = Array.isArray(jB.data) ? jB.data : [];
      setActividades(listActs);
      setBoletaStatus(listActs.length === 0
        ? 'Aún no hay actividades o evaluaciones registradas para este curso.'
        : '');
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
      setBoletaStatus(e.message || 'No se pudieron cargar las actividades del curso.');
    } finally { setLoading(false); }
  };

  useResourceInvalidation(['activities', 'notes', 'school-years', 'report-cards', 'graduates'], () => {
    if (cursoSel) return cargarBoletas(cursoSel);
    return undefined;
  });

  const obtenerNotaActual = async (actividadId) => {
    try {
      const response = await fetch(api(`/api/actividad-notas?actividad_id=${actividadId}`));
      const result = await response.json();
      if (!response.ok || !result.ok || !Array.isArray(result.data)) return null;
      const dniAlumno = String(alumno?.dni || '').trim();
      const fila = result.data.find((row) => String(row.estudiante_dni || '').trim() === dniAlumno);
      if (!fila || fila.nota == null) return null;
      const nota = redondearNota(fila.nota);
      return Number.isFinite(nota) ? nota : null;
    } catch (_) {
      return null;
    }
  };

  const exportPDFActividad = async (act) => {
    if (!alumno || !cursoSel || !act) return;
    const cursoObj = cursos.find(c => c.id === cursoSel) || {};
    const cursoNom = mostrarNombreCurso(cursoObj.nombre);
    const nota = await obtenerNotaActual(act.id);
    const grado = obtenerNumeroGrado(alumno.grado);
    const periodo = act.tipo === 'actividad'
      ? `${act.bimestre || ''}.° bimestre · ${act.nombre}`
      : act.nombre;
    const grupo = {
      nombre: `${act.competencia_nombre ? `${act.competencia_nombre} · ` : ''}${periodo}`,
      curso: cursoNom,
      competencia: `${act.competencia_nombre ? `${act.competencia_nombre} · ` : ''}${periodo}`,
      seccion: obtenerSeccionCurso(cursoObj.clasificacion),
      calificaciones: grado ? { [grado]: nota == null ? '—' : String(nota) } : {}
    };
    const anio = act.anio || new Date().getFullYear();
    setBoletaStatus('');
    setLoading(true);
    try {
      await descargarPDFFormal({
        titulo: 'BOLETA POR ACTIVIDAD',
        intro: `Calificación de ${cursoNom} correspondiente a ${periodo}, para ${alumno.apellidos} ${alumno.nombres}, DNI N.° ${alumno.dni}. Escala vigesimal: 0–20.`,
        aniosPorGrado: grado ? { [grado]: String(anio) } : {},
        filas: [grupo],
        nombreArchivo: `boleta_actividad_${alumno.dni}_${act.id}.pdf`,
        gradeColumns: grado ? [grado] : []
      });
    } catch (error) {
      setBoletaStatus(error.message || 'No se pudo generar la boleta de actividad.');
    } finally {
      setLoading(false);
    }
  };

  const exportPDFPromedioCurso = async () => {
    if (!alumno || !cursoSel) return;
    setBoletaStatus('');
    setLoading(true);
    try {
      const [anioActivo, historialAprobado] = await Promise.all([
        obtenerAnioEscolarActivo(),
        obtenerCursosAprobadosAnteriores()
      ]);
      const cursoObj = cursos.find(c => c.id === cursoSel) || {};
      const cursoNom = mostrarNombreCurso(cursoObj.nombre);
      const currentCompetencies = new Map();
      for (const activity of actividades) {
        if (activity.tipo !== 'bimestre' && activity.tipo !== 'anual') continue;
        const key = String(activity.competencia_id || activity.competencia_nombre || 'sin-competencia');
        if (!currentCompetencies.has(key)) {
          currentCompetencies.set(key, {
            nombre: activity.competencia_nombre || 'Promedio del área',
            anuales: [],
            bimestres: new Map()
          });
        }
        const nota = await obtenerNotaDelEstudiante(activity.id, alumno.dni);
        const competence = currentCompetencies.get(key);
        if (nota == null) continue;
        if (activity.tipo === 'anual') competence.anuales.push(nota);
        if (activity.tipo === 'bimestre' && Number(activity.bimestre) >= 1 && Number(activity.bimestre) <= 4) {
          const bimestre = Number(activity.bimestre);
          if (!competence.bimestres.has(bimestre)) competence.bimestres.set(bimestre, []);
          competence.bimestres.get(bimestre).push(nota);
        }
      }

      if (!currentCompetencies.size) {
        const response = await fetch(api(`/api/cursos/${cursoSel}/competencias`));
        const result = await response.json();
        if (!response.ok || !result.ok || !Array.isArray(result.data)) {
          throw new Error(result.error || 'No se pudieron cargar las competencias del curso.');
        }
        result.data.forEach((competence) => {
          currentCompetencies.set(String(competence.id), {
            nombre: competence.nombre || 'Promedio del área',
            anuales: [],
            bimestres: new Map()
          });
        });
      }

      const filasPorAnio = new Map();
      const agregarFilaPorAnio = (anio, cells) => {
        const key = String(anio);
        if (!filasPorAnio.has(key)) filasPorAnio.set(key, []);
        filasPorAnio.get(key).push({ cells });
      };
      const cursosHistoricos = historialAprobado
        .filter((record) => (
          Number(record.curso_id) === Number(cursoSel)
          && Number(record.anio) < anioActivo
        ))
        .sort((a, b) => Number(a.anio) - Number(b.anio));
      cursosHistoricos.forEach((record) => {
        (Array.isArray(record.competencias) ? record.competencias : []).forEach((competence) => {
          const bimestres = [1, 2, 3, 4].map((period) => {
            const note = competence.bimestres?.[period] ?? competence.bimestres?.[String(period)];
            return note == null ? '—' : String(redondearNota(note));
          });
          agregarFilaPorAnio(record.anio, [
            mostrarNombreCurso(record.curso),
            competence.competencia || 'Promedio del área',
            ...bimestres,
            String(redondearNota(competence.nota))
          ]);
        });
      });

      currentCompetencies.forEach((competence) => {
        const bimestres = [1, 2, 3, 4].map((period) => {
          const notes = competence.bimestres.get(period) || [];
          return notes.length
            ? redondearNota(notes.reduce((total, note) => total + note, 0) / notes.length)
            : null;
        });
        const promedioAnual = competence.anuales.length
          ? redondearNota(competence.anuales.reduce((total, note) => total + note, 0) / competence.anuales.length)
          : null;
        const bimestresConNota = bimestres.filter((note) => note != null);
        const promedio = promedioAnual != null
          ? promedioAnual
          : bimestresConNota.length
            ? redondearNota(bimestresConNota.reduce((total, note) => total + note, 0) / bimestresConNota.length)
            : null;
        agregarFilaPorAnio(anioActivo, [
          cursoNom,
          competence.nombre,
          ...bimestres.map((note) => note == null ? '—' : String(note)),
          promedio == null ? '—' : String(promedio)
        ]);
      });

      const filas = [...filasPorAnio.entries()]
        .sort(([a], [b]) => Number(a) - Number(b))
        .flatMap(([anio, rows]) => [
          { groupLabel: `AÑO LECTIVO ${anio}${Number(anio) === anioActivo ? ' · ACTUAL' : ' · APROBADO'}` },
          ...rows
        ]);
      await descargarPDFFormal({
        titulo: 'PROMEDIO POR CURSO',
        intro: `Promedios bimestrales de ${cursoNom} por competencia para ${alumno.apellidos} ${alumno.nombres}, DNI N.° ${alumno.dni}. Incluye el año actual y los años anteriores aprobados.`,
        filas,
        nombreArchivo: `promedio_por_curso_${alumno.dni}_${cursoSel}.pdf`,
        columnasTabla: ['Área / Curso', 'Competencia', 'I Bimestre', 'II Bimestre', 'III Bimestre', 'IV Bimestre', 'Promedio'],
        anchosColumnasTabla: [135, 200, 70, 70, 70, 70, 80],
        alineacionesTabla: ['left', 'left', 'center', 'center', 'center', 'center', 'center']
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
      const [response, activeYearResponse] = await Promise.all([
        fetch(api('/api/boleta-anual')),
        fetch(api('/api/periodos-escolares/activo'))
      ]);
      const [result, activeYearResult] = await Promise.all([
        response.json(),
        activeYearResponse.json()
      ]);
      if (!response.ok || !result.ok || !Array.isArray(result.data)) {
        throw new Error(result.error || 'No se pudo cargar el historial anual del estudiante.');
      }
      if (!activeYearResponse.ok || !activeYearResult.ok) {
        throw new Error(activeYearResult.error || 'No se pudo consultar el año escolar activo.');
      }
      const activeYear = Number(activeYearResult.data?.anio) || new Date().getFullYear();

      const registros = result.data.map((record) => {
        const grado = obtenerNumeroGrado(record.grado);
        const nota = record.nota == null ? null : Number(record.nota);
        return {
          ...record,
          grado,
          anio: Number(record.anio),
          nota: Number.isFinite(nota) ? redondearNota(nota) : null,
          promedio_minimo: Number(record.promedio_minimo),
          tipo_clasificacion: record.tipo_clasificacion
        };
      }).filter((record) => (
        record.grado >= 1
        && record.grado <= 5
        && Number.isFinite(record.anio)
        && String(record.curso || '').trim()
      ));

      if (!registros.length) {
        const grado = obtenerNumeroGrado(alumno.grado);
        const filasPendientes = cursos.length
          ? cursos.map((curso) => ({
              nombre: mostrarNombreCurso(curso.nombre),
              curso: mostrarNombreCurso(curso.nombre),
              competencia: '',
              seccion: obtenerSeccionCurso(curso.clasificacion),
              calificaciones: grado ? { [grado]: 'PENDIENTE' } : {}
            }))
          : [{
              nombre: 'Aún no hay cursos asignados',
              seccion: 'ÁREAS CURRICULARES',
              calificaciones: {}
            }];
        const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
        await descargarPDFFormal({
          titulo: 'BOLETA ANUAL DE CALIFICACIONES',
          intro: `Reporte informativo de ${nombreAlumno}, DNI N.° ${alumno.dni || '—'}. Aún no existen promedios anuales registrados. Escala vigesimal: 0–20.`,
          aniosPorGrado: grado ? { [grado]: String(activeYear) } : {},
          filas: filasPendientes,
          estadosFinales: grado ? [1, 2, 3, 4, 5].map((item) => item === grado ? 'PENDIENTE' : '—') : undefined,
          nombreArchivo: `boleta_anual_informativa_${alumno.dni || 'estudiante'}.pdf`,
          gradeColumns: grado ? [grado] : []
        });
        setBoletaStatus('Se generó una boleta informativa pendiente porque aún no existen promedios anuales.');
        return;
      }

      const grupos = new Map();
      for (const record of registros) {
        const nombreCurso = String(record.curso).trim();
        const competencia = String(record.competencia || '').trim();
        const key = `${record.tipo_clasificacion}|${normalizarNombre(nombreCurso)}|${normalizarNombre(competencia)}`;
        if (!grupos.has(key)) {
          grupos.set(key, {
            curso: nombreCurso,
            competencia,
            tipo_clasificacion: record.tipo_clasificacion,
            calificaciones: {}
          });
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
        curso: mostrarNombreCurso(group.curso),
        competencia: group.competencia || 'Promedio del área',
        seccion: obtenerSeccionCurso(group.tipo_clasificacion),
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
      const gradoActual = obtenerNumeroGrado(alumno.grado);
      const tieneNotaAnioActivo = registros.some(
        (record) => record.grado === gradoActual && record.anio === activeYear
      );
      if (gradoActual && !tieneNotaAnioActivo) {
        aniosPorGrado[gradoActual] = String(activeYear);
        estadosFinales[gradoActual - 1] = 'PENDIENTE';
      }
      const gradosRegistrados = [...new Set(registros.map((record) => record.grado))]
        .sort((a, b) => a - b)
        .map((grado) => `${grado}.°`)
        .join(', ');
      const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
      const intro = `Se emite el presente reporte informativo de ${nombreAlumno}, DNI N.° ${alumno.dni || '—'}, con calificaciones anuales registradas en los grados ${gradosRegistrados}. Escala vigesimal: 0–20.`;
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

  const exportPDFArchivada = async (archive) => {
    if (!alumno || !archive) return;
    setLoading(true);
    setBoletaStatus('');
    try {
      const cursosArchivados = Array.isArray(archive.datos_boleta?.cursos)
        ? archive.datos_boleta.cursos
        : [];
      const filas = cursosArchivados.flatMap((curso) => {
        const competencias = Array.isArray(curso.competencias) && curso.competencias.length
          ? curso.competencias
          : [{ competencia: 'Promedio del área', bimestres: {} }];
        return competencias.map((competencia) => ({
          cells: [
            mostrarNombreCurso(curso.curso),
            String(competencia.competencia || 'Promedio del área'),
            ...[1, 2, 3, 4].map((periodo) => {
              const nota = competencia.bimestres?.[periodo] ?? competencia.bimestres?.[String(periodo)];
              return nota == null ? '—' : String(redondearNota(nota));
            })
          ]
        }));
      });
      if (!filas.length) throw new Error('El año archivado no contiene calificaciones para generar el PDF.');

      const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
      await descargarPDFFormal({
        titulo: 'BOLETA BIMESTRAL DESAPROBATORIA',
        intro: `AÑO ARCHIVADO · DESAPROBADO. Registro histórico de ${nombreAlumno}, DNI N.° ${alumno.dni || '—'}, correspondiente al ${archive.grado}${archive.seccion ? `, sección ${archive.seccion}` : ''} en el año ${archive.anio}.`,
        filas,
        nombreArchivo: `boleta_bimestral_desaprobatoria_${alumno.dni || 'estudiante'}_${archive.anio}.pdf`,
        columnasTabla: ['Curso', 'Competencia', 'I Bimestre', 'II Bimestre', 'III Bimestre', 'IV Bimestre'],
        anchosColumnasTabla: [135, 200, 85, 85, 85, 85],
        alineacionesTabla: ['left', 'left', 'center', 'center', 'center', 'center']
      });
    } catch (error) {
      setBoletaStatus(error.message || 'No se pudo generar la boleta archivada.');
    } finally {
      setLoading(false);
    }
  };

  const exportPDFArchivadaCurso = async (archive, curso) => {
    if (!alumno || !archive || !curso) return;
    setLoading(true);
    setBoletaStatus('');
    try {
      const params = new URLSearchParams();
      if (curso.id) params.set('curso_id', String(curso.id));
      else params.set('curso', String(curso.curso || ''));
      const response = await fetch(api(`/api/boleta-anual/archivos/${archive.id}/actividades?${params}`));
      const result = await response.json();
      if (!response.ok || !result.ok || !Array.isArray(result.data?.actividades)) {
        throw new Error(result.error || 'No se pudieron cargar las actividades del año archivado.');
      }
      const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
      const cursoNombre = mostrarNombreCurso(curso.curso);
      const actividadesArchivadas = result.data.actividades;
      const filas = actividadesArchivadas.map((activity) => ({
        cells: [
          cursoNombre,
          activity.competencia || 'Sin competencia',
          activity.nombre || 'Actividad',
          Number(activity.bimestre) >= 1 && Number(activity.bimestre) <= 4
            ? `${['I', 'II', 'III', 'IV'][Number(activity.bimestre) - 1]} Bimestre`
            : 'Sin bimestre',
          String(archive.anio),
          activity.nota == null ? '—' : String(redondearNota(activity.nota))
        ]
      }));
      if (!filas.length) {
        filas.push({ cells: [cursoNombre, '—', 'No se registraron actividades', '—', String(archive.anio), '—'] });
      }
      await descargarPDFFormal({
        titulo: 'CALIFICACIONES DE CURSOS',
        intro: `Actividades y calificaciones individuales de ${cursoNombre} para ${nombreAlumno}, DNI N.° ${alumno.dni || '—'}, correspondientes al año desaprobado ${archive.anio}, ${archive.grado}${archive.seccion ? `, sección ${archive.seccion}` : ''}.`,
        filas,
        nombreArchivo: `calificaciones_curso_desaprobado_${alumno.dni || 'estudiante'}_${archive.anio}_${curso.id || normalizarNombre(curso.curso).replace(/\s+/g, '_')}.pdf`,
        columnasTabla: ['Área / Curso', 'Competencia', 'Actividad / Práctica', 'Bimestre', 'Año', 'Calificación'],
        anchosColumnasTabla: [110, 150, 220, 75, 65, 75],
        alineacionesTabla: ['left', 'left', 'left', 'center', 'center', 'center']
      });
    } catch (error) {
      setBoletaStatus(error.message || 'No se pudo generar la boleta archivada del curso.');
    } finally {
      setLoading(false);
    }
  };

  const exportPDFCalificacionesCurso = async () => {
    if (!alumno || !cursoSel) return;
    setBoletaStatus('');
    setLoading(true);
    try {
      const [anioActivo, historialAprobado] = await Promise.all([
        obtenerAnioEscolarActivo(),
        obtenerCursosAprobadosAnteriores(cursoSel)
      ]);
      const curso = cursos.find((item) => Number(item.id) === Number(cursoSel));
      const cursoNombre = mostrarNombreCurso(curso?.nombre || 'Curso');
      const filasPorAnio = new Map();
      const agregarActividad = (anio, estado, celdas) => {
        const key = String(anio);
        if (!filasPorAnio.has(key)) filasPorAnio.set(key, { estado, filas: [] });
        filasPorAnio.get(key).filas.push({ cells: celdas });
      };

      historialAprobado
        .filter((record) => Number(record.curso_id) === Number(cursoSel) && Number(record.anio) < anioActivo)
        .sort((a, b) => Number(a.anio) - Number(b.anio))
        .forEach((record) => {
          (Array.isArray(record.actividades) ? record.actividades : []).forEach((activity) => {
            const bimestre = Number(activity.bimestre);
            const periodo = bimestre >= 1 && bimestre <= 4
              ? `${['I', 'II', 'III', 'IV'][bimestre - 1]} Bimestre`
              : 'Sin bimestre';
            agregarActividad(record.anio, 'APROBADO', [
              cursoNombre,
              activity.competencia || 'Sin competencia',
              activity.nombre || 'Actividad',
              periodo,
              String(record.anio),
              activity.nota == null ? '—' : String(redondearNota(activity.nota))
            ]);
          });
        });

      const actividadesActuales = actividades.filter((activity) => activity.tipo === 'actividad');
      const actividadesConNotas = await Promise.all(actividadesActuales.map(async (activity) => ({
        activity,
        nota: await obtenerNotaDelEstudiante(activity.id, alumno.dni)
      })));
      actividadesConNotas.forEach(({ activity, nota }) => {
        const anio = Number(activity.anio) || anioActivo;
        const bimestre = Number(activity.bimestre);
        const periodo = bimestre >= 1 && bimestre <= 4
          ? `${['I', 'II', 'III', 'IV'][bimestre - 1]} Bimestre`
          : 'Sin bimestre';
        agregarActividad(anio, 'ACTUAL', [
          cursoNombre,
          activity.competencia_nombre || 'Sin competencia',
          activity.nombre || 'Actividad',
          periodo,
          String(anio),
          nota == null ? '—' : String(nota)
        ]);
      });

      if (!filasPorAnio.has(String(anioActivo))) {
        filasPorAnio.set(String(anioActivo), { estado: 'ACTUAL', filas: [] });
      }
      const filas = [...filasPorAnio.entries()]
        .sort(([a], [b]) => Number(a) - Number(b))
        .flatMap(([anio, grupo]) => [
          { groupLabel: `AÑO LECTIVO ${anio} · ${grupo.estado}` },
          ...(grupo.filas.length
            ? grupo.filas
            : [{ cells: [cursoNombre, '—', 'No se registraron actividades', '—', anio, '—'] }])
        ]);
      const nombreAlumno = `${alumno.apellidos || ''} ${alumno.nombres || ''}`.trim();
      await descargarPDFFormal({
        titulo: 'CALIFICACIONES / PRÁCTICAS POR CURSO',
        intro: `Actividades y calificaciones individuales de ${cursoNombre} para ${nombreAlumno}, DNI N.° ${alumno.dni || '—'}. Incluye el año actual y los años anteriores aprobados.`,
        filas,
        nombreArchivo: `calificaciones_practicas_${alumno.dni || 'alumno'}_${cursoSel}.pdf`,
        columnasTabla: ['Área / Curso', 'Competencia', 'Actividad / Práctica', 'Bimestre', 'Año', 'Calificación'],
        anchosColumnasTabla: [110, 150, 220, 75, 65, 75],
        alineacionesTabla: ['left', 'left', 'left', 'center', 'center', 'center']
      });
    } catch (error) {
      setBoletaStatus(error.message || 'No se pudieron generar las calificaciones del curso.');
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
              disabled={loading}
            >
              {cursos.map((curso) => (
                <option key={curso.id} value={curso.id}>{mostrarNombreCurso(curso.nombre)}</option>
              ))}
            </select>
            <ChevronDown size={17} aria-hidden="true" />
          </div>
        </div>
        <div className="boletas-export-actions">
          <button className="boletas-button boletas-button-primary" onClick={() => runOperation('Generando boleta anual…', exportPDFAnual)} disabled={!alumno || loading}>
            <Download size={16} aria-hidden="true" />
            <span>Boleta anual (PDF)</span>
          </button>
          <button
            className="boletas-button boletas-button-outline"
            onClick={() => runOperation('Generando promedio del curso…', exportPDFPromedioCurso)}
            disabled={!alumno || !cursoSel || loading}
          >
            <Download size={16} aria-hidden="true" />
            <span>Promedio por curso</span>
          </button>
          <button className="boletas-button boletas-button-outline" onClick={() => runOperation('Generando calificaciones del curso…', exportPDFCalificacionesCurso)} disabled={!alumno || !cursoSel || loading}>
            <Download size={16} aria-hidden="true" />
            <span>Calificaciones / Prácticas por curso</span>
          </button>
        </div>
      </section>

      <section className="boletas-card" aria-labelledby="boletas-archived-title">
        <div className="boletas-card-header">
          <div>
            <h2 id="boletas-archived-title">Años archivados</h2>
            <p>Boletas de años cerrados en los que no se alcanzó el promedio mínimo.</p>
          </div>
        </div>
        {archivosError && <p className="boletas-status" role="alert">{archivosError}</p>}
        <div className="boletas-table-scroll">
          <table className="boletas-table">
            <thead>
              <tr>
                <th>Año</th>
                <th>Grado / Sección</th>
                <th>Promedio final</th>
                <th className="boletas-action-heading">Documento</th>
              </tr>
            </thead>
            <tbody>
              {boletasArchivadas.map((archive) => (
                <tr key={archive.id}>
                  <td>{archive.anio}</td>
                  <td>{archive.grado}{archive.seccion ? ` / ${archive.seccion}` : ''}</td>
                  <td>{archive.promedio_final == null ? '—' : redondearNota(archive.promedio_final)}</td>
                  <td className="boletas-action-cell">
                    <div className="boletas-archive-downloads">
                      <button
                        className="boletas-download-row"
                        onClick={() => runOperation('Generando boleta archivada…', () => exportPDFArchivada(archive))}
                        disabled={loading}
                        aria-label={`Descargar boleta bimestral desaprobatoria del año ${archive.anio}`}
                      >
                        <FileDown size={16} aria-hidden="true" />
                        <span>Boleta Bimestral Desaprobatoria</span>
                      </button>
                      <details className="boletas-archive-courses">
                        <summary>Calificaciones de cursos</summary>
                        <div>
                          {(archive.datos_boleta?.cursos || []).map((curso) => (
                            <button
                              className="boletas-download-row"
                              key={`${archive.id}-${curso.id || curso.curso}`}
                              onClick={() => runOperation('Generando calificaciones archivadas…', () => exportPDFArchivadaCurso(archive, curso))}
                              disabled={loading}
                              aria-label={`Descargar calificaciones del curso ${mostrarNombreCurso(curso.curso)} del año ${archive.anio}`}
                            >
                              <FileDown size={16} aria-hidden="true" />
                              <span>{mostrarNombreCurso(curso.curso)}</span>
                            </button>
                          ))}
                        </div>
                      </details>
                    </div>
                  </td>
                </tr>
              ))}
              {boletasArchivadas.length === 0 && (
                <tr>
                  <td className="boletas-empty-state" colSpan={4}>
                    {archivosLoading
                      ? 'Cargando años archivados...'
                      : archivosError
                        ? 'No se pudieron cargar los años archivados.'
                        : 'No tienes años desaprobados archivados.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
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
                          onClick={() => runOperation('Generando boleta de actividad…', () => exportPDFActividad(actividad))}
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
