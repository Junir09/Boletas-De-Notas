import React, { useState } from 'react';
import '../assets/css/admin/registrar-docentes.css';
import { api } from '../api';
import { useOperation } from '../OperationContext';

function RegistrarDocentes() {
  const runOperation = useOperation();
  const [dni, setDni] = useState('');
  const [apellidosNombres, setApellidosNombres] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const registrarDocente = async () => {
    const d = dni.trim();
    const full = apellidosNombres.trim();
    const desc = descripcion.trim();
    setError('');
    setSuccess('');
    if (!d || !full) {
      setError('Completa el DNI y los apellidos y nombres');
      return;
    }
    if (!/^\d{8}$/.test(d)) {
      setError('El DNI debe tener 8 dígitos numéricos');
      return;
    }

    setLoading(true);
    try {
      const resp = await fetch(api('/api/docentes'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni: d, nombre: full, descripcion: desc || null })
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setError(json.error || 'Error al registrar docente');
      } else {
        const passwordMessage = json.password
          ? ` Contraseña inicial: ${json.password}. Guárdala para entregársela al docente.`
          : '';
        setSuccess(`Docente registrado correctamente.${passwordMessage}`);
        setDni('');
        setApellidosNombres('');
        setDescripcion('');
      }
    } catch (requestError) {
      console.error(requestError);
      setError('No se pudo conectar al servidor. Inténtalo nuevamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="registrar-docentes">
      <header className="teacher-registration-heading">
        <h2>Registro de docentes</h2>
        <p>Registra a un docente en el sistema</p>
      </header>

      <section className="teacher-registration-card">
        <div className="teacher-registration-grid">
          <div className="field">
            <label htmlFor="teacher-dni">DNI</label>
            <input
              id="teacher-dni"
              type="text"
              value={dni}
              onChange={(event) => {
                setDni(event.target.value.replace(/\D/g, '').slice(0, 8));
                setError('');
                setSuccess('');
              }}
              placeholder="Documento de identidad"
              inputMode="numeric"
              autoComplete="off"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'teacher-registration-error' : undefined}
            />
          </div>
          <div className="field">
            <label htmlFor="teacher-full-name">Apellidos y nombres</label>
            <input
              id="teacher-full-name"
              type="text"
              value={apellidosNombres}
              onChange={(event) => {
                setApellidosNombres(event.target.value);
                setError('');
                setSuccess('');
              }}
              placeholder="Apellidos y nombres"
              autoComplete="name"
            />
          </div>
          <div className="field teacher-description-field">
            <label htmlFor="teacher-description">Descripción o cargo del docente (opcional)</label>
            <input
              id="teacher-description"
              type="text"
              value={descripcion}
              onChange={(event) => setDescripcion(event.target.value)}
              placeholder="Ej. Docente de Matemáticas"
            />
          </div>
        </div>

        <p className="teacher-credentials-note">
          El sistema genera una contraseña inicial al registrar al docente. Se mostrará en la confirmación y podrás cambiarla desde «Lista de docentes».
        </p>

        {error && <div id="teacher-registration-error" className="status-error" role="alert">{error}</div>}
        {success && <div className="status-success" role="status">{success}</div>}

        <div className="actions">
          <button type="button" onClick={() => runOperation('Registrando docente…', registrarDocente)} disabled={loading}>
            {loading ? 'Registrando…' : 'Registrar docente'}
          </button>
        </div>
      </section>
    </div>
  );
}

export default RegistrarDocentes;
