## Context

- **Qué pide la KB**: US-090 (manifest con `Vendí`, íconos, `display: standalone`; se instala en Android, iOS y PC con Chrome/Edge), 02 §Stack (manifest + service worker, "Serwist o equivalente", nunca `next-pwa`), 08 gotcha 10 (en iOS, instalar y pedir `navigator.storage.persist()`), 03 §Rutas públicas (`/manifest.webmanifest`, `/sw.js` e íconos son públicos).
- **Qué dejó listo C-06**: el `matcher` de `src/proxy.ts` ya excluye `manifest.webmanifest`, `sw.js`, `icons/` y las imágenes `.png/.svg/…`, así que esos archivos se sirven sin sesión y sin redirigir a `/login`.
- **Next 16.4.6** (guía `01-app/02-guides/progressive-web-apps.md` y `03-file-conventions/01-metadata/{manifest,app-icons}.md` del paquete): `app/manifest.ts` devuelve un `MetadataRoute.Manifest` y Next lo sirve en `/manifest.webmanifest`; para instalar alcanza con manifest válido + HTTPS (no exige modo offline); la guía recomienda servir `/sw.js` con `Cache-Control: no-cache, no-store, must-revalidate` y una CSP propia; desaconseja depender solo de `beforeinstallprompt` porque no existe en Safari iOS.
- **Estado actual**: no hay `public/`, ni manifest, ni íconos, ni service worker. El layout raíz ya toma el título de `PRODUCT_NAME`.
- **Restricciones**: reglas duras 2 (server-first; `"use client"` solo donde hay interactividad), 4 (textos en español), 12 (el nombre sale de `brand.ts`), 15 (nada sensible en el navegador). DD-31: Etapa 0 solo en línea.

## Goals / Non-Goals

**Goals:**
- Que Chrome/Edge (Android y PC) ofrezcan instalar Vendí y que en iPhone se pueda agregar a la pantalla de inicio con ícono y nombre correctos.
- Que la app instalada abra sin barra del navegador (`standalone`).
- Que el service worker no pueda nunca mostrar datos de otra sesión ni una pantalla vieja: cero HTML y cero datos guardados.
- Que el kiosquero (o el fundador en la visita) tenga a mano cómo instalarla en su dispositivo.
- Pedir almacenamiento persistente para que iOS no borre la caché del catálogo.

**Non-Goals:**
- Vender sin conexión, página "sin conexión" o cola de ventas (Etapa 1, DD-31). El aviso de conexión y el reintento son de C-34.
- Notificaciones push, sincronización en segundo plano, atajos del ícono (`shortcuts`).
- Pantalla de bienvenida (splash) a medida en iOS.
- CSP y headers de seguridad de toda la app (C-36). Acá solo las cabeceras de `/sw.js`.

## Decisions

### D1. Manifest generado con `app/manifest.ts`, nombre desde `brand.ts`

`src/app/manifest.ts` exporta una función que devuelve:

| Campo | Valor | Por qué |
|---|---|---|
| `name` | `PRODUCT_NAME` ("Vendí") | Regla dura 12: una sola fuente del nombre |
| `short_name` | `PRODUCT_NAME` ("Vendí") | Es el texto que se ve **debajo del ícono**: es texto visible, no un identificador. Decidido por el fundador (2026-12-14) |
| `id` | `/vendi` | Identidad técnica de la app instalada, sin tilde (DD-37). No cambia aunque cambie `start_url` |
| `description` | `PRODUCT_TAGLINE` ("Ventas, caja y stock para tu kiosco", DD-37) | Nueva constante en `brand.ts` |
| `start_url` / `scope` | `/` | `/` ya lleva a cada persona a su local o a `/login` (C-06, D7) |
| `display` | `standalone` | US-090 |
| `lang` / `dir` | `es-AR` / `ltr` | |
| `background_color` / `theme_color` | colores de la marca en hex, fijados en una constante `BRAND_COLORS` de `brand.ts` | El manifest no entiende variables CSS; salen de la guía de la marca (D2) |
| `icons` | `/icons/icon-192.png`, `/icons/icon-512.png` (`purpose: any`) y `/icons/icon-maskable-512.png` (`purpose: maskable`) | Android recorta el ícono "maskable" en círculo o gota; sin él queda un cuadrado chico con borde blanco |

