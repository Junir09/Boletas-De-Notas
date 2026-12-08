import React, { useEffect, useState } from 'react';
import '../assets/css/admin/lista-estudiantes.css';
import { api } from '../api';
import { Trash2, Edit, Save, X, AlertTriangle, Check, Search, KeyRound } from 'lucide-react';
import { ordenarEstudiantesPorGradoSeccion } from './estudiantesOrden';
import { useOperation } from '../OperationContext';
import * as XLSX from 'xlsx';
import { parseStudentGrade } from '../gradeValidation';

function ListaEstudiantes({ onRegister }) {
  const runOperation = useOperation();
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // Modal state
  const [modal, setModal] = useState({ 
    open: false, 
    type: '', // 'confirm', 'success', 'error'
    title: '', 
    message: '',
    onConfirm: null 
  });
  const [modalActionLoading, setModalActionLoading] = useState(false);
  const [copiedEnrollmentCode, setCopiedEnrollmentCode] = useState(false);

  // Filtros
  const [grados, setGrados] = useState([]);
  const [secciones, setSecciones] = useState([]);
  const [filtroGrado, setFiltroGrado] = useState('');
  const [filtroSeccion, setFiltroSeccion] = useState('');
  const [busqueda, setBusqueda] = useState('');

  // Edición
  const [editingDni, setEditingDni] = useState('');
  const [editData, setEditData] = useState({ apellidos: '', nombres: '', email: '', grado: '', seccion: '', grado_id: '', seccion_id: '' });

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError('');
        
        // Cargar estudiantes
        const resp = await fetch(api('/api/estudiantes'));
        const json = await resp.json();
        if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
          throw new Error(json.error || 'Error al cargar estudiantes');
        }
        setData(json.data);

        // Cargar grados
        const respGrados = await fetch(api('/api/grados'));
        const jsonGrados = await respGrados.json();
        if (!respGrados.ok || !jsonGrados.ok || !Array.isArray(jsonGrados.data)) {
          throw new Error(jsonGrados.error || 'Error al cargar grados');
        }
        setGrados(jsonGrados.data);

        // Cargar secciones
        const respSecciones = await fetch(api('/api/secciones'));
        const jsonSecciones = await respSecciones.json();
        if (!respSecciones.ok || !jsonSecciones.ok || !Array.isArray(jsonSecciones.data)) {
          throw new Error(jsonSecciones.error || 'Error al cargar secciones');
        }
        setSecciones(jsonSecciones.data);

      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const refreshData = async () => {
    const resp = await fetch(api('/api/estudiantes'));
    const json = await resp.json();
    if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || 'No se pudo actualizar la lista de estudiantes');
    }
    setData(json.data);
    setError('');
  };

  const generarCodigoRegistro = async (student) => {
    setModalActionLoading(true);
    setCopiedEnrollmentCode(false);
    try {
      const response = await fetch(api(`/api/estudiantes/${encodeURIComponent(student.dni)}/codigo-registro`), {
        method: 'POST'
      });
      const result = await response.json();
      if (!response.ok || !result.ok || !result.code) {
        throw new Error(result.error || 'No se pudo generar el código institucional.');
      }
      setModal({
        open: true,
        type: 'code',
        title: 'Código institucional generado',
        message: 'Entrega este código al estudiante en persona. No tiene fecha de vencimiento y dejará de funcionar al usarse. Si generas otro, el anterior dejará de funcionar.',
        code: result.code,
        onConfirm: () => setModal((current) => ({ ...current, open: false }))
      });
    } catch (requestError) {
      setModal({
        open: true,
        type: 'error',
        title: 'No se pudo generar el código',
        message: requestError.message || 'Intenta nuevamente.',
        onConfirm: () => setModal((current) => ({ ...current, open: false }))
      });
    } finally {
      setModalActionLoading(false);
    }
  };

  const copiarCodigoRegistro = async () => {
    try {
      await navigator.clipboard.writeText(String(modal.code || ''));
      setCopiedEnrollmentCode(true);
    } catch {
      setModal((current) => ({
        ...current,
        copyError: 'No se pudo copiar. Selecciona el código para copiarlo manualmente.'
      }));
    }
  };

  const exportarCodigosInstitucionales = async () => {
    try {
      const response = await fetch(api('/api/estudiantes/codigos-registro/exportar'), {
        method: 'POST'
      });
      const result = await response.json();
      if (!response.ok || !result.ok || !Array.isArray(result.data)) {
        throw new Error(result.error || 'No se pudieron generar los códigos institucionales.');
      }

      if (result.data.length === 0) {
        setModal({
          open: true,
          type: 'error',
          title: 'No hay códigos nuevos para exportar',
          message: 'No hay estudiantes sin correo para generar códigos institucionales.',
          onConfirm: () => setModal((current) => ({ ...current, open: false }))
        });
        return;
      }

      const worksheet = XLSX.utils.json_to_sheet(result.data.map((student) => ({
        DNI: student.dni,
        Apellidos: student.apellidos,
        Nombres: student.nombres,
        Grado: student.grado,
        Sección: student.seccion,
        'Código institucional': student.code
      })));
      worksheet['!cols'] = [
        { wch: 12 },
        { wch: 24 },
        { wch: 24 },
        { wch: 12 },
        { wch: 12 },
        { wch: 24 }
      ];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Códigos institucionales');
      XLSX.writeFile(workbook, 'codigos_institucionales_estudiantes.xlsx');

      setModal({
        open: true,
        type: 'success',
        title: 'Códigos exportados',
        message: `Se exportaron ${result.generated} códigos. Se reemplazaron ${result.replaced || 0} códigos anteriores; dejaron de funcionar. Guarda el Excel de forma segura: los códigos no se pueden volver a consultar.`,
        onConfirm: () => setModal((current) => ({ ...current, open: false }))
      });
    } catch (requestError) {
      setModal({
        open: true,
        type: 'error',
        title: 'No se pudieron exportar los códigos',
        message: requestError.message || 'Intenta nuevamente.',
        onConfirm: () => setModal((current) => ({ ...current, open: false }))
      });
    }
  };

  // Filtrado local
  const normalizarTexto = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const textoBusqueda = normalizarTexto(busqueda.trim());
  const filteredData = ordenarEstudiantesPorGradoSeccion(data.filter(e => {
    if (filtroGrado && String(e.grado) !== String(filtroGrado)) return false;
    if (filtroSeccion && e.seccion !== filtroSeccion) return false;
    if (textoBusqueda) {
      const datosEstudiante = normalizarTexto([e.dni, e.apellidos, e.nombres, e.email].filter(Boolean).join(' '));
      if (!datosEstudiante.includes(textoBusqueda)) return false;
    }
    return true;
  }));

  // Eliminar un estudiante
  const handleDelete = (student) => {
    const nombre = `${student.apellidos || ''} ${student.nombres || ''}`.trim();
    setModal({
      open: true,
      type: 'confirm',
      title: 'Confirmar eliminación',
      message: `¿Deseas eliminar a ${nombre || `DNI ${student.dni}`}? Esta acción no se puede deshacer.`,
      onConfirm: () => runOperation('Eliminando estudiante…', () => executeDelete(student.dni))
    });
  };

  const executeDelete = async (dni) => {
    setModalActionLoading(true);
    try {
      const resp = await fetch(api(`/api/estudiantes/${dni}`), { method: 'DELETE' });
      const json = await resp.json();
      if (resp.ok && json.ok) {
        setData(prev => prev.filter(e => e.dni !== dni));
        setModal({
          open: true,
          type: 'success',
          title: 'Estudiante eliminado',
          message: 'El estudiante ha sido eliminado correctamente.',
          onConfirm: () => setModal(prev => ({ ...prev, open: false }))
        });
      } else {
        setModal({
          open: true,
          type: 'error',
          title: 'Error',
          message: json.error || 'Error al eliminar estudiante',
          onConfirm: () => setModal(prev => ({ ...prev, open: false }))
        });
      }
    } catch (e) {
      setModal({
        open: true,
        type: 'error',
        title: 'Error de conexión',
        message: e.message,
        onConfirm: () => setModal(prev => ({ ...prev, open: false }))
      });
    } finally {
      setModalActionLoading(false);
    }
  };

  // Eliminar masivo
  const handleBulkDelete = (deleteAll = false) => {
    if (deleteAll && data.length === 0) return;
    if (!deleteAll && !filtroGrado && !filtroSeccion) return;

    let msg = deleteAll
      ? `¿Estás seguro de eliminar los ${data.length} estudiantes registrados, sin importar los filtros actuales?`
      : '¿Estás seguro de eliminar TODOS los estudiantes ';
    if (!deleteAll && filtroGrado && filtroSeccion) msg += `del grado ${filtroGrado}° sección ${filtroSeccion}?`;
    else if (!deleteAll && filtroGrado) msg += `del grado ${filtroGrado}° (todas las secciones)?`;
    else if (!deleteAll && filtroSeccion) msg += `de la sección ${filtroSeccion} (todos los grados)?`;

    msg += ' Esta acción es irreversible.';

    setModal({
      open: true,
      type: 'confirm',
      title: deleteAll ? '¿Eliminar todos los estudiantes?' : '¿Eliminación Masiva?',
      message: msg,
      onConfirm: () => runOperation(
        deleteAll ? 'Eliminando todos los estudiantes…' : 'Eliminando estudiantes filtrados…',
        () => executeBulkDelete(deleteAll)
      )
    });
  };

  const executeBulkDelete = async (deleteAll = false) => {
    let deletionSucceeded = false;
    setModalActionLoading(true);
    try {
      const query = new URLSearchParams();
      if (deleteAll) {
        query.set('all', 'true');
      } else {
        if (filtroGrado) query.append('grado', filtroGrado);
        if (filtroSeccion) query.append('seccion', filtroSeccion);
      }

      const resp = await fetch(api(`/api/estudiantes-masivo?${query.toString()}`), { method: 'DELETE' });
      
      const text = await resp.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch (err) {
        if (text.trim().startsWith('<')) {
          throw new Error('El servidor no reconoce la nueva ruta. Por favor, REINICIE el servidor backend (node/nodemon).');
        }
        throw new Error('Respuesta inválida del servidor: ' + text.substring(0, 50));
      }
      
      if (resp.ok && json.ok) {
        deletionSucceeded = true;
        if (deleteAll) {
          setData([]);
        } else {
          setData((current) => current.filter((student) => (
            (filtroGrado && String(student.grado) !== String(filtroGrado))
            || (filtroSeccion && String(student.seccion) !== String(filtroSeccion))
          )));
        }
        await refreshData();
        setModal({
          open: true,
          type: 'success',
          title: 'Eliminación completada',
          message: `Se eliminaron ${json.affected || 0} estudiantes.`,
          onConfirm: () => setModal(prev => ({ ...prev, open: false }))
        });
      } else {
        setModal({
          open: true,
          type: 'error',
          title: 'Error',
          message: json.error || 'Error al eliminar estudiantes',
          onConfirm: () => setModal(prev => ({ ...prev, open: false }))
        });
      }
    } catch (e) {
      setModal({
        open: true,
        type: 'error',
        title: deletionSucceeded ? 'Lista desactualizada' : 'Error de conexión',
        message: e.message || (deletionSucceeded
          ? 'Se eliminaron los registros, pero no se pudo actualizar la lista.'
          : 'No se pudo completar la eliminación.'),
        onConfirm: () => setModal(prev => ({ ...prev, open: false }))
      });
    } finally {
      setModalActionLoading(false);
    }
  };

  // Iniciar edición
  const handleEdit = (student) => {
    setEditingDni(student.dni);
    setEditData({
      apellidos: student.apellidos || '',
      nombres: student.nombres || '',
      email: student.email || '',
      grado: student.grado || '',
      seccion: student.seccion || '',
      grado_id: student.grado_id || '',
      seccion_id: student.seccion_id || ''
    });
  };

  const handleCancelEdit = () => {
    setEditingDni('');
    setEditData({ apellidos: '', nombres: '', email: '', grado: '', seccion: '', grado_id: '', seccion_id: '' });
  };

  const handleSaveEdit = async () => {
    let updateSucceeded = false;
    try {
      const resp = await fetch(api(`/api/estudiantes/${editingDni}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editData)
      });
      const json = await resp.json();
      if (resp.ok && json.ok) {
        updateSucceeded = true;
        setData((current) => current.map((student) => (
          String(student.dni) === String(editingDni)
            ? { ...student, ...editData }
            : student
        )));
        handleCancelEdit();
        await refreshData();
        setModal({
          open: true,
          type: 'success',
          title: 'Estudiante actualizado',
          message: 'Los datos del estudiante se han actualizado correctamente.',
          onConfirm: () => setModal(prev => ({ ...prev, open: false }))
        });
      } else {
        setModal({
          open: true,
          type: 'error',
          title: 'Error',
          message: json.error || 'Error al actualizar estudiante',
          onConfirm: () => setModal(prev => ({ ...prev, open: false }))
        });
      }
    } catch (e) {
      setModal({
        open: true,
        type: 'error',
        title: updateSucceeded ? 'Lista desactualizada' : 'Error de conexión',
        message: e.message || (updateSucceeded
          ? 'Los cambios se guardaron, pero no se pudo actualizar la lista.'
          : 'No se pudieron guardar los cambios.'),
        onConfirm: () => setModal(prev => ({ ...prev, open: false }))
      });
    }
  };

  return (
    <div className="lista-estudiantes" data-no-action-modal="true">
      <header className="student-list-heading">
        <h2>Lista de estudiantes</h2>
      </header>
      
      {/* Barra de herramientas / Filtros */}
      <div className="toolbar">
        <div className="filters">
          <label className="search-field">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={busqueda}
              onChange={(event) => setBusqueda(event.target.value)}
              placeholder="Buscar por DNI o nombre"
              aria-label="Buscar por DNI o nombre"
            />
          </label>
          <select
            value={filtroGrado}
            onChange={event => setFiltroGrado(event.target.value)}
            aria-label="Filtrar por grado"
          >
            <option value="">Todos los grados</option>
            {grados.map(g => (
              <option key={g.id} value={g.nombre}>{g.nombre}</option>
            ))}
          </select>
          <select
            value={filtroSeccion}
            onChange={event => setFiltroSeccion(event.target.value)}
            aria-label="Filtrar por sección"
          >
            <option value="">Todas las secciones</option>
            {secciones.map(s => (
              <option key={s.id} value={s.nombre}>{s.nombre}</option>
            ))}
          </select>
        </div>
        <div className="toolbar-actions">
          {(filtroGrado || filtroSeccion) && !textoBusqueda && (
            <button className="btn-bulk-delete" onClick={handleBulkDelete} title="Eliminar estudiantes del grado o sección seleccionados">
              <Trash2 size={16} aria-hidden="true" />
              Eliminar filtrados
            </button>
          )}
          {data.length > 0 && (
            <button
              className="btn-bulk-delete"
              onClick={() => handleBulkDelete(true)}
              title="Eliminar todos los estudiantes registrados"
            >
              <Trash2 size={16} aria-hidden="true" />
              Eliminar todos
            </button>
          )}
          {data.some((student) => !String(student.email || '').trim()) && (
            <button
              className="btn-export-enrollment-codes"
              onClick={() => runOperation('Generando códigos y preparando Excel…', exportarCodigosInstitucionales)}
              title="Generar y descargar los códigos para estudiantes sin correo"
            >
              <KeyRound size={16} aria-hidden="true" />
              Exportar códigos
            </button>
          )}
          <button className="btn-register-student" onClick={onRegister}>
            <span aria-hidden="true">+</span>
            Registrar estudiante
          </button>
        </div>
      </div>

      {loading && <p>Cargando...</p>}
      {error && <p className="status-error">Error: {error}</p>}
      
      {!loading && !error && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>DNI</th>
                <th>Apellidos</th>
                <th>Nombres</th>
                <th>Correo electrónico</th>
                <th>Grado</th>
                <th>Sección</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filteredData.map((e) => {
                const isEditing = editingDni === e.dni;
                return (
                  <tr key={e.dni} className={isEditing ? 'editing-row' : ''}>
                    <td>{e.dni}</td>
                    
                    {/* Apellidos */}
                    <td>
                      {isEditing ? (
                        <input 
                          className="edit-input"
                          value={editData.apellidos}
                          onChange={ev => setEditData({...editData, apellidos: ev.target.value})}
                        />
                      ) : e.apellidos}
                    </td>

                    {/* Nombres */}
                    <td>
                      {isEditing ? (
                        <input 
                          className="edit-input"
                          value={editData.nombres}
                          onChange={ev => setEditData({...editData, nombres: ev.target.value})}
                        />
                      ) : e.nombres}
                    </td>

                    <td>
                      {isEditing ? (
                        <input
                          className="edit-input"
                          type="email"
                          value={editData.email}
                          onChange={(event) => setEditData({ ...editData, email: event.target.value })}
                          aria-label={`Correo de ${e.apellidos} ${e.nombres}`}
                        />
                      ) : (e.email || <span className="badge-sin-asignar">Sin correo</span>)}
                    </td>

                    {/* Grado */}
                    <td>
                      {isEditing ? (
                        <select 
                          className="edit-input"
                          value={editData.grado_id || ''} 
                          onChange={ev => {
                             const gid = Number(ev.target.value);
                             // Encontrar nombre para visualización si es necesario, aunque el backend prioriza ID
                             const gObj = grados.find(g => g.id === gid);
                             setEditData({
                               ...editData, 
                               grado_id: gid || '', 
                               grado: gObj ? gObj.nombre : ''
                             });
                          }}
                        >
                          <option value="">-</option>
                          {grados
                            .filter((grade) => parseStudentGrade(grade.nombre) !== null)
                            .map((grade) => <option key={grade.id} value={grade.id}>{grade.nombre}</option>)}
                        </select>
                      ) : (
                        e.grado ? <span className="badge-grado">{String(e.grado).includes('°') ? e.grado : `${e.grado}°`}</span> : <span className="badge-sin-asignar">Sin asignar</span>
                      )}
                    </td>

                    {/* Sección */}
                    <td>
                      {isEditing ? (
                        <select 
                          className="edit-input"
                          value={editData.seccion_id || ''} 
                          onChange={ev => {
                            const sid = Number(ev.target.value);
                            const sObj = secciones.find(s => s.id === sid);
                            setEditData({
                              ...editData, 
                              seccion_id: sid || '', 
                              seccion: sObj ? sObj.nombre : ''
                            });
                          }}
                        >
                          <option value="">-</option>
                          {secciones.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                        </select>
                      ) : (
                        e.seccion ? <span className="badge-seccion">{e.seccion}</span> : <span className="badge-sin-asignar">Sin asignar</span>
                      )}
                    </td>

                    {/* Acciones */}
                    <td>
                      <div className="actions-cell">
                        {isEditing ? (
                          <>
                            <button className="btn-icon btn-save" onClick={() => runOperation('Guardando estudiante…', handleSaveEdit)} title="Guardar">
                              <Save size={18} />
                            </button>
                            <button className="btn-icon btn-cancel" onClick={handleCancelEdit} title="Cancelar">
                              <X size={18} />
                            </button>
                          </>
                        ) : (
                          <>
                            {!String(e.email || '').trim() && (
                              <button
                                className="btn-icon btn-enrollment"
                                onClick={() => runOperation('Generando código de registro…', () => generarCodigoRegistro(e))}
                                title="Generar código institucional de registro"
                                aria-label={`Generar código de registro para ${e.apellidos} ${e.nombres}`}
                                disabled={modalActionLoading}
                              >
                                <KeyRound size={18} />
                              </button>
                            )}
                            <button className="btn-icon btn-edit" onClick={() => handleEdit(e)} title="Editar">
                              <Edit size={18} />
                            </button>
                            <button className="btn-icon btn-delete" onClick={() => handleDelete(e)} title="Eliminar" aria-label={`Eliminar a ${e.apellidos} ${e.nombres}`}>
                              <Trash2 size={18} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredData.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty-state">No hay estudiantes que coincidan con los filtros de búsqueda.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL */}
      {modal.open && (
        <div className="lista-estudiantes-modal-overlay">
          <div
            className="lista-estudiantes-modal-card"
            role={modal.type === 'confirm' ? 'alertdialog' : 'dialog'}
            aria-modal="true"
            aria-labelledby="student-modal-title"
            aria-describedby="student-modal-message"
          >
            <div className={`lista-estudiantes-modal-icon ${modal.type}`}>
              {(modal.type === 'success' || modal.type === 'code') && <Check size={32} />}
              {(modal.type === 'error' || modal.type === 'confirm') && <AlertTriangle size={32} />}
            </div>
            <h3 id="student-modal-title">{modal.title}</h3>
            <p id="student-modal-message">{modal.message}</p>
            {modal.code && (
              <div className="student-enrollment-code">
                <strong>{modal.code}</strong>
                <button type="button" onClick={copiarCodigoRegistro}>
                  {copiedEnrollmentCode ? 'Copiado' : 'Copiar código'}
                </button>
                {modal.copyError && <small role="status">{modal.copyError}</small>}
              </div>
            )}
            <div className="lista-estudiantes-modal-actions">
              {modal.type === 'confirm' ? (
                <>
                  <button className="btn-secondary" onClick={() => setModal(prev => ({ ...prev, open: false }))} disabled={modalActionLoading}>Cancelar</button>
                  <button
                    className="btn-danger"
                    onClick={modal.onConfirm}
                    disabled={modalActionLoading}
                  >
                    {modalActionLoading ? 'Eliminando…' : 'Eliminar'}
                  </button>
                </>
              ) : (
                <button className="btn-primary" onClick={modal.onConfirm}>Aceptar</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ListaEstudiantes;