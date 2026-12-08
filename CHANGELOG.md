# Changelog

Todos los cambios notables en este proyecto serán documentados en este archivo.

## Guía de carpetas y archivos

Este inventario describe los archivos fuente rastreados del proyecto. No enumera `node_modules`, `build` ni otros archivos generados, porque se crean localmente durante la instalación o compilación.

### Archivos de la raíz

- [`CHANGELOG.md`](CHANGELOG.md): historial de versiones y guía de la estructura del proyecto.
- [`.gitignore`](.gitignore): indica qué archivos locales, dependencias o resultados generados no se incluyen en Git.
- [`package.json`](package.json): dependencias y comandos principales del frontend y del proyecto (`dev`, `build`, `test`, `start` y `test:server`).
- [`package-lock.json`](package-lock.json): versiones exactas de dependencias del proyecto raíz para instalaciones reproducibles.

### `public/`: archivos servidos directamente

- [`public/index.html`](public/index.html): documento HTML base donde React monta la aplicación.
- [`public/favicon.ico`](public/favicon.ico) y [`public/favicon.png`](public/favicon.png): iconos del sitio.
- [`public/logo192.png`](public/logo192.png) y [`public/logo512.png`](public/logo512.png): iconos de distintos tamaños declarados para la aplicación web.
- [`public/manifest.json`](public/manifest.json): metadatos de nombre, iconos y presentación de la aplicación.
- [`public/robots.txt`](public/robots.txt): instrucciones para rastreadores web.

### `server/`: API y persistencia

- [`server/index.js`](server/index.js): servidor Express; configura seguridad, CORS, autenticación por roles, validaciones, inicialización de tablas y rutas REST para acceso, estudiantes, docentes, cursos, grados, secciones, periodos, notas, reportes y configuración.
- [`server/db.js`](server/db.js): crea y exporta el pool de conexiones MySQL/TiDB usando variables de entorno.
- [`server/boletas.sql`](server/boletas.sql): esquema SQL inicial de estudiantes, docentes, cursos, periodos, actividades, calificaciones, archivos históricos y configuraciones.
- [`server/gradeValidation.js`](server/gradeValidation.js): valida y normaliza en el servidor los grados permitidos al registrar estudiantes.
- [`server/graduationValidation.js`](server/graduationValidation.js): determina si los registros académicos cumplen la condición para considerar aprobado un grado histórico.
- [`server/migrate-passwords.js`](server/migrate-passwords.js): ejecuta la migración de contraseñas heredadas a hashes seguros.
- [`server/package.json`](server/package.json): metadatos y comandos propios del backend.
- [`server/package-lock.json`](server/package-lock.json): versiones fijadas para las dependencias del backend.

#### Configuración institucional compartida

La ruta `GET /api/configuracion/sistema` permite cargar la configuración compartida que se necesita para mostrar la identidad institucional. `PUT /api/configuracion/sistema` requiere rol de administrador y guarda el objeto en `configuracion_sistema`. Esa tabla se crea desde `server/boletas.sql` y también se asegura al iniciar el servidor. La contraseña y los datos SMTP se manejan por separado en `configuracion_correo`.

### `src/`: aplicación React

#### Inicio y servicios compartidos

- [`src/index.js`](src/index.js): monta React en el elemento raíz, activa `React.StrictMode` y envuelve la aplicación con `OperationProvider`.
- [`src/App.js`](src/App.js): administra sesión, rutas por rol, acceso de alumnos, pantalla de acceso institucional, título y logotipo global.
- [`src/api.js`](src/api.js): construye las URL de API, conserva la sesión de autenticación y envuelve `fetch` para añadir el token y detectar escrituras.
- [`src/systemConfig.js`](src/systemConfig.js): carga y guarda la configuración institucional compartida, y mantiene una copia local para compatibilidad con las vistas.
- [`src/resourceInvalidation.js`](src/resourceInvalidation.js): avisa a los componentes cuando cambian datos; usa suscripciones y `BroadcastChannel` para sincronizar pestañas del mismo navegador.
- [`src/OperationContext.js`](src/OperationContext.js): ofrece `runOperation` para mostrar el overlay de progreso y evitar operaciones simultáneas.
- [`src/useUrlView.js`](src/useUrlView.js): sincroniza la pestaña/vista seleccionada con el parámetro `vista` de la URL y el historial del navegador.
- [`src/reportWebVitals.js`](src/reportWebVitals.js): punto de entrada opcional para medir métricas de rendimiento web.
- [`src/setupTests.js`](src/setupTests.js): prepara las extensiones de Testing Library para las pruebas de React.

