import React, { useEffect, useRef, useState } from 'react';
import '../assets/css/admin/configuracion.css';
import { api } from '../api';
import { Edit, Trash2, ZoomIn, ZoomOut, Check, AlertTriangle } from 'lucide-react';
import { ajustarCalendarioBimestres, crearBimestres } from './calendarioEscolar';
import { useOperation } from '../OperationContext';
import { loadSystemConfig, saveSystemConfig } from '../systemConfig';
import { BOLETA_DESIGN_STORAGE_KEY } from '../boletaDesign';
import { GRADE_OPTIONS, normalizeStudentGrade } from '../gradeValidation';

const TITULO_BIENVENIDA_PREDETERMINADO = 'Bienvenido al Sistema de Boletas de Notas';
const TITULO_BIENVENIDA_ANTERIOR = 'Bienvenidos Al Sistema de Boletas De Notas';
const BREVO_SMTP_HOST = 'smtp-relay.brevo.com';
const BREVO_SMTP_PORT = '2525';

const formatearFecha = (fecha) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fecha || ''));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
};

const convertirFechaIso = (fecha) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(fecha || '').trim());
  if (!match) return null;
  const [, dia, mes, anio] = match;
  const date = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia)));
  if (
    date.getUTCFullYear() !== Number(anio)
    || date.getUTCMonth() !== Number(mes) - 1
    || date.getUTCDate() !== Number(dia)
  ) return null;
  return `${anio}-${mes}-${dia}`;
};

