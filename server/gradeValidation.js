function parseStudentRegistrationGrade(value) {
  const grade = String(value ?? '').trim();
  if (!grade) return { valid: true, normalized: null };
  const match = grade.match(/^([1-5])(?:\.?[°º])?$/);
  return match
    ? { valid: true, normalized: `${match[1]}°` }
    : { valid: false, normalized: null };
}

module.exports = { parseStudentRegistrationGrade };
