export const redondearNota = (valor) => {
  const numero = Number(valor);
  return Number.isFinite(numero) ? Math.round(numero) : null;
};

export const promedioDeActividades = (actividadIds, dni, notas) => {
  const valores = actividadIds
    .map((id) => notas[id] && notas[id][dni])
    .filter((valor) => valor !== '' && valor != null)
    .map(Number)
    .filter(Number.isFinite);

  if (!valores.length) return null;
  return redondearNota(valores.reduce((suma, valor) => suma + valor, 0) / valores.length);
};

export const promedioAnual = (bimestreIds, dni, notas) => {
  if (bimestreIds.length !== 4) return null;
  const suma = bimestreIds.reduce((total, id) => {
    const raw = notas[id] && notas[id][dni];
    const valor = raw === '' || raw == null ? 0 : Number(raw);
    return total + (Number.isFinite(valor) ? valor : 0);
  }, 0);
  return redondearNota(suma / 4);
};

export const agruparActividadesPorCompetencia = (competencias, actividades, bimestre) => (
  competencias.map((competencia) => ({
    competencia_id: Number(competencia.id),
    actividades: actividades.filter((actividad) => (
      actividad.tipo === 'actividad'
      && Number(actividad.bimestre) === Number(bimestre)
      && Number(actividad.competencia_id) === Number(competencia.id)
    ))
  }))
);
