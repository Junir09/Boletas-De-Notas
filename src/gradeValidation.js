export const GRADE_OPTIONS = [1, 2, 3, 4, 5].map((number) => ({
  number,
  value: `${number}°`,
  label: `${number}.°`
}));

export function parseStudentGrade(value) {
  const match = String(value ?? '').trim().match(/^([1-5])(?:\.?[°º])?$/);
  return match ? Number(match[1]) : null;
}

export function normalizeStudentGrade(value) {
  const grade = parseStudentGrade(value);
  return grade == null ? null : `${grade}°`;
}
