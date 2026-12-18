## ADDED Requirements

### Requirement: Manifest de la app instalable
La app SHALL servir en `/manifest.webmanifest`, generado por `src/app/manifest.ts`, un Web App Manifest con: `name` y `short_name` iguales a `PRODUCT_NAME` de `src/shared/lib/brand.ts`; `id` igual a `/vendi` (sin tilde, DD-37); `description` igual a `PRODUCT_TAGLINE` de `brand.ts`; `start_url` y `scope` iguales a `/`; `display` igual a `standalone`; `lang` igual a `es-AR`; `background_color` y `theme_color` tomados de las constantes de color de `brand.ts`; e íconos PNG de 192×192 y 512×512 con `purpose` `any` y uno de 512×512 con `purpose` `maskable`, todos bajo `/icons/`. El nombre del producto MUST NOT aparecer escrito a mano en el manifest. El manifest y los íconos MUST responder sin sesión iniciada, sin redirigir a `/login`.

#### Scenario: El manifest toma el nombre de la constante única
- **WHEN** un test unitario llama a la función de `src/app/manifest.ts`
- **THEN** `name` y `short_name` valen `PRODUCT_NAME`, `id` vale `/vendi`, `display` vale `standalone` y hay un ícono de 192, uno de 512 `any` y uno de 512 `maskable`

#### Scenario: Manifest accesible sin sesión
- **WHEN** un navegador sin sesión pide `/manifest.webmanifest`
- **THEN** recibe `200` con el manifest, cuyo `name` es "Vendí", sin redirección a `/login`

#### Scenario: Íconos accesibles sin sesión
- **WHEN** un navegador sin sesión pide cada `src` de `icons` del manifest y el `apple-touch-icon`
- **THEN** cada uno responde `200` con `Content-Type: image/png`

