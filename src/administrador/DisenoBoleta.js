import React, { useEffect, useRef, useState } from 'react';
import { Check, FileText } from 'lucide-react';
import {
  DEFAULT_BOLETA_DESIGN,
  readBoletaDesign
} from '../boletaDesign';
import logoDefault from '../assets/images/logo.png';
import { imageFileToPng } from '../imageToPng';
import { useResourceInvalidation } from '../resourceInvalidation';
import { loadSystemConfig, saveSystemConfig } from '../systemConfig';
import '../assets/css/admin/diseno-boleta.css';

const normalizarNombreInstitucion = (nombre) => String(nombre || '')
  .trim()
  .replace(/^instituto\s+de\s+educaci[oó]n\b/i, 'Instituto de Educación');

const VISIBLE_FIELDS = [
  ['showLogo', 'Logo institucional'],
  ['showInstitutionName', 'Nombre de la institución'],
  ['showWatermark', 'Marca de agua'],
  ['showSchoolLevel', 'Nivel educativo'],
  ['showModularCode', 'Código modular'],
  ['showInternalCodes', 'Código interno, QR y número de boleta'],
  ['showIssueDate', 'Fecha y hora de emisión'],
  ['showDirectorSignature', 'Firma de dirección'],
  ['showFooter', 'Notas informativas al pie']
];

const SAMPLE_BOLETA_YEARS = [2022, 2023, 2024, 2025, 2026];
const SAMPLE_BOLETA_ROWS = [
  {
    course: 'Matemática',
    competency: 'Resuelve problemas de cantidad',
    grades: [16, 9, 18, 14, 17]
  },
  {
    course: 'Comunicación',
    competency: 'Se comunica oralmente en su lengua materna',
    grades: [10, 14, '—', 8, 15]
  }
];

