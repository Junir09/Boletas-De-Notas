require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const { pool } = require('./db');

async function migratePasswords() {
  const [teachers] = await pool.query('SELECT dni, password FROM docente');
  let migrated = 0;

  for (const teacher of teachers) {
    const password = String(teacher.password || '');
    if (!password || password.startsWith('$2')) continue;
    const hash = await bcrypt.hash(password, 12);
    await pool.query('UPDATE docente SET password = ? WHERE dni = ?', [hash, teacher.dni]);
    migrated += 1;
  }

  console.log(`Contraseñas migradas: ${migrated}`);
  await pool.end();
}

migratePasswords().catch((error) => {
  console.error('Error migrando contraseñas:', error.message);
  process.exit(1);
});
