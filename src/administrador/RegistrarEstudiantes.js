import React, { useRef, useState } from 'react';
import '../assets/css/admin/registrar-estudiantes.css';
import { api } from '../api';
import * as XLSX from 'xlsx';
import { Download, FileText, Upload } from 'lucide-react';

function RegistrarEstudiantes() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileRef = useRef(null);
  const [modal, setModal] = useState({ visible: false, type: 'success', message: '' });
  const [dni, setDni] = useState('');
  const [apellidosNombres, setApellidosNombres] = useState('');
  const [email, setEmail] = useState('');
  const [grado, setGrado] = useState('');
  const [seccion, setSeccion] = useState('');

  const closeModal = () => setModal({ visible: false, type: 'success', message: '' });

  const downloadTemplate = () => {
    const header = ['DNI', 'Apellidos y nombres', 'Correo electrónico (opcional)', 'Grado', 'Sección'];
    const worksheet = XLSX.utils.aoa_to_sheet([header]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Estudiantes');
    XLSX.writeFile(workbook, 'plantilla_estudiantes.xlsx');
  };

  // Helper: separa "Apellidos y nombres" en dos campos
  const splitFullName = (full) => {
    const s = String(full || '').trim();
    if (!s) return { apellidos: '', nombres: '' };
    const commaIdx = s.indexOf(',');
    if (commaIdx !== -1) {
      return {
        apellidos: s.slice(0, commaIdx).trim(),
        nombres: s.slice(commaIdx + 1).trim(),
      };
    }
    const tokens = s.split(/\s+/).filter(Boolean);
    if (tokens.length >= 3) {
      return {
        apellidos: tokens.slice(0, 2).join(' '),
        nombres: tokens.slice(2).join(' '),
      };
    }
    if (tokens.length === 2) {
      return { apellidos: tokens[0], nombres: tokens[1] };
    }
    return { apellidos: 'N/A', nombres: tokens[0] };
  };

  const importFile = async (file) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.xlsx')) {
        const data = await file.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json(ws, { header: 1 });
        
        if (json.length === 0) return;

        // Detectar cabeceras
        const [headerRow, ...rowsData] = json;
        const headers = (headerRow || []).map(h => String(h).toLowerCase().trim());
        
        const dniIdx = headers.findIndex(h => h.includes('dni'));
        const anIdx = headers.findIndex(h => h.includes('apellidos y nombres'));
        const aIdx = headers.indexOf('apellidos');
        const nIdx = headers.indexOf('nombres');
        const gIdx = headers.findIndex(h => h.includes('grado'));
        const sIdx = headers.findIndex(h => h.includes('seccion') || h.includes('sección'));
        const emailIdx = headers.findIndex(h => h.includes('correo') || h.includes('email'));

        const parsed = rowsData.map(arr => {
          let dni, apellidos, nombres, emailAddress, grado, seccion;
          
          if (dniIdx !== -1) {
             dni = String(arr[dniIdx] || '').trim();
             if (anIdx !== -1) {
                 const full = String(arr[anIdx] || '').trim();
                 const parts = splitFullName(full);
                 apellidos = parts.apellidos;
                 nombres = parts.nombres;
             } else {
                 apellidos = String(arr[aIdx] || '').trim();
                 nombres = String(arr[nIdx] || '').trim();
             }
             emailAddress = emailIdx !== -1 ? String(arr[emailIdx] || '').trim() : '';
             grado = gIdx !== -1 ? String(arr[gIdx] || '').trim() : '';
             seccion = sIdx !== -1 ? String(arr[sIdx] || '').trim() : '';
          } else {
             // Fallback posicional
             dni = String(arr[0] || '').trim();
             if (arr.length >= 4) {
                 // Asumimos DNI, FullName, Grado, Seccion
                 const full = String(arr[1] || '').trim();
                 const parts = splitFullName(full);
                 apellidos = parts.apellidos;
                 nombres = parts.nombres;
                 grado = String(arr[2] || '').trim();
                 seccion = String(arr[3] || '').trim();
                 emailAddress = String(arr[4] || '').trim();
             } else if (arr.length === 3) {
                 // DNI, Apellidos, Nombres (Legacy)
                 apellidos = String(arr[1] || '').trim();
                 nombres = String(arr[2] || '').trim();
             } else {
                 const full = String(arr[1] || '').trim();
                 const parts = splitFullName(full);
                 apellidos = parts.apellidos;
                 nombres = parts.nombres;
             }
          }

          return { dni, apellidos, nombres, email: emailAddress, grado, seccion };
        }).filter(x => x.dni && x.apellidos && x.nombres);
        
        setRows(parsed);
        await saveToDb(parsed);
      } else {
        setModal({ visible: true, type: 'error', message: 'Formato no soportado. Usa un archivo Excel (.xlsx).' });
      }
    } catch (err) {
      console.error(err);
      setModal({ visible: true, type: 'error', message: 'Error al importar archivo' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
      setIsDragging(false);
    }
  };

  const saveToDb = async (data) => {
    try {
      const resp = await fetch(api('/api/estudiantes/bulk'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estudiantes: data })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setModal({ visible: true, type: 'error', message: json.error || 'Error al guardar en la BD' });
      } else {
        const savedCount = (json && (json.count ?? json.affected)) ?? data.length;
        setModal({ visible: true, type: 'success', message: `Se guardaron ${savedCount} alumnos correctamente` });
        
      }
    } catch (err) {
      console.error(err);
      setModal({ visible: true, type: 'error', message: 'No se pudo conectar al servidor para guardar' });
    }
  };

  const crearEstudiante = async () => {
    const d = String(dni || '').trim();
    const full = String(apellidosNombres || '').trim();
    setError('');
    if (!d || !full) { setError('Completa DNI, Apellidos y nombres'); return; }
    if (!/^\d{8,}$/.test(d)) { setError('DNI debe tener al menos 8 dígitos'); return; }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Ingresa un correo electrónico válido'); return; }
    const { apellidos: a, nombres: n } = splitFullName(full);
    if (!a || !n) { setError('Ingresa Apellidos y nombres válidos'); return; }
    try {
      const resp = await fetch(api('/api/estudiantes'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          dni: d, 
          apellidos: a, 
          nombres: n,
          email: email.trim().toLowerCase(),
          grado: grado.trim(),
          seccion: seccion.trim()
        })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setError(json.error || 'Error al crear estudiante');
      } else {
        setModal({
          visible: true,
          type: 'success',
          message: email.trim()
            ? 'Estudiante creado'
            : 'Estudiante creado. En Lista de estudiantes, genera su código institucional para que registre su correo.'
        });
        setDni(''); setApellidosNombres(''); setEmail(''); setGrado(''); setSeccion('');
        
      }
    } catch (e) {
      setError('No se pudo conectar al servidor');
    }
  };

  const exportXLSX = async () => {
    try {
      const doExportXlsx = (list) => {
        const header = [['DNI','Apellidos y nombres', 'Correo electrónico (opcional)', 'Grado', 'Sección']];
        const data = list.map(r => [
          r.dni, 
          `${r.apellidos} ${r.nombres}`.trim(),
          r.email || '',
          r.grado ? (String(r.grado).includes('°') ? r.grado : `${r.grado}°`) : '',
          r.seccion || ''
        ]);
        const ws = XLSX.utils.aoa_to_sheet([...header, ...data]);
        const maxDni = Math.max('DNI'.length, ...data.map(r => String(r[0]).length));
        const maxFull = Math.max('Apellidos y nombres'.length, ...data.map(r => String(r[1]).length));
        ws['!cols'] = [
          { wch: Math.max(8, maxDni) },
          { wch: Math.min(60, Math.max(15, maxFull)) },
          { wch: 32 },
          { wch: 8 },
          { wch: 8 }
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Estudiantes');
        XLSX.writeFile(wb, 'estudiantes.xlsx');
      };
      if (rows.length > 0) {
        doExportXlsx(rows);
      } else {
        const resp = await fetch(api('/api/estudiantes'));
        const json = await resp.json();
        if (resp.ok && json.ok && Array.isArray(json.data) && json.data.length > 0) {
          doExportXlsx(json.data);
        } else {
          doExportXlsx([]);
        }
      }
    } catch (err) {
      console.error(err);
      try {
        const header = [['DNI','Apellidos y nombres', 'Correo electrónico (opcional)', 'Grado', 'Sección']];
        const ws = XLSX.utils.aoa_to_sheet(header);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Estudiantes');
        XLSX.writeFile(wb, 'estudiantes.xlsx');
      } catch (e) {
        setError('No se pudo exportar a Excel. ¿Está instalada la librería xlsx?');
      }
    }
  };

 return (
    <div className="registrar-estudiantes" data-no-action-modal="true">
      <header className="header-section">
        <h2>Sistema de Registro de Estudiantes</h2>
        <p className="intro-text">
          Registra alumnos de forma individual o carga una plantilla en lote.
        </p>
      </header>

      <section className="card card--create">
        <h3>Crear estudiante</h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="student-dni">DNI</label>
            <input
              id="student-dni"
              type="text"
              value={dni}
              onChange={(event) => setDni(event.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="Documento de identidad"
              inputMode="numeric"
              maxLength={8}
            />
          </div>
          <div className="field">
            <label htmlFor="student-full-name">Apellidos y nombres</label>
            <input
              id="student-full-name"
              type="text"
              value={apellidosNombres}
              onChange={(event) => setApellidosNombres(event.target.value)}
              placeholder="Nombre completo"
            />
          </div>
          <div className="field">
            <label htmlFor="student-email">Correo electrónico (opcional)</label>
            <input
              id="student-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="alumno@correo.com"
              autoComplete="email"
            />
          </div>
          <div className="field">
            <label htmlFor="student-grade">Grado</label>
            <input
              id="student-grade"
              type="text"
              value={grado}
              onChange={(event) => setGrado(event.target.value)}
              placeholder="Opcional · 1.°"
            />
          </div>
          <div className="field">
            <label htmlFor="student-section">Sección</label>
            <input
              id="student-section"
              type="text"
              value={seccion}
              onChange={(event) => setSeccion(event.target.value)}
              placeholder="Opcional · A"
            />
          </div>
        </div>

        {error && <div className="status-error" role="alert">{error}</div>}
        <div className="actions right">
          <button type="button" onClick={crearEstudiante}>Crear estudiante</button>
        </div>
      </section>

      <section className="card card--import">
        <h3>Importar estudiantes</h3>
        <p className="import-description">
          Descarga una plantilla, complétala y súbela en formato Excel.
        </p>
        <div className="template-download">
          <div className="template-copy">
            <strong>Descargar plantilla</strong>
            <span>Incluye las columnas requeridas para registrar estudiantes.</span>
          </div>
          <div className="template-actions">
            <button type="button" className="template-button" onClick={downloadTemplate}>
              <Download size={16} aria-hidden="true" />
              Plantilla Excel
            </button>
          </div>
        </div>
        <div
          className={`file-input${isDragging ? ' is-dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            importFile(event.dataTransfer.files?.[0]);
          }}
        >
          <span className="upload-icon"><Upload size={20} aria-hidden="true" /></span>
          <strong>Arrastra tu archivo aquí</strong>
          <span className="upload-hint">o selecciona un archivo Excel (.xlsx)</span>
          <button type="button" className="file-select-button" onClick={() => fileRef.current?.click()}>
            <FileText size={16} aria-hidden="true" />
            Seleccionar archivo
          </button>
          <input
            type="file"
            accept=".xlsx"
            onChange={(event) => importFile(event.target.files?.[0])}
            ref={fileRef}
          />
        </div>
      </section>


      <section className="card">
        <h3>Exportar datos</h3>
        <div className="actions-row">
          <button type="button" onClick={exportXLSX}>Exportar Excel (.xlsx)</button>
        </div>
      </section>


      {modal.visible && (
        <div className="modal-overlay">
          <div className="modal-card">
            <h4>{modal.type === 'success' ? 'Operación exitosa' : 'Error'}</h4>
            <p>{modal.message}</p>
            <div className="modal-actions">
              <button type="button" onClick={closeModal}>OK</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default RegistrarEstudiantes;