function DisenoBoleta() {
  const [design, setDesign] = useState(DEFAULT_BOLETA_DESIGN);
  const [institutionName, setInstitutionName] = useState('Institución Educativa');
  const [logo, setLogo] = useState('');
  const [modularCode, setModularCode] = useState('');
  const [directorName, setDirectorName] = useState('');
  const [directorSignatureDataUrl, setDirectorSignatureDataUrl] = useState('');
  const signatureFileRef = useRef(null);
  const watermarkFileRef = useRef(null);
  const [previewQrs, setPreviewQrs] = useState([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const cargarConfiguracionDesdeCache = () => {
    try {
      setDesign(readBoletaDesign());
      const institution = JSON.parse(localStorage.getItem('config') || '{}');
      setInstitutionName(normalizarNombreInstitucion(institution.institutionName || 'Institución Educativa'));
      setLogo(institution.logoDataUrl || logoDefault);
      setModularCode(String(institution.modularCode || ''));
      setDirectorName(String(institution.directorName || ''));
      setDirectorSignatureDataUrl(String(institution.directorSignatureDataUrl || ''));
    } catch (loadError) {
      setError('No se pudo leer la configuración institucional guardada.');
      console.error('No se pudo cargar la configuración de boleta.', loadError);
      setLogo(logoDefault);
    }
  };

  useEffect(() => {
    let active = true;
    loadSystemConfig()
      .then(() => { if (active) cargarConfiguracionDesdeCache(); })
      .catch((loadError) => {
        console.error('No se pudo sincronizar la configuración de boleta.', loadError);
        if (active) {
          cargarConfiguracionDesdeCache();
          setError('No se pudo sincronizar con el servidor; se muestran los datos locales.');
        }
      });
    return () => { active = false; };
  }, []);

  useResourceInvalidation('institution', cargarConfiguracionDesdeCache);

  useEffect(() => {
    let active = true;
    const generatePreviewQrs = async () => {
      try {
        const QRCode = (await import('qrcode')).default;
        const codes = await Promise.all([
          QRCode.toDataURL('REPORTE:INF-2026-001', { errorCorrectionLevel: 'M', margin: 0, width: 96 }),
          QRCode.toDataURL('SERIE:SER-2026-ABCDE', { errorCorrectionLevel: 'M', margin: 0, width: 96 })
        ]);
        if (active) setPreviewQrs(codes);
      } catch (loadError) {
        if (active) setError('No se pudieron generar los códigos QR de la vista previa.');
        console.error('No se pudieron generar los códigos QR de la vista previa.', loadError);
      }
    };
    generatePreviewQrs();
    return () => { active = false; };
  }, []);

  const updateDesign = (key, value) => {
    setDesign((current) => ({ ...current, [key]: value }));
    setStatus('');
  };

  const handleImageFileChange = async (event, onImageReady, description, maxWidth, maxHeight) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setStatus('');
    if (!file.type.toLowerCase().startsWith('image/')) {
      setError(`La imagen de ${description} debe ser un formato de imagen compatible con el navegador.`);
      return;
    }
    try {
      onImageReady(await imageFileToPng(file, maxWidth, maxHeight));
    } catch (imageError) {
      setError(`No se pudo procesar la imagen de ${description}.`);
      console.error(`No se pudo procesar la imagen de ${description}.`, imageError);
    }
  };

  const handleSignatureFileChange = (event) => (
    handleImageFileChange(event, setDirectorSignatureDataUrl, 'firma', 800, 240)
  );
  const handleWatermarkFileChange = (event) => (
    handleImageFileChange(
      event,
      (image) => updateDesign('watermarkImageDataUrl', image),
      'marca de agua',
      900,
      900
    )
  );
  const removeSignatureImage = () => {
    setDirectorSignatureDataUrl('');
    setStatus('');
  };

  const renderGrade = (grade, key) => {
    return (
      <td key={key}>
        <span className="boleta-design-grade">{grade}</span>
      </td>
    );
  };

  const saveDesign = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const currentConfig = JSON.parse(localStorage.getItem('config') || '{}');
      const nextConfig = {
        ...currentConfig,
        institutionName: normalizarNombreInstitucion(institutionName),
        modularCode: modularCode.trim(),
        directorName: directorName.trim(),
        directorSignatureDataUrl,
        boletaDesign: design
      };
      await saveSystemConfig(nextConfig);
      setStatus('Diseño y datos de boleta guardados. Se aplicarán a los próximos PDF.');
    } catch (saveError) {
      setError(saveError.message || 'No se pudo guardar el diseño de boleta en el servidor.');
      console.error('No se pudo guardar el diseño de boleta.', saveError);
    }
  };

  return (
    <section className="boleta-design-page">
      <header className="boleta-design-heading">
        <div className="boleta-design-heading-icon" aria-hidden="true"><FileText size={22} /></div>
        <div>
          <h1>Diseño de boleta</h1>
          <p>Personaliza el encabezado, los colores y los datos visibles en las boletas PDF.</p>
        </div>
      </header>

      <div className="boleta-design-layout">
        <form className="boleta-design-form" onSubmit={saveDesign}>
          <section className="boleta-design-card" aria-labelledby="boleta-header-title">
            <div className="boleta-design-card-heading">
              <h2 id="boleta-header-title">Encabezado</h2>
              <p>Configura el nombre que aparecerá en la boleta. El logo se administra en Configuración general.</p>
            </div>
            <label className="boleta-design-field" htmlFor="boleta-institution-name">
              <span>Nombre de la institución educativa</span>
              <input
                id="boleta-institution-name"
                type="text"
                maxLength={160}
                value={institutionName}
                onChange={(event) => {
                  setInstitutionName(event.target.value);
                  setStatus('');
                }}
                placeholder="Institución Educativa"
              />
            </label>
            <label className="boleta-design-field" htmlFor="boleta-header-label">
              <span>Texto institucional del encabezado</span>
              <input
                id="boleta-header-label"
                type="text"
                maxLength={80}
                value={design.headerLabel}
                onChange={(event) => updateDesign('headerLabel', event.target.value)}
              />
            </label>
            <label className="boleta-design-field" htmlFor="boleta-accent-color">
              <span>Color principal</span>
              <span className="boleta-design-color-control">
                <input
                  id="boleta-accent-color"
                  type="color"
                  value={design.accentColor}
                  onChange={(event) => updateDesign('accentColor', event.target.value)}
                  aria-label="Elegir color principal de la boleta"
                />
                <code>{design.accentColor.toUpperCase()}</code>
              </span>
            </label>
          </section>

          <section className="boleta-design-card" aria-labelledby="boleta-data-title">
            <div className="boleta-design-card-heading">
              <h2 id="boleta-data-title">Datos de la boleta</h2>
              <p>Estos datos aparecerán en el PDF y se guardan junto a la configuración institucional.</p>
            </div>
            <label className="boleta-design-field" htmlFor="boleta-modular-code">
              <span>Código modular de la IE</span>
              <input
                id="boleta-modular-code"
                type="text"
                maxLength={30}
                value={modularCode}
                onChange={(event) => {
                  setModularCode(event.target.value);
                  setStatus('');
                }}
                placeholder="Opcional"
              />
            </label>
            <label className="boleta-design-field" htmlFor="boleta-director-name">
              <span>Director/a</span>
              <input
                id="boleta-director-name"
                type="text"
                maxLength={160}
                value={directorName}
                onChange={(event) => {
                  setDirectorName(event.target.value);
                  setStatus('');
                }}
                placeholder="Opcional"
              />
            </label>
            <div className="boleta-design-file-field">
              <label className="boleta-design-field" htmlFor="boleta-director-signature">
                <span>Imagen de firma digital de dirección (PNG, JPG, WebP, GIF, SVG u otros compatibles)</span>
              </label>
              <button
                type="button"
                className="boleta-design-file-select"
                aria-label="Seleccionar imagen de firma digital de dirección"
                onClick={() => signatureFileRef.current?.click()}
              >
                <FileText size={16} aria-hidden="true" />
                Seleccionar archivo
              </button>
              <input
                id="boleta-director-signature"
                type="file"
                className="boleta-design-file-input"
                accept="image/*"
                onChange={handleSignatureFileChange}
                ref={signatureFileRef}
              />
            </div>
            {directorSignatureDataUrl && (
              <div className="boleta-design-signature-controls">
                <img src={directorSignatureDataUrl} alt="Firma digital de dirección" />
                <button type="button" onClick={removeSignatureImage}>Quitar firma</button>
              </div>
            )}
            <p className="boleta-design-signature-help">
              La imagen se inserta visualmente en el PDF; no representa una firma criptográfica del documento.
            </p>
          </section>

          <section className="boleta-design-card" aria-labelledby="boleta-watermark-title">
            <div className="boleta-design-card-heading">
              <h2 id="boleta-watermark-title">Marca de agua</h2>
              <p>La imagen se mostrará centrada y tenue, en lugar del texto institucional como marca de agua.</p>
            </div>
            <div className="boleta-design-file-field">
              <label className="boleta-design-field" htmlFor="boleta-watermark-image">
                <span>Imagen de marca de agua (PNG, JPG, WebP, GIF, SVG u otros compatibles)</span>
              </label>
              <button
                type="button"
                className="boleta-design-file-select"
                aria-label="Seleccionar imagen de marca de agua"
                onClick={() => watermarkFileRef.current?.click()}
              >
                <FileText size={16} aria-hidden="true" />
                Seleccionar archivo
              </button>
              <input
                id="boleta-watermark-image"
                type="file"
                className="boleta-design-file-input"
                accept="image/*"
                onChange={handleWatermarkFileChange}
                ref={watermarkFileRef}
              />
            </div>
            {design.watermarkImageDataUrl && (
              <div className="boleta-design-watermark-controls">
                <img src={design.watermarkImageDataUrl} alt="Imagen de marca de agua seleccionada" />
                <button type="button" onClick={() => updateDesign('watermarkImageDataUrl', '')}>
                  Quitar imagen
                </button>
              </div>
            )}
          </section>

          <section className="boleta-design-card" aria-labelledby="boleta-texts-title">
            <div className="boleta-design-card-heading">
              <h2 id="boleta-texts-title">Textos de la boleta</h2>
              <p>Personaliza el nivel educativo y las notas informativas del pie de página.</p>
            </div>
            <label className="boleta-design-field" htmlFor="boleta-school-level-text">
              <span>Texto de nivel educativo</span>
              <input
                id="boleta-school-level-text"
                type="text"
                maxLength={100}
                value={design.schoolLevelText}
                onChange={(event) => updateDesign('schoolLevelText', event.target.value)}
              />
            </label>
            <label className="boleta-design-field" htmlFor="boleta-footer-note-1">
              <span>Nota informativa al pie 1</span>
              <textarea
                id="boleta-footer-note-1"
                maxLength={200}
                rows={2}
                value={design.footerNote1}
                onChange={(event) => updateDesign('footerNote1', event.target.value)}
              />
            </label>
            <label className="boleta-design-field" htmlFor="boleta-footer-note-2">
              <span>Nota informativa al pie 2</span>
              <textarea
                id="boleta-footer-note-2"
                maxLength={200}
                rows={2}
                value={design.footerNote2}
                onChange={(event) => updateDesign('footerNote2', event.target.value)}
              />
            </label>
          </section>

          <section className="boleta-design-card" aria-labelledby="boleta-fields-title">
            <div className="boleta-design-card-heading">
              <h2 id="boleta-fields-title">Campos visibles</h2>
              <p>Elige qué información incluir en las boletas generadas.</p>
            </div>
            <div className="boleta-design-options">
              {VISIBLE_FIELDS.map(([key, label]) => (
                <label className="boleta-design-option" key={key}>
                  <input
                    type="checkbox"
                    checked={Boolean(design[key])}
                    onChange={(event) => updateDesign(key, event.target.checked)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </section>

          {status && <p className="boleta-design-status" role="status">{status}</p>}
          {error && <p className="boleta-design-error" role="alert">{error}</p>}
          <button className="boleta-design-save" type="submit"><Check size={17} /> Guardar diseño</button>
        </form>

        <aside className="boleta-design-preview" aria-label="Vista previa del diseño de boleta">
          <div className="boleta-design-preview-heading">
            <h2>Vista previa de la boleta anual del alumno</h2>
            <p>Formato horizontal del PDF. Los datos mostrados son de ejemplo.</p>
          </div>
          <div className="boleta-design-paper-scroll">
            <div className="boleta-design-paper" style={{ '--boleta-accent': design.accentColor }}>
              <div className="boleta-design-paper-frame" />
              {design.showWatermark && (design.watermarkImageDataUrl
                ? <img className="boleta-design-watermark-image" src={design.watermarkImageDataUrl} alt="" />
                : design.showInstitutionName && <span className="boleta-design-watermark">{institutionName}</span>)}
              <header className="boleta-design-paper-header">
                <div className="boleta-design-paper-brand">
                  {design.showLogo && (logo
                    ? <img src={logo} alt="" />
                    : <span className="boleta-design-paper-logo">IE</span>)}
                  {design.showInstitutionName && <strong>{institutionName}</strong>}
                </div>
                <div className="boleta-design-paper-title">
                  <strong>BOLETA ANUAL DE CALIFICACIONES</strong>
                  {design.showSchoolLevel && design.schoolLevelText.trim() && (
                    <span>{design.schoolLevelText.trim().toUpperCase()}</span>
                  )}
                  {design.headerLabel.trim() && <small>{design.headerLabel.toUpperCase()}</small>}
                </div>
                {design.showInternalCodes && previewQrs.length === 2 && (
                  <div className="boleta-design-paper-internal">
                    <strong>CÓDIGO INTERNO</strong>
                    <span>INF-2026-001</span>
                  </div>
                )}
              </header>
              <p className="boleta-design-paper-intro">
                Se emite el presente reporte informativo de Saavedra López Carlos Manuel, DNI N.° 72156384,
                con las calificaciones anuales registradas en los grados 1.° a 5.°. Escala vigesimal: 0–20.
              </p>
              <table className="boleta-design-paper-table">
                <colgroup>
                  <col className="boleta-design-column-section" />
                  <col className="boleta-design-column-course" />
                  <col className="boleta-design-column-competency" />
                  {SAMPLE_BOLETA_YEARS.map((year) => <col className="boleta-design-column-grade" key={year} />)}
                </colgroup>
                <thead>
                  <tr>
                    <th>SECCIÓN</th>
                    <th>ÁREA / CURSO</th>
                    <th>COMPETENCIA</th>
                    {SAMPLE_BOLETA_YEARS.map((year, index) => <th key={year}>{index + 1}.°</th>)}
                  </tr>
                </thead>
                <tbody>
                  <tr className="boleta-design-row-metadata">
                    <th colSpan="3">AÑO LECTIVO</th>
                    {SAMPLE_BOLETA_YEARS.map((year) => <td key={year}>{year}</td>)}
                  </tr>
                  {design.showModularCode && (
                    <tr className="boleta-design-row-metadata">
                      <th colSpan="3">CÓDIGO MODULAR DE LA IE</th>
                      <td colSpan={SAMPLE_BOLETA_YEARS.length}>{modularCode || 'No configurado'}</td>
                    </tr>
                  )}
                  {SAMPLE_BOLETA_ROWS.map((row, index) => (
                    <tr key={row.course}>
                      {index === 0 && (
                        <th className="boleta-design-section-cell" rowSpan={SAMPLE_BOLETA_ROWS.length}>
                          ÁREAS<br />CURRICULARES
                        </th>
                      )}
                      <th>{row.course}</th>
                      <td>{row.competency}</td>
                      {row.grades.map((grade, gradeIndex) => renderGrade(grade, `${row.course}-${gradeIndex}`))}
                    </tr>
                  ))}
                  <tr className="boleta-design-paper-status">
                    <th colSpan="3">SITUACIÓN FINAL</th>
                    {SAMPLE_BOLETA_YEARS.map((year) => <td key={year}>APROBADO</td>)}
                  </tr>
                </tbody>
              </table>
              <footer className="boleta-design-paper-footer">
                {design.showFooter && (
                  <div className="boleta-design-paper-notes">
                    {[design.footerNote1, design.footerNote2]
                      .map((note) => note.trim())
                      .filter(Boolean)
                      .map((note, index) => <span key={index}>{note}</span>)}
                  </div>
                )}
                {design.showInternalCodes && previewQrs.length === 2 && (
                  <div className="boleta-design-paper-codes">
                    <img className="boleta-design-paper-qr" src={previewQrs[0]} alt="Código QR de reporte" />
                    <img className="boleta-design-paper-qr" src={previewQrs[1]} alt="Código QR de serie" />
                    <small>N.° SER-2026-ABCDE</small>
                  </div>
                )}
                {design.showIssueDate && (
                  <div className="boleta-design-paper-date">
                    Fecha de emisión: 08/12/2026<br />Hora de emisión: 10:30
                  </div>
                )}
                {design.showDirectorSignature && (
                  <div className="boleta-design-paper-signature">
                    {directorSignatureDataUrl && (
                      <img
                        className="boleta-design-paper-signature-image"
                        src={directorSignatureDataUrl}
                        alt=""
                      />
                    )}
                    <strong>{directorName || 'Director/a (por configurar)'}</strong>
                    <small>Director/a</small>
                  </div>
                )}
              </footer>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}

export default DisenoBoleta;
