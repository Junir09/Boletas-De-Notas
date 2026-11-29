const DAY_MS = 24 * 60 * 60 * 1000;

const toDayNumber = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) return null;
  return Math.floor(timestamp / DAY_MS);
};

const toDateString = (dayNumber) => new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);

const divideRange = (start, end, count, firstNumber = 1) => {
  const totalDays = end - start + 1;
  if (totalDays < count) throw new Error('El rango debe incluir al menos un día por bimestre');

  const baseDays = Math.floor(totalDays / count);
  const extraDays = totalDays % count;
  let nextStart = start;
  return Array.from({ length: count }, (_, index) => {
    const length = baseDays + (index < extraDays ? 1 : 0);
    const lastDay = nextStart + length - 1;
    const range = {
      numero: firstNumber + index,
      fecha_inicio: toDateString(nextStart),
      fecha_fin: toDateString(lastDay)
    };
    nextStart = lastDay + 1;
    return range;
  });
};

export const crearBimestres = (fechaInicio, fechaFin) => {
  const start = toDayNumber(fechaInicio);
  const end = toDayNumber(fechaFin);
  if (start == null || end == null || end < start) {
    throw new Error('Ingresa un rango anual válido');
  }
  return divideRange(start, end, 4);
};

export const ajustarCalendarioBimestres = (bimestres, numero, campo, valor) => {
  const periods = [...bimestres].sort((a, b) => a.numero - b.numero);
  if (periods.length !== 4 || periods.some((period, index) => Number(period.numero) !== index + 1)) {
    throw new Error('El calendario debe tener cuatro bimestres');
  }
  if (!['fecha_inicio', 'fecha_fin'].includes(campo) || numero < 1 || numero > 4) {
    throw new Error('Fecha de bimestre inválida');
  }

  const newDay = toDayNumber(valor);
  if (newDay == null) throw new Error('Ingresa una fecha válida');
  const yearStart = toDayNumber(periods[0].fecha_inicio);
  const yearEnd = toDayNumber(periods[3].fecha_fin);
  if (yearStart == null || yearEnd == null) throw new Error('El calendario anual no es válido');

  if (campo === 'fecha_inicio' && numero === 1) {
    return divideRange(newDay, yearEnd, 4);
  }
  if (campo === 'fecha_fin' && numero === 4) {
    return divideRange(yearStart, newDay, 4);
  }

  const boundaryIndex = campo === 'fecha_inicio' ? numero - 2 : numero - 1;
  const boundaryDay = campo === 'fecha_inicio' ? newDay - 1 : newDay;
  const periodsBeforeBoundary = boundaryIndex + 1;
  const periodsAfterBoundary = 4 - periodsBeforeBoundary;
  if (
    boundaryDay - yearStart + 1 < periodsBeforeBoundary
    || yearEnd - boundaryDay < periodsAfterBoundary
  ) {
    throw new Error('La fecha no deja espacio suficiente para los cuatro bimestres');
  }

  return [
    ...divideRange(yearStart, boundaryDay, periodsBeforeBoundary, 1),
    ...divideRange(boundaryDay + 1, yearEnd, periodsAfterBoundary, periodsBeforeBoundary + 1)
  ];
};
