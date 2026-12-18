# Tasks — C-35 `pwa-installable`

> Strict TDD: cada tarea de código arranca con su test en rojo. Commit `wip(C-35): ...` al terminar cada sección. Governance **BAJO**; lo que ve el cliente (diálogo e ícono instalado) lo prueba el fundador antes del merge de la implementación.

## 0. Punto de partida

- [x] 0.1 Mirar qué ya está en marcha (`git worktree list`, `git branch -a`, `gh pr list --state all`, `openspec list`) y confirmar que el PR de esta propuesta está mergeado en `main`. Anotar la respuesta del fundador sobre el logo (design "Open Questions"; el `short_name` "Vendí" con tilde ya está decidido); si cambian algo, actualizar specs y design antes de seguir.
- [x] 0.2 Medir la red de seguridad (`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`) y anotar los números; si algo falla, PARAR y reportarlo como falla previa.
- [x] 0.3 Releer en `node_modules/next/dist/docs/01-app/` la guía `02-guides/progressive-web-apps.md` y `03-api-reference/03-file-conventions/01-metadata/{manifest,app-icons}.md`, y el `matcher` de `src/proxy.ts`.

## 1. Marca e íconos

- [x] 1.1 Probar si `ImageResponse` de `next/og` corre desde un script fuera de Next; si no, usar `sharp` (ya instalado por Next). Anotar la elección en `design.md` D2.
- [x] 1.2 RED: test de `brand.ts` para `PRODUCT_TAGLINE` ("Ventas, caja y stock para tu kiosco") y los colores de la marca (hex válidos).
- [x] 1.3 GREEN: `PRODUCT_TAGLINE` y `BRAND_COLORS` en `src/shared/lib/brand.ts`.
- [x] 1.4 `public/icons/icon.svg` (logo "la caja", decisión del fundador del 2026-12-16; antes, monograma "V" provisorio) y `scripts/pwa/generate-icons.ts` + script `pnpm icons`; generar y commitear `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (zona segura del 80 %) y `apple-touch-icon.png` (180, sin transparencia). Test (Vitest) que lee los PNG y verifica sus dimensiones.
- [x] 1.5 Sin supuesto nuevo: el fundador decidió el logo el 2026-12-16 (design D2), así que no hay ícono provisorio que anotar.

## 2. Manifest

- [x] 2.1 RED: test unitario de `src/app/manifest.ts` (nombre y `short_name` desde `PRODUCT_NAME`, `id` `/vendi`, `description` desde `PRODUCT_TAGLINE`, `start_url`/`scope` `/`, `display` `standalone`, `lang` `es-AR`, colores de `BRAND_COLORS`, los tres íconos con tamaño, tipo y `purpose`).
- [x] 2.2 GREEN: `src/app/manifest.ts`.
- [x] 2.3 RED → GREEN: `metadata.icons.apple` y `viewport.themeColor` en `src/app/layout.tsx` (test del layout que verifica los metadatos exportados).

## 3. Service worker

- [x] 3.1 RED: tests de `public/sw.js` cargado con `node:vm` y `self`/`caches`/`fetch` falsos: intercepta `GET` del mismo origen a `/_next/static/…` y `/icons/…` (caché primero, guarda solo `200` `basic`); NO llama a `respondWith` para una navegación, un `POST`, `/api/catalog/delta`, `/auth/callback`, un pedido con `_rsc`, otro origen, ni nada si se registró con `?cache=off`; `activate` borra `vendi-static-v<N-1>` y llama a `clients.claim()`.
- [x] 3.2 GREEN: `public/sw.js` (JavaScript plano, con comentarios en español, incluido el plan B de darse de baja).
- [x] 3.3 RED → GREEN: cabeceras de `/sw.js` en `next.config.ts` (`Content-Type`, `Cache-Control: no-cache, no-store, must-revalidate`, CSP del worker). Test unitario de `headers()`.

## 4. Registro y almacenamiento persistente

- [x] 4.1 RED: tests (Testing Library) de `src/features/pwa/components/service-worker-registrar.tsx`: en producción registra `/sw.js` con `scope: '/'` y `updateViaCache: 'none'`; en desarrollo registra `/sw.js?cache=off`; sin `navigator.serviceWorker` no hace nada; un `register` que falla no lanza; en `standalone` con `persisted()` falso llama una vez a `persist()`; fuera de `standalone` no lo llama.
- [x] 4.2 GREEN: el registrador (no dibuja nada) y su montaje en `src/app/layout.tsx`. Entrada pública de la feature en `src/features/pwa/index.ts`.
- [x] 4.3 Comentario en `src/app/logout-cleanups.tsx`: C-35 no registra limpieza porque la caché del worker solo tiene archivos públicos (design D7).

## 5. Ayuda para instalar

- [x] 5.1 RED: tabla de casos de `decideInstallHelp` (Chrome Android con aviso → `native`; Edge Windows con aviso → `native`; Safari iPhone → `ios`; iPad que se presenta como Mac con pantalla táctil → `ios`; Firefox escritorio → `manual`; Chrome sin aviso todavía → `manual`; cualquiera en `standalone` → `installed`).
- [x] 5.2 GREEN: `src/features/pwa/install-help.ts`.
- [x] 5.3 RED: tests del hook (`beforeinstallprompt` guardado con `preventDefault`, `appinstalled` pasa a `installed`) y del diálogo (título "Instalar Vendí" desde `PRODUCT_NAME`; botón "Instalar" llama a `prompt()`; pasos de iOS; texto de `manual`; nada en `localStorage`).
- [x] 5.4 GREEN: hook y `InstallAppMenuItem` con el `Dialog` de shadcn del proyecto.
- [x] 5.5 RED → GREEN: la entrada "Instalar la app" en los marcos del local y de la organización (junto a "Cerrar sesión", en PC y en celular), oculta en `standalone`; tests de los layouts existentes (`location-layout.test.tsx`, `org-layout.test.tsx`) actualizados. Sin cambios en el modelo del marco.

## 6. E2E

- [x] 6.1 `tests/e2e/pwa.spec.ts` (proyectos de PC y celular): sin sesión, manifest `200` con `name` "Vendí" y `display` `standalone`; cada ícono `200` `image/png` sin redirección; `/sw.js` con `no-store`; con sesión, `navigator.serviceWorker.ready` activo con scope `/`; después de navegar por el inicio del local y el catálogo, todas las claves de `caches` empiezan con `/_next/static/` o `/icons/`; "Instalar la app" abre el diálogo y `Escape` devuelve el foco.
- [ ] 6.2 Correr el spec en local (`pnpm dev`, worker en modo `cache=off`) y verificar en el CI (build de producción, worker que guarda).

## 7. Cierre

- [ ] 7.1 `pnpm check` completo + `pnpm build` + `pnpm check:client-bundle` en verde (subagente haiku).
- [ ] 7.2 Lighthouse a mano sobre el preview de Vercel (sección PWA / instalable); anotar el resultado en el PR, informativo.
- [ ] 7.3 **[CHECKPOINT — fundador]** Probar en su celular sobre el preview de Vercel: aparece "Instalar la app", se instala, el ícono dice "Vendí" y la app abre sin barra del navegador; en iPhone, los pasos del diálogo funcionan.
- [ ] 7.4 Marcar US-090 en `knowledge-base/06_funcionalidades.md`, actualizar C-35 en `CHANGES.md` y la ficha `productos/gestion-kioscos.md` de `cepa-hq`.
- [ ] 7.5 Juntar los `wip(C-35)` en commits convencionales, abrir el PR de la implementación y, después del merge, `/opsx:archive pwa-installable`.