#### Reglas y procesamiento compartidos

- [`src/gradeValidation.js`](src/gradeValidation.js): opciones y validación de grados del lado del cliente; limita el registro a los grados 1.º–5.º.
- [`src/boletaDesign.js`](src/boletaDesign.js): define el diseño predeterminado de la boleta, lee la configuración local y valida valores como colores, textos e imagen de marca de agua.
- [`src/imageToPng.js`](src/imageToPng.js): decodifica imágenes compatibles con el navegador, las ajusta a dimensiones máximas y las convierte a PNG.

#### `src/pages/`

- [`src/pages/LoginAvanzado.js`](src/pages/LoginAvanzado.js): formulario de acceso institucional para docente y administrador; obtiene el logotipo institucional y gestiona las credenciales.

#### `src/administrador/`: funciones del administrador

- [`src/administrador/AdminHome.js`](src/administrador/AdminHome.js): panel y navegación del administrador; carga identidad institucional y muestra accesos a sus módulos.
- [`src/administrador/AsignarGrados.js`](src/administrador/AsignarGrados.js): asigna estudiantes a grados y secciones.
- [`src/administrador/ConfiguracionSistema.js`](src/administrador/ConfiguracionSistema.js): configura título y logo, correo SMTP, periodos escolares, grados y secciones; incluye el recortador del logo.
- [`src/administrador/Cursos.js`](src/administrador/Cursos.js): administra cursos, clasificaciones y competencias.
- [`src/administrador/DisenoBoleta.js`](src/administrador/DisenoBoleta.js): configura y previsualiza la boleta, sus textos, colores, marca de agua, logo, datos de dirección y firma.
- [`src/administrador/Graduados.js`](src/administrador/Graduados.js): consulta y gestiona registros de estudiantes graduados y sus documentos.
- [`src/administrador/ListaDocentes.js`](src/administrador/ListaDocentes.js): lista, busca y administra docentes.
- [`src/administrador/ListaEstudiantes.js`](src/administrador/ListaEstudiantes.js): lista, busca y administra estudiantes.
- [`src/administrador/RegistrarDocentes.js`](src/administrador/RegistrarDocentes.js): formulario de registro de docentes.
- [`src/administrador/RegistrarEstudiantes.js`](src/administrador/RegistrarEstudiantes.js): registro manual o importación de estudiantes; valida los grados permitidos.
- [`src/administrador/calendarioEscolar.js`](src/administrador/calendarioEscolar.js): crea y ajusta las fechas de los bimestres dentro de un periodo escolar.
- [`src/administrador/estudiantesOrden.js`](src/administrador/estudiantesOrden.js): ordena estudiantes por grado y sección para mostrarlos de forma consistente.

#### `src/Alumnos/`: experiencia del alumno

- [`src/Alumnos/AlumnosHome.js`](src/Alumnos/AlumnosHome.js): contenedor del panel del alumno y navegación entre sus vistas.
- [`src/Alumnos/Cursos.js`](src/Alumnos/Cursos.js): muestra los cursos del alumno y permite ir a sus boletas.
- [`src/Alumnos/Boletines.js`](src/Alumnos/Boletines.js): consulta calificaciones, prepara y descarga boletas PDF, y muestra archivos históricos.

#### `src/Docente/`: experiencia del docente

- [`src/Docente/DocenteHome.js`](src/Docente/DocenteHome.js): contenedor del panel docente y navegación entre cursos, boletas y reportes.
- [`src/Docente/Cursos.js`](src/Docente/Cursos.js): muestra los cursos y asignaciones disponibles para el docente.
- [`src/Docente/Boletas.js`](src/Docente/Boletas.js): permite registrar y modificar actividades y calificaciones de los cursos asignados.
- [`src/Docente/Reportes.js`](src/Docente/Reportes.js): genera reportes académicos en PDF y en vista HTML imprimible.
- [`src/Docente/promedios.js`](src/Docente/promedios.js): calcula promedios de actividades y anuales, redondea notas y agrupa actividades por competencia y bimestre.

