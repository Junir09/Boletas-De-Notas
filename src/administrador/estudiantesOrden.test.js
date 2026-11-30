import { ordenarEstudiantesPorGradoSeccion } from './estudiantesOrden';

describe('ordenarEstudiantesPorGradoSeccion', () => {
  it('ordena por grado, sección y apellidos, dejando sin asignación al final', () => {
    const estudiantes = [
      { dni: '5', grado: '', seccion: '', apellidos: 'Zamora' },
      { dni: '4', grado: '2° Grado', seccion: 'A', apellidos: 'Alva' },
      { dni: '3', grado: '1°', seccion: 'B', apellidos: 'Rojas' },
      { dni: '2', grado: '1°', seccion: 'A', apellidos: 'Zamora' },
      { dni: '1', grado: '1°', seccion: 'A', apellidos: 'Alva' }
    ];

    expect(ordenarEstudiantesPorGradoSeccion(estudiantes).map(({ dni }) => dni))
      .toEqual(['1', '2', '3', '4', '5']);
  });

  it('mantiene vacías al final las secciones sin asignar dentro del grado', () => {
    const estudiantes = [
      { dni: '2', grado: '3°', seccion: '', apellidos: 'Alva' },
      { dni: '1', grado: '3°', seccion: 'B', apellidos: 'Zamora' },
      { dni: '3', grado: '3°', seccion: 'A', apellidos: 'Rojas' }
    ];

    expect(ordenarEstudiantesPorGradoSeccion(estudiantes).map(({ dni }) => dni))
      .toEqual(['3', '1', '2']);
  });
});
