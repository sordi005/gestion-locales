## Why

El Día 1 del piloto, el fundador configura cada kiosco en persona y deja **Vendí** instalada en el celular del kiosquero (y en la PC si hay) (12 §6, F-01 paso 7). Hoy la app es solo una página web: no tiene manifest, íconos ni service worker, así que el navegador no ofrece instalarla y queda como una pestaña más, con la barra de direcciones arriba y fácil de cerrar sin querer. Además, en iPhone Safari puede borrar los datos guardados de un sitio que no está instalado (gotcha 10 de 08): la caché del catálogo de C-11 se perdería y la búsqueda arrancaría vacía. C-35 cumple US-090 y es requisito de C-37 (listo para el Día 1). Solo depende de C-06 (hecho) y ninguna pregunta abierta lo frena: PQ-16 está decidida (DD-37, "Vendí").

## What Changes

- **Manifest (`src/app/manifest.ts`)**: nombre `Vendí` tomado de `PRODUCT_NAME` (`brand.ts`), descripción con la bajada de DD-37 (nueva constante `PRODUCT_TAGLINE` en `brand.ts`), `display: standalone`, `start_url` y `scope` en `/`, `id` técnico `/vendi` (sin tilde, DD-37), idioma `es-AR`, colores de la marca e íconos. Next lo sirve en `/manifest.webmanifest`, que el `proxy` ya deja pasar sin sesión (C-06).
- **Íconos**: archivos PNG fijos en `public/icons/` (192, 512, 512 "maskable" para Android y 180 para iPhone), generados por un script versionado a partir de un único SVG. Son **provisorios**: un monograma "V" con los colores de la app, hasta que exista un logo (supuesto nuevo `SU-*`). Cambiar el logo es cambiar el SVG y volver a correr el script.
- **Service worker propio y chico (`public/sw.js`)**, sin librería: guarda en el teléfono **solo** los archivos estáticos con nombre único (`/_next/static/…`) y los íconos. **Nunca** guarda páginas (HTML), respuestas de la API, Server Actions ni nada que dependa de la sesión; esos pedidos ni siquiera pasan por el service worker. No hay modo sin conexión ni página "offline" (DD-31: la cola sin conexión es de la Etapa 1).
- **Registro del service worker** desde un componente cliente mínimo en el layout raíz. En `next dev` se registra en modo "solo paso" (no guarda nada), para no servir JavaScript viejo mientras se programa; en el build de producción guarda los estáticos.
- **Cabeceras de `/sw.js`** en `next.config.ts`: sin caché (cada visita ve la versión nueva), tipo `application/javascript` y una CSP propia del worker (`default-src 'self'`), como recomienda la guía de PWA de Next 16.
- **"Instalar la app" en el marco**: una entrada en el menú del marco de la app (local y organización) que abre un diálogo. En Chrome/Edge (Android y PC) muestra el botón **Instalar** que dispara el aviso nativo del navegador; en iPhone/iPad explica los pasos ("Compartir" → "Agregar a inicio"); en otros navegadores, dónde está la opción en el menú. Si la app ya corre instalada, la entrada no aparece. No guarda nada en el navegador.
- **Almacenamiento persistente**: cuando la app corre instalada, pide una sola vez `navigator.storage.persist()` para que el sistema no borre la caché del catálogo (gotcha 10). Si el navegador lo niega, no pasa nada visible.
- **Fuera de alcance (non-goals)**: vender sin conexión, página "sin conexión" y cola de ventas (Etapa 1, DD-31; C-34 cubre el aviso y el reintento); notificaciones push; el logo definitivo; los headers globales de seguridad y la CSP de toda la app (C-36); Lighthouse en el CI (queda como medición informativa a mano).

## Capabilities

### New Capabilities
- `pwa-install`: el manifest y sus íconos, el service worker (qué guarda y qué nunca guarda, sus cabeceras), su registro, el pedido de almacenamiento persistente y la ayuda para instalar según el dispositivo.

### Modified Capabilities
- `app-shell`: suma la entrada "Instalar la app" en el marco del local y de la organización, oculta cuando la app ya está instalada.

## Impact

- **Código de la app**: `src/app/manifest.ts` (nuevo), `src/app/layout.tsx` (monta el registro del service worker y declara el ícono de iPhone y el `theme-color`), `src/shared/lib/brand.ts` (`PRODUCT_TAGLINE`), una feature nueva `src/features/pwa/` (registro, detección de instalación, diálogo) y la entrada en el menú de los marcos de C-06. `public/sw.js` y `public/icons/` (nuevos). `next.config.ts` (cabeceras de `/sw.js`). Un script `scripts/pwa/generate-icons.ts`.
- **Base de datos**: ninguna. No usa el Supabase local.
- **Dependencias npm**: ninguna nueva (el SVG→PNG usa `ImageResponse` de `next/og` o `sharp`, que ya vienen con Next; se elige en la tarea 1.1).
- **Tests**: Vitest (manifest, detección del dispositivo, lógica del service worker sobre qué se guarda, diálogo) y Playwright (manifest e íconos accesibles sin sesión, service worker registrado, y que después de navegar con sesión la caché del worker no tiene ninguna página ni dato). Lighthouse PWA a mano, informativo.
- **Dependencias del roadmap**: depende de C-06 (archivado). Es requisito de C-37. No choca con C-14 (solo base de datos).
- **Governance**: **BAJO**. Se ve en pantalla (el diálogo y el ícono instalado), así que el fundador lo prueba en su celular antes del merge de la implementación.