No se fija `orientation`: en la PC se usa apaisado y en el celular vertical.

**Alternativa descartada:** `manifest.json` estático en `app/`. No puede importar `PRODUCT_NAME` y repetiría el nombre a mano (regla 12).

**Decidido por el fundador (2026-12-14):** debajo del ícono va **"Vendí" con tilde** (`short_name` = `PRODUCT_NAME`). `vendi` sin tilde queda solo en el `id`, que es un identificador técnico (DD-37). CHANGES.md decía `vendi` en `short_name`; se corrigió.

### D2. Íconos: PNG fijos en `public/icons/`, con el logo de la marca, generados por script

**Decidido por el fundador (2026-12-16):** el ícono es el logo V3, "la caja" (`cepa-hq/marca/vendi/`, PR #31). Reemplaza el monograma "V" provisorio. Guía de uso: `cepa-hq/marca/vendi/uso.md`.

**Decidido por el fundador (2026-12-19):** la marca de Vendí pasa de verde a azul (`cepa-hq/decisiones/2026-12-19-color-productos.md`, PR #42); el verde queda para Cepa. Cambian los SVG (el oscuro además cambia de dibujo: fondo Noche, círculo blanco y `viewBox` propio), los colores del manifest y los PNG; la caché del worker pasa a `vendi-static-v2`. No toca los colores de las pantallas.

- Fuentes: `public/icons/icon.svg` (copia de `simbolo.svg`) e `icon-dark.svg` (copia de `simbolo-oscuro.svg`, solo para el favicon con el navegador en modo oscuro). Son trazados: no hace falta la letra Outfit.
- Archivos: `icon-192.png`, `icon-512.png` (cuadrado de esquinas redondeadas), `icon-maskable-512.png` y `apple-touch-icon.png` (180×180) con fondo lleno. Fondo blanco `#ffffff`. El margen alrededor es el alto de la tapa de la caja (lienzo de 85 unidades sobre el símbolo de 40×43), dentro de la zona segura central del 80 %.
- Script `scripts/pwa/generate-icons.ts` (`pnpm icons`): genera los PNG con `ImageResponse` de `next/og` (probado: corre fuera del servidor de Next, sin dependencia nueva). Los PNG se commitean: el build no los genera. Al cambiar el dibujo hay que subir la versión de la caché en `public/sw.js`.
- El layout raíz declara los favicon, `icons.apple`, `appleWebApp.title` (nombre bajo el ícono en iPhone) y `themeColor` en `viewport`.
- Colores del manifest (`BRAND_COLORS`): tema "Azul Vendí" `#2554c7`, fondo blanco `#ffffff`.

**Por qué no los íconos generados por código de Next (`app/icon.tsx`, `app/apple-icon.tsx`):** se sirven en `/icon` y `/apple-icon`, **sin extensión**, así que el `matcher` del `proxy` no los excluye: pasarían por el control de sesión y, sin sesión (la pantalla de login, o Android bajando el ícono), redirigirían a `/login`. Con archivos `.png` dentro de `/icons/` el `matcher` de C-06 ya los deja pasar sin tocarlo.

### D3. Service worker escrito a mano en `public/sw.js`, sin librería

Comportamiento completo (unas 50 líneas, se lee entero en la revisión):

- `install`: `skipWaiting()`. No precarga nada.
- `activate`: borra toda caché cuyo nombre no sea la versión actual (`vendi-static-v<N>`) y hace `clients.claim()`.
- `fetch`: **solo** intercepta un pedido si cumple TODO: método `GET`, mismo origen, `mode` distinto de `navigate`, y ruta que empieza con `/_next/static/` o `/icons/`. A esos los responde "primero la caché, si no la red" y guarda la respuesta si es `200` y `type: basic`. **Cualquier otro pedido no llama a `respondWith`**: el navegador lo resuelve como si no hubiera service worker. Así ningún HTML, Server Action (`POST`), Route Handler (`/api/…`, `/auth/…`), llamada a Supabase (otro origen) ni RSC (`?_rsc=`) pasa por la caché.
- Modo "solo paso": si se registró como `/sw.js?cache=off`, no intercepta nada (ver D4).

**Por qué no Serwist:** la KB pide "Serwist o equivalente"; Serwist es la opción que nombra la guía de Next para el **modo sin conexión completo**. Acá no queremos offline: queremos lo contrario, garantizar que no se guarde nada sensible. Serwist suma un plugin de build (con Turbopack necesita su integración aparte), una lista de precarga que hay que revisar para que no incluya páginas, y una dependencia que actualizar. Una lista blanca de 2 prefijos es más fácil de auditar y de testear. Cuando llegue la cola sin conexión (Etapa 1), se reevalúa Serwist en ese change.

**Por qué guardar `/_next/static/` si el navegador ya los guarda:** esos archivos tienen el hash en el nombre y no cambian nunca, así que guardarlos no tiene riesgo; con la app instalada abren más rápido con señal mala de kiosco. Es una ganancia chica; si diera cualquier problema, se apaga sacando un prefijo de la lista.

### D4. Registro: componente cliente mínimo en el layout raíz

- `src/features/pwa/components/service-worker-registrar.tsx` (`"use client"`, no dibuja nada), montado en `src/app/layout.tsx` como `LogoutCleanups`. Al cargar registra `/sw.js` con `scope: '/'` y `updateViaCache: 'none'`; si el navegador no tiene `serviceWorker`, no hace nada. Un error de registro no rompe la página (se loguea solo el código, regla 15).
- En `next dev` registra `/sw.js?cache=off`: el worker existe (el navegador lo cuenta para instalar y los E2E locales lo ven), pero no guarda nada, porque en desarrollo los archivos de `/_next/static/` cambian sin cambiar de nombre y se serviría JavaScript viejo. En el build de producción (también el que corre el job `e2e` del CI) registra `/sw.js` normal.
- **Almacenamiento persistente**: el mismo componente, si la app corre instalada (`display-mode: standalone` o `navigator.standalone` en iOS) y `navigator.storage.persisted()` da `false`, llama una vez a `navigator.storage.persist()`. No muestra nada; el resultado no cambia el comportamiento.

**Alternativa descartada:** registrar solo en producción. Los E2E locales corren con `pnpm dev` y no podrían comprobar el registro sin saltear el test (prohibido `.skip`).

### D5. Cabeceras de `/sw.js` en `next.config.ts`

`headers()` con `source: '/sw.js'`: `Content-Type: application/javascript; charset=utf-8`, `Cache-Control: no-cache, no-store, must-revalidate` (cada visita trae la versión nueva del worker) y `Content-Security-Policy: default-src 'self'; script-src 'self'`. Los headers globales de seguridad quedan para C-36, que agrega sus reglas al mismo `headers()`.

### D6. "Instalar la app": entrada en el marco + diálogo según el dispositivo

- Una función pura `decideInstallHelp({ userAgent, maxTouchPoints, isStandalone, hasNativePrompt })` devuelve `"installed"` (no se muestra nada), `"native"` (Chrome/Edge con el evento `beforeinstallprompt` capturado: botón **Instalar**), `"ios"` (iPhone/iPad, incluido el iPad que se presenta como Mac con pantalla táctil: pasos con "Compartir" → "Agregar a inicio") o `"manual"` (otros: "abrí el menú del navegador y buscá *Instalar app* o *Agregar a pantalla de inicio*").
- Un módulo cliente (`install-prompt-store.ts`, leído con `useSyncExternalStore`) escucha `beforeinstallprompt` (lo guarda y llama a `preventDefault()` para usarlo desde el botón) y `appinstalled` (la entrada desaparece). Escucha desde que carga la página, no desde que se abre el menú: el evento llega una sola vez y el panel "Cuenta" todavía no está montado.
- Componente `InstallAppMenuItem`: entrada "Instalar la app" en el menú de los marcos del local y de la organización (C-06; junto a "Cerrar sesión"), que abre un `Dialog` de shadcn con el contenido según la decisión. No aparece en `standalone`. No va en el marco de `/admin` (el super-admin no la necesita) ni en `/login`.
- No guarda nada en el navegador (ni `localStorage` ni cookies): no hay aviso insistente que haya que "cerrar para siempre". Por eso no se registra ninguna tarea de limpieza al cerrar sesión.

**Alternativa descartada:** un cartel que aparece solo en cada visita. Molesta en la caja, obliga a guardar "ya lo cerré" en el navegador y el Día 1 la instala el fundador en persona igual. La entrada en el menú alcanza para reinstalar o instalar en otro equipo.

### D7. Cerrar sesión no toca la caché del worker

La caché `vendi-static-*` solo tiene archivos públicos e iguales para todos (JavaScript, CSS e íconos), sin datos de nadie. No hace falta borrarla al cerrar sesión. Se deja escrito en el comentario de `logout-cleanups.tsx`, como hizo C-06.

### D8. Cómo se prueba

- **Vitest**: `manifest()` (nombre desde `PRODUCT_NAME`, `id` sin tilde, `display`, íconos con tamaños y `purpose`); `decideInstallHelp` (tabla de agentes de usuario: Android Chrome, iPhone Safari, iPad como Mac, Edge en Windows, Firefox, instalada); la lógica de `sw.js` cargada con un `self`/`caches` falsos (`node:vm`): intercepta `/_next/static/…` e `/icons/…`, NO intercepta una navegación, un `POST`, `/api/…`, `/auth/…`, un pedido con `?_rsc=`, otro origen, ni nada en modo `cache=off`; `activate` borra versiones viejas. El registrador y el diálogo con Testing Library (registra con la URL correcta según el entorno; no llama a `persist` fuera de `standalone`; el botón Instalar llama a `prompt()`).
- **Playwright** (`tests/e2e/pwa.spec.ts`, proyectos de PC y celular): sin sesión, `/manifest.webmanifest` responde 200 con `name` "Vendí" y `display` standalone, y cada ícono del manifest responde 200 `image/png` (sin redirigir a `/login`); `/sw.js` trae `Cache-Control` con `no-store`; con sesión, el service worker queda activo (`navigator.serviceWorker.ready`); después de navegar por el local y el catálogo, ninguna clave de `caches` es una página, `/api/`, `/auth/` o lleva `_rsc` (solo `/_next/static/` o `/icons/`); la entrada "Instalar la app" abre el diálogo.
- **Lighthouse** a mano sobre el preview de Vercel: se anota el resultado en el PR de la implementación, no corta el CI.

## Risks / Trade-offs

- **[Un worker con un error queda pegado en los teléfonos]** → `/sw.js` sin caché HTTP (D5), `skipWaiting` + `clients.claim`, y la lista blanca hace que lo peor posible sea servir un estático viejo. Plan B documentado en `sw.js`: publicar una versión que borra sus cachés y se da de baja (`registration.unregister()`).
- **[iOS no ofrece instalar solo]** → el diálogo explica los pasos y el Día 1 lo hace el fundador en persona (12 §6).
- **[`beforeinstallprompt` no existe en Firefox ni Safari]** → caen en `"manual"` o `"ios"`; nunca se muestra un botón que no hace nada.
- **[`storage.persist()` puede ser negado]** → la caché del catálogo se reconstruye desde el servidor (C-11); solo se pierde velocidad.
- **[Cambio de ícono con la app ya instalada]** → Android e iOS actualizan el ícono instalado en días o al reinstalar.
- **[El worker en desarrollo confunde al programar]** → modo `cache=off` en `next dev` (D4).

## Migration Plan

Nada que migrar. Al mergear, Vercel publica el manifest, los íconos y el worker; los usuarios que ya usan la app lo registran en su próxima visita. Para volver atrás: revertir el PR y publicar un `sw.js` que se da de baja (D3), porque borrar el archivo no desinstala un worker ya registrado.

## Open Questions

- Ninguna. El logo quedó decidido por el fundador el 2026-12-16 (D2). La búsqueda de marca en el INPI sigue pendiente: el logo se usa en la app, pero no se imprime nada con el nombre.

## Resumen para el fundador

- **Qué es**: hacer que Vendí se pueda "instalar": queda como un ícono en el celular o la PC y se abre como una app, sin la barra del navegador.
- **Qué vas a ver**: en el menú de la app, "Instalar la app". En Android y en la PC aparece un botón "Instalar"; en iPhone te explica los dos toques para agregarla al inicio.
- **Qué no hace**: no funciona sin internet (eso es para más adelante) y no guarda en el teléfono ninguna venta, precio ni dato del kiosco: solo los archivos de la app, que son iguales para todos.
- **Qué te toca**: probarlo en tu celular. El ícono es la caja que elegiste el 16/12/2026 y debajo dice "Vendí".