#### `src/assets/images/`

- [`src/assets/images/logo.png`](src/assets/images/logo.png): imagen institucional predeterminada usada cuando no hay un logo configurado.

#### `src/assets/css/`: estilos

- [`src/assets/css/login.css`](src/assets/css/login.css): pantallas de acceso.
- [`src/assets/css/system-actions.css`](src/assets/css/system-actions.css): estilos globales para botones, estados de operación y controles comunes.
- `src/assets/css/admin/`: estilos específicos de módulos administrativos.
  - [`asignargrados.css`](src/assets/css/admin/asignargrados.css): asignación de grados y secciones.
  - [`configuracion.css`](src/assets/css/admin/configuracion.css): configuración del sistema, formularios, tablas y recortador.
  - [`cursos.css`](src/assets/css/admin/cursos.css): administración de cursos y competencias.
  - [`diseno-boleta.css`](src/assets/css/admin/diseno-boleta.css): formulario y vista previa del diseño de boleta.
  - [`graduados.css`](src/assets/css/admin/graduados.css): gestión de estudiantes graduados.
  - [`inicio.css`](src/assets/css/admin/inicio.css): inicio y accesos rápidos del administrador.
  - [`lista-docentes.css`](src/assets/css/admin/lista-docentes.css): lista y acciones de docentes.
  - [`lista-estudiantes.css`](src/assets/css/admin/lista-estudiantes.css): lista y acciones de estudiantes.
  - [`registrar-docentes.css`](src/assets/css/admin/registrar-docentes.css): formulario de registro docente.
  - [`registrar-estudiantes.css`](src/assets/css/admin/registrar-estudiantes.css): formulario e importación de estudiantes.
  - [`sidebar.css`](src/assets/css/admin/sidebar.css): navegación lateral del administrador.
- `src/assets/css/alumnos/`: estilos del panel de alumnos.
  - [`alumnoshome.css`](src/assets/css/alumnos/alumnoshome.css): estructura y navegación del panel.
  - [`boletines.css`](src/assets/css/alumnos/boletines.css): cursos, boletas y documentos del alumno.
  - [`cursos.css`](src/assets/css/alumnos/cursos.css): listado de cursos del alumno.
- `src/assets/css/docente/`: estilos del panel docente.
  - [`docentehome.css`](src/assets/css/docente/docentehome.css): estructura y navegación del panel.
  - [`cursos.css`](src/assets/css/docente/cursos.css): listado de cursos y asignaciones.
  - [`boletas.css`](src/assets/css/docente/boletas.css): registro de actividades y notas.
  - [`reportes.css`](src/assets/css/docente/reportes.css): filtros y resultados de reportes.

### Recorrido del frontend para configuración compartida

1. Al iniciar, `App.js` llama a `loadSystemConfig`; la respuesta del servidor se guarda en la copia local y se aplica a la identidad visible.
2. `ConfiguracionSistema.js` carga los ajustes guardados. Si la tabla aún no tiene datos, intenta migrar la configuración antigua de ese navegador al servidor cuando entra un administrador.
3. Al guardar, `saveSystemConfig` envía el objeto al API. El API solo permite modificarlo a un administrador; después, el frontend refresca su caché e invalida la identidad para que las vistas suscritas se actualicen.
4. `DisenoBoleta.js` guarda en la misma configuración compartida los datos institucionales y el diseño de boleta.
5. La invalidación y `BroadcastChannel` actualizan pestañas del mismo navegador. Otros equipos consultan el servidor al cargar o recargar el sitio; no existe actualización en tiempo real entre equipos.
6. El GIF del logo se conserva en las vistas web. `logoPdfDataUrl` mantiene una versión PNG estática para los PDF, que no reproducen animaciones.

### Cambios recientes documentados

