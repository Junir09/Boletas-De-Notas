const express = require('express');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { pool } = require('./db');
const { parseStudentRegistrationGrade } = require('./gradeValidation');
const { studentPassedHistoricalGrade } = require('./graduationValidation');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet());
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origen no permitido'));
  },
  credentials: true
}));
app.use(express.json({ limit: '1000mb' }));
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: 'Demasiados intentos. Espera unos minutos.' }
});
const studentCodeRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: 'Demasiadas solicitudes de código. Intenta nuevamente más tarde.' }
});
const studentCodeVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: 'Demasiados intentos. Solicita un nuevo código más tarde.' }
});
const studentRegistrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: 'Demasiados intentos de registro. Intenta nuevamente más tarde.' }
});

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET debe configurarse con al menos 32 caracteres');
}

const ADMIN_USER = process.env.ADMIN_USER || 'user';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  throw new Error('ADMIN_PASSWORD debe configurarse');
}

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });
}

const emailEncryptionKey = crypto.createHash('sha256').update(JWT_SECRET).digest();
let emailAuthSchemaReady = Promise.resolve();

function encryptEmailSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', emailEncryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

function decryptEmailSecret(encryptedSecret) {
  const packed = Buffer.from(encryptedSecret, 'base64');
  if (packed.length < 29) throw new Error('La contraseña SMTP guardada no es válida');
  const iv = packed.subarray(0, 12);
  const authTag = packed.subarray(12, 28);
  const ciphertext = packed.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', emailEncryptionKey, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function esCorreoValido(value) {
  return typeof value === 'string'
    && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function hashCodigoEstudiante(dni, code) {
  return crypto.createHmac('sha256', JWT_SECRET).update(`${dni}:${code}`).digest('hex');
}

function hashCodigoRegistroEstudiante(dni, code) {
  return crypto.createHmac('sha256', JWT_SECRET).update(`registro:${dni}:${code}`).digest('hex');
}

function hashCodigoVerificacionRegistro(dni, code) {
  return crypto.createHmac('sha256', JWT_SECRET).update(`verificacion-registro:${dni}:${code}`).digest('hex');
}

async function cargarConfiguracionCorreo() {
  await emailAuthSchemaReady;
  const [rows] = await pool.query(`
    SELECT smtp_host, smtp_port, smtp_user, sender_email, sender_name, password_encrypted
    FROM configuracion_correo
    WHERE id = 1
    LIMIT 1
  `);
  return rows[0] || null;
}

async function cargarConfiguracionSistema() {
  await emailAuthSchemaReady;
  const [rows] = await pool.query(
    'SELECT config_json FROM configuracion_sistema WHERE id = 1 LIMIT 1'
  );
  return rows[0] ? JSON.parse(rows[0].config_json) : null;
}

function crearTransportadorCorreo(mailConfig, password) {
  return nodemailer.createTransport({
    host: mailConfig.smtp_host,
    port: Number(mailConfig.smtp_port),
    secure: Number(mailConfig.smtp_port) === 465,
    auth: { user: mailConfig.smtp_user, pass: password },
    connectionTimeout: 10000,
    socketTimeout: 10000
  });
}

async function enviarCodigoEstudiante(student, code, mailConfig, purpose = 'acceso') {
  const transporter = crearTransportadorCorreo(
    mailConfig,
    decryptEmailSecret(mailConfig.password_encrypted)
  );
  const nombre = `${student.apellidos || ''} ${student.nombres || ''}`.trim();
  const isRegistration = purpose === 'registro';
  await transporter.sendMail({
    from: { name: mailConfig.sender_name || 'Sistema de Boletas', address: mailConfig.sender_email },
    to: student.email,
    subject: isRegistration ? 'Verifica tu correo para acceder a tus boletas' : 'Código de acceso a tus boletas',
    text: `Hola${nombre ? ` ${nombre}` : ''}.\n\nTu código ${isRegistration ? 'para verificar tu correo' : 'de acceso'} es: ${code}\nVence en 5 minutos. Si no solicitaste este código, puedes ignorar este mensaje.`
  });
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validSchoolCalendar({ fecha_inicio, fecha_fin, bimestres }) {
  if (!validDate(fecha_inicio) || !validDate(fecha_fin) || fecha_fin < fecha_inicio) return false;
  if (!Array.isArray(bimestres) || bimestres.length !== 4) return false;
  const ordered = [...bimestres].sort((a, b) => Number(a.numero) - Number(b.numero));
  if (ordered.some((period, index) => Number(period.numero) !== index + 1)) return false;
  if (ordered[0].fecha_inicio !== fecha_inicio || ordered[3].fecha_fin !== fecha_fin) return false;
  for (let index = 0; index < ordered.length; index += 1) {
    const period = ordered[index];
    if (!validDate(period.fecha_inicio) || !validDate(period.fecha_fin) || period.fecha_fin < period.fecha_inicio) return false;
    if (index > 0) {
      const previousEnd = new Date(`${ordered[index - 1].fecha_fin}T00:00:00.000Z`).getTime();
      const currentStart = new Date(`${period.fecha_inicio}T00:00:00.000Z`).getTime();
      if (currentStart !== previousEnd + 86400000) return false;
    }
  }
  return true;
}

function validPassingGrade(value) {
  const grade = Number(value);
  return Number.isFinite(grade) && grade >= 0 && grade <= 20;
}

function requireAuth(req, res, next) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ ok: false, error: 'Autenticación requerida' });
  try {
    req.auth = jwt.verify(token, JWT_SECRET);
    if (req.auth.role === 'alumno' && req.auth.email_verified !== true) {
      return res.status(401).json({ ok: false, error: 'Debes validar tu correo para iniciar sesión' });
    }
    return next();
  } catch (_) {
    return res.status(401).json({ ok: false, error: 'Sesión inválida o vencida' });
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.auth || !role.includes(req.auth.role)) {
      return res.status(403).json({ ok: false, error: 'No tienes permisos para esta acción' });
    }
    return next();
  };
}

async function requireAssignedCourse(req, res, next) {
  if (!req.auth || req.auth.role !== 'docente') return next();
  const courseId = Number(req.params.cursoId || req.params.id || req.body?.curso_id || 0);
  if (!courseId) return res.status(400).json({ ok: false, error: 'Falta curso_id' });
  try {
    const [rows] = await pool.query(
      'SELECT 1 FROM docente_curso WHERE CAST(dni AS UNSIGNED) = CAST(? AS UNSIGNED) AND curso_id = ? LIMIT 1',
      [req.auth.dni, courseId]
    );
    if (!rows.length) return res.status(403).json({ ok: false, error: 'Curso no asignado al docente' });
    return next();
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Error al verificar asignación' });
  }
}

async function requireAssignedActivity(req, res, next) {
  if (!req.auth || req.auth.role !== 'docente') return next();
  const activityId = Number(req.params.id || req.body?.actividad_id || 0);
  if (!activityId) return res.status(400).json({ ok: false, error: 'Falta actividad_id' });
  try {
    const assigned = await docenteTieneActividad(activityId, req.auth.dni);
    if (!assigned) return res.status(403).json({ ok: false, error: 'Actividad no asignada al docente' });
    return next();
  } catch (_) {
    return res.status(500).json({ ok: false, error: 'Error al verificar asignación' });
  }
}

async function docenteTieneActividad(activityId, dni, executor = pool) {
  const [rows] = await executor.query(`
      SELECT 1
      FROM curso_actividad ca
      JOIN docente_curso dc ON dc.curso_id = ca.curso_id
      WHERE ca.id = ? AND CAST(dc.dni AS UNSIGNED) = CAST(? AS UNSIGNED)
      LIMIT 1
  `, [activityId, dni]);
  return rows.length > 0;
}

async function estudiantePerteneceActividad(activityId, dni, executor = pool) {
  const [rows] = await executor.query(`
    SELECT 1
    FROM curso_actividad ca
    JOIN estudiantes e
      ON e.dni = ?
      AND e.grado_id = ca.grado_id
      AND (ca.seccion_id IS NULL OR e.seccion_id = ca.seccion_id)
    WHERE ca.id = ?
    LIMIT 1
  `, [String(dni), activityId]);
  return rows.length > 0;
}

app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/login/')) return next();

  if (req.method === 'GET') {
    const sensitiveRead = req.path === '/estudiantes'
      || req.path === '/alumnos/inicio'
      || req.path === '/admin/resumen'
      || req.path.startsWith('/docentes')
      || req.path.startsWith('/curso-actividades')
      || req.path.startsWith('/actividad-notas')
      || req.path.startsWith('/promedio-detalle')
      || req.path.startsWith('/periodos-escolares')
      || req.path.startsWith('/curso-grado')
      || req.path === '/cursos/clasificaciones'
      || req.path === '/estudiantes-graduados'
      || req.path === '/boleta-anual'
      || req.path === '/boleta-anual/cursos-aprobados'
      || req.path === '/boleta-anual/archivos'
      || req.path.startsWith('/boleta-anual/archivos/');
    if (!sensitiveRead) return next();
    return requireAuth(req, res, () => {
      if (req.auth.role === 'docente') {
        const match = req.path.match(/^\/docentes\/([^/]+)/);
        if (match && decodeURIComponent(match[1]) !== req.auth.dni) {
          return res.status(403).json({ ok: false, error: 'No puedes consultar otro docente' });
        }
      }
      if (req.path === '/estudiantes') return requireRole(['admin', 'alumno'])(req, res, next);
      if (req.path === '/alumnos/inicio') return requireRole(['alumno'])(req, res, next);
      if (req.path === '/admin/resumen') return requireRole(['admin'])(req, res, next);
      if (req.path === '/cursos/clasificaciones') return requireRole(['admin'])(req, res, next);
      if (req.path === '/estudiantes-graduados') return requireRole(['admin'])(req, res, next);
      if (req.path.startsWith('/docentes')) return requireRole(['admin', 'docente', 'alumno'])(req, res, next);
      if (req.path === '/periodos-escolares/activo') return requireRole(['admin', 'docente', 'alumno'])(req, res, next);
      if (req.path.startsWith('/periodos-escolares')) return requireRole(['admin', 'docente'])(req, res, next);
      return requireRole(['admin', 'docente', 'alumno'])(req, res, next);
    });
  }

  requireAuth(req, res, () => {
    const teacherArea = req.path.startsWith('/curso-actividades')
      || req.path.startsWith('/actividad-notas')
      || req.path.startsWith('/promedio-detalle');
    if (teacherArea) return requireRole(['admin', 'docente'])(req, res, next);
    return requireRole(['admin'])(req, res, next);
  });
});

async function ensureSchema() {
  try {
    await pool.query(
      'CREATE TABLE IF NOT EXISTS boletas_anuales_archivadas (id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, estudiante_dni VARCHAR(20) NOT NULL, periodo_escolar_id INT UNSIGNED NOT NULL, anio SMALLINT UNSIGNED NOT NULL, grado VARCHAR(20) NOT NULL, seccion VARCHAR(20) NULL, promedio_final DECIMAL(5,2) NULL, promedio_minimo DECIMAL(5,2) NOT NULL, datos_boleta MEDIUMTEXT NOT NULL, created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id), UNIQUE KEY uniq_boleta_archivada_estudiante_periodo (estudiante_dni, periodo_escolar_id), KEY idx_boleta_archivada_anio (anio)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS configuracion_correo (id TINYINT UNSIGNED NOT NULL, smtp_host VARCHAR(255) NOT NULL, smtp_port SMALLINT UNSIGNED NOT NULL, smtp_user VARCHAR(255) NOT NULL, sender_email VARCHAR(254) NOT NULL, sender_name VARCHAR(150) NULL, password_encrypted TEXT NOT NULL, updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS configuracion_sistema (id TINYINT UNSIGNED NOT NULL, config_json LONGTEXT NOT NULL, updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS codigos_acceso_estudiante (dni VARCHAR(20) NOT NULL, code_hash CHAR(64) NOT NULL, expires_at DATETIME NOT NULL, attempts TINYINT UNSIGNED NOT NULL DEFAULT 0, requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (dni), KEY idx_codigo_estudiante_expiracion (expires_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS codigos_registro_estudiante (dni VARCHAR(20) NOT NULL, code_hash CHAR(64) NOT NULL, expires_at DATETIME NULL DEFAULT NULL, attempts TINYINT UNSIGNED NOT NULL DEFAULT 0, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (dni), KEY idx_codigo_registro_expiracion (expires_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS codigos_verificacion_registro_estudiante (dni VARCHAR(20) NOT NULL, email VARCHAR(254) NOT NULL, code_hash CHAR(64) NOT NULL, expires_at DATETIME NOT NULL, attempts TINYINT UNSIGNED NOT NULL DEFAULT 0, requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (dni), KEY idx_verificacion_registro_expiracion (expires_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    const [enrollmentExpiryColumn] = await pool.query(
      'SELECT IS_NULLABLE = "YES" AS nullable_column FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "codigos_registro_estudiante" AND COLUMN_NAME = "expires_at"'
    );
    if (!Number(enrollmentExpiryColumn[0]?.nullable_column)) {
      await pool.query(
        'ALTER TABLE codigos_registro_estudiante MODIFY COLUMN expires_at DATETIME NULL DEFAULT NULL'
      );
      await pool.query(
        'UPDATE codigos_registro_estudiante SET expires_at = NULL'
      );
    }
    const [pendingExpiryColumn] = await pool.query(
      'SELECT IS_NULLABLE = "YES" AS nullable_column FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "codigos_verificacion_registro_estudiante" AND COLUMN_NAME = "registration_expires_at"'
    );
    if (pendingExpiryColumn.length && !Number(pendingExpiryColumn[0].nullable_column)) {
      await pool.query(
        'ALTER TABLE codigos_verificacion_registro_estudiante MODIFY COLUMN registration_expires_at DATETIME NULL'
      );
    }
    await pool.query(
      'CREATE TABLE IF NOT EXISTS estudiantes_graduados (id INT UNSIGNED NOT NULL AUTO_INCREMENT, dni VARCHAR(20) NOT NULL, apellidos VARCHAR(150) NOT NULL, nombres VARCHAR(150) NOT NULL, anio SMALLINT UNSIGNED NOT NULL, grado VARCHAR(20) NOT NULL DEFAULT "5.°", seccion VARCHAR(10) NULL, promedio_final DECIMAL(5,2) NULL, situacion VARCHAR(20) NOT NULL DEFAULT "APROBADO", datos_certificado MEDIUMTEXT NULL, created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id), UNIQUE KEY uniq_graduado_anio_dni (anio, dni)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS cursos (id INT UNSIGNED NOT NULL AUTO_INCREMENT, nombre VARCHAR(120) NOT NULL, descripcion VARCHAR(255) NULL, PRIMARY KEY (id), UNIQUE KEY uniq_cursos_nombre (nombre)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS curso_clasificacion (id INT UNSIGNED NOT NULL AUTO_INCREMENT, curso_id INT UNSIGNED NOT NULL, tipo VARCHAR(32) NOT NULL, PRIMARY KEY (id), UNIQUE KEY uniq_curso_clasificacion_curso (curso_id), KEY idx_curso_clasificacion_tipo (tipo), CONSTRAINT fk_curso_clasificacion_curso FOREIGN KEY (curso_id) REFERENCES cursos (id) ON DELETE CASCADE ON UPDATE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS docente_curso (id INT UNSIGNED NOT NULL AUTO_INCREMENT, dni VARCHAR(20) NOT NULL, curso_id INT UNSIGNED NOT NULL, PRIMARY KEY (id), UNIQUE KEY uniq_docente_curso (dni, curso_id), KEY idx_docente_curso_dni (dni), KEY idx_docente_curso_curso (curso_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    try {
      const [idx] = await pool.query('SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "docente_curso" AND INDEX_NAME = "uniq_curso_unico"');
      if (idx && idx.length > 0) {
        await pool.query('ALTER TABLE docente_curso DROP INDEX uniq_curso_unico');
      }
    } catch (_) {}
    await pool.query(
      'CREATE TABLE IF NOT EXISTS curso_grado (id INT UNSIGNED NOT NULL AUTO_INCREMENT, curso_id INT UNSIGNED NOT NULL, grado_id INT UNSIGNED NOT NULL, seccion_id INT UNSIGNED NULL, PRIMARY KEY (id), UNIQUE KEY uniq_curso_grado_seccion (curso_id, grado_id, seccion_id), KEY idx_curso_grado_curso (curso_id), KEY idx_curso_grado_grado (grado_id), KEY idx_curso_grado_seccion (seccion_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS promedio_detalle (id INT UNSIGNED NOT NULL AUTO_INCREMENT, promedio_id INT UNSIGNED NOT NULL, actividad_id INT UNSIGNED NOT NULL, PRIMARY KEY (id), UNIQUE KEY uniq_promedio_detalle (promedio_id, actividad_id), KEY idx_promedio_detalle_promedio (promedio_id), KEY idx_promedio_detalle_actividad (actividad_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    const [studentEmailColumn] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "estudiantes" AND COLUMN_NAME = "email"'
    );
    if (Number(studentEmailColumn[0]?.cnt) === 0) {
      await pool.query('ALTER TABLE estudiantes ADD COLUMN email VARCHAR(254) NULL AFTER nombres');
    }
  } catch (e) {
    console.error('Schema error:', e.message);
  }
}

if (process.env.NODE_ENV !== 'test') emailAuthSchemaReady = ensureSchema();

async function ensureEstudianteGrado() {
  try {
    const [rows] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "estudiantes" AND COLUMN_NAME = "grado"'
    );
    if ((rows[0] && rows[0].cnt) === 0) {
      await pool.query('ALTER TABLE estudiantes ADD COLUMN grado TINYINT UNSIGNED NULL');
    }
    const [rows2] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "estudiantes" AND COLUMN_NAME = "seccion"'
    );
    if ((rows2[0] && rows2[0].cnt) === 0) {
      await pool.query('ALTER TABLE estudiantes ADD COLUMN seccion VARCHAR(10) NULL');
    }
  } catch (e) {
    console.error('Ensure grado/seccion error:', e.message);
  }
}
if (process.env.NODE_ENV !== 'test') ensureEstudianteGrado();