function ConfiguracionSistema() {
  const runOperation = useOperation();
  const [welcomeTitle, setWelcomeTitle] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [logoPdfDataUrl, setLogoPdfDataUrl] = useState('');
  const [status, setStatus] = useState('');
  const [emailSettings, setEmailSettings] = useState({
    smtpHost: BREVO_SMTP_HOST,
    smtpPort: BREVO_SMTP_PORT,
    smtpUser: '',
    senderEmail: '',
    senderName: '',
    smtpPassword: ''
  });
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [emailSettingsLoading, setEmailSettingsLoading] = useState(false);
  const [emailSettingsSaving, setEmailSettingsSaving] = useState(false);
  const [emailSettingsStatus, setEmailSettingsStatus] = useState('');
  const [dateDrafts, setDateDrafts] = useState({});
  const [periodStatusModal, setPeriodStatusModal] = useState(null);
  const [periodStatusLoading, setPeriodStatusLoading] = useState(false);
  const [closeConfirmation, setCloseConfirmation] = useState(null);
  const [closeConfirmationLoading, setCloseConfirmationLoading] = useState(false);
  const [yearCreateModal, setYearCreateModal] = useState(null);
  const [yearCreateLoading, setYearCreateLoading] = useState(false);
  const [deletingEntity, setDeletingEntity] = useState(false);
  const [schoolYears, setSchoolYears] = useState([]);
  const [selectedYearId, setSelectedYearId] = useState(null);
  const currentYear = new Date().getFullYear();
  const [newYearForm, setNewYearForm] = useState({
    anio: String(currentYear),
    fecha_inicio: `${currentYear}-01-01`,
    fecha_fin: `${currentYear}-12-31`,
    promedio_minimo: '11',
    bimestres: crearBimestres(`${currentYear}-01-01`, `${currentYear}-12-31`)
  });
  
  // Grados
  const [grados, setGrados] = useState([]);
  const [nuevoGradoNombre, setNuevoGradoNombre] = useState('');
  const [editGradoId, setEditGradoId] = useState(0);
  const [editGradoNombre, setEditGradoNombre] = useState('');
  
  // Secciones
  const [secciones, setSecciones] = useState([]);
  const [nuevaSeccion, setNuevaSeccion] = useState('');
  const [editSeccionId, setEditSeccionId] = useState(0);
  const [editSeccionNombre, setEditSeccionNombre] = useState('');

  // Modals & Cropper State
  const [modalConfig, setModalConfig] = useState({ type: null, subType: null, id: null });
  const [cropImage, setCropImage] = useState(null);
  const [cropDimensions, setCropDimensions] = useState(null);
  const [cropError, setCropError] = useState('');
  const [cropKeepsAnimation, setCropKeepsAnimation] = useState(false);
  const [cropViewportSize, setCropViewportSize] = useState(0);
  const [cropScale, setCropScale] = useState(1);
  const [cropPos, setCropPos] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const cropperContainerRef = useRef(null);

  const cargarConfiguracionCorreo = async () => {
    setEmailSettingsLoading(true);
    try {
      const response = await fetch(api('/api/configuracion/correo'));
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo cargar la configuración de correo.');
      }
      const data = result.data || {};
      setEmailSettings({
        smtpHost: data.smtp_host || BREVO_SMTP_HOST,
        smtpPort: String(data.smtp_port || BREVO_SMTP_PORT),
        smtpUser: data.smtp_user || '',
        senderEmail: data.sender_email || '',
        senderName: data.sender_name || '',
        smtpPassword: ''
      });
      setEmailConfigured(Boolean(data.password_configured));
    } catch (error) {
      setEmailSettingsStatus(error.message || 'No se pudo cargar la configuración de correo.');
    } finally {
      setEmailSettingsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const cargarIdentidadInstitucional = async () => {
      let cfg = {};
      try {
        cfg = JSON.parse(localStorage.getItem('config') || '{}');
      } catch (error) {
        console.error('No se pudo leer la configuración local.', error);
      }

      try {
        const sharedConfig = await loadSystemConfig();
        if (sharedConfig) {
          cfg = sharedConfig;
        } else {
          const legacyDesign = localStorage.getItem(BOLETA_DESIGN_STORAGE_KEY);
          if (legacyDesign) {
            try {
              cfg.boletaDesign = JSON.parse(legacyDesign);
            } catch (error) {
              console.error('No se pudo migrar el diseño local de la boleta.', error);
            }
          }
          if (Object.keys(cfg).length > 0) {
            await saveSystemConfig(cfg);
          }
        }
      } catch (error) {
        console.error('No se pudo cargar la configuración compartida.', error);
        if (active) setStatus(error.message || 'No se pudo cargar la configuración compartida.');
      }

      if (!active) return;
      const configuredTitle = String(cfg.welcomeTitle || '').trim();
      setWelcomeTitle(
        configuredTitle && configuredTitle !== TITULO_BIENVENIDA_ANTERIOR
          ? configuredTitle
          : TITULO_BIENVENIDA_PREDETERMINADO
      );
      setLogoDataUrl(String(cfg.logoDataUrl || ''));
      setLogoPdfDataUrl(String(cfg.logoPdfDataUrl || cfg.logoDataUrl || ''));
    };

    cargarIdentidadInstitucional();
    cargarGrados();
    cargarSecciones();
    cargarAniosEscolares();
    cargarConfiguracionCorreo();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (modalConfig.type !== 'cropper') return undefined;
    const medirRecortador = () => {
      setCropViewportSize(cropperContainerRef.current?.clientWidth || 0);
    };
    medirRecortador();
    window.addEventListener('resize', medirRecortador);
    return () => window.removeEventListener('resize', medirRecortador);
  }, [modalConfig.type]);

  const cargarAniosEscolares = async () => {
    try {
      const response = await fetch(api('/api/periodos-escolares'));
      const result = await response.json();
      if (!response.ok || !result.ok || !Array.isArray(result.data)) {
        setStatus(result.error || 'No se pudieron cargar los años escolares');
        return null;
      }
      setSchoolYears(result.data);
      setSelectedYearId((current) => (
        result.data.some((year) => Number(year.id) === Number(current))
          ? current
          : (result.data.find((year) => Boolean(year.activo))?.id || result.data[0]?.id || null)
      ));
      return result.data;
    } catch (error) {
      setStatus(error.message || 'No se pudieron cargar los años escolares');
      return null;
    }
  };

  const selectedYear = schoolYears.find((year) => Number(year.id) === Number(selectedYearId));
  const activeSchoolYear = schoolYears.find((year) => Boolean(year.activo));
  const newYearDatesValid = newYearForm.bimestres.length === 4
    && dateDrafts.newYearStart === undefined
    && dateDrafts.newYearEnd === undefined;

  const mostrarFecha = (key, fechaIso) => dateDrafts[key] ?? formatearFecha(fechaIso);

  const cambiarBorradorFecha = (key, value, onValidDate) => {
    setDateDrafts((drafts) => ({ ...drafts, [key]: value }));
    const fechaIso = convertirFechaIso(value);
    if (fechaIso) {
      setDateDrafts((drafts) => {
        const next = { ...drafts };
        delete next[key];
        return next;
      });
      onValidDate(fechaIso);
    }
  };

  const validarFormatoFechaAlSalir = (key) => {
    if (dateDrafts[key] !== undefined && !convertirFechaIso(dateDrafts[key])) {
      setStatus('Ingresa las fechas con el formato DD/MM/YYYY');
    }
  };

  const cambiarFechaNuevoAnio = (field, value) => {
    const updated = { ...newYearForm, [field]: value };
    try {
      updated.bimestres = crearBimestres(updated.fecha_inicio, updated.fecha_fin);
      setStatus('');
    } catch (error) {
      updated.bimestres = [];
      setStatus(error.message || 'Ingresa un rango anual válido');
    }
    setNewYearForm(updated);
  };

  const cambiarAnioNuevo = (value) => {
    if (/^\d{4}$/.test(value)) {
      setDateDrafts((drafts) => {
        const next = { ...drafts };
        delete next.newYearStart;
        delete next.newYearEnd;
        return next;
      });
    }
    setNewYearForm((current) => {
      if (!/^\d{4}$/.test(value)) return { ...current, anio: value };
      const start = `${value}-01-01`;
      const end = `${value}-12-31`;
      return {
        ...current,
        anio: value,
        fecha_inicio: start,
        fecha_fin: end,
        bimestres: crearBimestres(start, end)
      };
    });
  };

  const cambiarFechaBimestre = (numero, field, value) => {
    if (!selectedYear || selectedYear.cerrado || selectedYear.bimestres.some((period) => Boolean(period.cerrado))) return;
    try {
      const adjustedPeriods = ajustarCalendarioBimestres(selectedYear.bimestres, numero, field, value);
      setDateDrafts((drafts) => Object.keys(drafts).reduce((next, key) => {
        if (!key.startsWith('period-')) next[key] = drafts[key];
        return next;
      }, {}));
      const bimestres = adjustedPeriods.map((period) => ({
        ...selectedYear.bimestres.find((current) => Number(current.numero) === Number(period.numero)),
        ...period
      }));
      setSchoolYears((years) => years.map((year) => Number(year.id) === Number(selectedYear.id)
        ? {
          ...year,
          fecha_inicio: bimestres[0].fecha_inicio,
          fecha_fin: bimestres[3].fecha_fin,
          bimestres
        }
        : year));
      setStatus('');
    } catch (error) {
      setStatus(error.message || 'La fecha no permite conservar los cuatro bimestres');
    }
  };

  const guardarAnioEscolar = async () => {
    if (!selectedYear) return;
    if (Object.keys(dateDrafts).some((key) => key.startsWith('period-'))) {
      setStatus('Completa las fechas de los bimestres en formato DD/MM/YYYY antes de guardar');
      return;
    }
    try {
      const response = await fetch(api(`/api/periodos-escolares/${selectedYear.id}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha_inicio: selectedYear.bimestres[0].fecha_inicio,
          fecha_fin: selectedYear.bimestres[3].fecha_fin,
          promedio_minimo: Number(selectedYear.promedio_minimo),
          bimestres: selectedYear.bimestres
        })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setStatus(result.error || 'No se pudo guardar el año escolar');
        return;
      }
      if (!(await cargarAniosEscolares())) return;
      setStatus('Año escolar actualizado');
    } catch (error) {
      setStatus(error.message || 'No se pudo guardar el año escolar');
    }
  };

  const solicitarCrearAnioEscolar = (event) => {
    event.preventDefault();
    if (!newYearDatesValid) {
      setStatus('Ingresa fechas válidas en formato DD/MM/YYYY para generar los cuatro bimestres');
      return;
    }
    setYearCreateModal({ error: '' });
  };

  const crearAnioEscolar = async () => {
    if (yearCreateLoading || !newYearDatesValid) return;
    setYearCreateLoading(true);
    setYearCreateModal((current) => current ? { ...current, error: '' } : current);
    try {
      const response = await fetch(api('/api/periodos-escolares'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newYearForm,
          anio: Number(newYearForm.anio),
          promedio_minimo: Number(newYearForm.promedio_minimo)
        })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo registrar el año escolar');
      }
      if (!(await cargarAniosEscolares())) {
        setYearCreateModal(null);
        return;
      }
      setSelectedYearId(result.id);
      setStatus('Año escolar registrado y activado');
      setYearCreateModal(null);
    } catch (error) {
      setYearCreateModal((current) => current
        ? { ...current, error: error.message || 'No se pudo registrar el año escolar' }
        : current);
    } finally {
      setYearCreateLoading(false);
    }
  };

  const activarAnioEscolar = async (id) => {
    try {
      const response = await fetch(api(`/api/periodos-escolares/${id}/activar`), { method: 'PUT' });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setStatus(result.error || 'No se pudo activar el año escolar');
        return;
      }
      setSchoolYears((years) => years.map((year) => ({
        ...year,
        activo: Number(year.id) === Number(id)
      })));
      if (!(await cargarAniosEscolares())) return;
      setStatus('Año escolar activado');
    } catch (error) {
      setStatus(error.message || 'No se pudo activar el año escolar');
    }
  };

  const cambiarEstadoBimestre = async (period, active) => {
    setPeriodStatusLoading(true);
    setPeriodStatusModal((current) => current ? { ...current, error: '' } : current);
    try {
      const response = await fetch(api(`/api/periodos-escolares/${selectedYear.id}/bimestres/${period.numero}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activo: active })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setPeriodStatusModal((current) => current
          ? { ...current, error: result.error || 'No se pudo actualizar el bimestre' }
          : current);
        return;
      }
      setSchoolYears((years) => years.map((year) => (
        Number(year.id) === Number(selectedYear.id)
          ? {
            ...year,
            bimestres: year.bimestres.map((item) => Number(item.numero) === Number(period.numero)
              ? { ...item, activo: active }
              : item)
          }
          : year
      )));
      setStatus(`Bimestre ${period.numero} ${active ? 'activado' : 'desactivado'}`);
      if (!(await cargarAniosEscolares())) {
        setPeriodStatusModal((current) => current
          ? { ...current, error: 'El cambio se guardó, pero no se pudo actualizar la información del bimestre.' }
          : current);
        return;
      }
      setPeriodStatusModal(null);
    } catch (error) {
      setPeriodStatusModal((current) => current
        ? { ...current, error: error.message || 'No se pudo actualizar el bimestre' }
        : current);
    } finally {
      setPeriodStatusLoading(false);
    }
  };

  const solicitarCierreBimestre = (period) => {
    setCloseConfirmation({
      type: 'bimestre',
      period,
      yearId: selectedYear.id,
      anio: selectedYear.anio,
      error: ''
    });
  };

  const solicitarCierreAnio = () => {
    if (!selectedYear) return;
    setCloseConfirmation({
      type: 'anio',
      yearId: selectedYear.id,
      anio: selectedYear.anio,
      error: ''
    });
  };

  const confirmarCierre = async () => {
    if (!closeConfirmation || closeConfirmationLoading) return;
    setCloseConfirmationLoading(true);
    setCloseConfirmation((current) => current ? { ...current, error: '' } : current);
    try {
      const { type, period, yearId, anio } = closeConfirmation;
      const endpoint = type === 'bimestre'
        ? `/api/periodos-escolares/${yearId}/bimestres/${period.numero}/cerrar`
        : `/api/periodos-escolares/${yearId}/cerrar`;
      const response = await fetch(api(endpoint), { method: 'POST' });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || (type === 'bimestre'
          ? 'No se pudo cerrar el bimestre'
          : 'No se pudo cerrar el año escolar'));
      }
      setSchoolYears((years) => years.map((year) => {
        if (Number(year.id) !== Number(yearId)) return year;
        if (type === 'anio') return { ...year, cerrado: true, activo: false };
        return {
          ...year,
          bimestres: year.bimestres.map((item) => Number(item.numero) === Number(period.numero)
            ? { ...item, cerrado: true, activo: false }
            : item)
        };
      }));
      if (!(await cargarAniosEscolares())) {
        setCloseConfirmation(null);
        setStatus(type === 'bimestre'
          ? `El bimestre ${period.numero} se cerró, pero no se pudo actualizar su estado.`
          : 'El año escolar se cerró, pero no se pudo actualizar su estado.');
        return;
      }
      setCloseConfirmation(null);
      setStatus(type === 'bimestre'
        ? `Bimestre ${period.numero} del ${anio} cerrado permanentemente`
        : `Año escolar cerrado permanentemente. ${result.promoted || 0} promovidos, ${result.repeated || 0} no aprobados, ${result.graduated || 0} graduados y ${result.graduationBlocked || 0} alumnos de 5.° sin graduar por historial previo incompleto.`);
    } catch (error) {
      setCloseConfirmation((current) => current
        ? { ...current, error: error.message || 'No se pudo completar el cierre' }
        : current);
    } finally {
      setCloseConfirmationLoading(false);
    }
  };

  const cargarGrados = async () => {
    try {
      const resp = await fetch(api('/api/grados'));
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
        throw new Error(json.error || 'No se pudieron cargar los grados');
      }
      setGrados(json.data);
      return true;
    } catch (error) {
      setStatus(error.message || 'No se pudieron cargar los grados');
      return false;
    }
  };

  const cargarSecciones = async () => {
    try {
      const resp = await fetch(api('/api/secciones'));
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
        throw new Error(json.error || 'No se pudieron cargar las secciones');
      }
      setSecciones(json.data);
      return true;
    } catch (error) {
      setStatus(error.message || 'No se pudieron cargar las secciones');
      return false;
    }
  };

  // === CROPPER LOGIC ===
  const onFile = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return Promise.resolve();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        setCropImage(reader.result);
        setCropDimensions(null);
        setCropError('');
        setCropKeepsAnimation(
          file.type.toLowerCase() === 'image/gif' || /\.gif$/i.test(file.name)
        );
        setCropScale(1);
        setCropPos({ x: 0, y: 0 });
        setModalConfig({ type: 'cropper' });
        resolve();
      };
      reader.onerror = () => {
        setStatus('No se pudo leer la imagen seleccionada');
        resolve();
      };
      reader.readAsDataURL(file);
      e.target.value = null;
    });
  };

  const getCropMovementLimits = (scale = cropScale) => {
    if (!cropDimensions || !cropViewportSize) return { x: 0, y: 0 };
    const fitScale = Math.max(
      cropViewportSize / cropDimensions.width,
      cropViewportSize / cropDimensions.height
    );
    return {
      x: Math.max(0, (cropDimensions.width * fitScale * scale - cropViewportSize) / 2),
      y: Math.max(0, (cropDimensions.height * fitScale * scale - cropViewportSize) / 2)
    };
  };

  const cambiarZoomRecorte = (value) => {
    const scale = Math.max(1, Math.min(3, value));
    const limits = getCropMovementLimits(scale);
    setCropScale(scale);
    setCropPos((position) => ({
      x: Math.max(-limits.x, Math.min(limits.x, position.x)),
      y: Math.max(-limits.y, Math.min(limits.y, position.y))
    }));
  };

  const handlePointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragStart({ x: e.clientX - cropPos.x, y: e.clientY - cropPos.y });
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    const limits = getCropMovementLimits();
    setCropPos({
      x: Math.max(-limits.x, Math.min(limits.x, e.clientX - dragStart.x)),
      y: Math.max(-limits.y, Math.min(limits.y, e.clientY - dragStart.y))
    });
  };

  const handlePointerUp = (e) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const restablecerRecorte = () => {
    setCropScale(1);
    setCropPos({ x: 0, y: 0 });
  };

  const handleCropKeyDown = (e) => {
    const directions = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 }
    };
    const direction = directions[e.key];
    if (!direction) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const limits = getCropMovementLimits();
    setCropPos((position) => ({
      x: Math.max(-limits.x, Math.min(limits.x, position.x + direction.x * step)),
      y: Math.max(-limits.y, Math.min(limits.y, position.y + direction.y * step))
    }));
  };

  const saveCrop = () => {
    if (!cropDimensions || !cropViewportSize) {
      setStatus('Espera a que la imagen termine de cargar antes de recortarla');
      return;
    }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setStatus('No se pudo preparar el recorte de la imagen');
      return;
    }
    const img = new Image();
    canvas.width = 200;
    canvas.height = 200;
    const fitScale = Math.max(
      cropViewportSize / cropDimensions.width,
      cropViewportSize / cropDimensions.height
    );
    const sourceSize = cropViewportSize / (fitScale * cropScale);
    const sourceCenterX = cropDimensions.width / 2 - cropPos.x / (fitScale * cropScale);
    const sourceCenterY = cropDimensions.height / 2 - cropPos.y / (fitScale * cropScale);
    const sourceX = Math.max(0, Math.min(cropDimensions.width - sourceSize, sourceCenterX - sourceSize / 2));
    const sourceY = Math.max(0, Math.min(cropDimensions.height - sourceSize, sourceCenterY - sourceSize / 2));

    img.onload = () => {
      ctx.drawImage(img, sourceX, sourceY, sourceSize, sourceSize, 0, 0, canvas.width, canvas.height);
      const staticLogo = canvas.toDataURL('image/png');
      setLogoDataUrl(cropKeepsAnimation ? cropImage : staticLogo);
      setLogoPdfDataUrl(staticLogo);
      setModalConfig({ type: null });
    };
    img.onerror = () => setStatus('No se pudo recortar la imagen seleccionada');
    img.src = cropImage;
  };

  const guardar = async () => {
    try {
      const currentConfig = JSON.parse(localStorage.getItem('config') || '{}');
      const savedDesign = localStorage.getItem(BOLETA_DESIGN_STORAGE_KEY);
      if (!currentConfig.boletaDesign && savedDesign) {
        currentConfig.boletaDesign = JSON.parse(savedDesign);
      }
      const cfg = {
        ...currentConfig,
        welcomeTitle: welcomeTitle.trim(),
        logoDataUrl: logoDataUrl || '',
        logoPdfDataUrl: logoPdfDataUrl || ''
      };
      await saveSystemConfig(cfg);
      setModalConfig({ type: 'save-success' });
    } catch (error) {
      setStatus(error.message || 'No se pudo guardar la configuración del sistema.');
    }
  };

  const guardarConfiguracionCorreo = async (event) => {
    event.preventDefault();
    setEmailSettingsSaving(true);
    setEmailSettingsStatus('');
    try {
      const response = await fetch(api('/api/configuracion/correo'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          smtp_host: emailSettings.smtpHost.trim(),
          smtp_port: Number(emailSettings.smtpPort),
          smtp_user: emailSettings.smtpUser.trim(),
          sender_email: emailSettings.senderEmail.trim(),
          sender_name: emailSettings.senderName.trim(),
          smtp_password: emailSettings.smtpPassword
        })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo guardar la configuración de correo.');
      }
      setEmailConfigured(true);
      setEmailSettings((current) => ({ ...current, smtpPassword: '' }));
      setEmailSettingsStatus('Configuración de correo guardada.');
    } catch (error) {
      setEmailSettingsStatus(error.message || 'No se pudo guardar la configuración de correo.');
    } finally {
      setEmailSettingsSaving(false);
    }
  };

  const limpiarLogo = () => {
    setLogoDataUrl('');
    setLogoPdfDataUrl('');
  };

  // === GRADOS ===
  const crearGrado = async () => {
    const nom = normalizeStudentGrade(nuevoGradoNombre);
    if (!nom) { setStatus('Selecciona un grado entre 1.° y 5.°'); return; }
    try {
      const resp = await fetch(api('/api/grados'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nom })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) { setStatus(json.error || 'Error al crear grado'); return; }
      setNuevoGradoNombre('');
      if (!(await cargarGrados())) return;
      setStatus('Grado creado');
      setTimeout(() => setStatus(''), 1500);
    } catch (_) { setStatus('No se pudo crear grado'); }
  };

  const iniciarEdicionGrado = (g) => {
    setEditGradoId(g.id);
    setEditGradoNombre(g.nombre);
  };

  const cancelarEdicionGrado = () => {
    setEditGradoId(0);
    setEditGradoNombre('');
  };

  const guardarGrado = async () => {
    const id = Number(editGradoId);
    const nom = normalizeStudentGrade(editGradoNombre);
    if (!id || !nom) {
      setStatus('Selecciona un grado entre 1.° y 5.°');
      return;
    }
    try {
      const resp = await fetch(api(`/api/grados/${id}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nom })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) { setStatus(json.error || 'Error al actualizar'); return; }
      if (!(await cargarGrados())) return;
      cancelarEdicionGrado();
      setStatus('Grado actualizado');
      setTimeout(() => setStatus(''), 1500);
    } catch (_) { setStatus('No se pudo actualizar'); }
  };

  const solicitarEliminarGrado = (id) => {
    setModalConfig({ type: 'delete-confirm', subType: 'grado', id });
  };

  const solicitarEliminarSeccion = (id) => {
    setModalConfig({ type: 'delete-confirm', subType: 'seccion', id });
  };

  const confirmarEliminacion = async () => {
    const { subType, id } = modalConfig;
    setDeletingEntity(true);
    try {
        let endpoint = '';
        if (subType === 'grado') endpoint = `/api/grados/${id}`;
        else if (subType === 'seccion') endpoint = `/api/secciones/${id}`;

        const resp = await fetch(api(endpoint), { method: 'DELETE' });
        const json = await resp.json();
        
        if (!resp.ok || !json.ok) { 
            setStatus(json.error || 'Error al eliminar'); 
            setModalConfig({ type: null });
            return; 
        }

        if (subType === 'grado') {
          setGrados((current) => current.filter((grade) => Number(grade.id) !== Number(id)));
        } else {
          setSecciones((current) => current.filter((section) => Number(section.id) !== Number(id)));
        }
        const refreshed = subType === 'grado'
          ? await cargarGrados()
          : await cargarSecciones();
        if (!refreshed) {
          setModalConfig({ type: null });
          return;
        }

        setModalConfig({ type: 'delete-success' });
    } catch (error) {
        setStatus(error.message || 'No se pudo eliminar');
        setModalConfig({ type: null });
    } finally {
      setDeletingEntity(false);
    }
  };

  // === SECCIONES ===
  const crearSeccion = async () => {
    const nom = String(nuevaSeccion || '').trim();
    if (!nom) { setStatus('Ingresa nombre de sección'); return; }
    try {
      const resp = await fetch(api('/api/secciones'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nom })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) { setStatus(json.error || 'Error al crear sección'); return; }
      setNuevaSeccion('');
      if (!(await cargarSecciones())) return;
      setStatus('Sección creada');
      setTimeout(() => setStatus(''), 1500);
    } catch (_) { setStatus('No se pudo crear sección'); }
  };

  const iniciarEdicionSeccion = (s) => {
    setEditSeccionId(s.id);
    setEditSeccionNombre(s.nombre);
  };

  const cancelarEdicionSeccion = () => {
    setEditSeccionId(0);
    setEditSeccionNombre('');
  };

  const guardarSeccion = async () => {
    const id = Number(editSeccionId);
    const nom = String(editSeccionNombre || '').trim();
    if (!id || !nom) return;
    try {
      const resp = await fetch(api(`/api/secciones/${id}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nom })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) { setStatus(json.error || 'Error al actualizar'); return; }
      if (!(await cargarSecciones())) return;
      cancelarEdicionSeccion();
      setStatus('Sección actualizada');
      setTimeout(() => setStatus(''), 1500);
    } catch (_) { setStatus('No se pudo actualizar'); }
  };

  return (
    <div className="configuracion" data-no-action-modal="true">
      <h2>Configuración del Sistema</h2>
      <section className="system-settings-card config-card">
        <div className="field">
          <label htmlFor="welcome-title">Título de bienvenida</label>
          <input id="welcome-title" type="text" value={welcomeTitle} onChange={(e) => setWelcomeTitle(e.target.value)} placeholder="Bienvenido al Sistema de Boletas de Notas" />
        </div>
        <div className="field">
          <label htmlFor="institution-logo">Logo</label>
          <input id="institution-logo" type="file" accept="image/*" onChange={(event) => runOperation('Cargando imagen…', () => onFile(event))} />
          {logoDataUrl && (
            <div className="logo-preview">
              <img src={logoDataUrl} alt="Logo" className="logo-img" />
              <button type="button" onClick={limpiarLogo} className="logo-remove">Quitar logo</button>
            </div>
          )}
        </div>
        <div className="actions actions-space">
          <button type="button" onClick={guardar}>Guardar configuración</button>
        </div>
      </section>

      <section className="system-settings-card config-card">
        <div className="email-settings-heading">
          <div>
            <h3>Correo para códigos de acceso con Brevo</h3>
            <p>Servidor smtp-relay.brevo.com y puerto 2525 para Render Free. Usa el login y la SMTP key de Brevo, no una API key. El remitente debe estar verificado en Brevo.</p>
          </div>
          <button
            type="button"
            className="configuracion-email-provider"
            onClick={() => setEmailSettings((current) => ({
              ...current,
              smtpHost: BREVO_SMTP_HOST,
              smtpPort: BREVO_SMTP_PORT
            }))}
          >
            Usar Brevo
          </button>
        </div>
        <form onSubmit={(event) => runOperation('Guardando configuración de correo…', () => guardarConfiguracionCorreo(event))}>
          <div className="field-row">
            <div className="field">
              <label htmlFor="smtp-host">Servidor SMTP</label>
              <input
                id="smtp-host"
                type="text"
                value={emailSettings.smtpHost}
                onChange={(event) => setEmailSettings({ ...emailSettings, smtpHost: event.target.value })}
                placeholder={BREVO_SMTP_HOST}
                autoComplete="off"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-port">Puerto</label>
              <input
                id="smtp-port"
                type="number"
                min="1"
                max="65535"
                value={emailSettings.smtpPort}
                onChange={(event) => setEmailSettings({ ...emailSettings, smtpPort: event.target.value })}
                required
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="smtp-user">Login SMTP de Brevo</label>
              <input
                id="smtp-user"
                type="text"
                value={emailSettings.smtpUser}
                onChange={(event) => setEmailSettings({ ...emailSettings, smtpUser: event.target.value })}
                placeholder="El login mostrado en la página SMTP de Brevo"
                autoComplete="username"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-sender-email">Remitente verificado en Brevo</label>
              <input
                id="smtp-sender-email"
                type="email"
                value={emailSettings.senderEmail}
                onChange={(event) => setEmailSettings({ ...emailSettings, senderEmail: event.target.value })}
                placeholder="boletas@tudominio.edu"
                required
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="smtp-sender-name">Nombre remitente</label>
              <input
                id="smtp-sender-name"
                type="text"
                maxLength={150}
                value={emailSettings.senderName}
                onChange={(event) => setEmailSettings({ ...emailSettings, senderName: event.target.value })}
                placeholder="Sistema de Boletas"
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-password">SMTP key de Brevo</label>
              <input
                id="smtp-password"
                type="password"
                value={emailSettings.smtpPassword}
                onChange={(event) => setEmailSettings({ ...emailSettings, smtpPassword: event.target.value })}
                placeholder={emailConfigured ? 'Dejar vacío para conservarla' : 'SMTP key (no API key)'}
                autoComplete="new-password"
                required={!emailConfigured}
              />
            </div>
          </div>
          {emailSettingsStatus && (
            <p className={emailSettingsStatus.includes('guardada') ? 'configuracion-email-success' : 'configuracion-email-error'} role="status">
              {emailSettingsStatus}
            </p>
          )}
          <div className="actions actions-space">
            <button type="submit" disabled={emailSettingsLoading || emailSettingsSaving}>
              {emailSettingsSaving ? 'Guardando…' : 'Guardar correo de acceso'}
            </button>
          </div>
        </form>
      </section>

      <section className="school-year-section">
        <h2>Configuración del año escolar</h2>
        <p>Registra el año, el rango de fechas y el promedio mínimo aprobatorio. Los cuatro bimestres se distribuyen automáticamente.</p>
        <form className="school-year-create" onSubmit={solicitarCrearAnioEscolar}>
          <div className="field-row">
            <div className="field">
              <label htmlFor="school-year">Año</label>
              <input id="school-year" type="number" min="1000" max="9999" value={newYearForm.anio} onChange={(event) => cambiarAnioNuevo(event.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="school-year-start">Fecha de inicio</label>
              <input
                id="school-year-start"
                type="text"
                inputMode="text"
                placeholder="DD/MM/YYYY"
                value={mostrarFecha('newYearStart', newYearForm.fecha_inicio)}
                aria-invalid={dateDrafts.newYearStart !== undefined}
                onChange={(event) => cambiarBorradorFecha('newYearStart', event.target.value, (fecha) => cambiarFechaNuevoAnio('fecha_inicio', fecha))}
                onBlur={() => validarFormatoFechaAlSalir('newYearStart')}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="school-year-end">Fecha final</label>
              <input
                id="school-year-end"
                type="text"
                inputMode="text"
                placeholder="DD/MM/YYYY"
                value={mostrarFecha('newYearEnd', newYearForm.fecha_fin)}
                aria-invalid={dateDrafts.newYearEnd !== undefined}
                onChange={(event) => cambiarBorradorFecha('newYearEnd', event.target.value, (fecha) => cambiarFechaNuevoAnio('fecha_fin', fecha))}
                onBlur={() => validarFormatoFechaAlSalir('newYearEnd')}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="passing-grade">Promedio mínimo aprobatorio</label>
              <input id="passing-grade" type="number" min="0" max="20" step="0.01" value={newYearForm.promedio_minimo} onChange={(event) => setNewYearForm((current) => ({ ...current, promedio_minimo: event.target.value }))} required />
            </div>
          </div>
          <div className="school-year-preview">
            {newYearForm.bimestres.map((period) => (
              <span key={period.numero}>Bimestre {period.numero}: {formatearFecha(period.fecha_inicio)} – {formatearFecha(period.fecha_fin)}</span>
            ))}
          </div>
          <button type="submit" disabled={!newYearDatesValid}>Registrar y activar año</button>
        </form>

        {schoolYears.length > 0 && (
          <div className="field school-year-selector">
            <label htmlFor="school-year-select">Año registrado</label>
            <select
              id="school-year-select"
              value={selectedYearId || ''}
              onChange={(event) => {
                setSelectedYearId(Number(event.target.value) || null);
                setDateDrafts((drafts) => Object.keys(drafts).reduce((next, key) => {
                  if (!key.startsWith('period-')) next[key] = drafts[key];
                  return next;
                }, {}));
              }}
            >
              {schoolYears.map((year) => (
                <option key={year.id} value={year.id}>{year.anio}{year.activo ? ' (Activo)' : ''}{year.cerrado ? ' (Cerrado)' : ''}</option>
              ))}
            </select>
          </div>
        )}

        {selectedYear && (
          <div className="school-year-details">
            <div className="school-year-heading">
              <div>
                <h3>Año {selectedYear.anio}</h3>
                <span className={`school-year-badge${selectedYear.cerrado ? ' is-closed' : selectedYear.activo ? ' is-active' : ''}`}>
                  {selectedYear.cerrado ? 'Cerrado permanentemente' : selectedYear.activo ? 'Activo' : 'Inactivo'}
                </span>
              </div>
              {!selectedYear.activo && !selectedYear.cerrado && (
                <button type="button" onClick={() => runOperation('Activando año escolar…', () => activarAnioEscolar(selectedYear.id))}>Activar año</button>
              )}
            </div>
            <div className="field school-year-minimum">
              <label htmlFor="saved-passing-grade">Promedio mínimo aprobatorio (0–20)</label>
              <input
                id="saved-passing-grade"
                type="number"
                min="0"
                max="20"
                step="0.01"
                value={selectedYear.promedio_minimo}
                disabled={Boolean(selectedYear.cerrado)}
                onChange={(event) => setSchoolYears((years) => years.map((year) => Number(year.id) === Number(selectedYear.id)
                  ? { ...year, promedio_minimo: event.target.value }
                  : year))}
              />
            </div>
            <div className="school-year-periods">
              {selectedYear.bimestres.map((period) => (
                <article className={`school-period-card${period.cerrado ? ' is-closed' : period.activo ? ' is-active' : ''}`} key={period.id || period.numero}>
                  <div className="school-period-title">
                    <h4>Bimestre {period.numero}</h4>
                    <span>{period.cerrado ? 'Cerrado' : period.activo ? 'Activo' : 'Desactivado'}</span>
                  </div>
                  <div className="school-period-dates">
                    <div className="field">
                      <label htmlFor={`period-start-${period.numero}`}>Inicio</label>
                      <input
                        id={`period-start-${period.numero}`}
                        type="text"
                        inputMode="text"
                        placeholder="DD/MM/YYYY"
                        value={mostrarFecha(`period-${period.numero}-start`, period.fecha_inicio)}
                        aria-invalid={dateDrafts[`period-${period.numero}-start`] !== undefined}
                        disabled={Boolean(selectedYear.cerrado) || selectedYear.bimestres.some((item) => Boolean(item.cerrado))}
                        onChange={(event) => cambiarBorradorFecha(
                          `period-${period.numero}-start`,
                          event.target.value,
                          (fecha) => cambiarFechaBimestre(Number(period.numero), 'fecha_inicio', fecha)
                        )}
                        onBlur={() => validarFormatoFechaAlSalir(`period-${period.numero}-start`)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`period-end-${period.numero}`}>Final</label>
                      <input
                        id={`period-end-${period.numero}`}
                        type="text"
                        inputMode="text"
                        placeholder="DD/MM/YYYY"
                        value={mostrarFecha(`period-${period.numero}-end`, period.fecha_fin)}
                        aria-invalid={dateDrafts[`period-${period.numero}-end`] !== undefined}
                        disabled={Boolean(selectedYear.cerrado) || selectedYear.bimestres.some((item) => Boolean(item.cerrado))}
                        onChange={(event) => cambiarBorradorFecha(
                          `period-${period.numero}-end`,
                          event.target.value,
                          (fecha) => cambiarFechaBimestre(Number(period.numero), 'fecha_fin', fecha)
                        )}
                        onBlur={() => validarFormatoFechaAlSalir(`period-${period.numero}-end`)}
                      />
                    </div>
                  </div>
                  <div className="school-period-actions">
                    <button
                      type="button"
                      className="school-period-close"
                      disabled={Boolean(period.cerrado) || Boolean(selectedYear.cerrado)}
                      onClick={() => setPeriodStatusModal({
                        period,
                        active: !Boolean(period.activo),
                        error: ''
                      })}
                    >
                      {period.activo ? 'Desactivar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      className="school-period-close"
                      disabled={Boolean(period.cerrado) || Boolean(selectedYear.cerrado)}
                      onClick={() => solicitarCierreBimestre(period)}
                    >
                      Cerrar bimestre
                    </button>
                  </div>
                </article>
              ))}
            </div>
            <div className="school-year-actions">
              <button
                type="button"
                onClick={() => runOperation('Guardando año escolar…', guardarAnioEscolar)}
                disabled={Boolean(selectedYear.cerrado) || selectedYear.bimestres.length !== 4}
              >
                Guardar fechas y promedio
              </button>
              {selectedYear.bimestres.length === 4 && selectedYear.bimestres.every((period) => Boolean(period.cerrado)) && !selectedYear.cerrado && (
                <button type="button" className="school-year-close" onClick={solicitarCierreAnio}>Cerrar año</button>
              )}
            </div>
          </div>
        )}
      </section>

      <div className="management-grid">
        <section className="management-card">
          <h2>Gestión de Grados</h2>
          <div className="field">
            <label htmlFor="new-grade-name">Grado</label>
            <select id="new-grade-name" value={nuevoGradoNombre} onChange={e => setNuevoGradoNombre(e.target.value)}>
              <option value="">Selecciona un grado</option>
              {GRADE_OPTIONS.map((grade) => (
                <option key={grade.number} value={grade.value}>{grade.label}</option>
              ))}
            </select>
          </div>
          <div className="actions">
            <button type="button" onClick={() => runOperation('Creando grado…', crearGrado)}>Crear grado</button>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Nombre</th><th>Acciones</th></tr>
              </thead>
              <tbody>
                {grados.map(g => (
                  <tr key={g.id}>
                    <td>
                      {editGradoId === g.id ? (
                        <select
                          value={normalizeStudentGrade(editGradoNombre) || ''}
                          onChange={(event) => setEditGradoNombre(event.target.value)}
                          aria-label={`Nuevo grado para ${g.nombre}`}
                        >
                          <option value="">Selecciona un grado</option>
                          {GRADE_OPTIONS.map((grade) => (
                            <option key={grade.number} value={grade.value}>{grade.label}</option>
                          ))}
                        </select>
                      ) : g.nombre}
                    </td>
                    <td className="inline-actions">
                      {editGradoId === g.id ? (
                        <>
                          <button type="button" onClick={() => runOperation('Guardando grado…', guardarGrado)}>Guardar</button>
                          <button type="button" onClick={cancelarEdicionGrado}>Cancelar</button>
                        </>
                      ) : (
                        <>
                          <button type="button" onClick={() => iniciarEdicionGrado(g)} title="Editar">
                            <Edit size={16} />
                          </button>
                          <button type="button" onClick={() => solicitarEliminarGrado(g.id)} title="Eliminar">
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {grados.length === 0 && (
                  <tr><td colSpan={2} className="empty-state">No hay grados registrados</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="management-card">
          <h2>Gestión de Secciones</h2>
          <div className="field">
            <label htmlFor="new-section-name">Nombre de sección</label>
            <input id="new-section-name" type="text" value={nuevaSeccion} onChange={e => setNuevaSeccion(e.target.value)} placeholder="A" maxLength="10" />
          </div>
          <div className="actions">
            <button type="button" onClick={() => runOperation('Creando sección…', crearSeccion)}>Crear sección</button>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Nombre</th><th>Acciones</th></tr>
              </thead>
              <tbody>
                {secciones.map(s => (
                  <tr key={s.id}>
                    <td>
                      {editSeccionId === s.id ? (
                        <input type="text" value={editSeccionNombre} onChange={e => setEditSeccionNombre(e.target.value)} maxLength="10" />
                      ) : s.nombre}
                    </td>
                    <td className="inline-actions">
                      {editSeccionId === s.id ? (
                        <>
                          <button type="button" onClick={() => runOperation('Guardando sección…', guardarSeccion)}>Guardar</button>
                          <button type="button" onClick={cancelarEdicionSeccion}>Cancelar</button>
                        </>
                      ) : (
                        <>
                          <button type="button" onClick={() => iniciarEdicionSeccion(s)} title="Editar">
                            <Edit size={16} />
                          </button>
                          <button type="button" onClick={() => solicitarEliminarSeccion(s.id)} title="Eliminar">
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {secciones.length === 0 && (
                  <tr><td colSpan={2} className="empty-state">No hay secciones registradas</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {status && <div className="status-msg">{status}</div>}

      {/* MODAL OVERLAYS */}
      {yearCreateModal && (
        <div className="configuracion-modal-overlay">
          <div
            className="configuracion-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-school-year-modal-title"
          >
            <div className="configuracion-modal-icon warning">
              <AlertTriangle size={40} />
            </div>
            <h3 id="create-school-year-modal-title">Registrar y activar año</h3>
            <p>
              Se registrará el año {newYearForm.anio} y sus cuatro bimestres quedarán activos.
            </p>
            {activeSchoolYear && (
              <p>
                El año {activeSchoolYear.anio} quedará desactivado, pero no cerrado. Mientras esté desactivado no podrás registrar notas en él.
              </p>
            )}
            {yearCreateModal.error && (
              <p className="configuracion-period-status-error" role="alert">
                {yearCreateModal.error}
              </p>
            )}
            <div className="configuracion-modal-actions">
              <button
                type="button"
                onClick={() => setYearCreateModal(null)}
                className="configuracion-btn-secondary"
                disabled={yearCreateLoading}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => runOperation('Registrando año escolar…', crearAnioEscolar)}
                className="configuracion-btn-primary"
                disabled={yearCreateLoading}
              >
                {yearCreateLoading ? 'Registrando…' : 'Registrar y activar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {periodStatusModal && (
        <div className="configuracion-modal-overlay">
          <div
            className="configuracion-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="period-status-modal-title"
          >
            <div className="configuracion-modal-icon warning">
              <AlertTriangle size={40} />
            </div>
            <h3 id="period-status-modal-title">
              {periodStatusModal.active ? 'Activar bimestre' : 'Desactivar bimestre'}
            </h3>
            <p>
              {periodStatusModal.active
                ? `¿Deseas activar el bimestre ${periodStatusModal.period.numero}?`
                : `¿Desactivar el bimestre ${periodStatusModal.period.numero}? Dejará de estar activo.`}
            </p>
            {periodStatusModal.error && (
              <p className="configuracion-period-status-error" role="alert">
                {periodStatusModal.error}
              </p>
            )}
            <div className="configuracion-modal-actions">
              <button
                type="button"
                onClick={() => setPeriodStatusModal(null)}
                className="configuracion-btn-secondary"
                disabled={periodStatusLoading}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => runOperation('Actualizando bimestre…', () => cambiarEstadoBimestre(periodStatusModal.period, periodStatusModal.active))}
                className={periodStatusModal.active ? 'configuracion-btn-primary' : 'configuracion-btn-danger'}
                disabled={periodStatusLoading}
              >
                {periodStatusLoading
                  ? 'Actualizando…'
                  : periodStatusModal.active ? 'Activar' : 'Desactivar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {closeConfirmation && (
        <div className="configuracion-modal-overlay">
          <div
            className="configuracion-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="close-period-modal-title"
          >
            <div className="configuracion-modal-icon warning">
              <AlertTriangle size={40} />
            </div>
            <h3 id="close-period-modal-title">
              {closeConfirmation.type === 'bimestre' ? 'Cerrar bimestre' : 'Cerrar año escolar'}
            </h3>
            <p>
              {closeConfirmation.type === 'bimestre'
                ? `Cerrar el bimestre ${closeConfirmation.period.numero} del ${closeConfirmation.anio} es permanente. No podrás registrar ni modificar sus notas después. ¿Deseas continuar?`
                : `El cierre del año ${closeConfirmation.anio} es permanente. Se evaluará la promoción de los alumnos y no podrás modificar sus notas después. ¿Deseas continuar?`}
            </p>
            {closeConfirmation.error && (
              <p className="configuracion-period-status-error" role="alert">
                {closeConfirmation.error}
              </p>
            )}
            <div className="configuracion-modal-actions">
              <button
                type="button"
                onClick={() => setCloseConfirmation(null)}
                className="configuracion-btn-secondary"
                disabled={closeConfirmationLoading}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => runOperation('Cerrando período escolar…', confirmarCierre)}
                className="configuracion-btn-danger"
                disabled={closeConfirmationLoading}
              >
                {closeConfirmationLoading
                  ? 'Cerrando…'
                  : closeConfirmation.type === 'bimestre' ? 'Cerrar bimestre' : 'Cerrar año'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalConfig.type === 'save-success' && (
        <div className="configuracion-modal-overlay">
          <div className="configuracion-modal-card">
            <div className="configuracion-modal-icon success">
              <Check size={40} />
            </div>
            <h3>Configuración guardada</h3>
            <p>Los cambios han sido aplicados correctamente.</p>
            <div className="configuracion-modal-actions">
              <button onClick={() => setModalConfig({ type: null })} className="configuracion-btn-primary">
                Aceptar
              </button>
            </div>
          </div>
        </div>
      )}

      {modalConfig.type === 'delete-confirm' && (
        <div className="configuracion-modal-overlay">
          <div className="configuracion-modal-card">
            <div className="configuracion-modal-icon warning">
              <AlertTriangle size={40} />
            </div>
            <h3>¿Estás seguro?</h3>
            <p>
              ¿Seguro que deseas eliminar este {modalConfig.subType === 'grado' ? 'grado' : 'sección'}?
            </p>
            <div className="configuracion-modal-actions">
              <button onClick={() => setModalConfig({ type: null })} className="configuracion-btn-secondary" disabled={deletingEntity}>
                Cancelar
              </button>
              <button onClick={() => runOperation('Eliminando registro…', confirmarEliminacion)} className="configuracion-btn-danger" disabled={deletingEntity}>
                {deletingEntity ? 'Eliminando…' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalConfig.type === 'delete-success' && (
        <div className="configuracion-modal-overlay">
          <div className="configuracion-modal-card">
            <div className="configuracion-modal-icon success">
              <Check size={40} />
            </div>
            <h3>Eliminación completada</h3>
            <p>El registro ha sido eliminado exitosamente.</p>
            <div className="configuracion-modal-actions">
              <button onClick={() => setModalConfig({ type: null })} className="configuracion-btn-primary">
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {modalConfig.type === 'cropper' && (
        <div className="configuracion-modal-overlay cropper-overlay">
          <div className="configuracion-modal-card wide cropper-modal">
            <h3>Recortar Logo</h3>
            <div className="cropper-layout">
              <div className="cropper-section">
                <div
                  ref={cropperContainerRef}
                  className="cropper-container"
                  role="group"
                  tabIndex={0}
                  aria-label="Área de recorte. Arrastra la imagen o usa las flechas del teclado para encuadrarla."
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onKeyDown={handleCropKeyDown}
                >
                  <img
                    src={cropImage}
                    onLoad={(event) => {
                      setCropDimensions({
                        width: event.currentTarget.naturalWidth,
                        height: event.currentTarget.naturalHeight
                      });
                      setCropError('');
                    }}
                    onError={() => setCropError('No se pudo cargar la imagen seleccionada')}
                    style={{
                      transform: `translate(${cropPos.x}px, ${cropPos.y}px) scale(${cropScale})`,
                      cursor: isDragging ? 'grabbing' : 'grab'
                    }}
                    draggable={false}
                    alt="Imagen para recortar"
                  />
                  <div className="cropper-overlay-guide" aria-hidden="true"></div>
                </div>
                <p className="cropper-help">
                  Arrastra para encuadrar. Usa las flechas para ajustes precisos; con Mayús el movimiento es mayor.
                  {cropKeepsAnimation && ' En la web se conservará el GIF animado completo; el encuadre se aplicará a PDF e impresión, donde será estático.'}
                </p>
                <div className="cropper-controls">
                  <button
                    type="button"
                    className="cropper-zoom-button"
                    aria-label="Reducir zoom"
                    onClick={() => cambiarZoomRecorte(cropScale - 0.1)}
                    disabled={cropScale <= 1}
                  >
                    <ZoomOut size={19} aria-hidden="true" />
                  </button>
                  <input
                    type="range"
                    min="1"
                    max="3"
                    step="0.1"
                    value={cropScale}
                    aria-label="Zoom del recorte"
                    disabled={!cropDimensions || !cropViewportSize}
                    onChange={(e) => cambiarZoomRecorte(Number(e.target.value))}
                  />
                  <button
                    type="button"
                    className="cropper-zoom-button"
                    aria-label="Aumentar zoom"
                    onClick={() => cambiarZoomRecorte(cropScale + 0.1)}
                    disabled={cropScale >= 3}
                  >
                    <ZoomIn size={19} aria-hidden="true" />
                  </button>
                  <output className="cropper-zoom-value" aria-live="polite">
                    Zoom {Math.round(cropScale * 100)}%
                  </output>
                </div>
                {cropError && <p className="cropper-error" role="alert">{cropError}</p>}
              </div>
              <aside className="cropper-preview-section" aria-label="Vista previa del logo recortado">
                <h4>Vista previa</h4>
                <div className="cropper-preview">
                  {cropDimensions && cropViewportSize ? (
                    <img
                      src={cropImage}
                      alt="Vista previa del logo"
                      draggable={false}
                      style={{
                        transform: `translate(${cropPos.x * (180 / cropViewportSize)}px, ${cropPos.y * (180 / cropViewportSize)}px) scale(${cropScale})`
                      }}
                    />
                  ) : (
                    <span>La vista previa aparecerá cuando la imagen esté lista.</span>
                  )}
                </div>
                <button
                  type="button"
                  className="cropper-reset-button"
                  onClick={restablecerRecorte}
                  disabled={!cropDimensions || (cropScale === 1 && cropPos.x === 0 && cropPos.y === 0)}
                >
                  Restablecer encuadre
                </button>
              </aside>
            </div>
            
            <div className="configuracion-modal-actions">
              <button type="button" onClick={() => setModalConfig({ type: null })} className="configuracion-btn-secondary">
                Cancelar
              </button>
              <button type="button" onClick={saveCrop} className="configuracion-btn-primary" disabled={!cropDimensions || !cropViewportSize || Boolean(cropError)}>
                Recortar y Guardar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default ConfiguracionSistema;