- En la captura docente, las actividades se agrupan por bimestre para calcular promedios bimestrales y un promedio anual.
- La gestión de estudiantes limita los grados nuevos a 1.º–5.º en registro manual, importación de Excel, asignación y gestión; se valida tanto en el cliente como en el servidor.
- El diseño de boleta permite editar el nivel educativo y las notas al pie, activar u ocultar campos y previsualizar cambios con datos de muestra en formato A4 horizontal.
- La firma digital y la imagen de marca de agua se pueden configurar; la marca queda detrás del contenido. Se retiró el sello y las calificaciones en PDF usan un estilo neutro.
- Se mejoró el recortador del logo con vista previa sincronizada, controles de zoom, reinicio del encuadre y ajustes de posición por teclado.
- Los selectores de imágenes aceptan formatos compatibles con el navegador; firma y marca de agua se convierten a PNG y ya no tienen el límite anterior de 5 MB.
- Se compactaron los controles para seleccionar archivos y se estilizaron las barras de desplazamiento de los menús.
- Se habilitó la conservación del GIF del logo en la web y la creación de una versión estática para los PDF.
- Se trasladó la configuración institucional y el diseño de boleta desde el almacenamiento exclusivamente local hacia la API y la tabla `configuracion_sistema`, manteniendo una caché local y migrando valores antiguos al entrar como administrador.

## [2.0.0] - 2024-11-25

### ✨ Nuevas Funcionalidades

#### Panel de Administrador
- **Página de Inicio Mejorada**: Cards interactivas clickeables con acceso rápido a todas las funciones
- **Búsqueda por DNI**: En Asignar Grados con scroll automático y highlight visual
- **Menú Desplegable**: En Lista de Docentes con posicionamiento inteligente
- **Campo Sección**: Agregado en Asignar Grados para asignación completa
- **CRUD de Grados**: Gestión dinámica sin límites hardcoded
- **CRUD de Secciones**: Gestión completa de secciones (A, B, C, etc.)
- **Grados Dinámicos**: Sincronización automática entre Configuración y Asignar Grados

#### Base de Datos
- Nueva tabla `grados` con 6 grados por defecto
- Nueva tabla `secciones` con 3 secciones por defecto
- Columna `seccion` agregada a tabla `estudiantes`
- Auto-creación de tablas y datos por defecto al iniciar servidor

#### API
- Endpoints CRUD para grados: GET, POST, PUT, DELETE `/api/grados`
- Endpoints CRUD para secciones: GET, POST, PUT, DELETE `/api/secciones`
- Endpoint actualizado para incluir sección en asignación masiva
- Endpoint de estudiantes ahora retorna grado y sección

### 🎨 Mejoras de Diseño

#### Layout y Navegación
- **Sidebar Sticky**: Permanece visible al hacer scroll
- **Contenido Centrado**: Anchos máximos apropiados por sección
- **Scrollbar Personalizado**: En sidebar con colores del tema

#### Estilos Creados
- `inicio.css` - Página de bienvenida con cards
- `registrar-docentes.css` - Formulario de registro
- `lista-estudiantes.css` - Tabla con badges
- `lista-docentes.css` - Tabla con menú desplegable
- `cursos.css` - Gestión de cursos
- `configuracion.css` - Config con CRUD tables
- `asignargrados.css` - Asignación con búsqueda
- `docentehome.css` - Panel docente completo

#### Componentes Visuales
- **Badges**: Para grado y sección en Lista de Estudiantes
- **Menú Desplegable**: Con backdrop y animaciones
- **Search Box**: Con highlight animado
- **Cards Interactivas**: Con hover effects y cursor pointer
- **Botones Mejorados**: Estados hover, active y focus

### 🔧 Mejoras Técnicas

#### Frontend
- Eliminación de código duplicado
- Optimización de renders
- Mejor manejo de estados
- Validaciones mejoradas
- Sin warnings de React/ESLint

#### Backend
- Validaciones de datos mejoradas
- Manejo de errores consistente
- Endpoints RESTful completos
- Auto-migración de base de datos

### 📝 Documentación
- README.md completamente actualizado
- Estructura del proyecto documentada
- Endpoints API documentados
- Guía de instalación mejorada
- CHANGELOG.md creado
- package.json actualizado con metadata

### 🐛 Correcciones
- Sidebar ahora permanece fijo al hacer scroll
- Menú desplegable visible en todas las posiciones
- Grados sin límite hardcoded
- Overflow de tablas corregido
- Keys de React corregidas
- Imports no utilizados eliminados

## [1.0.0] - 2024-11-01

### Funcionalidades Iniciales
- Sistema de login con tres roles
- Panel de Administrador básico
- Panel de Docente básico
- Panel de Alumno básico
- Registro de estudiantes
- Registro de docentes
- Gestión de cursos
- API REST básica
- Base de datos MySQL
