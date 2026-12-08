function studentPassedHistoricalGrade(records, minimumGrade) {
  const courses = new Map();
  records.forEach((record) => {
    if (record.nota == null) return;
    const courseId = String(record.curso_id);
    if (!courses.has(courseId)) courses.set(courseId, new Map());
    const competencies = courses.get(courseId);
    const competenceId = record.competencia_id
      ? String(record.competencia_id)
      : 'sin-competencia';
    if (!competencies.has(competenceId)) {
      competencies.set(competenceId, { annual: [], quarters: new Map() });
    }

    const competence = competencies.get(competenceId);
    const note = Math.round(Number(record.nota));
    if (record.tipo === 'anual') competence.annual.push(note);
    if (record.tipo === 'bimestre' && record.bimestre >= 1 && record.bimestre <= 4) {
      competence.quarters.set(Number(record.bimestre), note);
    }
  });

  const courseGrades = [];
  courses.forEach((competencies) => {
    const competenceGrades = [];
    competencies.forEach((competence) => {
      const annualGrade = competence.annual.length
        ? Math.round(competence.annual.reduce((total, note) => total + note, 0) / competence.annual.length)
        : null;
      const quarterGrades = [...competence.quarters.values()];
      const finalGrade = annualGrade != null
        ? annualGrade
        : quarterGrades.length
          ? Math.round(quarterGrades.reduce((total, note) => total + note, 0) / quarterGrades.length)
          : null;
      if (finalGrade != null) competenceGrades.push(finalGrade);
    });
    if (competenceGrades.length) {
      courseGrades.push(
        Math.round(competenceGrades.reduce((total, note) => total + note, 0) / competenceGrades.length)
      );
    }
  });

  const minimum = minimumGrade != null && Number.isFinite(Number(minimumGrade))
    ? Number(minimumGrade)
    : 11;
  return courseGrades.length > 0 && courseGrades.every((grade) => grade >= minimum);
}

module.exports = { studentPassedHistoricalGrade };
