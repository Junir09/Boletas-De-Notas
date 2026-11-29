import React, { useEffect, useState } from 'react';
import '../assets/css/admin/lista-docentes.css';
import { api } from '../api';
import { Edit, Trash2, XCircle, MoreVertical, UserPlus, AlertTriangle, Check, Info, Search, KeyRound } from 'lucide-react';

function ListaDocentes({ onRegister }) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [modal, setModal] = useState({ visible: false, dni: '', cursos: [], selectedIds: [], error: '' });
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

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError('');
        const resp = await fetch(api('/api/docentes'));
        const json = await resp.json();
        if (!resp.ok || !json.ok) {
          throw new Error(json.error || 'Error al cargar docentes');
        }
        setData(Array.isArray(json.data) ? json.data : []);
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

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
      if (!resp.ok || !json.ok) throw new Error(json.error || 'Error al cargar cursos disponibles');
      const list = Array.isArray(json.data) ? json.data : [];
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
    try {
      const resp = await fetch(api('/api/asignaciones'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni, curso_id: id })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) throw new Error(json.error || 'Error al asignar');
      // refrescar lista de disponibles dentro del modal
      const r2 = await fetch(api('/api/cursos/disponibles'));
      const j2 = await r2.json();
      const list = (r2.ok && j2.ok && Array.isArray(j2.data)) ? j2.data : [];
      setModal(m => ({ ...m, cursos: list }));
      const refresh = await fetch(api('/api/docentes'));
      const jdoc = await refresh.json();
      setData(Array.isArray(jdoc.data) ? jdoc.data : []);
      await cargarAsignados(dni);
      try { window.dispatchEvent(new Event('cursos-updated')); } catch (_) {}
    } catch (e) {
      setModal(m => ({ ...m, error: e.message }));
    }
  };

  const confirmarAsignacionMultiple = async () => {
    const dni = modal.dni;
    const ids = Array.isArray(modal.selectedIds) ? modal.selectedIds.filter(Boolean) : [];
    if (!dni || ids.length === 0) return;
    try {
      for (const cid of ids) {
        const resp = await fetch(api('/api/asignaciones'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dni, curso_id: cid })
        });
        const json = await resp.json();
        if (!resp.ok || !json.ok) throw new Error(json.error || 'Error al asignar');
      }
      cerrarModal();
      const refresh = await fetch(api('/api/docentes'));
      const j2 = await refresh.json();
      setData(Array.isArray(j2.data) ? j2.data : []);
      await cargarAsignados(dni);
      try { window.dispatchEvent(new Event('cursos-updated')); } catch (_) {}
    } catch (e) {
      setModal(m => ({ ...m, error: e.message }));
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
      cancelarEdicion();
      const refresh = await fetch(api('/api/docentes'));
      const j2 = await refresh.json();
      if (!refresh.ok || !j2.ok) throw new Error(j2.error || 'No se pudo actualizar la lista de docentes');
      setData(Array.isArray(j2.data) ? j2.data : []);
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
    try {
      const resp = await fetch(api(`/api/docentes/${encodeURIComponent(dni)}`), { method: 'DELETE' });
      const json = await resp.json();
      if (resp.ok && json.ok) {
        if (editingDni === dni) cancelarEdicion();
        const refresh = await fetch(api('/api/docentes'));
        const j2 = await refresh.json();
        setData(Array.isArray(j2.data) ? j2.data : []);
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
    }
  };

  const cargarAsignados = async (dni) => {
    try {
      setLoadingByDni(s => ({ ...s, [dni]: true }));
      const resp = await fetch(api(`/api/docentes/${dni}/cursos`));
      const json = await resp.json();
      const list = (resp.ok && json.ok && Array.isArray(json.data)) ? json.data : [];
      setAsignadosByDni(m => ({ ...m, [dni]: list }));
    } catch (e) {
      setAsignadosByDni(m => ({ ...m, [dni]: [] }));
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
      const refresh = await fetch(api('/api/docentes'));
      const j2 = await refresh.json();
      setData(Array.isArray(j2.data) ? j2.data : []);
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
                      <div className="inline-actions">
                        {asignadosByDni[d.dni].length > 0 ? (
                          asignadosByDni[d.dni].map(c => (
                            <span key={c.id}>
                              {formatearNombreCurso(c.nombre)}
                              <button
                                type="button"
                                onClick={() => quitarAsignacionX(d.dni, c.id)}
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
                        <button type="button" onClick={() => cerrarAsignados(d.dni)} title="Cerrar gestión de cursos">
                          Cerrar
                        </button>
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
                            onClick={() => cargarAsignados(d.dni)}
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
                        <button type="button" onClick={guardarDocente} className="btn-save" title="Guardar cambios del docente">Guardar</button>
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
                            onClick={() => { abrirModalAsignar(d.dni); cerrarMenu(); }}
                          >
                                <UserPlus size={16} />
                            <span>Gestionar cursos</span>
                          </button>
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
              <div>
                {modal.cursos.map(c => (
                  <div 
                    key={c.id} 
                    className="inline-actions"
                    style={{ cursor: 'pointer' }}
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
                    <span style={{ flex: 1 }}>{formatearNombreCurso(c.nombre)}</span>
                    <button 
                      type="button" 
                      title={`Asignar ${formatearNombreCurso(c.nombre)} a ${modal.dni}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        asignarUno(c.id);
                      }}
                    >
                      Asignar
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p>No hay cursos disponibles</p>
            )}
            <div className="modal-actions">
              <button type="button" onClick={cerrarModal}>Cerrar</button>
              <button type="button" onClick={confirmarAsignacionMultiple} disabled={!modal.selectedIds || modal.selectedIds.length === 0}>Asignar seleccionados</button>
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
              guardarNuevaPassword();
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
                  <button className="btn-secondary" onClick={() => setConfirmModal(prev => ({ ...prev, open: false }))}>Cancelar</button>
                  <button className="btn-danger" onClick={confirmModal.onConfirm}>Confirmar</button>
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
