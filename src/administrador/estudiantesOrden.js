const comparadorTexto = new Intl.Collator('es-PE', { numeric: true, sensitivity: 'base' });

const numeroGrado = (grado) => {
  const coincidencia = String(grado || '').match(/\d+/);
  return coincidencia ? Number(coincidencia[0]) : null;
};

const compararAsignacion = (a, b) => {
  const izquierda = String(a || '').trim();
  const derecha = String(b || '').trim();
  if (!izquierda) return derecha ? 1 : 0;
  if (!derecha) return -1;
  return comparadorTexto.compare(izquierda, derecha);
};

export const ordenarEstudiantesPorGradoSeccion = (estudiantes) => (
  [...estudiantes].sort((a, b) => {
    const gradoA = numeroGrado(a.grado);
    const gradoB = numeroGrado(b.grado);
    if (gradoA == null && gradoB != null) return 1;
    if (gradoA != null && gradoB == null) return -1;
    if (gradoA !== gradoB) return gradoA - gradoB;

    return compararAsignacion(a.seccion, b.seccion)
      || comparadorTexto.compare(String(a.apellidos || ''), String(b.apellidos || ''))
      || comparadorTexto.compare(String(a.nombres || ''), String(b.nombres || ''))
      || comparadorTexto.compare(String(a.dni || ''), String(b.dni || ''));
  })
);