### Requirement: Íconos de la app desde una fuente única
Los íconos SHALL ser archivos PNG fijos en `public/icons/` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png` con el dibujo dentro de la zona segura central del 80 %, y `apple-touch-icon.png` de 180×180 sin transparencia), generados desde un único `public/icons/icon.svg` (el símbolo de la marca; `icon-dark.svg` es su variante oscura, solo para el favicon) por el script `scripts/pwa/generate-icons.ts` y commiteados. El layout raíz MUST declarar el `apple-touch-icon` y el color del tema en sus metadatos. Los íconos MUST NOT servirse desde rutas generadas sin extensión (`/icon`, `/apple-icon`), que pasarían por el control de sesión del `proxy`.

#### Scenario: Regenerar los íconos
- **WHEN** se cambia `public/icons/icon.svg` y se corre el script de íconos
- **THEN** los cuatro PNG se reescriben con sus tamaños y no hace falta ningún otro cambio de código

#### Scenario: iPhone toma el ícono
- **WHEN** se pide cualquier página de la app
- **THEN** el HTML incluye `<link rel="apple-touch-icon">` hacia `/icons/apple-touch-icon.png` y una `<meta name="theme-color">`

### Requirement: Service worker que solo guarda archivos estáticos públicos
La app SHALL servir `public/sw.js`, un service worker sin dependencias, que intercepte un pedido solo si es `GET`, del mismo origen, no es una navegación y su ruta empieza con `/_next/static/` o `/icons/`; a esos los MUST responder primero desde su caché (`vendi-static-v<N>`) y, si no están, desde la red, guardando solo respuestas `200` de tipo `basic`. Cualquier otro pedido MUST NOT pasar por `respondWith`: páginas HTML, navegaciones, pedidos `POST` (Server Actions), `/api/…`, `/auth/…`, pedidos de React Server Components (`_rsc`) y pedidos a otros orígenes (Supabase) MUST NOT guardarse ni responderse desde la caché. No SHALL existir página "sin conexión" ni cola de pedidos (DD-31). Al activarse, el worker MUST borrar las cachés de versiones anteriores y tomar el control de las pestañas abiertas.

#### Scenario: Archivo estático guardado
- **WHEN** el worker recibe un `GET` del mismo origen a `/_next/static/chunks/app-abc123.js`
- **THEN** lo responde desde la caché si está; si no, desde la red, y guarda la respuesta `200`

#### Scenario: Una página nunca se guarda
- **WHEN** el worker recibe la navegación a `/l/<id>/vender`
- **THEN** no llama a `respondWith` y la caché no cambia

#### Scenario: Datos y acciones nunca pasan por la caché
- **WHEN** el worker recibe un `POST` a una Server Action, un `GET` a `/api/catalog/delta`, un `GET` a `/auth/callback`, un `GET` con `_rsc` o un `GET` a la URL de Supabase
- **THEN** no llama a `respondWith` en ninguno de los casos

#### Scenario: Versión nueva del worker
- **WHEN** se activa un worker con `vendi-static-v2` y existe la caché `vendi-static-v1`
- **THEN** `vendi-static-v1` se borra y `vendi-static-v2` queda

#### Scenario: Después de usar la app con sesión no queda nada sensible
- **WHEN** en un E2E una persona con sesión navega por el inicio del local y el catálogo con el worker activo
- **THEN** todas las URL guardadas en `caches` empiezan con `/_next/static/` o `/icons/`; ninguna es una página, `/api/`, `/auth/` ni lleva `_rsc`

### Requirement: Cabeceras del service worker
La respuesta de `/sw.js` SHALL llevar `Content-Type: application/javascript; charset=utf-8`, `Cache-Control: no-cache, no-store, must-revalidate` y `Content-Security-Policy: default-src 'self'; script-src 'self'`, configuradas en `next.config.ts`. `/sw.js` MUST responder sin sesión iniciada.

#### Scenario: El navegador siempre busca la versión nueva
- **WHEN** se pide `/sw.js` sin sesión
- **THEN** responde `200` y su `Cache-Control` incluye `no-store`

### Requirement: Registro del service worker
El layout raíz SHALL montar un componente cliente sin contenido visible que registre el worker con `scope` `/` y `updateViaCache` `none` cuando el navegador soporte service workers. En desarrollo (`next dev`) MUST registrarlo en modo solo paso (`/sw.js?cache=off`), en el que el worker no intercepta ningún pedido; en el build de producción MUST registrar `/sw.js`. Un fallo al registrar MUST NOT romper la página ni registrar en los logs datos de la persona.

#### Scenario: Registro en producción
- **WHEN** el registrador se monta en un build de producción con soporte de service workers
- **THEN** llama a `navigator.serviceWorker.register` con `/sw.js`, `scope: '/'` y `updateViaCache: 'none'`

#### Scenario: Registro en desarrollo sin caché
- **WHEN** el registrador se monta en desarrollo
- **THEN** registra `/sw.js?cache=off`, y ese worker no responde ningún pedido desde la caché

#### Scenario: Navegador sin service workers
- **WHEN** `navigator.serviceWorker` no existe
- **THEN** el registrador no hace nada y la página funciona igual

#### Scenario: Worker activo en la app
- **WHEN** en un E2E una persona con sesión abre el inicio de su local
- **THEN** `navigator.serviceWorker.ready` se resuelve con un worker activo de scope `/`

### Requirement: Almacenamiento persistente al correr instalada
Cuando la app corre instalada (`display-mode: standalone`, o `navigator.standalone` en iOS) y `navigator.storage.persisted()` devuelve `false`, el registrador SHALL llamar una vez a `navigator.storage.persist()`. Fuera de la app instalada MUST NOT llamarlo. El resultado MUST NOT mostrar nada ni cambiar el comportamiento de la app.

#### Scenario: App instalada sin almacenamiento persistente
- **WHEN** el registrador se monta en modo `standalone` y `persisted()` da `false`
- **THEN** llama a `navigator.storage.persist()` una vez

#### Scenario: En una pestaña común
- **WHEN** el registrador se monta fuera del modo `standalone`
- **THEN** no llama a `navigator.storage.persist()`

### Requirement: Ayuda para instalar según el dispositivo
Una función pura `decideInstallHelp({ userAgent, maxTouchPoints, isStandalone, hasNativePrompt })` SHALL devolver `installed` si la app ya corre instalada; `native` si el navegador entregó el evento `beforeinstallprompt`; `ios` en iPhone, iPad o un iPad que se identifica como Mac con pantalla táctil; y `manual` en cualquier otro caso. El diálogo de instalación MUST mostrar, en español: con `native`, un botón "Instalar" que dispara el aviso nativo del navegador; con `ios`, los pasos "Compartir" y "Agregar a inicio"; con `manual`, dónde buscar la opción de instalar en el menú del navegador. La ayuda MUST NOT guardar nada en el navegador (ni `localStorage` ni cookies).

#### Scenario: Chrome en Android con el aviso disponible
- **WHEN** `decideInstallHelp` recibe un agente de Chrome en Android, `isStandalone` falso y `hasNativePrompt` verdadero
- **THEN** devuelve `native`

#### Scenario: iPhone con Safari
- **WHEN** recibe un agente de Safari en iPhone y `isStandalone` falso
- **THEN** devuelve `ios`

#### Scenario: Ya instalada
- **WHEN** recibe `isStandalone` verdadero, con cualquier agente
- **THEN** devuelve `installed`

#### Scenario: Navegador sin aviso nativo
- **WHEN** recibe un agente de Firefox de escritorio y `hasNativePrompt` falso
- **THEN** devuelve `manual`

#### Scenario: El botón Instalar dispara el aviso del navegador
- **WHEN** en el diálogo con `native` la persona toca "Instalar"
- **THEN** se llama a `prompt()` del evento guardado y, al aceptar, la ayuda pasa a `installed`
