# app-shell Specification

## Purpose
Define el marco responsive de las pantallas de la app (menú lateral en PC, barra inferior en celular) con el nombre de la persona siempre visible, el local y la organización activos, el cambio de local y el cierre de sesión; el registro único de secciones del que sale el menú (solo secciones construidas y permitidas para el rol); el inicio provisorio del local; el aviso de organización suspendida; y un único contenido principal con su enlace de salto en cada marco.
## Requirements
### Requirement: Registro único de secciones
Las secciones de la app SHALL declararse en un único registro puro (`features/tenancy/domain/navigation.ts`), cada una con su clave, su etiqueta en castellano, su alcance (`location`: `/l/[id]/<ruta>`; `org`: `/org/[orgId]/<ruta>`), los roles que la ven y una marca `built` que solo el change que construye la pantalla pone en verdadero. En C-06 la única sección construida era el inicio del local; C-09 marca construida `catalogo` (alcance `org`, roles `owner` y `manager`); C-12 suma y marca construida `productos` ("Productos", alcance `location`, ruta `/l/[id]/productos`, roles `owner`, `manager` y `employee`), ubicada en el registro después de "Vender"; C-22 marca construida `caja` ("Caja", alcance `location`, ruta `/l/[id]/caja`, los tres roles); C-19 marca construida `vender` (`/l/[id]/vender`, los tres roles), que pasa a ser el destino de la redirección de inicio según el orden de KB 03, salvo para el `owner` en el celular, que va primero a "Caja". Ventas, vencimientos, compras, mermas, conteos, stock, precios, proveedores, medios de pago, importaciones, configuración y estadísticas quedan declaradas sin construir con los roles de KB 03 §Rutas protegidas. El menú y la redirección de inicio MUST leer este registro: una sección sin construir o no permitida para el rol MUST NOT aparecer en ningún menú ni ser destino de una redirección.

#### Scenario: Secciones no construidas fuera del menú
- **WHEN** se piden las secciones visibles de un `owner` después de C-19
- **THEN** aparecen solo el inicio del local, "Vender", "Productos", "Caja" y "Catálogo"

#### Scenario: Una sección construida aparece para sus roles
- **WHEN** en un test se marca construida una sección de alcance `org` permitida a `owner` y `manager`
- **THEN** la ve el `owner`, la ve el `manager` y no la ve el `employee`

#### Scenario: Catálogo para cada rol
- **WHEN** se piden las secciones visibles de `owner`, `manager` y `employee` con el registro real
- **THEN** "Catálogo" (`/org/<orgId>/catalogo`) aparece para `owner` y `manager` y no para `employee`

#### Scenario: Productos para cada rol
- **WHEN** se piden las secciones visibles de `owner`, `manager` y `employee` con el registro real
- **THEN** "Productos" (`/l/<locationId>/productos`) aparece para los tres

#### Scenario: Inicio en la venta
- **WHEN** después de C-19 entra a `/` una persona con un solo local, salvo el `owner` en el celular
- **THEN** llega a `/l/<id>/vender` ("Productos" no es destino de la redirección)

#### Scenario: Inicio del dueño en el celular
- **WHEN** el `owner` de un solo local entra a `/` desde el celular
- **THEN** llega a `/l/<id>/caja`

#### Scenario: Caja para cada rol
- **WHEN** se piden las secciones visibles de `owner`, `manager` y `employee` con el registro real
- **THEN** "Caja" (`/l/<locationId>/caja`) aparece para los tres

### Requirement: Marco responsive de la app
Las pantallas bajo `/l/[locationId]` SHALL compartir un marco (`AppShell`, componentes shadcn/ui del proyecto) con un menú lateral en pantallas de PC y una barra de navegación inferior en celular, resueltos por CSS (punto de quiebre `md`) y no por el dispositivo detectado. El marco MUST mostrar siempre el nombre de la persona con sesión (`full_name` o, si es NULL, su email; RN-AU-03), el nombre del local activo (en celular, los dos en una sola línea del encabezado: "Local Centro · Ana"), el nombre de la organización en el menú lateral de PC y en el panel "Cuenta" del celular (no en su encabezado), la opción "Cambiar de local" (enlace a `/locales`) solo si tiene más de un local, y "Cerrar sesión" (el botón de C-05, que corre la limpieza local). La navegación MUST usar elementos `nav` con nombre accesible, marcar la sección actual con `aria-current="page"` y poder usarse solo con teclado en PC. El marco MUST recibir del servidor solo los datos que dibuja (ids, nombres, rol, `writable`), no el contexto completo.

#### Scenario: Nombre siempre visible en PC
- **WHEN** `employee.norte@demo.test` abre el inicio de su local en el proyecto `desktop-keyboard`
- **THEN** ve "Empleado Demo Norte", "Local Centro", "Kiosco Demo Norte" y "Cerrar sesión" en el menú lateral

#### Scenario: Nombre siempre visible en celular
- **WHEN** la misma persona abre el inicio de su local en el proyecto `mobile`
- **THEN** ve el local y su nombre en una sola línea del encabezado, sin la organización, la barra inferior y la opción de cerrar sesión, sin el menú lateral

#### Scenario: Cambiar de local
- **WHEN** `owner.sur@demo.test` está en "Local Centro" y elige "Cambiar de local"
- **THEN** llega a `/locales`; para `owner.norte@demo.test` (un solo local) la opción no aparece

#### Scenario: Persona sin nombre
- **WHEN** el perfil de la persona tiene `full_name` NULL
- **THEN** el marco muestra su email

