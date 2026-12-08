import React, { useCallback, useEffect, useState } from 'react';
import '../assets/css/admin/lista-docentes.css';
import { api } from '../api';
import { Edit, Trash2, XCircle, MoreVertical, UserPlus, AlertTriangle, Check, Info, Search, KeyRound } from 'lucide-react';
import { useOperation } from '../OperationContext';

function ListaDocentes({ onRegister }) {
  const runOperation = useOperation();
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [modal, setModal] = useState({ visible: false, dni: '', cursos: [], selectedIds: [], error: '' });
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [confirmActionLoading, setConfirmActionLoading] = useState(false);
  const [passwordModal, setPasswordModal] = useState({
    open: false,
    dni: '',
    nombre: '',
    password: '',
    error: '',
    loading: false
  });
  
  // Modal de confirmación/alerta
  const [confirmModal, setConfirmModal] = useState({ 
    open: false, 
    type: '', // 'confirm', 'success', 'error'
    title: '', 
    message: '',
    onConfirm: null 
  });

  const [asignadosByDni, setAsignadosByDni] = useState({});
  const [loadingByDni, setLoadingByDni] = useState({});
  const [editingDni, setEditingDni] = useState('');
  const [editData, setEditData] = useState({ nombre: '', descripcion: '' });
  const [menuAbierto, setMenuAbierto] = useState(null);

  const cargarDocentes = useCallback(async () => {
    const resp = await fetch(api('/api/docentes'));
    const json = await resp.json();
    if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || 'Error al cargar docentes');
    }
    setData(json.data);
    setError('');
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError('');
        await cargarDocentes();
      } catch (e) {
        setError(e.message || 'Error al cargar docentes');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [cargarDocentes]);

  const toggleMenu = (dni) => {
    setMenuAbierto(menuAbierto === dni ? null : dni);
  };

  const cerrarMenu = () => {
    setMenuAbierto(null);
  };

  const abrirModalAsignar = async (dni) => {
    try {
      setModal({ visible: true, dni, cursos: [], selectedIds: [], error: '' });
      const resp = await fetch(api('/api/cursos/disponibles'));
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
        throw new Error(json.error || 'Error al cargar cursos disponibles');
      }
      const list = json.data;
      setModal({ visible: true, dni, cursos: list, selectedIds: [], error: '' });
    } catch (e) {
      setModal({ visible: true, dni, cursos: [], selectedIds: [], error: e.message });
    }
  };

  const cerrarModal = () => setModal({ visible: false, dni: '', cursos: [], selectedIds: [], error: '' });

  const asignarUno = async (cid) => {
    const dni = modal.dni;
    const id = Number(cid || 0);
    if (!dni || !id) return;
    setAssignmentSaving(true);
    try {
      const resp = await fetch(api('/api/asignaciones'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni, curso_id: id })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) throw new Error(json.error || 'Error al asignar');
      const course = modal.cursos.find((item) => Number(item.id) === id);
      if (course) {
        setAsignadosByDni((current) => ({
          ...current,
          [dni]: [
            ...(current[dni] || []).filter((item) => Number(item.id) !== id),
            course
          ]
        }));
      }
      await cargarDocentes();
      await cargarAsignados(dni);
      const r2 = await fetch(api('/api/cursos/disponibles'));
      const j2 = await r2.json();
      if (!r2.ok || !j2.ok || !Array.isArray(j2.data)) {
        throw new Error(j2.error || 'No se pudieron actualizar los cursos disponibles');
      }
      const list = j2.data;
      setModal(m => ({ ...m, cursos: list }));
      try { window.dispatchEvent(new Event('cursos-updated')); } catch (_) {}
    } catch (e) {
      setModal(m => ({ ...m, error: e.message }));
    } finally {
      setAssignmentSaving(false);
    }
  };

  const confirmarAsignacionMultiple = async () => {
    const dni = modal.dni;
    const ids = Array.isArray(modal.selectedIds) ? modal.selectedIds.filter(Boolean) : [];
    if (!dni || ids.length === 0) return;
    const assignedIds = [];
    setAssignmentSaving(true);
    try {
      for (const cid of ids) {
        const resp = await fetch(api('/api/asignaciones'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dni, curso_id: cid })
        });
        const json = await resp.json();
        if (!resp.ok || !json.ok) throw new Error(json.error || 'Error al asignar');
        assignedIds.push(Number(cid));
        const course = modal.cursos.find((item) => Number(item.id) === Number(cid));
        if (course) {
          setAsignadosByDni((current) => ({
            ...current,
            [dni]: [
              ...(current[dni] || []).filter((item) => Number(item.id) !== Number(cid)),
              course
            ]
          }));
        }
      }
      await cargarDocentes();
      if (!(await cargarAsignados(dni))) return;
      cerrarModal();
      try { window.dispatchEvent(new Event('cursos-updated')); } catch (_) {}
    } catch (e) {
      let errorMessage = e.message || 'No se pudieron asignar todos los cursos';
      if (assignedIds.length > 0) {
        try {
          await cargarDocentes();
        } catch (refreshError) {
          errorMessage = `${errorMessage}. ${refreshError.message || 'No se pudo actualizar la lista de docentes'}`;
        }
        await cargarAsignados(dni);
        try { window.dispatchEvent(new Event('cursos-updated')); } catch (_) {}
      }
      setModal(m => ({ ...m, error: errorMessage }));
    } finally {
      setAssignmentSaving(false);
    }
  };

  const iniciarEdicion = (row) => {
    setEditingDni(row.dni);
    setEditData({ nombre: row.nombre || '', descripcion: row.descripcion || '' });
  };

  const cancelarEdicion = () => {
    setEditingDni('');
    setEditData({ nombre: '', descripcion: '' });
  };

  const guardarDocente = async () => {
    const d = String(editingDni || '').trim();
    if (!d) return;
    const body = {};
    if (editData.nombre && editData.nombre.trim()) body.nombre = editData.nombre.trim();
    if (typeof editData.descripcion === 'string') body.descripcion = editData.descripcion.trim();
    if (Object.keys(body).length === 0) return;
    try {
      const resp = await fetch(api(`/api/docentes/${encodeURIComponent(d)}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setConfirmModal({
          open: true,
          type: 'error',
          title: 'No se pudieron guardar los cambios',
          message: json.error || 'Inténtalo nuevamente.',
          onConfirm: () => setConfirmModal(current => ({ ...current, open: false }))
        });
        return;
      }
      setData((current) => current.map((docente) => (
        String(docente.dni) === d ? { ...docente, ...body } : docente
      )));
      cancelarEdicion();
      await cargarDocentes();
    } catch (requestError) {
      setConfirmModal({
        open: true,
        type: 'error',
        title: 'Error al guardar',
        message: requestError.message || 'No se pudo conectar al servidor.',
        onConfirm: () => setConfirmModal(current => ({ ...current, open: false }))
      });
    }
  };

  const abrirGestionCredenciales = (docente) => {
    setPasswordModal({
      open: true,
      dni: docente.dni,
      nombre: docente.nombre || '',
      password: '',
      error: '',
      loading: false
    });
  };

  const guardarNuevaPassword = async () => {
    const newPassword = passwordModal.password.trim();
    if (!newPassword) {
      setPasswordModal(current => ({ ...current, error: 'Ingresa la nueva contraseña' }));
      return;
    }

    setPasswordModal(current => ({ ...current, loading: true, error: '' }));
    try {
      const response = await fetch(api(`/api/docentes/${encodeURIComponent(passwordModal.dni)}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: newPassword })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setPasswordModal(current => ({
          ...current,
          loading: false,
          error: result.error || 'No se pudo actualizar la contraseña'
        }));
        return;
      }

      setPasswordModal({ open: false, dni: '', nombre: '', password: '', error: '', loading: false });
      setConfirmModal({
        open: true,
        type: 'success',
        title: 'Credenciales actualizadas',
        message: 'La contraseña del docente se actualizó correctamente.',
        onConfirm: () => setConfirmModal(current => ({ ...current, open: false }))
      });
    } catch (requestError) {
      setPasswordModal(current => ({
        ...current,
        loading: false,
        error: requestError.message || 'No se pudo conectar al servidor'
      }));
    }
  };

  const eliminarDocente = (docente) => {
    setConfirmModal({
      open: true,
      type: 'confirm',
      title: 'Confirmar eliminación',
      message: `¿Deseas eliminar a ${docente.nombre || docente.dni}? También se quitarán sus asignaciones.`,
      onConfirm: () => executeDelete(docente.dni)
    });
  };

  const executeDelete = async (dni) => {
    setConfirmActionLoading(true);
    try {
      const resp = await fetch(api(`/api/docentes/${encodeURIComponent(dni)}`), { method: 'DELETE' });
      const json = await resp.json();
      if (resp.ok && json.ok) {
        if (editingDni === dni) cancelarEdicion();
        setData((current) => current.filter((docente) => String(docente.dni) !== String(dni)));
        await cargarDocentes();
        try { window.dispatchEvent(new Event('cursos-updated')); } catch (_) {}
        
        setConfirmModal({
          open: true,
          type: 'success',
          title: 'Docente eliminado',
          message: 'El docente ha sido eliminado correctamente.',
          onConfirm: () => setConfirmModal(prev => ({ ...prev, open: false }))
        });
      } else {
        setConfirmModal({
          open: true,
          type: 'error',
          title: 'Error',
          message: json.error || 'Error al eliminar docente',
          onConfirm: () => setConfirmModal(prev => ({ ...prev, open: false }))
        });
      }
    } catch (e) {
      setConfirmModal({
        open: true,
        type: 'error',
        title: 'Error de conexión',
        message: e.message,
        onConfirm: () => setConfirmModal(prev => ({ ...prev, open: false }))
      });
    } finally {
      setConfirmActionLoading(false);
    }
  };

  const cargarAsignados = async (dni) => {
    try {
      setLoadingByDni(s => ({ ...s, [dni]: true }));
      const resp = await fetch(api(`/api/docentes/${dni}/cursos`));
      const json = await resp.json();
      if (!resp.ok || !json.ok || !Array.isArray(json.data)) {
        throw new Error(json.error || 'No se pudieron cargar los cursos asignados');
      }
      setAsignadosByDni(m => ({ ...m, [dni]: json.data }));
      return true;
    } catch (error) {
      setConfirmModal({
        open: true,
        type: 'error',
        title: 'No se pudieron actualizar los cursos',
        message: error.message || 'Inténtalo nuevamente.',
        onConfirm: () => setConfirmModal(current => ({ ...current, open: false }))
      });
      return false;
    } finally {
      setLoadingByDni(s => ({ ...s, [dni]: false }));
    }
  };

  const cerrarAsignados = (dni) => {
    setAsignadosByDni(m => {
      const next = { ...m };
      delete next[dni];
      return next;
    });
  };

  const quitarAsignacionX = async (dni, cursoId) => {
    try {
      const resp = await fetch(api('/api/asignaciones'), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni, curso_id: Number(cursoId) })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) throw new Error(json.error || 'No se pudo quitar asignación');
      setAsignadosByDni(m => ({ ...m, [dni]: (m[dni] || []).filter(c => c.id !== cursoId) }));
      await cargarDocentes();
      try { window.dispatchEvent(new Event('cursos-updated')); } catch (_) {}
    } catch (e) {
      setConfirmModal({
        open: true,
        type: 'error',
        title: 'No se pudo quitar el curso',
        message: e.message || 'Inténtalo nuevamente.',
        onConfirm: () => setConfirmModal(current => ({ ...current, open: false }))
      });
    }
  };

  const normalizarTexto = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const textoBusqueda = normalizarTexto(busqueda.trim());
  const filteredData = data.filter((docente) => (
    !textoBusqueda || normalizarTexto(`${docente.dni || ''} ${docente.nombre || ''}`).includes(textoBusqueda)
  ));
  const formatearNombreCurso = (nombre) => String(nombre || '')
    .replace(/\bmatematicas\b/gi, 'Matemáticas');

  return (
    <div className="lista-docentes" data-no-action-modal="true">
      <header className="teacher-list-heading">
        <h2>Lista de docentes</h2>
        <p>Consulta, edita y administra los cursos y credenciales del personal docente.</p>
      </header>
      <div className="teacher-list-toolbar">
        <label className="teacher-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={busqueda}
            onChange={(event) => setBusqueda(event.target.value)}
            placeholder="Buscar por DNI o nombre"
            aria-label="Buscar por DNI o nombre"
          />
        </label>
        <button type="button" className="btn-register-teacher" onClick={onRegister}>
          <span aria-hidden="true">+</span>
          Registrar docente
        </button>
      </div>
      {loading && <p>Cargando...</p>}
      {error && <p className="status-error">Error: {error}</p>}
      {!loading && !error && (
        <div className="table-wrap">
          <table className="table">
            <colgroup>
              <col className="column-dni" />
              <col className="column-name" />
              <col className="column-description" />
              <col className="column-courses" />
              <col className="column-actions" />
            </colgroup>
            <thead>
              <tr>
                <th>DNI</th>
                <th>NOMBRE COMPLETO</th>
                <th>DESCRIPCIÓN</th>
                <th>CURSOS</th>
                <th className="actions-heading">ACCIONES</th>
              </tr>
            </thead>
            <tbody>
              {filteredData.map((d) => (
                <tr key={d.dni}>
                  <td>{d.dni}</td>
                  <td>
                    {editingDni === d.dni ? (
                      <input
                        className="edit-input"
                        aria-label="Editar nombre completo"
                        value={editData.nombre}
                        onChange={event => setEditData({ ...editData, nombre: event.target.value })}
                      />
                    ) : <span className="teacher-name">{d.nombre}</span>}
                  </td>
                  <td>
                    {editingDni === d.dni ? (
                      <input
                        className="edit-input"
                        aria-label="Editar descripción"
                        value={editData.descripcion}
                        onChange={event => setEditData({ ...editData, descripcion: event.target.value })}
                      />
                    ) : d.descripcion ? (
                      d.descripcion
                    ) : (
                      <span className="empty-description">Sin descripción</span>
                    )}
                  </td>
                  <td>
                    {Array.isArray(asignadosByDni[d.dni]) ? (
                      <div className="inline-actions teacher-assigned-courses">
                        {asignadosByDni[d.dni].length > 0 ? (
                          asignadosByDni[d.dni].map(c => (
                            <span key={c.id}>
                              {formatearNombreCurso(c.nombre)}
                              <button
                                type="button"
                                onClick={() => runOperation('Quitando curso del docente…', () => quitarAsignacionX(d.dni, c.id))}
                                title={`Quitar ${formatearNombreCurso(c.nombre)} de ${d.nombre}`}
                                aria-label={`Quitar ${formatearNombreCurso(c.nombre)} de ${d.nombre}`}
                              >
                                <XCircle size={14} />
                              </button>
                            </span>
                          ))
                        ) : (
                          <span className="empty-courses">Sin cursos asignados</span>
                        )}
                      </div>
                    ) : (
                      <div className="inline-actions">
                        <span className={d.cursos && d.cursos.trim() ? 'teacher-courses' : 'empty-courses'}>
                          {(d.cursos && d.cursos.trim())
                            ? formatearNombreCurso(d.cursos)
                            : 'Sin cursos asignados'}
                        </span>
                        {(d.cursos && d.cursos.trim()) && (
                          <button
                            type="button"
                            onClick={() => runOperation('Cargando cursos asignados…', () => cargarAsignados(d.dni))}
                            disabled={!!loadingByDni[d.dni]}
                            title={loadingByDni[d.dni] ? 'Cargando cursos asignados' : `Gestionar cursos de ${d.nombre}`}
                            aria-label={loadingByDni[d.dni] ? 'Cargando cursos asignados' : `Gestionar cursos de ${d.nombre}`}
                          >
                            <Edit size={16} />
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    {editingDni === d.dni ? (
                      <div className="edit-actions">
                        <button type="button" onClick={() => runOperation('Guardando docente…', guardarDocente)} className="btn-save" title="Guardar cambios del docente">Guardar</button>
                        <button type="button" onClick={cancelarEdicion} className="btn-cancel" title="Descartar cambios">Cancelar</button>
                      </div>
                    ) : (
                      <div className="dropdown-wrapper">
                        <button
                          type="button"
                          className="btn-menu"
                          onClick={() => toggleMenu(d.dni)}
                          title={`Acciones de ${d.nombre}`}
                          aria-label={`Acciones de ${d.nombre}`}
                          aria-expanded={menuAbierto === d.dni}
                        >
                          <MoreVertical size={18} />
                        </button>
                        {menuAbierto === d.dni && (
                          <>
                            <div className="dropdown-backdrop" onClick={cerrarMenu}></div>
                            <div className="dropdown-menu-inline">
                          <button
                            type="button"
                            title={`Editar datos de ${d.nombre}`}
                            onClick={() => { iniciarEdicion(d); cerrarMenu(); }}
                          >
                                <Edit size={16} />
                            <span>Editar datos</span>
                              </button>
                          <button
                            type="button"
                            title={`Gestionar cursos asignados de ${d.nombre}`}
                            onClick={() => {
                              cerrarMenu();
                              runOperation('Cargando cursos disponibles…', () => abrirModalAsignar(d.dni));
                            }}
                          >
                                <UserPlus size={16} />
                            <span>Gestionar cursos</span>
                          </button>
                          {Array.isArray(asignadosByDni[d.dni]) && (
                            <button
                              type="button"
                              title="Cerrar gestión de cursos"
                              onClick={() => {
                                cerrarMenu();
                                cerrarAsignados(d.dni);
                              }}
                            >
                              <XCircle size={16} />
                              <span>Cerrar gestión de cursos</span>
                            </button>
                          )}
                          <button
                            type="button"
                            title={`Cambiar contraseña de ${d.nombre}`}
                            onClick={() => { abrirGestionCredenciales(d); cerrarMenu(); }}
                          >
                            <KeyRound size={16} />
                            <span>Gestionar credenciales</span>
                              </button>
                          <button
                            type="button"
                            title={`Eliminar a ${d.nombre}`}
                            onClick={() => { eliminarDocente(d); cerrarMenu(); }}
                            className="btn-danger"
                          >
                                <Trash2 size={16} />
                            <span>Eliminar docente</span>
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {filteredData.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty-state">
                    {data.length === 0 ? 'No hay docentes registrados.' : 'No hay docentes que coincidan con la búsqueda.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL DE ASIGNACIÓN */}
      {modal.visible && (
        <div className="modal-overlay">
          <div className="modal-card">
            <h4>Asignar curso</h4>
            {modal.error && <p className="status-error">{modal.error}</p>}
            {modal.cursos.length > 0 ? (
              <div className="modal-course-list">
                {modal.cursos.map(c => (
                  <div 
                    key={c.id} 
                    className="course-assignment-row"
                    onClick={() => {
                      const isSelected = modal.selectedIds.includes(c.id);
                      setModal(m => {
                        const set = new Set(m.selectedIds);
                        if (!isSelected) set.add(c.id); else set.delete(c.id);
                        return { ...m, selectedIds: Array.from(set) };
                      });
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={modal.selectedIds.includes(c.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setModal(m => {
                          const set = new Set(m.selectedIds);
                          if (checked) set.add(c.id); else set.delete(c.id);
                          return { ...m, selectedIds: Array.from(set) };
                        });
                      }}
                    />
                    <span className="course-assignment-name">{formatearNombreCurso(c.nombre)}</span>
                    <button 
                      type="button" 
                      className="course-assignment-button"
                      disabled={assignmentSaving}
                      title={`Asignar ${formatearNombreCurso(c.nombre)} a ${modal.dni}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        runOperation('Asignando curso al docente…', () => asignarUno(c.id));
                      }}
                    >
                      {assignmentSaving ? 'Asignando…' : 'Asignar'}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p>No hay cursos disponibles</p>
            )}
            <div className="modal-actions">
              <button type="button" onClick={cerrarModal} disabled={assignmentSaving}>Cerrar</button>
              <button type="button" onClick={() => runOperation('Asignando cursos al docente…', confirmarAsignacionMultiple)} disabled={assignmentSaving || !modal.selectedIds || modal.selectedIds.length === 0}>
                {assignmentSaving ? 'Asignando…' : 'Asignar seleccionados'}
              </button>
            </div>
          </div>
        </div>
      )}

      {passwordModal.open && (
        <div className="modal-overlay">
          <form
            className="modal-card credential-modal"
            onSubmit={(event) => {
              event.preventDefault();
              runOperation('Actualizando contraseña…', guardarNuevaPassword);
            }}
          >
            <div className="modal-icon info"><KeyRound size={28} aria-hidden="true" /></div>
            <h4>Gestionar credenciales</h4>
            <p>Establece una nueva contraseña para {passwordModal.nombre || passwordModal.dni}.</p>
            <label htmlFor="teacher-new-password">Nueva contraseña</label>
            <input
              id="teacher-new-password"
              type="password"
              autoComplete="new-password"
              value={passwordModal.password}
              onChange={(event) => setPasswordModal(current => ({
                ...current,
                password: event.target.value,
                error: ''
              }))}
              aria-invalid={Boolean(passwordModal.error)}
              aria-describedby={passwordModal.error ? 'teacher-password-error' : undefined}
            />
            {passwordModal.error && (
              <p id="teacher-password-error" className="status-error" role="alert">
                {passwordModal.error}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setPasswordModal({
                  open: false,
                  dni: '',
                  nombre: '',
                  password: '',
                  error: '',
                  loading: false
                })}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={passwordModal.loading}>
                {passwordModal.loading ? 'Guardando…' : 'Guardar contraseña'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL DE CONFIRMACIÓN/ALERTA */}
      {confirmModal.open && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div className={`modal-icon ${confirmModal.type}`}>
              {confirmModal.type === 'success' && <Check size={32} />}
              {(confirmModal.type === 'error' || confirmModal.type === 'confirm') && <AlertTriangle size={32} />}
              {confirmModal.type === 'info' && <Info size={32} />}
            </div>
            <h4>{confirmModal.title}</h4>
            <p>{confirmModal.message}</p>
            <div className="modal-actions">
              {confirmModal.type === 'confirm' ? (
                <>
                  <button className="btn-secondary" onClick={() => setConfirmModal(prev => ({ ...prev, open: false }))} disabled={confirmActionLoading}>Cancelar</button>
                  <button className="btn-danger" onClick={() => runOperation('Eliminando docente…', confirmModal.onConfirm)} disabled={confirmActionLoading}>
                    {confirmActionLoading ? 'Eliminando…' : 'Confirmar'}
                  </button>
                </>
              ) : (
                <button className="btn-primary" onClick={confirmModal.onConfirm || (() => setConfirmModal(prev => ({ ...prev, open: false })))}>Aceptar</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ListaDocentes;