async function ensureGradosYSecciones() {
  try {
    await pool.query(
      'CREATE TABLE IF NOT EXISTS grados (id INT UNSIGNED NOT NULL AUTO_INCREMENT, nombre VARCHAR(50) NOT NULL, PRIMARY KEY (id), UNIQUE KEY uniq_grados_nombre (nombre)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    await pool.query(
      'CREATE TABLE IF NOT EXISTS secciones (id INT UNSIGNED NOT NULL AUTO_INCREMENT, nombre VARCHAR(10) NOT NULL, PRIMARY KEY (id), UNIQUE KEY uniq_secciones_nombre (nombre)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    const [hasNumeroCol] = await pool.query('SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "grados" AND COLUMN_NAME = "numero"');
    if ((hasNumeroCol[0] && hasNumeroCol[0].cnt) > 0) {
      try { await pool.query('ALTER TABLE grados DROP COLUMN numero'); } catch (_) {}
    }
    const [grados] = await pool.query('SELECT COUNT(*) AS cnt FROM grados');
    if ((grados[0] && grados[0].cnt) === 0) {
      await pool.query('INSERT INTO grados (nombre) VALUES ("1°"), ("2°"), ("3°"), ("4°"), ("5°"), ("6°")');
    }
    const [secciones] = await pool.query('SELECT COUNT(*) AS cnt FROM secciones');
    if ((secciones[0] && secciones[0].cnt) === 0) {
      await pool.query('INSERT INTO secciones (nombre) VALUES ("A"), ("B"), ("C")');
    }
  } catch (e) {
    console.error('Ensure grados/secciones error:', e.message);
  }
}
if (process.env.NODE_ENV !== 'test') ensureGradosYSecciones();

async function ensureEstudiantesFK() {
  try {
    const [hasGradoId] = await pool.query('SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "estudiantes" AND COLUMN_NAME = "grado_id"');
    let addedGradoId = false;
    if ((hasGradoId[0] && hasGradoId[0].cnt) === 0) {
      await pool.query('ALTER TABLE estudiantes ADD COLUMN grado_id INT UNSIGNED NULL');
      await pool.query('CREATE INDEX idx_estudiantes_grado_id ON estudiantes (grado_id)');
      addedGradoId = true;
    }
    const [hasSeccionId] = await pool.query('SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "estudiantes" AND COLUMN_NAME = "seccion_id"');
    let addedSeccionId = false;
    if ((hasSeccionId[0] && hasSeccionId[0].cnt) === 0) {
      await pool.query('ALTER TABLE estudiantes ADD COLUMN seccion_id INT UNSIGNED NULL');
      await pool.query('CREATE INDEX idx_estudiantes_seccion_id ON estudiantes (seccion_id)');
      addedSeccionId = true;
    }
    if (addedGradoId) {
      await pool.query(`
        UPDATE estudiantes e
        JOIN grados g ON CAST(SUBSTRING_INDEX(g.nombre, '°', 1) AS UNSIGNED) = e.grado
        SET e.grado_id = g.id
        WHERE e.grado IS NOT NULL AND e.grado_id IS NULL`);
    }
    if (addedSeccionId) {
      await pool.query(`
        UPDATE estudiantes e
        JOIN secciones s ON s.nombre = e.seccion
        SET e.seccion_id = s.id
        WHERE e.seccion IS NOT NULL AND e.seccion_id IS NULL`);
    }
  } catch (e) {
    console.error('Ensure estudiantes FK error:', e.message);
  }
}
if (process.env.NODE_ENV !== 'test') ensureEstudiantesFK();

async function ensureActividades() {
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS cursos (id INT UNSIGNED NOT NULL AUTO_INCREMENT, nombre VARCHAR(120) NOT NULL, descripcion VARCHAR(255) NULL, PRIMARY KEY (id), UNIQUE KEY uniq_cursos_nombre (nombre)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    await pool.query('CREATE TABLE IF NOT EXISTS periodo_escolar (id INT UNSIGNED NOT NULL AUTO_INCREMENT, anio SMALLINT UNSIGNED NOT NULL, fecha_inicio DATE NOT NULL, fecha_fin DATE NOT NULL, promedio_minimo DECIMAL(5,2) NOT NULL DEFAULT 11, activo TINYINT(1) NOT NULL DEFAULT 1, cerrado TINYINT(1) NOT NULL DEFAULT 0, created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id), UNIQUE KEY uniq_periodo_escolar_anio (anio)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    await pool.query('CREATE TABLE IF NOT EXISTS periodo_bimestre (id INT UNSIGNED NOT NULL AUTO_INCREMENT, periodo_escolar_id INT UNSIGNED NOT NULL, numero TINYINT UNSIGNED NOT NULL, fecha_inicio DATE NOT NULL, fecha_fin DATE NOT NULL, activo TINYINT(1) NOT NULL DEFAULT 1, cerrado TINYINT(1) NOT NULL DEFAULT 0, PRIMARY KEY (id), UNIQUE KEY uniq_periodo_escolar_bimestre (periodo_escolar_id, numero), CONSTRAINT fk_bimestre_periodo_escolar FOREIGN KEY (periodo_escolar_id) REFERENCES periodo_escolar (id) ON DELETE CASCADE ON UPDATE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    await pool.query('CREATE TABLE IF NOT EXISTS curso_competencia (id INT UNSIGNED NOT NULL AUTO_INCREMENT, curso_id INT UNSIGNED NOT NULL, nombre VARCHAR(180) NOT NULL, orden TINYINT UNSIGNED NOT NULL, created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id), UNIQUE KEY uniq_curso_competencia_nombre (curso_id, nombre), UNIQUE KEY uniq_curso_competencia_orden (curso_id, orden), CONSTRAINT fk_competencia_curso FOREIGN KEY (curso_id) REFERENCES cursos (id) ON DELETE CASCADE ON UPDATE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    await pool.query('CREATE TABLE IF NOT EXISTS curso_actividad (id INT UNSIGNED NOT NULL AUTO_INCREMENT, curso_id INT UNSIGNED NOT NULL, grado_id INT UNSIGNED NOT NULL, seccion_id INT UNSIGNED NULL, periodo_escolar_id INT UNSIGNED NULL, competencia_id INT UNSIGNED NULL, nombre VARCHAR(120) NOT NULL, orden INT UNSIGNED NOT NULL DEFAULT 1, tipo VARCHAR(20) NOT NULL DEFAULT "actividad", bimestre TINYINT UNSIGNED NULL, created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id), KEY idx_ca_curso (curso_id), KEY idx_ca_grado (grado_id), KEY idx_ca_seccion (seccion_id), KEY idx_ca_periodo_escolar (periodo_escolar_id), KEY idx_ca_competencia (competencia_id), CONSTRAINT fk_curso_actividad_periodo FOREIGN KEY (periodo_escolar_id) REFERENCES periodo_escolar (id) ON DELETE SET NULL ON UPDATE CASCADE, CONSTRAINT fk_ca_competencia FOREIGN KEY (competencia_id) REFERENCES curso_competencia (id) ON DELETE SET NULL ON UPDATE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    const [activityColumns] = await pool.query('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "curso_actividad"');
    const activityColumnNames = new Set(activityColumns.map((column) => column.COLUMN_NAME));
    if (!activityColumnNames.has('tipo')) {
      await pool.query('ALTER TABLE curso_actividad ADD COLUMN tipo VARCHAR(20) NOT NULL DEFAULT "actividad"');
    }
    if (!activityColumnNames.has('bimestre')) {
      await pool.query('ALTER TABLE curso_actividad ADD COLUMN bimestre TINYINT UNSIGNED NULL');
    }
    if (!activityColumnNames.has('periodo_escolar_id')) {
      await pool.query('ALTER TABLE curso_actividad ADD COLUMN periodo_escolar_id INT UNSIGNED NULL, ADD INDEX idx_ca_periodo_escolar (periodo_escolar_id)');
    }
    if (!activityColumnNames.has('competencia_id')) {
      await pool.query('ALTER TABLE curso_actividad ADD COLUMN competencia_id INT UNSIGNED NULL, ADD INDEX idx_ca_competencia (competencia_id)');
    }
    const [activityConstraints] = await pool.query('SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "curso_actividad" AND COLUMN_NAME = "periodo_escolar_id" AND REFERENCED_TABLE_NAME = "periodo_escolar"');
    if (!activityConstraints.length) {
      await pool.query('ALTER TABLE curso_actividad ADD CONSTRAINT fk_curso_actividad_periodo FOREIGN KEY (periodo_escolar_id) REFERENCES periodo_escolar (id) ON DELETE SET NULL ON UPDATE CASCADE');
    }
    const [competencyConstraints] = await pool.query('SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "curso_actividad" AND COLUMN_NAME = "competencia_id" AND REFERENCED_TABLE_NAME = "curso_competencia"');
    if (!competencyConstraints.length) {
      await pool.query('ALTER TABLE curso_actividad ADD CONSTRAINT fk_ca_competencia FOREIGN KEY (competencia_id) REFERENCES curso_competencia (id) ON DELETE SET NULL ON UPDATE CASCADE');
    }
    await pool.query('CREATE TABLE IF NOT EXISTS actividad_nota (id INT UNSIGNED NOT NULL AUTO_INCREMENT, actividad_id INT UNSIGNED NOT NULL, estudiante_dni VARCHAR(20) NOT NULL, nota DECIMAL(5,2) NULL, created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY (id), UNIQUE KEY uniq_act_est (actividad_id, estudiante_dni), KEY idx_an_actividad (actividad_id), KEY idx_an_estudiante (estudiante_dni)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    await pool.query('CREATE TABLE IF NOT EXISTS nota_historial (id INT UNSIGNED NOT NULL AUTO_INCREMENT, nota_id INT UNSIGNED NOT NULL, valor_anterior DECIMAL(5,2) NULL, valor_nuevo DECIMAL(5,2) NULL, fecha TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id), KEY idx_nh_nota (nota_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    
    // Migraciones para columnas faltantes
    try {
      const [cols] = await pool.query('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = "actividad_nota" AND COLUMN_NAME = "created_at"');
      if (cols.length === 0) {
        await pool.query('ALTER TABLE actividad_nota ADD COLUMN created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP');
        await pool.query('ALTER TABLE actividad_nota ADD COLUMN updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
      }
    } catch (_) {}
  } catch (e) {
    console.error('Ensure actividades error:', e.message);
  }
}
if (process.env.NODE_ENV !== 'test') ensureActividades();

async function fetchSchoolYears() {
  const [years] = await pool.query(`
    SELECT id, anio, DATE_FORMAT(fecha_inicio, '%Y-%m-%d') AS fecha_inicio,
           DATE_FORMAT(fecha_fin, '%Y-%m-%d') AS fecha_fin, promedio_minimo,
           activo, cerrado
    FROM periodo_escolar
    ORDER BY anio DESC
  `);
  const [periods] = await pool.query(`
    SELECT id, periodo_escolar_id, numero,
           DATE_FORMAT(fecha_inicio, '%Y-%m-%d') AS fecha_inicio,
           DATE_FORMAT(fecha_fin, '%Y-%m-%d') AS fecha_fin, activo, cerrado
    FROM periodo_bimestre
    ORDER BY periodo_escolar_id, numero
  `);
  const periodsByYear = new Map();
  for (const period of periods) {
    if (!periodsByYear.has(Number(period.periodo_escolar_id))) periodsByYear.set(Number(period.periodo_escolar_id), []);
    periodsByYear.get(Number(period.periodo_escolar_id)).push(period);
  }
  return years.map((year) => ({
    ...year,
    bimestres: periodsByYear.get(Number(year.id)) || []
  }));
}

async function getActiveSchoolYear() {
  const [rows] = await pool.query(
    'SELECT id FROM periodo_escolar WHERE activo = 1 AND cerrado = 0 ORDER BY id DESC LIMIT 1'
  );
  return rows[0] || null;
}

async function requireOpenActivityPeriod(activityId, res, allowUnassigned = false) {
  const [rows] = await pool.query(`
    SELECT ca.id, ca.tipo, ca.bimestre, ca.periodo_escolar_id, ca.competencia_id,
           pe.activo AS anio_activo, pe.cerrado AS anio_cerrado,
           pb.activo AS bimestre_activo, pb.cerrado AS bimestre_cerrado
    FROM curso_actividad ca
    LEFT JOIN periodo_escolar pe ON pe.id = ca.periodo_escolar_id
    LEFT JOIN periodo_bimestre pb
      ON pb.periodo_escolar_id = ca.periodo_escolar_id AND pb.numero = ca.bimestre
    WHERE ca.id = ?
    LIMIT 1
  `, [activityId]);
  if (!rows.length) {
    res.status(404).json({ ok: false, error: 'Actividad no existe' });
    return null;
  }
  const activity = rows[0];
  if (!activity.periodo_escolar_id || !activity.anio_activo || activity.anio_cerrado) {
    res.status(403).json({ ok: false, error: 'El año escolar no está activo para registrar cambios' });
    return null;
  }
  if (activity.tipo !== 'anual' && !activity.bimestre && allowUnassigned) return activity;
  if (activity.tipo !== 'anual' && (
    !activity.bimestre || !activity.bimestre_activo || activity.bimestre_cerrado
  )) {
    res.status(403).json({ ok: false, error: 'El bimestre está desactivado o cerrado; no se pueden modificar sus notas' });
    return null;
  }
  return activity;
}

app.get('/api/periodos-escolares/activo', async (req, res) => {
  try {
    const years = await fetchSchoolYears();
    const current = years.find((year) => Boolean(year.activo) && !Boolean(year.cerrado)) || null;
    return res.json({ ok: true, data: current });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/periodos-escolares', async (req, res) => {
  try {
    const years = await fetchSchoolYears();
    return res.json({ ok: true, data: years });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/periodos-escolares', async (req, res) => {
  const { anio, fecha_inicio, fecha_fin, promedio_minimo, bimestres } = req.body || {};
  const year = Number(anio);
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    return res.status(400).json({ ok: false, error: 'Ingresa un año válido' });
  }
  if (!validSchoolCalendar({ fecha_inicio, fecha_fin, bimestres })) {
    return res.status(400).json({ ok: false, error: 'Los cuatro bimestres deben cubrir el rango anual sin espacios ni cruces' });
  }
  if (!validPassingGrade(promedio_minimo)) {
    return res.status(400).json({ ok: false, error: 'El promedio mínimo debe estar entre 0 y 20' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT id FROM periodo_escolar WHERE anio = ? LIMIT 1', [year]);
    if (existing.length) {
      await conn.rollback();
      return res.status(409).json({ ok: false, error: 'Ese año ya está registrado' });
    }
    await conn.query('UPDATE periodo_escolar SET activo = 0 WHERE activo = 1');
    const [insertedYear] = await conn.query(
      'INSERT INTO periodo_escolar (anio, fecha_inicio, fecha_fin, promedio_minimo, activo) VALUES (?, ?, ?, ?, 1)',
      [year, fecha_inicio, fecha_fin, Number(promedio_minimo)]
    );
    const yearId = insertedYear.insertId;
    const values = [...bimestres]
      .sort((a, b) => Number(a.numero) - Number(b.numero))
      .map((period) => [yearId, Number(period.numero), period.fecha_inicio, period.fecha_fin]);
    await conn.query(
      'INSERT INTO periodo_bimestre (periodo_escolar_id, numero, fecha_inicio, fecha_fin, activo) VALUES ?',
      [values.map(([periodId, number, start, end]) => [periodId, number, start, end, 1])]
    );
    await conn.query(
      'UPDATE curso_actividad SET periodo_escolar_id = ? WHERE periodo_escolar_id IS NULL',
      [yearId]
    );
    await conn.commit();
    return res.status(201).json({ ok: true, id: yearId });
  } catch (e) {
    await conn.rollback();
    if (e && e.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ ok: false, error: 'Ese año ya está registrado' });
    }
    return res.status(500).json({ ok: false, error: e.message });
  } finally {
    conn.release();
  }
});

app.put('/api/periodos-escolares/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { fecha_inicio, fecha_fin, promedio_minimo, bimestres } = req.body || {};
  if (!id) return res.status(400).json({ ok: false, error: 'Falta el identificador del año' });
  if (!validSchoolCalendar({ fecha_inicio, fecha_fin, bimestres })) {
    return res.status(400).json({ ok: false, error: 'Los cuatro bimestres deben cubrir el rango anual sin espacios ni cruces' });
  }
  if (!validPassingGrade(promedio_minimo)) {
    return res.status(400).json({ ok: false, error: 'El promedio mínimo debe estar entre 0 y 20' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [years] = await conn.query('SELECT cerrado FROM periodo_escolar WHERE id = ? FOR UPDATE', [id]);
    if (!years.length) {
      await conn.rollback();
      return res.status(404).json({ ok: false, error: 'Año escolar no existe' });
    }
    if (Boolean(years[0].cerrado)) {
      await conn.rollback();
      return res.status(409).json({ ok: false, error: 'El año escolar está cerrado' });
    }
    const [currentPeriods] = await conn.query(
      'SELECT numero, DATE_FORMAT(fecha_inicio, "%Y-%m-%d") AS fecha_inicio, DATE_FORMAT(fecha_fin, "%Y-%m-%d") AS fecha_fin, cerrado FROM periodo_bimestre WHERE periodo_escolar_id = ? ORDER BY numero',
      [id]
    );
    const hasClosedPeriods = currentPeriods.some((period) => Boolean(period.cerrado));
    const datesChanged = currentPeriods.some((period) => {
      const updated = bimestres.find((item) => Number(item.numero) === Number(period.numero));
      return !updated || updated.fecha_inicio !== period.fecha_inicio || updated.fecha_fin !== period.fecha_fin;
    });
    if (hasClosedPeriods && datesChanged) {
      await conn.rollback();
      return res.status(409).json({ ok: false, error: 'No se pueden cambiar fechas después de cerrar un bimestre' });
    }
    await conn.query(
      'UPDATE periodo_escolar SET fecha_inicio = ?, fecha_fin = ?, promedio_minimo = ? WHERE id = ?',
      [fecha_inicio, fecha_fin, Number(promedio_minimo), id]
    );
    for (const period of bimestres) {
      await conn.query(
        'UPDATE periodo_bimestre SET fecha_inicio = ?, fecha_fin = ? WHERE periodo_escolar_id = ? AND numero = ?',
        [period.fecha_inicio, period.fecha_fin, id, Number(period.numero)]
      );
    }
    await conn.commit();
    return res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    return res.status(500).json({ ok: false, error: e.message });
  } finally {
    conn.release();
  }
});

app.put('/api/periodos-escolares/:id/activar', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta el identificador del año' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [years] = await conn.query('SELECT cerrado FROM periodo_escolar WHERE id = ? FOR UPDATE', [id]);
    if (!years.length) {
      await conn.rollback();
      return res.status(404).json({ ok: false, error: 'Año escolar no existe' });
    }
    if (Boolean(years[0].cerrado)) {
      await conn.rollback();
      return res.status(409).json({ ok: false, error: 'El año escolar está cerrado permanentemente' });
    }
    await conn.query('UPDATE periodo_escolar SET activo = 0 WHERE activo = 1');
    await conn.query('UPDATE periodo_escolar SET activo = 1 WHERE id = ?', [id]);
    await conn.commit();
    return res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    return res.status(500).json({ ok: false, error: e.message });
  } finally {
    conn.release();
  }
});

app.put('/api/periodos-escolares/:id/bimestres/:numero', async (req, res) => {
  const id = Number(req.params.id);
  const numero = Number(req.params.numero);
  const activo = req.body?.activo;
  if (!id || !Number.isInteger(numero) || numero < 1 || numero > 4 || typeof activo !== 'boolean') {
    return res.status(400).json({ ok: false, error: 'Datos del bimestre inválidos' });
  }
  try {
    const [periods] = await pool.query(
      'SELECT b.id, b.cerrado, p.cerrado AS anio_cerrado FROM periodo_bimestre b JOIN periodo_escolar p ON p.id = b.periodo_escolar_id WHERE b.periodo_escolar_id = ? AND b.numero = ? LIMIT 1',
      [id, numero]
    );
    if (!periods.length) return res.status(404).json({ ok: false, error: 'Bimestre no existe' });
    if (Boolean(periods[0].cerrado) || Boolean(periods[0].anio_cerrado)) {
      return res.status(409).json({ ok: false, error: 'El bimestre cerrado no se puede reactivar ni modificar' });
    }
    await pool.query('UPDATE periodo_bimestre SET activo = ? WHERE id = ?', [activo ? 1 : 0, periods[0].id]);
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/periodos-escolares/:id/bimestres/:numero/cerrar', async (req, res) => {
  const id = Number(req.params.id);
  const numero = Number(req.params.numero);
  if (!id || !Number.isInteger(numero) || numero < 1 || numero > 4) {
    return res.status(400).json({ ok: false, error: 'Datos del bimestre inválidos' });
  }
  try {
    const [periods] = await pool.query(
      'SELECT b.id, b.cerrado, p.cerrado AS anio_cerrado FROM periodo_bimestre b JOIN periodo_escolar p ON p.id = b.periodo_escolar_id WHERE b.periodo_escolar_id = ? AND b.numero = ? LIMIT 1',
      [id, numero]
    );
    if (!periods.length) return res.status(404).json({ ok: false, error: 'Bimestre no existe' });
    if (Boolean(periods[0].cerrado) || Boolean(periods[0].anio_cerrado)) {
      return res.status(409).json({ ok: false, error: 'El bimestre ya está cerrado permanentemente' });
    }
    await pool.query('UPDATE periodo_bimestre SET cerrado = 1, activo = 0 WHERE id = ?', [periods[0].id]);
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/periodos-escolares/:id/cerrar', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta el identificador del año' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [years] = await conn.query(
      'SELECT anio, cerrado, promedio_minimo FROM periodo_escolar WHERE id = ? LIMIT 1 FOR UPDATE',
      [id]
    );
    if (!years.length) {
      await conn.rollback();
      return res.status(404).json({ ok: false, error: 'Año escolar no existe' });
    }
    if (Boolean(years[0].cerrado)) {
      await conn.rollback();
      return res.status(409).json({ ok: false, error: 'El año ya está cerrado permanentemente' });
    }
    const [periods] = await conn.query(
      'SELECT COUNT(*) AS total, SUM(cerrado = 1) AS cerrados FROM periodo_bimestre WHERE periodo_escolar_id = ?',
      [id]
    );
    if (Number(periods[0].total) !== 4 || Number(periods[0].cerrados) !== 4) {
      await conn.rollback();
      return res.status(409).json({ ok: false, error: 'Debes cerrar los cuatro bimestres antes de cerrar el año' });
    }

    const year = years[0];
    const minimum = Number(year.promedio_minimo) >= 0 ? Number(year.promedio_minimo) : 11;
    const [grados] = await conn.query('SELECT id, nombre FROM grados');
    const numToId = new Map();
    const idToNum = new Map();
    grados.forEach((grade) => {
      const match = String(grade.nombre || '').match(/(\d+)/);
      if (match) {
        const number = Number(match[1]);
        numToId.set(number, grade.id);
        idToNum.set(grade.id, number);
      }
    });

    const [students] = await conn.query(`
      SELECT e.dni, e.apellidos, e.nombres, e.grado, e.grado_id, e.seccion_id,
             g.nombre AS grado_nombre, s.nombre AS seccion_nombre
      FROM estudiantes e
      LEFT JOIN grados g ON g.id = e.grado_id
      LEFT JOIN secciones s ON s.id = e.seccion_id
    `);
    const [closedYears] = await conn.query(
      'SELECT id, anio, promedio_minimo FROM periodo_escolar WHERE cerrado = 1 AND anio < ? ORDER BY anio DESC',
      [year.anio]
    );
    const aprobaronGradoAnterior = async (student, historicalGrade, historicalYear) => {
      const sectionClause = student.seccion_id
        ? ' AND (ca.seccion_id IS NULL OR ca.seccion_id = ?)'
        : ' AND ca.seccion_id IS NULL';
      const params = [String(student.dni), historicalGrade, historicalYear.id];
      if (student.seccion_id) params.push(student.seccion_id);
      const [records] = await conn.query(`
        SELECT ca.curso_id, ca.tipo, ca.bimestre, ca.competencia_id,
               cc.nombre AS competencia, an.nota
        FROM curso_actividad ca
        JOIN actividad_nota an
          ON an.actividad_id = ca.id AND an.estudiante_dni = ?
        LEFT JOIN curso_competencia cc ON cc.id = ca.competencia_id
        WHERE ca.grado_id = ? AND ca.periodo_escolar_id = ?
          AND ca.tipo IN ('anual', 'bimestre')
          ${sectionClause}
        ORDER BY ca.curso_id, ca.competencia_id, ca.tipo, ca.bimestre
      `, params);
      return studentPassedHistoricalGrade(records, historicalYear.promedio_minimo);
    };

    let promoted = 0;
    let repeated = 0;
    let graduated = 0;
    let graduationBlocked = 0;

    for (const student of students) {
      const gradeNumber = student.grado_id && idToNum.has(student.grado_id)
        ? idToNum.get(student.grado_id)
        : Number(String(student.grado || '').match(/(\d+)/)?.[1] || 0);
      if (!gradeNumber || gradeNumber < 1 || gradeNumber > 5) continue;
      const gradeId = student.grado_id && idToNum.has(student.grado_id)
        ? Number(student.grado_id)
        : numToId.get(gradeNumber) || 0;
      if (!gradeId) continue;

      const [assignedCourses] = await conn.query(`
        SELECT DISTINCT c.id, c.nombre, ccl.tipo AS clasificacion
        FROM curso_grado cg
        JOIN cursos c ON c.id = cg.curso_id
        LEFT JOIN curso_clasificacion ccl ON ccl.curso_id = c.id
        WHERE cg.grado_id = ? AND (cg.seccion_id IS NULL OR cg.seccion_id = ?)
      `, [gradeId, student.seccion_id || null]);

      const courseResults = [];
      for (const course of assignedCourses) {
        const sectionClause = student.seccion_id ? ' AND (ca.seccion_id IS NULL OR ca.seccion_id = ?)' : ' AND ca.seccion_id IS NULL';
        const params = [course.id, gradeId, id];
        if (student.seccion_id) params.push(student.seccion_id);
        const [records] = await conn.query(`
          SELECT ca.tipo, ca.bimestre, ca.competencia_id, cc.nombre AS competencia,
                 an.nota
          FROM curso_actividad ca
          LEFT JOIN curso_competencia cc ON cc.id = ca.competencia_id
          LEFT JOIN actividad_nota an
            ON an.actividad_id = ca.id AND an.estudiante_dni = ?
          LEFT JOIN grados g ON g.id = ca.grado_id
          WHERE ca.curso_id = ? AND ca.grado_id = ?
            AND ca.periodo_escolar_id = ?
            ${sectionClause}
          ORDER BY ca.competencia_id, ca.tipo, ca.bimestre
        `, [String(student.dni), ...params]);

        const competenceMap = new Map();
        records.forEach((record) => {
          if (record.nota == null) return;
          const competenceKey = record.competencia_id
            ? String(record.competencia_id)
            : 'sin-competencia';
          if (!competenceMap.has(competenceKey)) {
            competenceMap.set(competenceKey, {
              nombre: record.competencia || 'Promedio del área',
              annual: [],
              quarters: new Map()
            });
          }
          const competence = competenceMap.get(competenceKey);
          const nota = Math.round(Number(record.nota));
          if (record.tipo === 'anual') competence.annual.push(nota);
          if (record.tipo === 'bimestre' && record.bimestre >= 1 && record.bimestre <= 4) {
            competence.quarters.set(Number(record.bimestre), nota);
          }
        });

        const competenceResults = [];
        competenceMap.forEach((competence) => {
          const annualValue = competence.annual.length
            ? Math.round(
              competence.annual.reduce((total, value) => total + value, 0) / competence.annual.length
            )
            : null;
          let finalValue = null;
          if (annualValue != null) {
            finalValue = annualValue;
          } else if (competence.quarters.size) {
            const values = [...competence.quarters.values()];
            finalValue = Math.round(values.reduce((total, value) => total + value, 0) / values.length);
          }
          if (finalValue != null) {
            competenceResults.push({
              competencia: competence.nombre,
              nota: finalValue,
              promedio_anual: annualValue,
              bimestres: Object.fromEntries(
                [...competence.quarters.entries()].sort(([a], [b]) => a - b)
              )
            });
          }
        });

        if (competenceResults.length) {
          const courseAverage = Math.round(
            competenceResults.reduce((total, item) => total + item.nota, 0) / competenceResults.length
          );
          courseResults.push({
            id: Number(course.id),
            curso: course.nombre,
            clasificacion: course.clasificacion || 'area_curricular',
            nota: courseAverage,
            competencias: competenceResults
          });
        }
      }

      const approved = courseResults.length > 0
        && courseResults.every((course) => course.nota >= minimum);
      const average = courseResults.length
        ? Math.round(courseResults.reduce((total, course) => total + course.nota, 0) / courseResults.length)
        : null;

      if (approved) {
        if (gradeNumber >= 5) {
          let previousGradesPassed = true;
          for (let previousGrade = 1; previousGrade <= 4; previousGrade += 1) {
            const historicalGradeId = numToId.get(previousGrade);
            let gradePassed = false;
            if (historicalGradeId) {
              for (const historicalYear of closedYears) {
                if (await aprobaronGradoAnterior(student, historicalGradeId, historicalYear)) {
                  gradePassed = true;
                  break;
                }
              }
            }
            if (!gradePassed) {
              previousGradesPassed = false;
              break;
            }
          }
          if (!previousGradesPassed) {
            graduationBlocked += 1;
            continue;
          }
          const certificateData = JSON.stringify({
            anio: year.anio,
            grado: '5.°',
            seccion: student.seccion_nombre || student.seccion_id || null,
            promedio_final: average,
            promedio_minimo: minimum,
            cursos: courseResults
          });
          await conn.query(`
            INSERT INTO estudiantes_graduados
              (dni, apellidos, nombres, anio, grado, seccion, promedio_final, situacion, datos_certificado)
            VALUES (?, ?, ?, ?, '5.°', ?, ?, 'APROBADO', ?)
            ON DUPLICATE KEY UPDATE
              apellidos = VALUES(apellidos),
              nombres = VALUES(nombres),
              seccion = VALUES(seccion),
              promedio_final = VALUES(promedio_final),
              situacion = VALUES(situacion),
              datos_certificado = VALUES(datos_certificado)
          `, [
            student.dni,
            student.apellidos,
            student.nombres,
            year.anio,
            student.seccion_nombre || null,
            average,
            certificateData
          ]);
          graduated++;
        } else {
          const nextGrade = gradeNumber + 1;
          const nextGradeId = numToId.get(nextGrade) || null;
          await conn.query(
            'UPDATE estudiantes SET grado = ?, grado_id = ? WHERE dni = ?',
            [nextGrade, nextGradeId, student.dni]
          );
          promoted++;
        }
      } else {
        repeated++;
        if (courseResults.length > 0) {
          const archiveData = JSON.stringify({ cursos: courseResults });
          await conn.query(`
            INSERT INTO boletas_anuales_archivadas
              (estudiante_dni, periodo_escolar_id, anio, grado, seccion, promedio_final, promedio_minimo, datos_boleta)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              grado = VALUES(grado),
              seccion = VALUES(seccion),
              promedio_final = VALUES(promedio_final),
              promedio_minimo = VALUES(promedio_minimo),
              datos_boleta = VALUES(datos_boleta)
          `, [
            student.dni,
            id,
            year.anio,
            student.grado_nombre || `${gradeNumber}.°`,
            student.seccion_nombre || null,
            average,
            minimum,
            archiveData
          ]);
        }
      }
    }

    await conn.query('UPDATE periodo_escolar SET cerrado = 1, activo = 0 WHERE id = ?', [id]);
    await conn.commit();
    return res.json({
      ok: true,
      promoted,
      repeated,
      graduated,
      graduationBlocked
    });
  } catch (e) {
    await conn.rollback();
    return res.status(500).json({ ok: false, error: e.message });
  } finally {
    conn.release();
  }
});

app.get('/api/estudiantes-graduados', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT id, dni, apellidos, nombres, anio, grado, seccion,
             promedio_final, situacion, datos_certificado, created_at
      FROM estudiantes_graduados
      ORDER BY anio DESC, apellidos, nombres
    `);
    const data = rows.map((row) => {
      let datos = null;
      try { datos = row.datos_certificado ? JSON.parse(row.datos_certificado) : null; } catch (_) {}
      return { ...row, datos_certificado: undefined, datos };
    });
    return res.json({ ok: true, data });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.delete('/api/estudiantes-graduados/:id', async (req, res) => {
  const id = Number(req.params.id || 0);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta el identificador del graduado' });
  try {
    const [result] = await pool.query('DELETE FROM estudiantes_graduados WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ ok: false, error: 'Graduado no existe' });
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

// Healthcheck
// app.get('/', (req, res) => {
//   res.json({ ok: true, name: 'Boletas API', version: '1.0.0' });
// });

// Docentes
app.get('/api/docentes', async (req, res) => {
  try {
    const sql = 'SELECT d.dni, d.nombre, d.descripcion, x.cursos FROM docente d LEFT JOIN (SELECT dc.dni, GROUP_CONCAT(c.nombre ORDER BY c.nombre SEPARATOR ", ") AS cursos FROM docente_curso dc JOIN cursos c ON c.id = dc.curso_id GROUP BY dc.dni) x ON x.dni COLLATE utf8mb4_unicode_ci = d.dni COLLATE utf8mb4_unicode_ci ORDER BY d.nombre';
    const [rows] = await pool.query(sql);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/docentes/:dni', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  if (!dni) return res.status(400).json({ ok: false, error: 'Falta dni' });
  try {
    const [rows] = await pool.query('SELECT dni, nombre FROM docente WHERE dni = ? LIMIT 1', [dni]);
    if (!rows || rows.length === 0) return res.status(404).json({ ok: false, error: 'Docente no encontrado' });
    res.json({ ok: true, data: rows[0] });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Cursos por docente con conteo de alumnos
app.get('/api/docentes/:dni/cursos', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  if (!dni) return res.status(400).json({ ok: false, error: 'Falta dni' });
  try {
    try { await pool.query("SET collation_connection = 'utf8mb4_unicode_ci'"); } catch (_) {}
    const sql = `
      SELECT c.id, c.nombre, c.descripcion,
             COALESCE(cnt.alumnos, 0) AS alumnos
      FROM docente_curso dc
      JOIN cursos c ON c.id = dc.curso_id
      LEFT JOIN (
        SELECT cg.curso_id, COUNT(DISTINCT e.dni) AS alumnos
        FROM curso_grado cg
        LEFT JOIN estudiantes e
          ON e.grado_id = cg.grado_id AND (cg.seccion_id IS NULL OR e.seccion_id = cg.seccion_id)
        GROUP BY cg.curso_id
      ) AS cnt ON cnt.curso_id = c.id
      WHERE CAST(dc.dni AS UNSIGNED) = CAST(? AS UNSIGNED)
      GROUP BY c.id, c.nombre, c.descripcion, cnt.alumnos
      ORDER BY c.nombre`;
    const [rows] = await pool.query(sql, [dni]);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/docentes/:dni/cursos/asignaciones', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  if (!dni) return res.status(400).json({ ok: false, error: 'Falta dni' });
  try {
    try { await pool.query("SET collation_connection = 'utf8mb4_unicode_ci'"); } catch (_) {}
    const sql = `
      SELECT c.id AS curso_id, c.nombre AS curso,
             g.id AS grado_id, g.nombre AS grado,
             s.id AS seccion_id, s.nombre AS seccion,
             COUNT(DISTINCT e.dni) AS alumnos
      FROM docente_curso dc
      JOIN cursos c ON c.id = dc.curso_id
      JOIN curso_grado cg ON cg.curso_id = c.id
      JOIN grados g ON g.id = cg.grado_id
      LEFT JOIN secciones s ON s.id = cg.seccion_id
      LEFT JOIN estudiantes e
        ON e.grado_id = g.id AND (cg.seccion_id IS NULL OR e.seccion_id = cg.seccion_id)
      WHERE CAST(dc.dni AS UNSIGNED) = CAST(? AS UNSIGNED)
      GROUP BY c.id, c.nombre, g.id, g.nombre, s.id, s.nombre
      ORDER BY c.nombre, g.nombre, s.nombre`;
    const [rows] = await pool.query(sql, [dni]);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});


app.get('/api/promedio-detalle', async (req, res) => {
  const cursoId = Number(req.query.curso_id || 0);
  const gradoId = Number(req.query.grado_id || 0);
  const seccionId = req.query.seccion_id ? Number(req.query.seccion_id) : null;
  if (!cursoId || !gradoId) return res.status(400).json({ ok: false, error: 'Falta curso_id o grado_id' });
  try {
    const activeYear = await getActiveSchoolYear();
    if (!activeYear) return res.json({ ok: true, data: [] });
    let sql = `
      SELECT pd.promedio_id, pd.actividad_id
      FROM promedio_detalle pd
      JOIN curso_actividad ca ON ca.id = pd.promedio_id
      WHERE ca.curso_id = ? AND ca.grado_id = ? AND ca.periodo_escolar_id = ?
    `;
    const params = [cursoId, gradoId, activeYear.id];
    if (seccionId) { sql += ' AND ca.seccion_id = ?'; params.push(seccionId); }
    else { sql += ' AND ca.seccion_id IS NULL'; }
    const [rows] = await pool.query(sql, params);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/promedio-detalle', async (req, res, next) => {
  if (req.auth?.role === 'docente') req.body.actividad_id = req.body.promedio_id;
  return requireAssignedActivity(req, res, next);
}, async (req, res) => {
  const { promedio_id, actividades_ids } = req.body;
  const promedioId = Number(promedio_id);
  const activityIds = Array.isArray(actividades_ids) ? [...new Set(actividades_ids.map(Number))] : [];
  if (!promedioId || !activityIds.length || activityIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    return res.status(400).json({ ok: false, error: 'Datos inválidos' });
  }
  try {
    const activeYear = await getActiveSchoolYear();
    if (!activeYear) return res.status(409).json({ ok: false, error: 'No hay un año escolar activo' });
    const [promedios] = await pool.query(
      'SELECT id, curso_id, grado_id, seccion_id, periodo_escolar_id, competencia_id, tipo, bimestre FROM curso_actividad WHERE id = ? LIMIT 1',
      [promedioId]
    );
    if (!promedios.length || !['bimestre', 'anual'].includes(promedios[0].tipo)) {
      return res.status(400).json({ ok: false, error: 'El destino no es un promedio válido' });
    }
    const promedio = promedios[0];
    if (!promedio.competencia_id) {
      return res.status(400).json({ ok: false, error: 'El promedio debe pertenecer a una competencia' });
    }
    if (Number(promedio.periodo_escolar_id) !== Number(activeYear.id)) {
      return res.status(403).json({ ok: false, error: 'El promedio no pertenece al año escolar activo' });
    }
    if (!await requireOpenActivityPeriod(promedioId, res)) return;
    const [sources] = await pool.query(
      'SELECT id, curso_id, grado_id, seccion_id, periodo_escolar_id, competencia_id, tipo, bimestre FROM curso_actividad WHERE id IN (?)',
      [activityIds]
    );
    if (sources.length !== activityIds.length || sources.some((source) => (
      Number(source.curso_id) !== Number(promedio.curso_id)
      || Number(source.grado_id) !== Number(promedio.grado_id)
      || String(source.seccion_id || '') !== String(promedio.seccion_id || '')
      || Number(source.periodo_escolar_id) !== Number(promedio.periodo_escolar_id)
      || Number(source.competencia_id) !== Number(promedio.competencia_id)
    ))) {
      return res.status(400).json({ ok: false, error: 'Las actividades y el promedio deben pertenecer a la misma competencia, curso, grado y sección' });
    }
    if (promedio.tipo === 'bimestre' && sources.some((source) => (
      source.tipo !== 'actividad' || Number(source.bimestre) !== Number(promedio.bimestre)
    ))) {
      return res.status(400).json({ ok: false, error: 'El promedio bimestral solo puede incluir actividades de su mismo bimestre' });
    }
    if (promedio.tipo === 'anual' && (
      sources.length !== 4
      || sources.some((source) => source.tipo !== 'bimestre')
      || sources.some((source) => Number(source.bimestre) < 1 || Number(source.bimestre) > 4)
      || new Set(sources.map((source) => Number(source.bimestre))).size !== 4
    )) {
      return res.status(400).json({ ok: false, error: 'El promedio anual debe incluir los 4 promedios bimestrales' });
    }
    const values = activityIds.map((activityId) => [promedioId, activityId]);
    await pool.query('INSERT IGNORE INTO promedio_detalle (promedio_id, actividad_id) VALUES ?', [values]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Estudiantes por curso asignado al docente
app.get('/api/docentes/:dni/cursos/:cursoId/estudiantes', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  const cursoId = Number(req.params.cursoId || 0);
  if (!dni || !cursoId) return res.status(400).json({ ok: false, error: 'Faltan dni y cursoId' });
  try {
    const [asig] = await pool.query('SELECT 1 FROM docente_curso WHERE CAST(dni AS UNSIGNED) = CAST(? AS UNSIGNED) AND curso_id = ? LIMIT 1', [dni, cursoId]);
    if (!asig || asig.length === 0) return res.status(404).json({ ok: false, error: 'Curso no asignado al docente' });
    const gradoId = req.query && req.query.grado_id ? Number(req.query.grado_id) : null;
    const seccionId = req.query && req.query.seccion_id ? Number(req.query.seccion_id) : null;
    let sql = `
      SELECT DISTINCT e.dni, e.apellidos, e.nombres, e.grado, e.seccion, e.grado_id, e.seccion_id
      FROM estudiantes e
      JOIN curso_grado cg
        ON e.grado_id = cg.grado_id AND (cg.seccion_id IS NULL OR e.seccion_id = cg.seccion_id)
      WHERE cg.curso_id = ?`;
    const params = [cursoId];
    if (gradoId) { sql += ' AND cg.grado_id = ?'; params.push(gradoId); }
    if (seccionId) { sql += ' AND cg.seccion_id = ?'; params.push(seccionId); }
    sql += ' ORDER BY e.apellidos, e.nombres';
    const [rows] = await pool.query(sql, params);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Docentes asignados a un curso
app.get('/api/cursos/:id/docentes', async (req, res) => {
  const id = Number(req.params.id || 0);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  try {
    try { await pool.query("SET collation_connection = 'utf8mb4_unicode_ci'"); } catch (_) {}
    const sql = `
      SELECT d.dni, d.nombre
      FROM docente_curso dc
      JOIN docente d ON CAST(d.dni AS UNSIGNED) = CAST(dc.dni AS UNSIGNED)
      WHERE dc.curso_id = ?
      ORDER BY d.nombre`;
    const [rows] = await pool.query(sql, [id]);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/curso-actividades', async (req, res) => {
  const cursoId = Number(req.query.curso_id || 0);
  const gradoId = Number(req.query.grado_id || 0);
  const seccionId = req.query.seccion_id ? Number(req.query.seccion_id) : null;
  if (!cursoId || !gradoId) return res.status(400).json({ ok: false, error: 'Falta curso_id o grado_id' });
  try {
    const activeYear = await getActiveSchoolYear();
    if (!activeYear) return res.json({ ok: true, data: [] });
    const params = [cursoId, gradoId, activeYear.id];
    let sql = `
      SELECT ca.id, ca.nombre, ca.orden, ca.tipo, ca.bimestre, ca.periodo_escolar_id,
             pe.anio, pe.promedio_minimo,
             ca.competencia_id, cc.nombre AS competencia_nombre, ca.created_at
      FROM curso_actividad ca
      LEFT JOIN curso_competencia cc ON cc.id = ca.competencia_id
      LEFT JOIN periodo_escolar pe ON pe.id = ca.periodo_escolar_id
      WHERE ca.curso_id = ? AND ca.grado_id = ? AND ca.periodo_escolar_id = ?
    `;
    if (seccionId) {
      sql += ' AND (ca.seccion_id IS NULL OR ca.seccion_id = ?)';
      params.push(seccionId);
    } else {
      sql += ' AND ca.seccion_id IS NULL';
    }
    sql += ' ORDER BY ca.orden, ca.id';
    const [rows] = await pool.query(sql, params);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/curso-actividades', async (req, res, next) => requireAssignedCourse(req, res, next), async (req, res) => {
  const { curso_id, grado_id, seccion_id, nombre } = req.body || {};
  const c = Number(curso_id || 0);
  const g = Number(grado_id || 0);
  const s = seccion_id ? Number(seccion_id) : null;
  const n = String(nombre || '').trim();
  const tipo = String(req.body?.tipo || 'actividad');
  const bimestre = req.body?.bimestre == null ? null : Number(req.body.bimestre);
  const competenciaId = Number(req.body?.competencia_id || 0);
  if (!c || !g || !n) return res.status(400).json({ ok: false, error: 'Faltan datos' });
  if (!['actividad', 'bimestre', 'anual'].includes(tipo)) {
    return res.status(400).json({ ok: false, error: 'Tipo de actividad inválido' });
  }
  if ((tipo === 'actividad' || tipo === 'bimestre') && (!Number.isInteger(bimestre) || bimestre < 1 || bimestre > 4)) {
    return res.status(400).json({ ok: false, error: 'El bimestre debe estar entre 1 y 4' });
  }
  if (tipo === 'anual' && bimestre !== null) {
    return res.status(400).json({ ok: false, error: 'El promedio anual no pertenece a un bimestre' });
  }
  if (!Number.isInteger(competenciaId) || competenciaId < 1) {
    return res.status(400).json({ ok: false, error: 'Selecciona la competencia de la actividad o promedio' });
  }
  try {
    const activeYear = await getActiveSchoolYear();
    if (!activeYear) return res.status(409).json({ ok: false, error: 'Primero registra y activa un año escolar' });
    const [competencies] = await pool.query(
      'SELECT id FROM curso_competencia WHERE id = ? AND curso_id = ? LIMIT 1',
      [competenciaId, c]
    );
    if (!competencies.length) return res.status(400).json({ ok: false, error: 'La competencia no pertenece al curso seleccionado' });
    if (tipo !== 'anual') {
      const [periods] = await pool.query(
        'SELECT activo, cerrado FROM periodo_bimestre WHERE periodo_escolar_id = ? AND numero = ? LIMIT 1',
        [activeYear.id, bimestre]
      );
      if (!periods.length || !periods[0].activo || periods[0].cerrado) {
        return res.status(403).json({ ok: false, error: 'El bimestre está desactivado o cerrado' });
      }
    }
    const sectionClause = s ? 'seccion_id = ?' : 'seccion_id IS NULL';
    const sectionParams = s ? [c, g, s] : [c, g];
    if (tipo !== 'actividad') {
      const [existingRows] = await pool.query(
        `SELECT id FROM curso_actividad WHERE curso_id = ? AND grado_id = ? AND ${sectionClause} AND periodo_escolar_id = ? AND competencia_id = ? AND tipo = ? AND ${tipo === 'anual' ? 'bimestre IS NULL' : 'bimestre = ?'} LIMIT 1`,
        [...sectionParams, activeYear.id, competenciaId, tipo, ...(tipo === 'bimestre' ? [bimestre] : [])]
      );
      if (existingRows.length) {
        return res.status(409).json({ ok: false, error: tipo === 'anual' ? 'El promedio anual ya existe' : 'El promedio de este bimestre ya existe' });
      }
      if (tipo === 'anual') {
        const [periodRows] = await pool.query(
          `SELECT COUNT(DISTINCT bimestre) AS total FROM curso_actividad WHERE curso_id = ? AND grado_id = ? AND ${sectionClause} AND periodo_escolar_id = ? AND competencia_id = ? AND tipo = 'bimestre' AND bimestre BETWEEN 1 AND 4`,
          [...sectionParams, activeYear.id, competenciaId]
        );
        if (Number(periodRows[0].total) !== 4) {
          return res.status(409).json({ ok: false, error: 'Primero debes calcular los 4 promedios bimestrales' });
        }
      }
    }
    const [ord] = await pool.query('SELECT COALESCE(MAX(orden),0)+1 AS next FROM curso_actividad WHERE curso_id = ? AND grado_id = ? AND ' + sectionClause + ' AND periodo_escolar_id = ?', [...sectionParams, activeYear.id]);
    const next = (ord[0] && ord[0].next) ? Number(ord[0].next) : 1;
    const [ins] = await pool.query('INSERT INTO curso_actividad (curso_id, grado_id, seccion_id, periodo_escolar_id, competencia_id, nombre, orden, tipo, bimestre) VALUES (?,?,?,?,?,?,?,?,?)', [c, g, s, activeYear.id, competenciaId, n, next, tipo, bimestre]);
    res.json({ ok: true, id: ins.insertId, orden: next });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.put('/api/curso-actividades/:id/bimestre', async (req, res, next) => requireAssignedActivity(req, res, next), async (req, res) => {
  const activityId = Number(req.params.id || 0);
  const bimestre = Number(req.body?.bimestre);
  const competenciaId = Number(req.body?.competencia_id || 0);
  if (!activityId || !Number.isInteger(bimestre) || bimestre < 1 || bimestre > 4 || !Number.isInteger(competenciaId) || competenciaId < 1) {
    return res.status(400).json({ ok: false, error: 'Actividad, bimestre o competencia inválidos' });
  }
  try {
    const activeYear = await getActiveSchoolYear();
    if (!activeYear) return res.status(409).json({ ok: false, error: 'No hay un año escolar activo' });
    const [periods] = await pool.query(
      'SELECT activo, cerrado FROM periodo_bimestre WHERE periodo_escolar_id = ? AND numero = ? LIMIT 1',
      [activeYear.id, bimestre]
    );
    if (!periods.length || !periods[0].activo || periods[0].cerrado) {
      return res.status(403).json({ ok: false, error: 'El bimestre está desactivado o cerrado' });
    }
    const [activities] = await pool.query(
      'SELECT curso_id, grado_id, seccion_id, tipo, bimestre FROM curso_actividad WHERE id = ? AND periodo_escolar_id = ? AND competencia_id IS NULL AND (bimestre IS NULL OR bimestre = ?) LIMIT 1',
      [activityId, activeYear.id, bimestre]
    );
    if (!activities.length) return res.status(404).json({ ok: false, error: 'Actividad no existe' });
    const activity = activities[0];
    if (!await requireOpenActivityPeriod(activityId, res, true)) return;
    const [competencies] = await pool.query(
      'SELECT id FROM curso_competencia WHERE id = ? AND curso_id = ? LIMIT 1',
      [competenciaId, activity.curso_id]
    );
    if (!competencies.length) return res.status(400).json({ ok: false, error: 'La competencia no pertenece al curso de la actividad' });
    const [averageLinks] = await pool.query('SELECT 1 FROM promedio_detalle WHERE promedio_id = ? LIMIT 1', [activityId]);
    if (activity.tipo !== 'actividad' || averageLinks.length) {
      return res.status(400).json({ ok: false, error: 'Solo se pueden reasignar actividades' });
    }

    await pool.query('UPDATE curso_actividad SET bimestre = ?, competencia_id = ? WHERE id = ?', [bimestre, competenciaId, activityId]);
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.delete('/api/curso-actividades/:id', async (req, res, next) => requireAssignedActivity(req, res, next), async (req, res) => {
  const id = Number(req.params.id || 0);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  try {
    if (!await requireOpenActivityPeriod(id, res, true)) return;
    await pool.query('DELETE FROM actividad_nota WHERE actividad_id = ?', [id]);
    await pool.query('DELETE FROM promedio_detalle WHERE promedio_id = ? OR actividad_id = ?', [id, id]);
    const [del] = await pool.query('DELETE FROM curso_actividad WHERE id = ?', [id]);
    if (del.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Actividad no existe' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/actividad-notas', async (req, res) => {
  const actividadId = Number(req.query.actividad_id || 0);
  if (!actividadId) return res.status(400).json({ ok: false, error: 'Falta actividad_id' });
  try {
    let rows;
    if (req.auth.role === 'alumno') {
      if (!await estudiantePerteneceActividad(actividadId, req.auth.dni)) {
        return res.status(403).json({ ok: false, error: 'No puedes consultar notas de esta actividad' });
      }
      [rows] = await pool.query(
        'SELECT actividad_id, estudiante_dni, nota FROM actividad_nota WHERE actividad_id = ? AND estudiante_dni = ?',
        [actividadId, String(req.auth.dni)]
      );
    } else if (req.auth.role === 'docente') {
      if (!await docenteTieneActividad(actividadId, req.auth.dni)) {
        return res.status(403).json({ ok: false, error: 'Actividad no asignada al docente' });
      }
      [rows] = await pool.query(`
        SELECT an.actividad_id, an.estudiante_dni, an.nota
        FROM actividad_nota an
        JOIN curso_actividad ca ON ca.id = an.actividad_id
        JOIN estudiantes e
          ON e.dni = an.estudiante_dni
          AND e.grado_id = ca.grado_id
          AND (ca.seccion_id IS NULL OR e.seccion_id = ca.seccion_id)
        WHERE an.actividad_id = ?
        ORDER BY an.estudiante_dni
      `, [actividadId]);
    } else {
      [rows] = await pool.query(
        'SELECT actividad_id, estudiante_dni, nota FROM actividad_nota WHERE actividad_id = ? ORDER BY estudiante_dni',
        [actividadId]
      );
    }
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/boleta-anual', async (req, res) => {
  if (req.auth?.role !== 'alumno' || !req.auth.dni) {
    return res.status(403).json({ ok: false, error: 'Esta boleta solo está disponible para el estudiante autenticado' });
  }
  try {
    const [rows] = await pool.query(`
      SELECT pe.anio, pe.promedio_minimo, ca.grado_id, g.nombre AS grado,
             c.id AS curso_id, c.nombre AS curso,
             cc.nombre AS competencia, an.nota,
             CASE WHEN ccl.tipo = 'competencia_transversal'
               THEN 'competencia_transversal' ELSE 'area_curricular'
             END AS tipo_clasificacion
      FROM actividad_nota an
      JOIN curso_actividad ca ON ca.id = an.actividad_id
      JOIN periodo_escolar pe ON pe.id = ca.periodo_escolar_id
      JOIN grados g ON g.id = ca.grado_id
      JOIN cursos c ON c.id = ca.curso_id
      LEFT JOIN curso_competencia cc ON cc.id = ca.competencia_id
      LEFT JOIN curso_clasificacion ccl ON ccl.curso_id = c.id
      LEFT JOIN boletas_anuales_archivadas baa
        ON baa.estudiante_dni = an.estudiante_dni
        AND baa.periodo_escolar_id = ca.periodo_escolar_id
      WHERE an.estudiante_dni = ? AND ca.tipo = 'anual'
        AND baa.id IS NULL
      ORDER BY pe.anio, ca.grado_id,
               CASE WHEN ccl.tipo = 'competencia_transversal' THEN 1 ELSE 0 END,
               c.nombre, cc.orden, ca.id
    `, [String(req.auth.dni)]);
    return res.json({ ok: true, data: rows });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/boleta-anual/cursos-aprobados', async (req, res) => {
  if (req.auth?.role !== 'alumno' || !req.auth.dni) {
    return res.status(403).json({ ok: false, error: 'El historial de cursos solo está disponible para el estudiante autenticado' });
  }
  const requestedCourseId = req.query.curso_id == null ? null : Number(req.query.curso_id);
  if (requestedCourseId != null && (!Number.isInteger(requestedCourseId) || requestedCourseId <= 0)) {
    return res.status(400).json({ ok: false, error: 'curso_id no es válido' });
  }
  try {
    const [activeYears] = await pool.query(
      'SELECT anio FROM periodo_escolar WHERE activo = 1 AND cerrado = 0 ORDER BY id DESC LIMIT 1'
    );
    if (!activeYears.length) return res.json({ ok: true, data: [] });

    const [rows] = await pool.query(`
      SELECT pe.id AS periodo_escolar_id, pe.anio, pe.promedio_minimo,
             ca.grado_id, ca.seccion_id, g.nombre AS grado, ca.curso_id, c.nombre AS curso,
             ccl.tipo AS tipo_clasificacion, ca.competencia_id,
             cc.nombre AS competencia, ca.tipo, ca.bimestre, an.nota
      FROM actividad_nota an
      JOIN curso_actividad ca ON ca.id = an.actividad_id
      JOIN periodo_escolar pe ON pe.id = ca.periodo_escolar_id
      JOIN grados g ON g.id = ca.grado_id
      JOIN cursos c ON c.id = ca.curso_id
      LEFT JOIN curso_competencia cc ON cc.id = ca.competencia_id
      LEFT JOIN curso_clasificacion ccl ON ccl.curso_id = c.id
      WHERE an.estudiante_dni = ? AND pe.anio < ? AND pe.cerrado = 1
        AND ca.tipo IN ('anual', 'bimestre')
        AND NOT EXISTS (
          SELECT 1
          FROM boletas_anuales_archivadas baa
          WHERE baa.estudiante_dni = an.estudiante_dni
            AND baa.periodo_escolar_id = ca.periodo_escolar_id
        )
      ORDER BY pe.anio, ca.grado_id, ca.curso_id, ca.competencia_id, ca.tipo, ca.bimestre
    `, [String(req.auth.dni), Number(activeYears[0].anio)]);

    const courseGroups = new Map();
    for (const row of rows) {
      const nota = Number(row.nota);
      if (row.nota == null || !Number.isFinite(nota)) continue;
      const courseKey = `${row.periodo_escolar_id}:${row.curso_id}`;
      if (!courseGroups.has(courseKey)) {
        courseGroups.set(courseKey, {
          periodo_escolar_id: Number(row.periodo_escolar_id),
          anio: Number(row.anio),
          promedio_minimo: Number(row.promedio_minimo),
          grado: row.grado,
          seccion_ids: new Set(),
          curso_id: Number(row.curso_id),
          curso: row.curso,
          tipo_clasificacion: row.tipo_clasificacion || 'area_curricular',
          competencias: new Map()
        });
      }

      const course = courseGroups.get(courseKey);
      if (row.seccion_id != null) course.seccion_ids.add(Number(row.seccion_id));
      const competenceKey = row.competencia_id == null ? 'sin-competencia' : String(row.competencia_id);
      if (!course.competencias.has(competenceKey)) {
        course.competencias.set(competenceKey, {
          competencia: row.competencia || 'Promedio del área',
          anuales: [],
          bimestres: new Map()
        });
      }
      const competence = course.competencias.get(competenceKey);
      const roundedGrade = Math.round(nota);
      if (row.tipo === 'anual') competence.anuales.push(roundedGrade);
      if (row.tipo === 'bimestre' && Number(row.bimestre) >= 1 && Number(row.bimestre) <= 4) {
        competence.bimestres.set(Number(row.bimestre), roundedGrade);
      }
    }

    const periodGroups = new Map();
    for (const course of courseGroups.values()) {
      const competencias = [...course.competencias.values()].map((competence) => {
        const nota = competence.anuales.length
          ? Math.round(competence.anuales.reduce((total, grade) => total + grade, 0) / competence.anuales.length)
          : competence.bimestres.size
            ? Math.round([...competence.bimestres.values()].reduce((total, grade) => total + grade, 0) / competence.bimestres.size)
            : null;
        return nota == null ? null : {
          competencia: competence.competencia,
          nota,
          bimestres: Object.fromEntries(competence.bimestres)
        };
      }).filter(Boolean);
      if (!competencias.length) continue;

      const promedio = Math.round(
        competencias.reduce((total, competence) => total + competence.nota, 0) / competencias.length
      );
      if (!periodGroups.has(course.periodo_escolar_id)) {
        periodGroups.set(course.periodo_escolar_id, []);
      }
      periodGroups.get(course.periodo_escolar_id).push({
        ...course,
        competencias,
        nota: promedio
      });
    }

    const approvedPeriods = [...periodGroups.entries()]
      .filter(([, coursesInPeriod]) => (
        coursesInPeriod.length > 0
        && coursesInPeriod.every((course) => course.nota >= course.promedio_minimo)
      ));
    const approvedPeriodIds = approvedPeriods.map(([periodId]) => periodId);
    const data = approvedPeriods
      .flatMap(([, coursesInPeriod]) => coursesInPeriod)
      .filter((course) => requestedCourseId == null || course.curso_id === requestedCourseId)
      .map(({ promedio_minimo, seccion_ids, ...course }) => ({
        ...course,
        seccion_ids: [...seccion_ids],
        actividades: []
      }));

    if (requestedCourseId != null && approvedPeriodIds.length) {
      const sectionConditions = approvedPeriods.map(([periodId, coursesInPeriod]) => {
        const params = [periodId];
        const sectionIds = [...new Set(coursesInPeriod.flatMap((course) => [...course.seccion_ids]))];
        let sectionCondition = 'ca.seccion_id IS NULL';
        if (sectionIds.length) {
          sectionCondition += ' OR ca.seccion_id IN (?)';
          params.push(sectionIds);
        }
        return {
          sql: `(ca.periodo_escolar_id = ? AND (${sectionCondition}))`,
          params
        };
      });
      const sectionFilterParams = sectionConditions.flatMap((condition) => condition.params);
      const [activityRows] = await pool.query(`
        SELECT ca.periodo_escolar_id, ca.curso_id, ca.id AS actividad_id, ca.nombre,
               ca.bimestre, ca.competencia_id, cc.nombre AS competencia,
               ca.grado_id, g.nombre AS grado, pe.anio, c.nombre AS curso,
               ccl.tipo AS tipo_clasificacion, an.nota
        FROM curso_actividad ca
        JOIN periodo_escolar pe ON pe.id = ca.periodo_escolar_id
        JOIN grados g ON g.id = ca.grado_id
        JOIN cursos c ON c.id = ca.curso_id
        LEFT JOIN curso_competencia cc ON cc.id = ca.competencia_id
        LEFT JOIN curso_clasificacion ccl ON ccl.curso_id = c.id
        LEFT JOIN actividad_nota an
          ON an.actividad_id = ca.id AND an.estudiante_dni = ?
        WHERE ca.curso_id = ? AND (${sectionConditions.map((condition) => condition.sql).join(' OR ')})
          AND ca.tipo = 'actividad'
        ORDER BY pe.anio, ca.bimestre, ca.orden, ca.id
      `, [String(req.auth.dni), requestedCourseId, ...sectionFilterParams]);
      const coursesByPeriod = new Map(data.map((course) => [
        `${course.periodo_escolar_id}:${course.curso_id}`,
        course
      ]));
      activityRows.forEach((row) => {
        const key = `${row.periodo_escolar_id}:${row.curso_id}`;
        let course = coursesByPeriod.get(key);
        if (!course) {
          course = {
            periodo_escolar_id: Number(row.periodo_escolar_id),
            anio: Number(row.anio),
            grado: row.grado,
            curso_id: Number(row.curso_id),
            curso: row.curso,
            tipo_clasificacion: row.tipo_clasificacion || 'area_curricular',
            competencias: [],
            nota: null,
            seccion_ids: [],
            actividades: []
          };
          coursesByPeriod.set(key, course);
          data.push(course);
        }
        course.actividades.push({
          id: Number(row.actividad_id),
          nombre: row.nombre,
          bimestre: row.bimestre == null ? null : Number(row.bimestre),
          competencia: row.competencia || 'Sin competencia',
          nota: row.nota == null ? null : Math.round(Number(row.nota)),
          anio: Number(row.anio),
          grado: row.grado
        });
      });
    }

    return res.json({ ok: true, data });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/boleta-anual/archivos', async (req, res) => {
  if (req.auth?.role !== 'alumno' || !req.auth.dni) {
    return res.status(403).json({ ok: false, error: 'Los años archivados solo están disponibles para el estudiante autenticado' });
  }
  try {
    const [rows] = await pool.query(`
      SELECT id, anio, grado, seccion, promedio_final, promedio_minimo, datos_boleta, created_at
      FROM boletas_anuales_archivadas
      WHERE estudiante_dni = ?
      ORDER BY anio DESC
    `, [String(req.auth.dni)]);
    const data = rows.map((row) => {
      let datosBoleta;
      try {
        datosBoleta = JSON.parse(row.datos_boleta);
      } catch {
        throw new Error(`El archivo del año ${row.anio} tiene datos inválidos`);
      }
      return { ...row, datos_boleta: datosBoleta };
    });
    return res.json({ ok: true, data });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/boleta-anual/archivos/:id/actividades', async (req, res) => {
  if (req.auth?.role !== 'alumno' || !req.auth.dni) {
    return res.status(403).json({ ok: false, error: 'Las actividades archivadas solo están disponibles para el estudiante autenticado' });
  }
  const archiveId = Number(req.params.id);
  const courseId = req.query.curso_id == null ? null : Number(req.query.curso_id);
  const courseName = String(req.query.curso || '').trim();
  if (!Number.isInteger(archiveId) || archiveId <= 0) {
    return res.status(400).json({ ok: false, error: 'El archivo solicitado no es válido' });
  }
  if ((courseId != null && (!Number.isInteger(courseId) || courseId <= 0)) || (!courseId && !courseName)) {
    return res.status(400).json({ ok: false, error: 'Selecciona un curso válido' });
  }

  try {
    const [archives] = await pool.query(
      'SELECT periodo_escolar_id, anio, grado, seccion FROM boletas_anuales_archivadas WHERE id = ? AND estudiante_dni = ? LIMIT 1',
      [archiveId, String(req.auth.dni)]
    );
    if (!archives.length) return res.status(404).json({ ok: false, error: 'No se encontró el año archivado' });

    const archive = archives[0];
    const courseCondition = courseId ? 'ca.curso_id = ?' : 'c.nombre = ?';
    const courseValue = courseId || courseName;
    const [rows] = await pool.query(`
      SELECT ca.id AS actividad_id, ca.nombre, ca.bimestre,
             cc.nombre AS competencia, c.nombre AS curso,
             ca.curso_id, pe.anio, an.nota
      FROM curso_actividad ca
      JOIN cursos c ON c.id = ca.curso_id
      JOIN periodo_escolar pe ON pe.id = ca.periodo_escolar_id
      LEFT JOIN curso_competencia cc ON cc.id = ca.competencia_id
      LEFT JOIN actividad_nota an
        ON an.actividad_id = ca.id AND an.estudiante_dni = ?
      WHERE ca.periodo_escolar_id = ? AND ${courseCondition}
        AND ca.tipo = 'actividad'
        AND ca.grado_id = (SELECT id FROM grados WHERE nombre = ? LIMIT 1)
        AND (
          ca.seccion_id IS NULL
          OR ca.seccion_id = (SELECT id FROM secciones WHERE nombre = ? LIMIT 1)
        )
      ORDER BY ca.bimestre, ca.orden, ca.id
    `, [String(req.auth.dni), archive.periodo_escolar_id, courseValue, archive.grado, archive.seccion]);

    const actividades = rows.map((row) => ({
      id: Number(row.actividad_id),
      nombre: row.nombre,
      bimestre: row.bimestre == null ? null : Number(row.bimestre),
      competencia: row.competencia || 'Sin competencia',
      nota: row.nota == null ? null : Math.round(Number(row.nota)),
      anio: Number(row.anio)
    }));
    return res.json({
      ok: true,
      data: {
        anio: Number(archive.anio),
        curso: rows[0]?.curso || courseName,
        actividades
      }
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/actividad-notas/bulk', async (req, res, next) => requireAssignedActivity(req, res, next), async (req, res) => {
  const { actividad_id, notas } = req.body || {};
  const a = Number(actividad_id || 0);
  if (!a || !Array.isArray(notas)) return res.status(400).json({ ok: false, error: 'Faltan datos' });
  const normalizedNotes = [];
  const submittedDnis = new Set();
  for (const item of notas) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return res.status(400).json({ ok: false, error: 'Hay una nota con formato inválido' });
    }
    const dni = String(item.dni || '').trim();
    if (!dni || dni.length > 20 || submittedDnis.has(dni)) {
      return res.status(400).json({ ok: false, error: 'Hay un DNI inválido o repetido en las notas' });
    }
    submittedDnis.add(dni);
    if (item.nota != null && typeof item.nota === 'string' && !item.nota.trim()) {
      return res.status(400).json({ ok: false, error: 'La calificación debe ser un número entre 0 y 20' });
    }
    const numericGrade = item.nota == null ? null : Number(item.nota);
    if (numericGrade != null && (!Number.isFinite(numericGrade) || numericGrade < 0 || numericGrade > 20)) {
      return res.status(400).json({ ok: false, error: 'La calificación debe ser un número entre 0 y 20' });
    }
    normalizedNotes.push({ dni, nota: numericGrade == null ? null : Math.round(numericGrade) });
  }
  if (normalizedNotes.length === 0) return res.json({ ok: true });

  try {
    const activity = await requireOpenActivityPeriod(a, res);
    if (!activity) return;
    if (!activity.competencia_id) {
      return res.status(409).json({ ok: false, error: 'Asigna una competencia antes de registrar notas o promedios' });
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const placeholders = normalizedNotes.map(() => '?').join(', ');
      const [eligibleRows] = await conn.query(`
        SELECT e.dni
        FROM estudiantes e
        JOIN curso_actividad ca
          ON ca.id = ?
          AND e.grado_id = ca.grado_id
          AND (ca.seccion_id IS NULL OR e.seccion_id = ca.seccion_id)
        WHERE e.dni IN (${placeholders})
      `, [a, ...normalizedNotes.map((item) => item.dni)]);
      const eligibleDnis = new Set(eligibleRows.map((row) => String(row.dni)));
      if (normalizedNotes.some((item) => !eligibleDnis.has(item.dni))) {
        await conn.rollback();
        return res.status(403).json({ ok: false, error: 'Una o más personas no pertenecen al grado o sección de esta actividad' });
      }

      // 1. Obtener notas existentes para comparar
      const [existingRows] = await conn.query('SELECT id, estudiante_dni, nota FROM actividad_nota WHERE actividad_id = ?', [a]);
      const existingMap = new Map();
      for (const row of existingRows) {
        existingMap.set(String(row.estudiante_dni), row);
      }

      for (const item of normalizedNotes) {
        const { dni, nota: val } = item;
        const current = existingMap.get(dni);

        if (current) {
          // Existe: Verificar si cambió
          const currentVal = current.nota != null ? Number(current.nota) : null;
          // Comparar considerando nulls y tolerancia float
          const changed = (val !== currentVal);
          
          if (changed) {
             // Guardar historial
             await conn.query('INSERT INTO nota_historial (nota_id, valor_anterior, valor_nuevo) VALUES (?, ?, ?)', [current.id, currentVal, val]);
             // Actualizar nota
             await conn.query('UPDATE actividad_nota SET nota = ? WHERE id = ?', [val, current.id]);
          }
        } else {
          // No existe: Insertar
          await conn.query('INSERT INTO actividad_nota (actividad_id, estudiante_dni, nota) VALUES (?,?,?)', [a, dni, val]);
        }
      }
      
      await conn.commit();
      res.json({ ok: true });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/actividad-notas/historial', async (req, res) => {
  const actividadId = Number(req.query.actividad_id || 0);
  if (!actividadId) return res.status(400).json({ ok: false, error: 'Falta actividad_id' });
  let dni = String(req.query.dni || '').trim();
  try {
    if (req.auth.role === 'alumno') {
      dni = String(req.auth.dni);
    } else if (!dni) {
      return res.status(400).json({ ok: false, error: 'Falta dni' });
    }
    if (req.auth.role === 'docente' && !await docenteTieneActividad(actividadId, req.auth.dni)) {
      return res.status(403).json({ ok: false, error: 'Actividad no asignada al docente' });
    }
    if (req.auth.role !== 'admin' && !await estudiantePerteneceActividad(actividadId, dni)) {
      return res.status(403).json({ ok: false, error: 'No puedes consultar el historial de esta nota' });
    }

    const [notaRows] = await pool.query('SELECT id, created_at, updated_at FROM actividad_nota WHERE actividad_id = ? AND estudiante_dni = ?', [actividadId, dni]);
    if (notaRows.length === 0) return res.json({ ok: true, data: null }); // No existe nota aún

    const nota = notaRows[0];
    const [histRows] = await pool.query('SELECT valor_anterior, valor_nuevo, fecha FROM nota_historial WHERE nota_id = ? ORDER BY fecha DESC', [nota.id]);
    
    // Obtener created_at de la actividad también, por si acaso
    const [actRows] = await pool.query('SELECT created_at FROM curso_actividad WHERE id = ?', [actividadId]);
    const actividadCreatedAt = actRows[0] ? actRows[0].created_at : null;

    res.json({ 
      ok: true, 
      data: {
        actividad_created_at: actividadCreatedAt,
        nota_created_at: nota.created_at,
        nota_updated_at: nota.updated_at,
        historial: histRows
      }
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Cursos
app.get('/api/cursos/clasificaciones', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT cc.curso_id, cc.tipo, c.nombre, c.descripcion
      FROM curso_clasificacion cc
      JOIN cursos c ON c.id = cc.curso_id
      ORDER BY cc.tipo, c.nombre
    `);
    return res.json({ ok: true, data: rows });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.put('/api/cursos/:id/clasificacion', async (req, res) => {
  const courseId = Number(req.params.id || 0);
  const type = String(req.body?.tipo || '');
  const allowedTypes = ['area_curricular', 'competencia_transversal'];
  if (!courseId || !allowedTypes.includes(type)) {
    return res.status(400).json({ ok: false, error: 'Selecciona un curso y una categoría válida' });
  }
  try {
    const [courses] = await pool.query('SELECT id FROM cursos WHERE id = ?', [courseId]);
    if (!courses.length) return res.status(404).json({ ok: false, error: 'Curso no existe' });
    await pool.query(
      'INSERT INTO curso_clasificacion (curso_id, tipo) VALUES (?, ?) ON DUPLICATE KEY UPDATE tipo = VALUES(tipo)',
      [courseId, type]
    );
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.delete('/api/cursos/:id/clasificacion', async (req, res) => {
  const courseId = Number(req.params.id || 0);
  if (!courseId) return res.status(400).json({ ok: false, error: 'Falta id del curso' });
  try {
    const [result] = await pool.query('DELETE FROM curso_clasificacion WHERE curso_id = ?', [courseId]);
    if (!result.affectedRows) return res.status(404).json({ ok: false, error: 'Clasificación no existe' });
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/cursos', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, nombre, descripcion FROM cursos ORDER BY nombre');
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/cursos/disponibles', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, nombre, descripcion FROM cursos WHERE id NOT IN (SELECT curso_id FROM docente_curso) ORDER BY nombre');
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/cursos/:id/competencias', async (req, res) => {
  const courseId = Number(req.params.id || 0);
  if (!courseId) return res.status(400).json({ ok: false, error: 'Falta id del curso' });
  try {
    const [rows] = await pool.query(`
      SELECT cc.id, cc.curso_id, cc.nombre, cc.orden, COUNT(ca.id) AS actividades_asociadas
      FROM curso_competencia cc
      LEFT JOIN curso_actividad ca ON ca.competencia_id = cc.id
      WHERE cc.curso_id = ?
      GROUP BY cc.id, cc.curso_id, cc.nombre, cc.orden
      ORDER BY cc.orden, cc.id
    `, [courseId]);
    return res.json({ ok: true, data: rows });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/cursos/:id/competencias', async (req, res) => {
  const courseId = Number(req.params.id || 0);
  const name = String(req.body?.nombre || '').trim();
  if (!courseId || !name || name.length > 180) {
    return res.status(400).json({ ok: false, error: 'Ingresa un nombre de competencia de hasta 180 caracteres' });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [courses] = await conn.query('SELECT id FROM cursos WHERE id = ? FOR UPDATE', [courseId]);
    if (!courses.length) {
      await conn.rollback();
      return res.status(404).json({ ok: false, error: 'Curso no existe' });
    }
    const [counts] = await conn.query('SELECT COUNT(*) AS total FROM curso_competencia WHERE curso_id = ?', [courseId]);
    if (Number(counts[0].total) >= 4) {
      await conn.rollback();
      return res.status(409).json({ ok: false, error: 'Cada curso puede tener máximo 4 competencias' });
    }
    const [orders] = await conn.query('SELECT COALESCE(MAX(orden), 0) + 1 AS siguiente FROM curso_competencia WHERE curso_id = ?', [courseId]);
    const [inserted] = await conn.query(
      'INSERT INTO curso_competencia (curso_id, nombre, orden) VALUES (?, ?, ?)',
      [courseId, name, Number(orders[0].siguiente)]
    );
    await conn.commit();
    return res.status(201).json({ ok: true, id: inserted.insertId });
  } catch (e) {
    await conn.rollback();
    if (e && e.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ ok: false, error: 'La competencia ya está registrada en este curso' });
    }
    return res.status(500).json({ ok: false, error: e.message });
  } finally {
    conn.release();
  }
});

app.put('/api/cursos/:cursoId/competencias/:id', async (req, res) => {
  const courseId = Number(req.params.cursoId || 0);
  const competencyId = Number(req.params.id || 0);
  const name = String(req.body?.nombre || '').trim();
  if (!courseId || !competencyId || !name || name.length > 180) {
    return res.status(400).json({ ok: false, error: 'Datos de competencia inválidos' });
  }
  try {
    const [result] = await pool.query(
      'UPDATE curso_competencia SET nombre = ? WHERE id = ? AND curso_id = ?',
      [name, competencyId, courseId]
    );
    if (!result.affectedRows) {
      const [rows] = await pool.query('SELECT id FROM curso_competencia WHERE id = ? AND curso_id = ?', [competencyId, courseId]);
      if (!rows.length) return res.status(404).json({ ok: false, error: 'Competencia no existe en este curso' });
    }
    return res.json({ ok: true });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ ok: false, error: 'La competencia ya está registrada en este curso' });
    }
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.delete('/api/cursos/:cursoId/competencias/:id', async (req, res) => {
  const courseId = Number(req.params.cursoId || 0);
  const competencyId = Number(req.params.id || 0);
  if (!courseId || !competencyId) return res.status(400).json({ ok: false, error: 'Falta curso o competencia' });
  try {
    const [usage] = await pool.query(
      'SELECT COUNT(*) AS total FROM curso_actividad WHERE curso_id = ? AND competencia_id = ?',
      [courseId, competencyId]
    );
    if (Number(usage[0].total) > 0) {
      return res.status(409).json({ ok: false, error: 'No se puede eliminar una competencia que ya tiene actividades o promedios asociados' });
    }
    const [result] = await pool.query(
      'DELETE FROM curso_competencia WHERE id = ? AND curso_id = ?',
      [competencyId, courseId]
    );
    if (!result.affectedRows) return res.status(404).json({ ok: false, error: 'Competencia no existe en este curso' });
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/cursos', async (req, res) => {
  const { nombre, descripcion } = req.body || {};
  if (!nombre || !String(nombre).trim()) {
    return res.status(400).json({ ok: false, error: 'Falta nombre' });
  }
  try {
    const [result] = await pool.query('INSERT INTO cursos (nombre, descripcion) VALUES (?, ?)', [String(nombre).trim(), descripcion ? String(descripcion).trim() : null]);
    res.json({ ok: true, id: result.insertId });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'Curso ya existe' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

// Actualizar curso
app.put('/api/cursos/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { nombre, descripcion } = req.body || {};
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  const updates = [];
  const params = [];
  if (typeof nombre === 'string' && nombre.trim()) { updates.push('nombre = ?'); params.push(nombre.trim()); }
  if (typeof descripcion === 'string') { updates.push('descripcion = ?'); params.push(descripcion.trim() || null); }
  if (updates.length === 0) return res.status(400).json({ ok: false, error: 'No hay campos para actualizar' });
  try {
    params.push(id);
    const [result] = await pool.query(`UPDATE cursos SET ${updates.join(', ')} WHERE id = ?`, params);
    if (result.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Curso no existe' });
    res.json({ ok: true, affected: result.affectedRows });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'Nombre de curso ya existe' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

// Eliminar curso (incluye limpieza de asignaciones)
app.delete('/api/cursos/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  try {
    await pool.query('DELETE FROM docente_curso WHERE curso_id = ?', [id]);
    const [result] = await pool.query('DELETE FROM cursos WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Curso no existe' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Asignaciones (ver cursos por docente) -> ver versión enriquecida más abajo

app.post('/api/asignaciones', async (req, res) => {
  const { dni, curso_id } = req.body || {};
  const d = String(dni || '').trim();
  const c = Number(curso_id);
  if (!d || !c) return res.status(400).json({ ok: false, error: 'Faltan dni y curso_id' });
  try {
    const [docRows] = await pool.query('SELECT dni FROM docente WHERE dni = ? LIMIT 1', [d]);
    if (docRows.length === 0) return res.status(404).json({ ok: false, error: 'Docente no existe' });
    const [curRows] = await pool.query('SELECT id FROM cursos WHERE id = ? LIMIT 1', [c]);
    if (curRows.length === 0) return res.status(404).json({ ok: false, error: 'Curso no existe' });
    const [result] = await pool.query('INSERT INTO docente_curso (dni, curso_id) VALUES (?, ?)', [d, c]);
    res.json({ ok: true, id: result.insertId });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'Asignación ya existe para este docente' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

app.delete('/api/asignaciones', async (req, res) => {
  const { dni, curso_id } = req.body || {};
  const d = String(dni || '').trim();
  const c = Number(curso_id);
  if (!d || !c) return res.status(400).json({ ok: false, error: 'Faltan dni y curso_id' });
  try {
    const [result] = await pool.query('DELETE FROM docente_curso WHERE dni = ? AND curso_id = ?', [d, c]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ ok: false, error: 'Asignación no existe' });
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/docentes', async (req, res) => {
  const { dni, nombre, descripcion } = req.body || {};
  if (!dni || !nombre) {
    return res.status(400).json({ ok: false, error: 'Faltan dni y nombre' });
  }
  // Generar contraseña: Primer nombre (primera palabra) + 2 primeros dígitos del DNI
  const primerNombre = nombre.trim().split(' ')[0];
  const password = (primerNombre + String(dni).substring(0, 2)) || String(dni).slice(-6);
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.query('INSERT INTO docente (dni, nombre, descripcion, password) VALUES (?, ?, ?, ?)', [dni, nombre, descripcion || null, passwordHash]);
    res.json({ ok: true, id: result.insertId, password });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'DNI ya registrado' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

// Actualizar docente
app.put('/api/docentes/:dni', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  const { nombre, descripcion, password } = req.body || {};
  if (!dni) return res.status(400).json({ ok: false, error: 'Falta dni' });
  try {
    const [rows] = await pool.query('SELECT dni FROM docente WHERE dni = ? LIMIT 1', [dni]);
    if (rows.length === 0) return res.status(404).json({ ok: false, error: 'Docente no existe' });
    const fields = [];
    const params = [];
    if (typeof nombre === 'string' && nombre.trim()) { fields.push('nombre = ?'); params.push(nombre.trim()); }
    if (typeof descripcion === 'string') { fields.push('descripcion = ?'); params.push(descripcion.trim() || null); }
    if (typeof password === 'string' && password.trim()) {
      fields.push('password = ?');
      params.push(await bcrypt.hash(password.trim(), 12));
    }
    if (fields.length === 0) return res.status(400).json({ ok: false, error: 'No hay campos para actualizar' });
    params.push(dni);
    const [result] = await pool.query(`UPDATE docente SET ${fields.join(', ')} WHERE dni = ?`, params);
    res.json({ ok: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Eliminar docente (incluye limpieza de asignaciones)
app.delete('/api/docentes/:dni', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  if (!dni) return res.status(400).json({ ok: false, error: 'Falta dni' });
  try {
    await pool.query('DELETE FROM docente_curso WHERE dni = ?', [dni]);
    const [result] = await pool.query('DELETE FROM docente WHERE dni = ?', [dni]);
    if (result.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Docente no existe' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Redundante: asegurar ruta /api/cursos registrada
app.get('/api/cursos', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, nombre, descripcion FROM cursos ORDER BY nombre');
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Estudiantes
app.get('/api/estudiantes', async (req, res) => {
  try {
    await emailAuthSchemaReady;
    let sql = `
      SELECT e.dni, e.apellidos, e.nombres, 
             e.email,
             COALESCE(g.nombre, CAST(e.grado AS CHAR)) as grado, 
             COALESCE(s.nombre, e.seccion) as seccion,
             e.grado_id, e.seccion_id
      FROM estudiantes e
      LEFT JOIN grados g ON g.id = e.grado_id
      LEFT JOIN secciones s ON s.id = e.seccion_id
    `;
    const params = [];
    if (req.auth?.role === 'alumno') {
      sql += ' WHERE e.dni = ?';
      params.push(req.auth.dni);
    }
    sql += ' ORDER BY e.apellidos, e.nombres';
    const [rows] = await pool.query(sql, params);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/alumnos/inicio', async (req, res) => {
  const dni = String(req.auth?.dni || '').trim();
  if (!dni) return res.status(401).json({ ok: false, error: 'Sesión de alumno inválida' });

  try {
    const [studentRows] = await pool.query(`
      SELECT e.dni, e.apellidos, e.nombres,
             COALESCE(g.nombre, CAST(e.grado AS CHAR)) AS grado,
             COALESCE(s.nombre, e.seccion) AS seccion,
             e.grado_id, e.seccion_id
      FROM estudiantes e
      LEFT JOIN grados g ON g.id = e.grado_id
      LEFT JOIN secciones s ON s.id = e.seccion_id
      WHERE e.dni = ?
      LIMIT 1
    `, [dni]);

    if (!studentRows.length) return res.json({ ok: true, data: { alumno: null, cursos: [] } });
    const alumno = studentRows[0];
    let gradoId = Number(alumno.grado_id) || 0;
    let seccionId = alumno.seccion_id == null ? null : Number(alumno.seccion_id);

    const normalize = (value) => String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase();
    const ordinalToNumber = {
      PRIMERO: 1, SEGUNDO: 2, TERCERO: 3,
      CUARTO: 4, QUINTO: 5, SEXTO: 6
    };
    const [grades, sections] = await Promise.all([
      !gradoId && alumno.grado
        ? pool.query('SELECT id, nombre FROM grados').then(([rows]) => rows)
        : Promise.resolve([]),
      seccionId == null && alumno.seccion
        ? pool.query('SELECT id FROM secciones WHERE nombre = ? LIMIT 1', [alumno.seccion]).then(([rows]) => rows)
        : Promise.resolve([])
    ]);

    if (!gradoId && grades.length) {
      const rawGrade = normalize(alumno.grado);
      const gradeNumberMatch = rawGrade.match(/\d+/);
      const gradeNumber = gradeNumberMatch ? Number(gradeNumberMatch[0]) : ordinalToNumber[rawGrade] || 0;
      const grade = gradeNumber
        ? grades.find((item) => normalize(item.nombre) === normalize(`${gradeNumber}°`))
          || grades.find((item) => normalize(item.nombre).includes(String(gradeNumber)))
        : grades.find((item) => normalize(item.nombre) === rawGrade);
      gradoId = Number(grade?.id) || 0;
    }
    if (seccionId == null && sections.length) seccionId = Number(sections[0].id);

    if (!gradoId) return res.json({ ok: true, data: { alumno, cursos: [] } });

    const [courseRows] = await pool.query(`
      SELECT DISTINCT c.id, c.nombre,
             COALESCE(ccl.tipo, 'area_curricular') AS clasificacion,
             d.dni AS docente_dni, d.nombre AS docente_nombre
      FROM curso_grado cg
      JOIN cursos c ON c.id = cg.curso_id
      LEFT JOIN curso_clasificacion ccl ON ccl.curso_id = c.id
      LEFT JOIN docente_curso dc ON dc.curso_id = c.id
      LEFT JOIN docente d ON CAST(d.dni AS UNSIGNED) = CAST(dc.dni AS UNSIGNED)
      WHERE cg.grado_id = ? AND (cg.seccion_id IS NULL OR cg.seccion_id = ?)
      ORDER BY c.nombre, d.nombre
    `, [gradoId, seccionId]);

    const coursesById = new Map();
    for (const row of courseRows) {
      if (!coursesById.has(row.id)) {
        coursesById.set(row.id, {
          id: row.id,
          nombre: row.nombre,
          clasificacion: row.clasificacion,
          docentes: []
        });
      }
      if (row.docente_dni && row.docente_nombre) {
        const course = coursesById.get(row.id);
        if (!course.docentes.some((teacher) => String(teacher.dni) === String(row.docente_dni))) {
          course.docentes.push({ dni: row.docente_dni, nombre: row.docente_nombre });
        }
      }
    }

    return res.json({
      ok: true,
      data: { alumno, cursos: [...coursesById.values()] }
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/admin/resumen', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM estudiantes) AS estudiantes,
        (SELECT COUNT(*) FROM docente) AS docentes,
        (SELECT COUNT(*) FROM cursos) AS cursos,
        (SELECT anio FROM periodo_escolar
         WHERE activo = 1 AND cerrado = 0
         ORDER BY id DESC LIMIT 1) AS anio
    `);
    const result = rows[0] || {};
    return res.json({
      ok: true,
      data: {
        estudiantes: Number(result.estudiantes) || 0,
        docentes: Number(result.docentes) || 0,
        cursos: Number(result.cursos) || 0,
        anio: result.anio == null ? null : Number(result.anio)
      }
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

// Crear estudiante (individual)
app.post('/api/estudiantes', async (req, res) => {
  const { dni, apellidos, nombres, email, grado, seccion } = req.body || {};
  const d = String(dni || '').trim();
  const a = String(apellidos || '').trim();
  const n = String(nombres || '').trim();
  const emailAddress = String(email || '').trim().toLowerCase();
  const registrationGrade = parseStudentRegistrationGrade(grado);
  
  if (!d || !a || !n) {
    return res.status(400).json({ ok: false, error: 'DNI, apellidos y nombres son obligatorios' });
  }
  if (!registrationGrade.valid) {
    return res.status(400).json({ ok: false, error: 'El grado debe estar entre 1.° y 5.°' });
  }
  if (emailAddress && !esCorreoValido(emailAddress)) {
    return res.status(400).json({ ok: false, error: 'El correo electrónico no es válido' });
  }

  // Helpers (replicados de bulk para consistencia)
  const normalizeSeccion = (s) => (s ? String(s).trim().toUpperCase() : null);

  const getOrCreateId = async (table, name) => {
      if (!name) return null;
      // Buscar
      let query = `SELECT id, nombre FROM ${table} WHERE nombre = ?`;
      let params = [name];
      if (table === 'grados') {
        const clean = name.replace('°', '');
        const withDegree = `${clean}°`;
        query = `SELECT id, nombre FROM ${table} WHERE nombre = ? OR nombre = ? ORDER BY LENGTH(nombre) DESC LIMIT 1`;
        params = [clean, withDegree];
      } else {
        query += ' LIMIT 1';
      }
      const [rows] = await pool.query(query, params);
      if (rows.length > 0) return rows[0].id;
      
      // Crear
      try {
        const [res] = await pool.query(`INSERT INTO ${table} (nombre) VALUES (?)`, [name]);
        return res.insertId;
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') {
           const [rowsRetry] = await pool.query(`SELECT id FROM ${table} WHERE nombre = ? LIMIT 1`, [name]);
           if (rowsRetry.length > 0) return rowsRetry[0].id;
        }
        throw e;
      }
  };

  try {
    await emailAuthSchemaReady;
    const normGrado = registrationGrade.normalized;
    const normSeccion = normalizeSeccion(seccion);

    let gradoId = null;
    let seccionId = null;

    if (normGrado) gradoId = await getOrCreateId('grados', normGrado);
    if (normSeccion) seccionId = await getOrCreateId('secciones', normSeccion);

    let legacyGrado = null;
    if (normGrado) {
       const match = String(normGrado).match(/(\d+)/);
       if (match) legacyGrado = parseInt(match[1], 10);
    }
    const legacySeccion = normSeccion || null;

    const [result] = await pool.query(
      'INSERT INTO estudiantes (dni, apellidos, nombres, email, grado_id, seccion_id, grado, seccion) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [d, a, n, emailAddress || null, gradoId, seccionId, legacyGrado, legacySeccion]
    );
    res.json({ ok: true, id: result.insertId });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'DNI ya registrado' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

app.post('/api/estudiantes/bulk', async (req, res) => {
  const { estudiantes } = req.body || {};
  if (!Array.isArray(estudiantes)) {
    return res.status(400).json({ ok: false, error: 'Formato inválido: se esperaba { estudiantes: [...] }' });
  }

  // 1. Filtrar estudiantes válidos
  const validStudents = estudiantes.filter(s => s.dni && s.apellidos && s.nombres);
  if (validStudents.length === 0) {
    return res.status(400).json({ ok: false, error: 'No hay estudiantes válidos para insertar' });
  }
  const registrationGrades = validStudents.map((student) => parseStudentRegistrationGrade(student.grado));
  if (registrationGrades.some((grade) => !grade.valid)) {
    return res.status(400).json({ ok: false, error: 'Todos los grados deben estar entre 1.° y 5.°' });
  }
  const invalidEmail = validStudents.some((student) => {
    const email = String(student.email || '').trim();
    return email && !esCorreoValido(email);
  });
  if (invalidEmail) {
    return res.status(400).json({ ok: false, error: 'Uno o más correos electrónicos no son válidos' });
  }

  const connection = await pool.getConnection();
  try {
    await emailAuthSchemaReady;
    await connection.beginTransaction();

    // 2. Procesar Grados y Secciones (Crear si no existen)
    const gradoMap = new Map(); // Nombre -> ID
    const seccionMap = new Map(); // Nombre -> ID

    // Helper para normalizar nombre de grado
    const normalizeGrado = (g) => parseStudentRegistrationGrade(g).normalized;

    const normalizeSeccion = (s) => {
        if (!s) return null;
        return String(s).trim().toUpperCase();
    };

    // Helper para obtener o crear ID
    const getOrCreateId = async (table, name, map) => {
      if (!name) return null;
      if (map.has(name)) return map.get(name);

      console.log(`[Bulk] Buscando/Creando ${table}: "${name}"`);

      // Buscar por nombre exacto
      let query = `SELECT id, nombre FROM ${table} WHERE nombre = ?`;
      let params = [name];

      // Lógica especial para grados: buscar "1" y "1°" como equivalentes
      if (table === 'grados') {
        const clean = name.replace('°', '');
        const withDegree = `${clean}°`;
        query = `SELECT id, nombre FROM ${table} WHERE nombre = ? OR nombre = ? ORDER BY LENGTH(nombre) DESC LIMIT 1`;
        params = [clean, withDegree];
      } else {
        query += ' LIMIT 1';
      }

      const [rows] = await connection.query(query, params);
      
      if (rows.length > 0) {
        console.log(`[Bulk] Encontrado ${table}: "${rows[0].nombre}" (buscado: "${name}") -> ID ${rows[0].id}`);
        map.set(name, rows[0].id); // Mapeamos el nombre buscado al ID encontrado
        return rows[0].id;
      }

      // Crear si no existe
      try {
        console.log(`[Bulk] Creando nuevo ${table}: "${name}"`);
        const [res] = await connection.query(`INSERT INTO ${table} (nombre) VALUES (?)`, [name]);
        map.set(name, res.insertId);
        return res.insertId;
      } catch (e) {
        // Manejar condición de carrera si otro proceso lo insertó
        if (e.code === 'ER_DUP_ENTRY') {
           const [rowsRetry] = await connection.query(`SELECT id FROM ${table} WHERE nombre = ? LIMIT 1`, [name]);
           if (rowsRetry.length > 0) {
             map.set(name, rowsRetry[0].id);
             return rowsRetry[0].id;
           }
        }
        throw e;
      }
    };

    // Pre-procesar todos los estudiantes para llenar los mapas
    // Usamos un Set para iterar solo valores únicos primero
    const uniqueGrados = new Set();
    const uniqueSecciones = new Set();

    validStudents.forEach(s => {
        const g = normalizeGrado(s.grado);
        const sec = normalizeSeccion(s.seccion);
        if (g) uniqueGrados.add(g);
        if (sec) uniqueSecciones.add(sec);
    });

    for (const g of uniqueGrados) await getOrCreateId('grados', g, gradoMap);
    for (const s of uniqueSecciones) await getOrCreateId('secciones', s, seccionMap);

    // 3. Preparar Bulk Insert
    const values = validStudents.map(s => {
      const normGrado = normalizeGrado(s.grado);
      const normSeccion = normalizeSeccion(s.seccion);

      const gradoId = normGrado ? gradoMap.get(normGrado) : null;
      const seccionId = normSeccion ? seccionMap.get(normSeccion) : null;
      
      // Intentar derivar valores legacy (solo numérico para grado)
      let legacyGrado = null;
      if (normGrado) {
          const match = String(normGrado).match(/(\d+)/);
          if (match) legacyGrado = parseInt(match[1], 10);
      }
      const legacySeccion = normSeccion || null;

      return [
        String(s.dni).trim(),
        String(s.apellidos).trim(),
        String(s.nombres).trim(),
        String(s.email || '').trim().toLowerCase() || null,
        gradoId,
        seccionId,
        legacyGrado,
        legacySeccion
      ];
    });

    const sql = `
      INSERT INTO estudiantes (dni, apellidos, nombres, email, grado_id, seccion_id, grado, seccion)
      VALUES ?
      ON DUPLICATE KEY UPDATE
        apellidos=VALUES(apellidos),
        nombres=VALUES(nombres),
        email=COALESCE(VALUES(email), email),
        grado_id=COALESCE(VALUES(grado_id), grado_id),
        seccion_id=COALESCE(VALUES(seccion_id), seccion_id),
        grado=COALESCE(VALUES(grado), grado),
        seccion=COALESCE(VALUES(seccion), seccion)
    `;

    await connection.query(sql, [values]);
    const studentsWithEmail = validStudents
      .filter((student) => String(student.email || '').trim())
      .map((student) => String(student.dni).trim());
    if (studentsWithEmail.length) {
      const placeholders = studentsWithEmail.map(() => '?').join(',');
      await connection.query(
        `DELETE FROM codigos_acceso_estudiante WHERE dni IN (${placeholders})`,
        studentsWithEmail
      );
      await connection.query(
        `DELETE FROM codigos_registro_estudiante WHERE dni IN (${placeholders})`,
        studentsWithEmail
      );
      await connection.query(
        `DELETE FROM codigos_verificacion_registro_estudiante WHERE dni IN (${placeholders})`,
        studentsWithEmail
      );
    }

    await connection.commit();
    res.json({ ok: true, count: values.length });

  } catch (e) {
    await connection.rollback();
    res.status(500).json({ ok: false, error: e.message });
  } finally {
    connection.release();
  }
});

// Estudiantes sin grado
app.get('/api/estudiantes/sin-grado', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT dni, apellidos, nombres FROM estudiantes WHERE grado IS NULL ORDER BY apellidos, nombres');
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Asignación masiva de grado y sección
app.post('/api/estudiantes/grados/bulk', async (req, res) => {
  const { grado, seccion, dnis, grado_id, seccion_id } = req.body || {};
  // Si envían ID, usamos eso. Si envían texto/número legacy, intentamos resolver.
  
  const list = Array.isArray(dnis) ? dnis.map(d => String(d || '').trim()).filter(Boolean) : [];
  if (list.length === 0) return res.status(400).json({ ok: false, error: 'Lista de DNI vacía' });

  try {
    const fields = [];
    const params = [];

    // Resolver Grado
    if (grado_id !== undefined && grado_id !== null && grado_id !== '') {
        const gradeId = Number(grado_id);
        if (!Number.isInteger(gradeId) || gradeId < 1) {
          return res.status(400).json({ ok: false, error: 'Grado inválido; debe estar entre 1.° y 5.°' });
        }
        const [gRows] = await pool.query('SELECT nombre FROM grados WHERE id = ?', [gradeId]);
        const registrationGrade = gRows.length ? parseStudentRegistrationGrade(gRows[0].nombre) : null;
        if (!registrationGrade?.valid || !registrationGrade.normalized) {
          return res.status(400).json({ ok: false, error: 'Grado inválido; debe estar entre 1.° y 5.°' });
        }
        fields.push('grado_id = ?', 'grado = ?');
        params.push(gradeId, Number(registrationGrade.normalized.match(/\d+/)[0]));
    } else if (grado !== undefined && grado !== null && String(grado).trim()) {
        const registrationGrade = parseStudentRegistrationGrade(grado);
        if (!registrationGrade.valid || !registrationGrade.normalized) {
          return res.status(400).json({ ok: false, error: 'Grado inválido; debe estar entre 1.° y 5.°' });
        }
        const gradeNumber = Number(registrationGrade.normalized.match(/\d+/)[0]);
        const [gRows] = await pool.query(
          'SELECT id FROM grados WHERE nombre = ? OR nombre = ? LIMIT 1',
          [registrationGrade.normalized, String(gradeNumber)]
        );
        fields.push('grado = ?');
        params.push(gradeNumber);
        if (gRows.length > 0) {
          fields.push('grado_id = ?');
          params.push(gRows[0].id);
        } else {
          fields.push('grado_id = NULL');
        }
    }

    // Resolver Sección
    if (seccion_id) {
        fields.push('seccion_id = ?'); params.push(seccion_id);
        const [sRows] = await pool.query('SELECT nombre FROM secciones WHERE id = ?', [seccion_id]);
        if (sRows.length > 0) {
            fields.push('seccion = ?'); params.push(sRows[0].nombre);
        }
    } else if (seccion) {
        const secName = String(seccion).trim();
        fields.push('seccion = ?'); params.push(secName);
        const [sRows] = await pool.query('SELECT id FROM secciones WHERE nombre = ? LIMIT 1', [secName]);
        if (sRows.length > 0) {
            fields.push('seccion_id = ?'); params.push(sRows[0].id);
        } else {
            fields.push('seccion_id = NULL');
        }
    }

    if (fields.length === 0) return res.status(400).json({ ok: false, error: 'Nada que actualizar' });

    const placeholders = list.map(() => '?').join(',');
    const sql2 = `UPDATE estudiantes SET ${fields.join(', ')} WHERE dni IN (${placeholders})`;
    const [result] = await pool.query(sql2, [...params, ...list]);
    res.json({ ok: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Actualizar estudiante
app.put('/api/estudiantes/:dni', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  const { apellidos, nombres, email, grado, seccion, grado_id, seccion_id } = req.body || {};
  if (!dni) return res.status(400).json({ ok: false, error: 'Falta dni' });
  const emailAddress = email == null ? '' : String(email).trim().toLowerCase();
  if (emailAddress && !esCorreoValido(emailAddress)) {
    return res.status(400).json({ ok: false, error: 'El correo electrónico no es válido' });
  }
  try {
    await emailAuthSchemaReady;
    const [rows] = await pool.query(`
      SELECT e.dni, e.grado_id, e.seccion_id, e.grado, e.seccion,
             g.nombre as grado_nombre
      FROM estudiantes e
      LEFT JOIN grados g ON g.id = e.grado_id
      WHERE e.dni = ? LIMIT 1
    `, [dni]);
    if (rows.length === 0) return res.status(404).json({ ok: false, error: 'Estudiante no existe' });
    const current = rows[0];
    
    const fields = [];
    const params = [];
    
    if (typeof apellidos === 'string' && apellidos.trim()) { fields.push('apellidos = ?'); params.push(apellidos.trim()); }
    if (typeof nombres === 'string' && nombres.trim()) { fields.push('nombres = ?'); params.push(nombres.trim()); }
    if (email !== undefined) { fields.push('email = ?'); params.push(emailAddress || null); }
    
    // Lógica para Grado
    let skipGrado = false;
    const currentGradoId = current.grado_id || null;
    const newGradoId = grado_id || null;
    
    // Construir valor de visualización actual tal como lo hace el GET
    const currentGradoDisplay = current.grado_nombre || (current.grado ? String(current.grado) : '');
    const newGradoDisplay = grado !== undefined && grado !== null ? String(grado) : '';

    // Si IDs son iguales (y definidos) O (IDs son nulos Y textos coinciden)
    // Nota: Comparar newGradoDisplay con currentGradoDisplay cubre el caso de legacy "7" vs "7"
    if (grado !== undefined) {
        if (currentGradoId && newGradoId && currentGradoId === newGradoId) {
            skipGrado = true;
        } else if (!currentGradoId && !newGradoId && newGradoDisplay == currentGradoDisplay) {
            skipGrado = true;
        }
    }

    if (!skipGrado) {
        if (grado_id !== undefined && grado_id !== null && grado_id !== '') {
          const gradeId = Number(grado_id);
          if (!Number.isInteger(gradeId) || gradeId < 1) {
            return res.status(400).json({ ok: false, error: 'Grado inválido; debe estar entre 1.° y 5.°' });
          }
          const [gRows] = await pool.query('SELECT nombre FROM grados WHERE id = ?', [gradeId]);
          const registrationGrade = gRows.length ? parseStudentRegistrationGrade(gRows[0].nombre) : null;
          if (!registrationGrade?.valid || !registrationGrade.normalized) {
            return res.status(400).json({ ok: false, error: 'Grado inválido; debe estar entre 1.° y 5.°' });
          }
          fields.push('grado_id = ?', 'grado = ?');
          params.push(gradeId, Number(registrationGrade.normalized.match(/\d+/)[0]));
        } else if (grado !== undefined) {
          if (grado === null || String(grado).trim() === '') {
            fields.push('grado = NULL');
            fields.push('grado_id = NULL');
          } else {
            const registrationGrade = parseStudentRegistrationGrade(grado);
            if (!registrationGrade.valid || !registrationGrade.normalized) {
              return res.status(400).json({ ok: false, error: 'Grado inválido; debe estar entre 1.° y 5.°' });
            }
            const gradeNumber = Number(registrationGrade.normalized.match(/\d+/)[0]);
            const [gRows] = await pool.query(
              'SELECT id FROM grados WHERE nombre = ? OR nombre = ? LIMIT 1',
              [registrationGrade.normalized, String(gradeNumber)]
            );
            fields.push('grado = ?');
            params.push(gradeNumber);
            if (gRows.length > 0) {
              fields.push('grado_id = ?');
              params.push(gRows[0].id);
            } else {
              fields.push('grado_id = NULL');
            }
          }
        }
    }

    // Lógica para Sección
    let skipSeccion = false;
    const currentSeccionId = current.seccion_id || null;
    const newSeccionId = seccion_id || null;
    const currentSeccionDisplay = current.seccion || '';
    const newSeccionDisplay = seccion !== undefined && seccion !== null ? String(seccion) : '';

    if (seccion !== undefined) {
        if (currentSeccionId && newSeccionId && currentSeccionId === newSeccionId) {
            skipSeccion = true;
        } else if (!currentSeccionId && !newSeccionId && newSeccionDisplay == currentSeccionDisplay) {
            skipSeccion = true;
        }
    }

    if (!skipSeccion) {
        if (seccion_id) {
          fields.push('seccion_id = ?'); params.push(seccion_id);
          const [sRows] = await pool.query('SELECT nombre FROM secciones WHERE id = ?', [seccion_id]);
          if (sRows.length > 0) {
            fields.push('seccion = ?'); params.push(sRows[0].nombre);
          }
        } else if (seccion !== undefined) {
          if (seccion === null || seccion === '') {
            fields.push('seccion = NULL');
            fields.push('seccion_id = NULL');
          } else {
            const sName = String(seccion).trim().toUpperCase();
            const [sRows] = await pool.query('SELECT id FROM secciones WHERE nombre = ? LIMIT 1', [sName]);
            if (sRows.length > 0) {
                fields.push('seccion_id = ?'); params.push(sRows[0].id);
                fields.push('seccion = ?'); params.push(sName);
            } else {
                // Permitir guardar texto legacy, pero sin ID
                fields.push('seccion = ?'); params.push(sName);
                fields.push('seccion_id = NULL');
            }
          }
        }
    }

    if (fields.length === 0) return res.status(400).json({ ok: false, error: 'No hay campos para actualizar' });
    params.push(dni);
    const [result] = await pool.query(`UPDATE estudiantes SET ${fields.join(', ')} WHERE dni = ?`, params);
    if (email !== undefined && result.affectedRows) {
      await pool.query('DELETE FROM codigos_acceso_estudiante WHERE dni = ?', [dni]);
      await pool.query('DELETE FROM codigos_registro_estudiante WHERE dni = ?', [dni]);
      await pool.query('DELETE FROM codigos_verificacion_registro_estudiante WHERE dni = ?', [dni]);
    }
    res.json({ ok: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Eliminar estudiante
app.delete('/api/estudiantes-masivo', async (req, res) => {
  const grado = req.query.grado ? Number(req.query.grado) : null;
  const seccion = req.query.seccion ? String(req.query.seccion).trim() : null;
  const deleteAll = req.query.all === 'true';

  if (!grado && !seccion && !deleteAll) {
    return res.status(400).json({ ok: false, error: 'Debe especificar grado, sección o all=true para eliminar' });
  }
  if (deleteAll && (grado || seccion)) {
    return res.status(400).json({ ok: false, error: 'No combine all=true con filtros de grado o sección' });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const conditions = [];
    const params = [];

    if (grado) {
      conditions.push('grado = ?');
      params.push(grado);
    }
    if (seccion) {
      conditions.push('seccion = ?');
      params.push(seccion);
    }
    const whereClause = conditions.length ? conditions.join(' AND ') : '1 = 1';

    const [studentRows] = await connection.query(
      `SELECT dni FROM estudiantes WHERE ${whereClause}`,
      params
    );
    const studentDnis = studentRows.map((student) => String(student.dni));
    if (studentDnis.length) {
      const placeholders = studentDnis.map(() => '?').join(',');
      await connection.query(`DELETE FROM codigos_acceso_estudiante WHERE dni IN (${placeholders})`, studentDnis);
      await connection.query(`DELETE FROM codigos_registro_estudiante WHERE dni IN (${placeholders})`, studentDnis);
      await connection.query(`DELETE FROM codigos_verificacion_registro_estudiante WHERE dni IN (${placeholders})`, studentDnis);
    }
    const [result] = await connection.query(
      `DELETE FROM estudiantes WHERE ${whereClause}`,
      params
    );
    await connection.commit();
    res.json({ ok: true, affected: result.affectedRows });
  } catch (e) {
    if (connection) await connection.rollback();
    res.status(500).json({ ok: false, error: e.message });
  } finally {
    if (connection) connection.release();
  }
});

app.delete('/api/estudiantes/:dni', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  if (!dni) return res.status(400).json({ ok: false, error: 'Falta dni' });
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [result] = await connection.query('DELETE FROM estudiantes WHERE dni = ?', [dni]);
    if (result.affectedRows === 0) {
      await connection.rollback();
      return res.status(404).json({ ok: false, error: 'Estudiante no existe' });
    }
    await connection.query('DELETE FROM codigos_acceso_estudiante WHERE dni = ?', [dni]);
    await connection.query('DELETE FROM codigos_registro_estudiante WHERE dni = ?', [dni]);
    await connection.query('DELETE FROM codigos_verificacion_registro_estudiante WHERE dni = ?', [dni]);
    await connection.commit();
    res.json({ ok: true });
  } catch (e) {
    if (connection) await connection.rollback();
    res.status(500).json({ ok: false, error: e.message });
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/configuracion/sistema', async (_req, res) => {
  try {
    const config = await cargarConfiguracionSistema();
    return res.json({ ok: true, data: config });
  } catch (e) {
    console.error('No se pudo cargar la configuración del sistema:', e.message);
    return res.status(500).json({ ok: false, error: 'No se pudo cargar la configuración del sistema' });
  }
});

app.put('/api/configuracion/sistema', requireAuth, requireRole(['admin']), async (req, res) => {
  const config = req.body?.config;
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return res.status(400).json({ ok: false, error: 'La configuración enviada no es válida' });
  }

  let serializedConfig;
  try {
    serializedConfig = JSON.stringify(config);
  } catch (e) {
    return res.status(400).json({ ok: false, error: 'La configuración enviada no se pudo procesar' });
  }

  try {
    await emailAuthSchemaReady;
    await pool.query(`
      INSERT INTO configuracion_sistema (id, config_json)
      VALUES (1, ?)
      ON DUPLICATE KEY UPDATE config_json = VALUES(config_json)
    `, [serializedConfig]);
    return res.json({ ok: true });
  } catch (e) {
    console.error('No se pudo guardar la configuración del sistema:', e.message);
    return res.status(500).json({ ok: false, error: 'No se pudo guardar la configuración del sistema' });
  }
});

app.post('/api/estudiantes/:dni/codigo-registro', async (req, res) => {
  const dni = String(req.params.dni || '').trim();
  if (!/^\d{8}$/.test(dni)) {
    return res.status(400).json({ ok: false, error: 'DNI inválido' });
  }

  let connection;
  const enrollmentCode = String(crypto.randomInt(1000000000, 10000000000));
  try {
    await emailAuthSchemaReady;
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [students] = await connection.query(
      'SELECT dni, email FROM estudiantes WHERE dni = ? LIMIT 1 FOR UPDATE',
      [dni]
    );
    if (!students.length) {
      await connection.rollback();
      return res.status(404).json({ ok: false, error: 'Estudiante no existe' });
    }
    if (String(students[0].email || '').trim()) {
      await connection.rollback();
      return res.status(409).json({ ok: false, error: 'El estudiante ya tiene un correo registrado' });
    }

    await connection.query(`
      INSERT INTO codigos_registro_estudiante (dni, code_hash, expires_at, attempts, created_at)
      VALUES (?, ?, NULL, 0, NOW())
      ON DUPLICATE KEY UPDATE
        code_hash = VALUES(code_hash),
        expires_at = VALUES(expires_at),
        attempts = 0,
        created_at = NOW()
    `, [dni, hashCodigoRegistroEstudiante(dni, enrollmentCode)]);
    await connection.query('DELETE FROM codigos_verificacion_registro_estudiante WHERE dni = ?', [dni]);
    await connection.commit();
    return res.json({ ok: true, code: enrollmentCode });
  } catch (e) {
    if (connection) await connection.rollback();
    console.error('No se pudo generar el código de registro del estudiante:', e.message);
    return res.status(500).json({ ok: false, error: 'No se pudo generar el código de registro' });
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/configuracion/correo', requireAuth, requireRole(['admin']), async (req, res) => {
  try {
    const config = await cargarConfiguracionCorreo();
    return res.json({
      ok: true,
      data: config ? {
        smtp_host: config.smtp_host,
        smtp_port: config.smtp_port,
        smtp_user: config.smtp_user,
        sender_email: config.sender_email,
        sender_name: config.sender_name,
        password_configured: Boolean(config.password_encrypted)
      } : null
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'No se pudo cargar la configuración de correo' });
  }
});

app.put('/api/configuracion/correo', requireAuth, requireRole(['admin']), async (req, res) => {
  const { smtp_host, smtp_port, smtp_user, sender_email, sender_name, smtp_password } = req.body || {};
  const host = String(smtp_host || '').trim();
  const port = Number(smtp_port);
  const user = String(smtp_user || '').trim();
  const from = String(sender_email || '').trim().toLowerCase();
  const fromName = String(sender_name || '').trim();
  const password = typeof smtp_password === 'string' ? smtp_password : '';
  if (!host || host.length > 255 || !Number.isInteger(port) || port < 1 || port > 65535
      || !user || user.length > 255 || !esCorreoValido(from) || fromName.length > 150
      || password.length > 1024) {
    return res.status(400).json({ ok: false, error: 'Revisa los datos del servidor y el correo remitente' });
  }
  try {
    const current = await cargarConfiguracionCorreo();
    if (!password && !current?.password_encrypted) {
      return res.status(400).json({ ok: false, error: 'Ingresa la contraseña SMTP o una clave de aplicación' });
    }
    const passwordToUse = password || decryptEmailSecret(current.password_encrypted);
    const mailConfig = {
      smtp_host: host,
      smtp_port: port,
      smtp_user: user,
      sender_email: from,
      sender_name: fromName || 'Sistema de Boletas'
    };
    await crearTransportadorCorreo(mailConfig, passwordToUse).verify();
    const encryptedPassword = password ? encryptEmailSecret(password) : current.password_encrypted;
    await pool.query(`
      INSERT INTO configuracion_correo
        (id, smtp_host, smtp_port, smtp_user, sender_email, sender_name, password_encrypted)
      VALUES (1, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        smtp_host = VALUES(smtp_host),
        smtp_port = VALUES(smtp_port),
        smtp_user = VALUES(smtp_user),
        sender_email = VALUES(sender_email),
        sender_name = VALUES(sender_name),
        password_encrypted = VALUES(password_encrypted)
    `, [host, port, user, from, mailConfig.sender_name, encryptedPassword]);
    return res.json({ ok: true });
  } catch (e) {
    console.error('No se pudo validar o guardar el servidor SMTP:', e.message);
    return res.status(400).json({ ok: false, error: 'No se pudo conectar con el servidor SMTP. Verifica los datos y la contraseña de aplicación.' });
  }
});

// Login Docente
app.post('/api/login/docente', loginLimiter, async (req, res) => {
  const { dni, password } = req.body || {};
  if (!dni || !password) {
    return res.status(400).json({ ok: false, error: 'Faltan credenciales' });
  }
  try {
    const [rows] = await pool.query('SELECT dni, password FROM docente WHERE dni = ? LIMIT 1', [dni]);
    if (rows.length === 0) {
      return res.status(401).json({ ok: false, error: 'Credenciales inválidas' });
    }
    const row = rows[0];
    let valid = false;
    if (typeof row.password === 'string' && row.password.startsWith('$2')) {
      valid = await bcrypt.compare(password, row.password);
    } else {
      valid = password === row.password;
      if (valid) {
        const passwordHash = await bcrypt.hash(password, 12);
        await pool.query('UPDATE docente SET password = ? WHERE dni = ?', [passwordHash, dni]);
      }
    }
    if (!valid) return res.status(401).json({ ok: false, error: 'Credenciales inválidas' });
    const token = signToken({ role: 'docente', dni: String(dni) });
    res.json({ ok: true, token });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/login/admin', loginLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  if (String(username || '').trim() !== ADMIN_USER || !password || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ ok: false, error: 'Credenciales inválidas' });
  }
  const token = signToken({ role: 'admin', username: ADMIN_USER });
  return res.json({ ok: true, token });
});

// Solicitar código de acceso por correo
app.post('/api/login/alumno', loginLimiter, studentCodeRequestLimiter, async (req, res) => {
  const { dni } = req.body || {};
  const studentDni = String(dni || '').trim();
  const genericResponse = {
    ok: true,
    requires_registration: false,
    message: 'Si el DNI tiene un correo registrado, enviaremos un código de acceso.'
  };
  const registrationResponse = {
    ok: true,
    requires_registration: true,
    message: 'No hay un correo registrado para este DNI. Ingresa el código institucional y el correo que deseas registrar.'
  };
  if (!/^\d{8}$/.test(studentDni)) {
    return res.status(400).json({ ok: false, error: 'Ingresa un DNI válido de 8 dígitos' });
  }
  try {
    await emailAuthSchemaReady;
    const [students] = await pool.query(
      'SELECT dni, apellidos, nombres, email FROM estudiantes WHERE dni = ? LIMIT 1',
      [studentDni]
    );
    const student = students[0];
    if (!student) return res.json(genericResponse);
    const registeredEmail = String(student.email || '').trim();
    if (!registeredEmail) {
      await pool.query('DELETE FROM codigos_acceso_estudiante WHERE dni = ?', [studentDni]);
      return res.json(registrationResponse);
    }
    if (!esCorreoValido(registeredEmail)) {
      return res.status(409).json({
        ok: false,
        error: 'El correo registrado no es válido. Contacta con la institución para corregirlo.'
      });
    }

    const mailConfig = await cargarConfiguracionCorreo();
    if (!mailConfig?.password_encrypted) {
      return res.status(503).json({ ok: false, error: 'El envío de códigos no está configurado. Contacta con la institución.' });
    }

    const [recentRequests] = await pool.query(`
      SELECT requested_at > DATE_SUB(NOW(), INTERVAL 60 SECOND) AS reciente
      FROM codigos_acceso_estudiante
      WHERE dni = ?
      LIMIT 1
    `, [studentDni]);
    if (Number(recentRequests[0]?.reciente) === 1) return res.json(genericResponse);

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = hashCodigoEstudiante(studentDni, code);
    await pool.query(`
      INSERT INTO codigos_acceso_estudiante (dni, code_hash, expires_at, attempts, requested_at)
      VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE), 0, NOW())
      ON DUPLICATE KEY UPDATE
        code_hash = VALUES(code_hash),
        expires_at = VALUES(expires_at),
        attempts = 0,
        requested_at = NOW()
    `, [studentDni, codeHash]);
    try {
      await enviarCodigoEstudiante({ ...student, email: registeredEmail }, code, mailConfig);
    } catch (mailError) {
      await pool.query(
        'DELETE FROM codigos_acceso_estudiante WHERE dni = ? AND code_hash = ?',
        [studentDni, codeHash]
      );
      console.error('No se pudo enviar el código de acceso del estudiante:', mailError.message);
      return res.status(502).json({ ok: false, error: 'No se pudo enviar el código. Intenta nuevamente más tarde.' });
    }
    return res.json(genericResponse);
  } catch (e) {
    console.error('Error al solicitar código de acceso de estudiante:', e.message);
    return res.status(500).json({ ok: false, error: 'No se pudo procesar la solicitud de acceso' });
  }
});

app.post('/api/estudiantes/codigos-registro/exportar', async (req, res) => {
  let connection;
  try {
    await emailAuthSchemaReady;
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [students] = await connection.query(`
      SELECT dni, apellidos, nombres, grado, seccion
      FROM estudiantes
      WHERE email IS NULL OR TRIM(email) = ''
      ORDER BY apellidos, nombres, dni
      FOR UPDATE
    `);

    if (students.length === 0) {
      await connection.commit();
      return res.json({ ok: true, data: [], generated: 0, replaced: 0 });
    }

    const studentDnis = students.map((student) => String(student.dni));
    const placeholders = studentDnis.map(() => '?').join(',');
    const [existingCodes] = await connection.query(`
      SELECT dni
      FROM codigos_registro_estudiante
      WHERE dni IN (${placeholders})
      FOR UPDATE
    `, studentDnis);
    const codesByDni = new Map(existingCodes.map((code) => [String(code.dni), code]));
    const generatedCodes = [];
    let replaced = 0;

    for (const student of students) {
      const dni = String(student.dni);
      const existingCode = codesByDni.get(dni);
      if (existingCode) replaced += 1;

      const code = String(crypto.randomInt(1000000000, 10000000000));
      await connection.query(`
        INSERT INTO codigos_registro_estudiante (dni, code_hash, expires_at, attempts, created_at)
        VALUES (?, ?, NULL, 0, NOW())
        ON DUPLICATE KEY UPDATE
          code_hash = VALUES(code_hash),
          expires_at = VALUES(expires_at),
          attempts = 0,
          created_at = NOW()
      `, [dni, hashCodigoRegistroEstudiante(dni, code)]);
      generatedCodes.push({
        dni,
        apellidos: student.apellidos || '',
        nombres: student.nombres || '',
        grado: student.grado || '',
        seccion: student.seccion || '',
        code
      });
    }

    if (generatedCodes.length > 0) {
      const generatedDnis = generatedCodes.map((student) => student.dni);
      const generatedPlaceholders = generatedDnis.map(() => '?').join(',');
      await connection.query(
        `DELETE FROM codigos_verificacion_registro_estudiante WHERE dni IN (${generatedPlaceholders})`,
        generatedDnis
      );
    }

    await connection.commit();
    return res.json({
      ok: true,
      data: generatedCodes,
      generated: generatedCodes.length,
      replaced
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('No se pudieron generar los códigos institucionales para exportar:', error.message);
    return res.status(500).json({ ok: false, error: 'No se pudieron generar los códigos institucionales' });
  } finally {
    if (connection) connection.release();
  }
});

app.post('/api/login/alumno/registro', loginLimiter, studentRegistrationLimiter, async (req, res) => {
  const studentDni = String(req.body?.dni || '').trim();
  const enrollmentCode = String(req.body?.codigo_registro || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^\d{8}$/.test(studentDni) || !/^\d{10}$/.test(enrollmentCode) || !esCorreoValido(email)) {
    return res.status(400).json({ ok: false, error: 'Revisa el DNI, el código institucional y el correo electrónico' });
  }

  let mailConfig;
  try {
    await emailAuthSchemaReady;
    mailConfig = await cargarConfiguracionCorreo();
  } catch (e) {
    console.error('No se pudo cargar la configuración de correo para el registro:', e.message);
    return res.status(500).json({ ok: false, error: 'No se pudo cargar la configuración de correo' });
  }
  if (!mailConfig?.password_encrypted) {
    return res.status(503).json({ ok: false, error: 'El envío de códigos no está configurado. Contacta con la institución.' });
  }

  const verificationCode = String(crypto.randomInt(100000, 1000000));
  const verificationHash = hashCodigoVerificacionRegistro(studentDni, verificationCode);
  let student;
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [students] = await connection.query(`
      SELECT dni, apellidos, nombres, email
      FROM estudiantes
      WHERE dni = ?
      LIMIT 1
      FOR UPDATE
    `, [studentDni]);
    const [enrollmentCodes] = await connection.query(`
      SELECT code_hash, attempts, (expires_at IS NULL OR expires_at > NOW()) AS vigente
      FROM codigos_registro_estudiante
      WHERE dni = ?
      LIMIT 1
      FOR UPDATE
    `, [studentDni]);
    const [pendingRows] = await connection.query(`
      SELECT email, requested_at > DATE_SUB(NOW(), INTERVAL 60 SECOND) AS reciente
      FROM codigos_verificacion_registro_estudiante
      WHERE dni = ?
      LIMIT 1
      FOR UPDATE
    `, [studentDni]);
    student = students[0];
    const enrollment = enrollmentCodes[0];
    const pending = pendingRows[0];
    if (!student || String(student.email || '').trim()) {
      await connection.rollback();
      return res.status(401).json({ ok: false, error: 'DNI o código institucional inválido o vencido' });
    }
    if (pending && String(pending.email).toLowerCase() !== email) {
      await connection.rollback();
      return res.status(409).json({
        ok: false,
        error: 'Ya hay un registro pendiente para otro correo. Contacta con la institución si necesitas corregirlo.'
      });
    }

    const reenviarAlCorreoAutorizado = pending
      && String(pending.email).toLowerCase() === email;
    if (reenviarAlCorreoAutorizado) {
      if (Number(pending.reciente) === 1) {
        await connection.commit();
        return res.status(429).json({ ok: false, error: 'Espera un minuto antes de solicitar otro código.' });
      }
    } else {
      if (!enrollment || !Number(enrollment.vigente) || Number(enrollment.attempts) >= 5) {
        await connection.rollback();
        return res.status(401).json({ ok: false, error: 'DNI o código institucional inválido o vencido' });
      }
      const expectedHash = Buffer.from(enrollment.code_hash, 'hex');
      const submittedHash = Buffer.from(hashCodigoRegistroEstudiante(studentDni, enrollmentCode), 'hex');
      if (!crypto.timingSafeEqual(expectedHash, submittedHash)) {
        await connection.query(
          'UPDATE codigos_registro_estudiante SET attempts = attempts + 1 WHERE dni = ?',
          [studentDni]
        );
        await connection.commit();
        return res.status(401).json({ ok: false, error: 'DNI o código institucional inválido o vencido' });
      }
    }

    await connection.query(`
      INSERT INTO codigos_verificacion_registro_estudiante
        (dni, email, code_hash, expires_at, attempts, requested_at)
      VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE), 0, NOW())
      ON DUPLICATE KEY UPDATE
        email = VALUES(email),
        code_hash = VALUES(code_hash),
        expires_at = VALUES(expires_at),
        attempts = 0,
        requested_at = NOW()
    `, [studentDni, email, verificationHash]);
    if (!reenviarAlCorreoAutorizado) {
      await connection.query('DELETE FROM codigos_registro_estudiante WHERE dni = ?', [studentDni]);
    }
    await connection.commit();
  } catch (e) {
    if (connection) await connection.rollback();
    console.error('Error al iniciar el registro de correo del estudiante:', e.message);
    return res.status(500).json({ ok: false, error: 'No se pudo procesar el registro del correo' });
  } finally {
    if (connection) connection.release();
  }

  try {
    await enviarCodigoEstudiante({ ...student, email }, verificationCode, mailConfig, 'registro');
    return res.json({
      ok: true,
      message: 'Enviamos un código al correo indicado. Vence en 5 minutos.'
    });
  } catch (mailError) {
    console.error('No se pudo enviar el código de registro del estudiante:', mailError.message);
    return res.status(502).json({ ok: false, error: 'No se pudo enviar el código. Intenta nuevamente más tarde.' });
  }
});

app.post('/api/login/alumno/registro/verificar', loginLimiter, studentCodeVerifyLimiter, async (req, res) => {
  const studentDni = String(req.body?.dni || '').trim();
  const code = String(req.body?.codigo || '').trim();
  if (!/^\d{8}$/.test(studentDni) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Ingresa el DNI y el código de 6 dígitos' });
  }

  let connection;
  try {
    await emailAuthSchemaReady;
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [studentRows] = await connection.query(
      'SELECT email FROM estudiantes WHERE dni = ? LIMIT 1 FOR UPDATE',
      [studentDni]
    );
    const [pendingRows] = await connection.query(`
      SELECT email, code_hash, attempts, expires_at > NOW() AS vigente
      FROM codigos_verificacion_registro_estudiante
      WHERE dni = ?
      LIMIT 1
      FOR UPDATE
    `, [studentDni]);
    const pending = pendingRows[0];
    if (!pending || !studentRows.length || String(studentRows[0].email || '').trim()) {
      await connection.commit();
      return res.status(401).json({ ok: false, error: 'El código es inválido o venció. Inicia el registro nuevamente.' });
    }
    if (!Number(pending.vigente) || Number(pending.attempts) >= 5) {
      await connection.commit();
      return res.status(401).json({ ok: false, error: 'El código es inválido o venció. Solicita uno nuevo.' });
    }

    const expectedHash = Buffer.from(pending.code_hash, 'hex');
    const submittedHash = Buffer.from(hashCodigoVerificacionRegistro(studentDni, code), 'hex');
    if (!crypto.timingSafeEqual(expectedHash, submittedHash)) {
      await connection.query(
        'UPDATE codigos_verificacion_registro_estudiante SET attempts = attempts + 1 WHERE dni = ?',
        [studentDni]
      );
      await connection.commit();
      return res.status(401).json({ ok: false, error: 'El código ingresado no es válido' });
    }

    const [updatedStudent] = await connection.query(`
      UPDATE estudiantes
      SET email = ?
      WHERE dni = ? AND (email IS NULL OR TRIM(email) = '')
    `, [pending.email, studentDni]);
    if (updatedStudent.affectedRows !== 1) {
      await connection.query('DELETE FROM codigos_verificacion_registro_estudiante WHERE dni = ?', [studentDni]);
      await connection.commit();
      return res.status(409).json({ ok: false, error: 'El correo del estudiante ya fue registrado. Inicia sesión nuevamente.' });
    }

    await connection.query('DELETE FROM codigos_registro_estudiante WHERE dni = ?', [studentDni]);
    await connection.query('DELETE FROM codigos_verificacion_registro_estudiante WHERE dni = ?', [studentDni]);
    await connection.query('DELETE FROM codigos_acceso_estudiante WHERE dni = ?', [studentDni]);
    await connection.commit();
    const token = signToken({ role: 'alumno', dni: studentDni, email_verified: true });
    return res.json({ ok: true, token });
  } catch (e) {
    if (connection) await connection.rollback();
    console.error('Error al verificar el correo de registro del estudiante:', e.message);
    return res.status(500).json({ ok: false, error: 'No se pudo verificar el correo' });
  } finally {
    if (connection) connection.release();
  }
});

app.post('/api/login/alumno/verificar', loginLimiter, studentCodeVerifyLimiter, async (req, res) => {
  const studentDni = String(req.body?.dni || '').trim();
  const code = String(req.body?.codigo || '').trim();
  if (!/^\d{8}$/.test(studentDni) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Ingresa el DNI y el código de 6 dígitos' });
  }
  await emailAuthSchemaReady;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [codes] = await connection.query(`
      SELECT code_hash, attempts, expires_at > NOW() AS vigente
      FROM codigos_acceso_estudiante
      WHERE dni = ?
      LIMIT 1
      FOR UPDATE
    `, [studentDni]);
    const challenge = codes[0];
    if (!challenge || !Number(challenge.vigente) || Number(challenge.attempts) >= 5) {
      await connection.query('DELETE FROM codigos_acceso_estudiante WHERE dni = ?', [studentDni]);
      await connection.commit();
      return res.status(401).json({ ok: false, error: 'El código es inválido o venció. Solicita uno nuevo.' });
    }

    const expectedHash = Buffer.from(challenge.code_hash, 'hex');
    const submittedHash = Buffer.from(hashCodigoEstudiante(studentDni, code), 'hex');
    if (!crypto.timingSafeEqual(expectedHash, submittedHash)) {
      await connection.query('UPDATE codigos_acceso_estudiante SET attempts = attempts + 1 WHERE dni = ?', [studentDni]);
      await connection.commit();
      return res.status(401).json({ ok: false, error: 'El código ingresado no es válido' });
    }

    const [students] = await connection.query('SELECT dni FROM estudiantes WHERE dni = ? LIMIT 1', [studentDni]);
    await connection.query('DELETE FROM codigos_acceso_estudiante WHERE dni = ?', [studentDni]);
    await connection.commit();
    if (!students.length) {
      return res.status(401).json({ ok: false, error: 'No se pudo validar el acceso. Solicita un nuevo código.' });
    }
    const token = signToken({ role: 'alumno', dni: studentDni, email_verified: true });
    return res.json({ ok: true, token });
  } catch (e) {
    await connection.rollback();
    console.error('Error al verificar código de acceso de estudiante:', e.message);
    return res.status(500).json({ ok: false, error: 'No se pudo verificar el código de acceso' });
  } finally {
    connection.release();
  }
});

app.get('/api/auth/session', requireAuth, (req, res) => {
  return res.json({
    ok: true,
    data: { role: req.auth.role, exp: req.auth.exp }
  });
});

// === GRADOS ===
app.get('/api/grados', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, nombre FROM grados ORDER BY nombre');
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/grados', async (req, res) => {
  const { nombre } = req.body || {};
  const grade = parseStudentRegistrationGrade(nombre);
  if (!grade.valid || !grade.normalized) {
    return res.status(400).json({ ok: false, error: 'El grado debe estar entre 1.° y 5.°' });
  }
  const nom = grade.normalized;
  try {
    const [existing] = await pool.query(
      'SELECT id FROM grados WHERE nombre IN (?, ?) LIMIT 1',
      [nom, nom.slice(0, -1)]
    );
    if (existing.length) return res.status(409).json({ ok: false, error: 'Ese grado ya está registrado' });
    const [result] = await pool.query('INSERT INTO grados (nombre) VALUES (?)', [nom]);
    res.json({ ok: true, id: result.insertId });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'Nombre de grado ya existe' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

app.put('/api/grados/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { nombre } = req.body || {};
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  const grade = parseStudentRegistrationGrade(nombre);
  if (!grade.valid || !grade.normalized) {
    return res.status(400).json({ ok: false, error: 'El grado debe estar entre 1.° y 5.°' });
  }
  const nom = grade.normalized;
  try {
    const [existing] = await pool.query(
      'SELECT id FROM grados WHERE id <> ? AND nombre IN (?, ?) LIMIT 1',
      [id, nom, nom.slice(0, -1)]
    );
    if (existing.length) return res.status(409).json({ ok: false, error: 'Ese grado ya está registrado' });
    const [result] = await pool.query('UPDATE grados SET nombre = ? WHERE id = ?', [nom, id]);
    if (result.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Grado no existe' });
    res.json({ ok: true, affected: result.affectedRows });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'Nombre de grado ya existe' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

app.delete('/api/grados/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  try {
    // 1. Desasignar estudiantes
    await pool.query('UPDATE estudiantes SET grado_id = NULL, grado = NULL WHERE grado_id = ?', [id]);
    // 2. Eliminar grado
    const [result] = await pool.query('DELETE FROM grados WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Grado no existe' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// === SECCIONES ===
app.get('/api/secciones', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, nombre FROM secciones ORDER BY nombre');
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/secciones', async (req, res) => {
  const { nombre } = req.body || {};
  const nom = String(nombre || '').trim();
  if (!nom) return res.status(400).json({ ok: false, error: 'Falta nombre' });
  try {
    const [result] = await pool.query('INSERT INTO secciones (nombre) VALUES (?)', [nom]);
    res.json({ ok: true, id: result.insertId });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'Sección ya existe' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

app.put('/api/secciones/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { nombre } = req.body || {};
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  if (typeof nombre !== 'string' || !nombre.trim()) return res.status(400).json({ ok: false, error: 'Falta nombre' });
  try {
    const [result] = await pool.query('UPDATE secciones SET nombre = ? WHERE id = ?', [nombre.trim(), id]);
    if (result.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Sección no existe' });
    res.json({ ok: true, affected: result.affectedRows });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'Nombre de sección ya existe' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

app.delete('/api/secciones/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  try {
    // 1. Desasignar estudiantes
    await pool.query('UPDATE estudiantes SET seccion_id = NULL, seccion = NULL WHERE seccion_id = ?', [id]);
    // 2. Eliminar sección
    const [result] = await pool.query('DELETE FROM secciones WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Sección no existe' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// === CURSO POR GRADO/SECCION ===
app.get('/api/curso-grado', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT cg.id, cg.curso_id, c.nombre AS curso, cg.grado_id, g.nombre AS grado, cg.seccion_id, s.nombre AS seccion
      FROM curso_grado cg
      JOIN cursos c ON c.id = cg.curso_id
      JOIN grados g ON g.id = cg.grado_id
      LEFT JOIN secciones s ON s.id = cg.seccion_id
      ORDER BY g.nombre, c.nombre, s.nombre
    `);
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post('/api/curso-grado', async (req, res) => {
  const { curso_id, grado_id, seccion_id } = req.body || {};
  const cid = Number(curso_id || 0);
  const gid = Number(grado_id || 0);
  const sid = seccion_id != null ? Number(seccion_id) : null;
  if (!cid || !gid) return res.status(400).json({ ok: false, error: 'Falta curso y grado' });
  try {
    const [result] = await pool.query('INSERT INTO curso_grado (curso_id, grado_id, seccion_id) VALUES (?, ?, ?)', [cid, gid, sid]);
    res.json({ ok: true, id: result.insertId });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ ok: false, error: 'Asignación duplicada' });
    } else {
      res.status(500).json({ ok: false, error: e.message });
    }
  }
});

app.delete('/api/curso-grado/:id', async (req, res) => {
  const id = Number(req.params.id || 0);
  if (!id) return res.status(400).json({ ok: false, error: 'Falta id' });
  try {
    const [result] = await pool.query('DELETE FROM curso_grado WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ ok: false, error: 'Asignación no existe' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Servir archivos estáticos del frontend (React)
app.use(express.static(path.join(__dirname, '../build')));

// Wildcard para React Router (compatible con Express 5 / path-to-regexp v8)
app.get(/.*/, (req, res) => {
  res.sendFile(path.join(__dirname, '../build', 'index.html'));
});

const PORT = process.env.PORT || 5000;
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Servidor iniciado en puerto ${PORT}`);
  });
}

module.exports = { app };