#### Scenario: Navegación con teclado
- **WHEN** en `desktop-keyboard` se recorre el marco con `Tab`
- **THEN** el foco pasa por "Saltar al contenido", la navegación y "Cerrar sesión" en un orden visible, sin usar el mouse

### Requirement: Inicio del local provisorio
`/l/[locationId]` SHALL ser la página de inicio del local dentro del marco: encabezado de nivel 1 con el nombre del local y la lista de las secciones construidas para el rol; mientras no haya ninguna, el texto "Muy pronto vas a poder vender y manejar la caja desde acá.". Es el destino de la redirección de inicio hasta que existan vender, caja o estadísticas.

#### Scenario: Inicio del local en C-06
- **WHEN** `employee.norte@demo.test` llega al inicio de "Local Centro"
- **THEN** ve el encabezado "Local Centro" y el texto de "muy pronto"

### Requirement: Aviso de organización suspendida en el marco
Si la organización activa no es `writable`, el marco SHALL mostrar arriba del contenido, en todas sus pantallas, el aviso "La cuenta de {organización} está suspendida: podés consultar tus datos, pero no cargar ventas ni cambios. Para reactivarla, comunicate con Rindo." con rol `status`, usando `PRODUCT_NAME`.

#### Scenario: Aviso visible
- **WHEN** se dibuja el marco con una organización `suspended`
- **THEN** aparece el aviso con el nombre de la organización

#### Scenario: Sin aviso en una organización activa
- **WHEN** se dibuja el marco con una organización `active`
- **THEN** no aparece ningún aviso de suspensión

### Requirement: Contenido principal y salto en cada marco
El layout raíz SHALL conservar el enlace "Saltar al contenido" y dejar de envolver todo en `<main>`: cada marco (`AuthShell`, `AppShell`, el selector, el marco del admin `AdminShell` y las páginas de error y de "no encontrada") MUST dibujar un único `<main id="contenido">`, así la navegación del marco queda fuera del contenido principal. Las páginas que se dibujan dentro de un marco MUST NOT dibujar otro `<main>`.

#### Scenario: Un solo main por pantalla
- **WHEN** se dibujan `/login`, el inicio de un local y la página 404
- **THEN** cada una tiene exactamente un `<main id="contenido">` y el enlace "Saltar al contenido" lleva a él

#### Scenario: Un solo main en el admin
- **WHEN** se dibujan `/admin/organizaciones` y `/admin/base-de-productos`
- **THEN** cada una tiene exactamente un `<main id="contenido">`, el de `AdminShell`, y el menú del admin queda fuera de él

### Requirement: Marco del área de organización
Las pantallas bajo `/org/[orgId]` SHALL usar el mismo `AppShell` con un modelo armado por `buildOrgShellModel(orgContext, SECTIONS)` desde el layout `src/app/(app)/org/[orgId]/layout.tsx` (que llama a `requireOrgContext` con los roles de las secciones de organización construidas). En este marco no hay local activo: el encabezado MUST mostrar la organización (y no un local), las secciones de alcance `org` construidas y permitidas para el rol, y las de alcance `location` MUST aparecer solo si la persona tiene exactamente un local activo en esa organización (enlazadas a ese local); con más de un local MUST ofrecer "Cambiar de local" (`/locales`). El modelo MUST seguir cruzando al cliente solo nombres, ids, rol, `writable` y secciones, y el aviso de organización suspendida MUST verse igual que en el marco del local.

#### Scenario: Owner con un local en el catálogo
- **WHEN** `owner.norte@demo.test` (un solo local) abre `/org/<Kiosco Demo Norte>/catalogo`
- **THEN** el marco muestra "Kiosco Demo Norte", "Inicio" enlazado a su local y "Catálogo" marcado como sección actual

#### Scenario: Persona con dos locales
- **WHEN** `owner.sur@demo.test` (dos locales activos en "Almacén Demo Sur") abre `/org/<Almacén Demo Sur>/catalogo`
- **THEN** el menú muestra "Catálogo" y "Cambiar de local", sin secciones de local

#### Scenario: Organización suspendida en el área de organización
- **WHEN** el `owner` de una organización suspendida abre el catálogo
- **THEN** el marco muestra el aviso de suspensión

### Requirement: Barra inferior con "Más"
La barra inferior del celular SHALL tener como máximo cinco lugares, con "Cuenta" siempre al final. Hasta cuatro secciones visibles MUST mostrarse todas. Con cinco o más, MUST mostrar tres secciones, "Más" y "Cuenta": las tres se eligen con la preferencia "Vender", "Caja", "Productos" y, si falta alguna, las siguientes en el orden del registro. "Más" MUST abrir un panel con las secciones restantes, usable con teclado y lector de pantalla, y marcarse como actual si la sección abierta está adentro. El menú lateral de PC MUST NOT cambiar.

#### Scenario: Dueño con cinco secciones
- **WHEN** el `owner` tiene "Inicio", "Vender", "Productos", "Caja" y "Catálogo" y abre la app a 360 px de ancho
- **THEN** la barra muestra "Vender", "Caja", "Productos", "Más" y "Cuenta" sin desplazamiento horizontal, y "Más" contiene "Inicio" y "Catálogo"

#### Scenario: Cuatro secciones
- **WHEN** la persona tiene cuatro secciones visibles
- **THEN** la barra muestra las cuatro y "Cuenta", sin "Más"

#### Scenario: La sección actual está en "Más"
- **WHEN** el `owner` con cinco secciones está en "Catálogo"
- **THEN** "Más" se ve marcado como actual, y adentro "Catálogo" tiene `aria-current="page"`

