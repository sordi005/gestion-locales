> Tres tandas, tres PRs (D16): **A** y **B** son MEDIO y una sesión de apply cada una. **C** es **ALTO** (permiso sobre precios) y necesita el "dale" del CEO. B no espera a C.
>
> Reglas: Strict TDD. Cada "RED" escribe primero el test y lo ve fallar **por la razón correcta**; "GREEN" escribe lo mínimo; después se triangulan los escenarios del spec que falten. Commit `wip(C-19): …` al terminar cada sección. Nada de productos, precios ni datos de personas en los logs. Base local compartida: avisar antes de `supabase db reset` o pgTAP, y arrancar Supabase solo desde la carpeta principal. Skills: `shadcn`, `vercel-react-best-practices`, `vitest`, `playwright-best-practices`; en la tanda C, `supabase` y `supabase-postgres-best-practices`.

## 0. Aprobación y punto de partida

- [x] 0.1 **[CHECKPOINT — CEO]** Respuestas a P1, P2, P3 y P4.
  - 2026-12-19, respuesta textual del CEO: "dale con la A en las cuatro".
  - P1 = A: el empleado corrige una vez un precio en $ 0 y queda en el historial. P2 = A: avisar antes de cerrar sesión con una venta cargada. P3 = A: el peso se escribe en kilos. P4 = A: un producto desactivado se vende como ítem manual, con aviso.
  - La tanda C va. Esta respuesta decide la regla; el "dale" al diseño de la base sigue en 8.1.
- [x] 0.2 Mirar qué está en marcha. Confirmar que el PR de la propuesta está mergeado y si C-22 ya creó `readOpenCashSession` o cambió la navegación.
  - 2026-12-28: PR #77 (C-19) y PR #76 (C-22) mergeados. C-22 está en apply en otra sesión; en `main` todavía no existe `readOpenCashSession` ni cambió la navegación (importa recién para la tanda B).
- [x] 0.3 Actualizar la KB con lo aprobado: 03 (primer precio y pantalla de inicio), 05 (RN-PC-01, RN-VT-06, RN-OF-03), 07 F-05, 08 §Pantalla de venta y datos locales, una decisión nueva en 09 y el estado de PQ-12 en 10. También 04 (`price_changes.source`).
  - Decisión DD-42 (DD-43 queda para C-22). Se sumó 13 §2.2, que decía lo mismo que RN-PC-01.
- [x] 0.4 Medir la red de seguridad (Vitest, lint, typecheck) y anotar los números. Si algo falla, PARAR y reportarlo como falla previa.
  - 2026-12-28 sobre `17968c1`: Vitest 254 archivos y 6905 tests en verde; lint y typecheck sin errores.

## 1. Tanda A — estado de la venta (Vitest)

- [x] 1.1 RED → GREEN: `sale-state.ts`, el reducer sobre el dominio de C-13 (D3). Agregar, sumar, restar, quitar, línea seleccionada, y `start_new_sale` con el `id` en la acción. Correrlo dos veces con la misma acción da lo mismo.
- [x] 1.2 RED → GREEN: `offerProduct`, con el orden desactivado → sin precio → peso → a la lista, y la combinación de peso y sin precio.
  - `offerProduct` es interna del reducer: se entra por la acción `offer_product`, que recibe el `N*` (`multiplier`) en lugar de la cantidad, porque de ahí sale también "pedir el peso".
- [x] 1.3 RED → GREEN: cola de preguntas (D4): dos desconocidos seguidos, en orden y de a uno; cancelar una no borra la otra.
  - Cada pregunta lleva un `id` y cada respuesta dice a cuál contesta (un doble toque o un guardado lento no cae en la siguiente). El mismo código desconocido leído dos veces se da de alta una vez, y el mismo producto sin precio pide el precio una vez.
- [x] 1.4 RED → GREEN: los cuatro resultados de la hoja del precio (D8).
- [x] 1.5 TRIANGULAR: el `id` no cambia al quitar, vaciar, corregir ni volver del cobro (D6).

## 2. Tanda A — carrito guardado y pestañas

- [x] 2.1 RED → GREEN (`fake-indexeddb`): guardar y leer por persona y local, en el orden de los cambios; otra persona y otro local no lo ven.
  - En `cart-storage/`: `cart-store.ts` (base) y `cart-session.ts` (la venta en esta pestaña, sin React; la tanda B la conecta con `useSyncExternalStore`).
- [x] 2.2 RED → GREEN: filas de otro formato, dañadas, con ids que no coinciden o con un `id` que no es UUID v7 se descartan; si IndexedDB falla, se sigue en memoria con su aviso.
  - Si falla la LECTURA, en esa apertura tampoco se escribe: puede haber una venta guardada que no se vio. Cada operación tiene un tope de 3 segundos.
- [x] 2.3 RED → GREEN: carrito de más de 30 minutos (aviso, "Seguir" y "Empezar de nuevo"), con reloj inyectado.
  - Es la pregunta `stale_cart` del reducer: "Seguir" = `dismiss_prompt`, "Empezar de nuevo" = `start_new_sale`.
- [x] 2.4 RED → GREEN: Web Lock por persona y local, "Usar acá" y navegador sin Web Locks. La pestaña que pierde la venta no vuelve a guardar.
  - Además del lock, la fila dice qué pestaña la tiene (`holder`) y se controla dentro de la transacción que escribe: el aviso del lock puede llegar tarde.

## 3. Tanda A — cierre de sesión

- [x] 3.1 Con los tests actuales en verde como aprobación, RED → GREEN: `runLogoutCleanups(reason)` con `logout` y `login-screen`. El catálogo se sigue vaciando en los dos.
  - El catálogo se registra como `() => clearCatalogCache()`: la limpieza recibe el motivo y no puede confundirse con sus opciones.
- [x] 3.2 RED → GREEN: `registerLogoutWarning`, con tope de 1 segundo y avisos que fallan; "Cerrar sesión" pregunta y volver atrás no limpia nada (P2). Revisar el cierre de sesión de `src/app/error.tsx`.
  - `src/app/error.tsx` cerraba la sesión sin limpiar (confiaba en `/login`, que ahora conserva la venta): usa `LogoutForm`, con el mismo aviso y la misma limpieza que el botón.
- [x] 3.3 RED → GREEN: entrada angosta `@/features/pos/logout-cleanup`, su alta en `logout-cleanups.tsx` y en la lista de `eslint.config.mjs`. No arrastra Zod ni la pantalla.
  - El aviso también cuenta una venta que sigue solo en memoria porque no se pudo guardar.
- [x] 3.4 RED → GREEN: cerrar sesión en una pestaña hace que las otras suelten el carrito y no lo reescriban.
  - El aviso va por `BroadcastChannel`; que no se reescriba lo asegura la base (sin fila no se guarda), aunque el aviso no llegue.
- [x] 3.5 Cierre de la tanda: Vitest, lint, typecheck, build y `check:client-bundle` en verde; PR `feat(C-19)` de la tanda A.
  - 2026-12-28: Vitest 260 archivos y 7058 tests en verde (línea de base: 254 y 6905); lint, formato, typecheck y build sin errores; `check:client-bundle` limpio en 46 archivos. Dos pestañas probadas a mano en Chromium. No se corrieron pgTAP ni E2E en local: los corre el CI del PR.

## 4. Tanda B — página, caja y navegación

- [x] 4.1 RED → GREEN: `readOpenCashSession` en `features/cash/server.ts` (la creó C-22; C-19 solo la usa).
- [x] 4.2 RED → GREEN: `vender/page.tsx` con sus tres estados (D1), el panel sin caja con y sin la sección `caja` construida (D2) y la relectura al volver a la pestaña. Sin `loading.tsx`.
- [x] 4.3 RED → GREEN: `vender` construida en `navigation.ts`; `decideHome` de los tres roles.
- [x] 4.4 Ajustar los E2E que esperan `/l/<id>` después de ingresar: buscar todos los `toHaveURL` y `waitForURL`, sin aflojar lo que comprueban.

## 5. Tanda B — la venta en pantalla (Testing Library)

- [x] 5.1 RED → GREEN: `SaleProvider` con el esqueleto mientras lee, lista, total, acciones y avisos, en un solo árbol (D14).
- [x] 5.2 Exportar `useScanResolver` de `@/features/catalog/components`. RED → GREEN: lecturas en paralelo, ninguna perdida, tope de 4 segundos y escáner apagado con algo abierto.
- [x] 5.3 RED → GREEN: `QuickCreateProduct` en modo precio con "Vender como ítem manual", "Vender igual" y `priceResult`. Con origen `catalog` no cambia nada.
- [x] 5.4 RED → GREEN: código desconocido, producto sin precio y producto desactivado, de punta a punta en la pantalla.
- [x] 5.5 RED → GREEN: búsqueda; `Enter` usa el texto del momento, también con una ráfaga del lector.
- [x] 5.6 RED → GREEN: cantidad y peso (gramos, total, confirmación desde 20 kg) e ítem manual; los dos descartan la ráfaga del lector.
- [x] 5.7 RED → GREEN: "Cobrar" con `checkCartForCheckout` y el aviso de que el cobro no está; cancelar con confirmación.
- [x] 5.8 RED → GREEN: conexión, sesión vencida y sin acceso (D13).

## 6. Tanda B — teclado

- [x] 6.1 RED → GREEN: `hotkeyHelp` con las acciones disponibles.
- [x] 6.2 RED → GREEN: `<Hotkeys/>` con la tabla de D10 completa, incluido `Supr` con el campo vacío y con texto, y una tecla que no es atajo.
- [x] 6.3 RED → GREEN: el foco vuelve al campo del código con `pointer: fine` y nunca con puntero táctil.

## 7. Tanda B — E2E y cierre

- [x] 7.1 Playwright en PC, solo teclado: 3 productos, cantidad, quitar, buscar, cancelar y `F9`. Anotar cuánto tarda cargar 3 productos (informativo).
  - 2026-12-29: 3 productos en 394 ms con el lector simulado (informativo; no mide a una persona).
- [x] 7.2 Playwright `mobile` a 360 px: cámara falsa, búsqueda e ítem manual; controles de 44 px, total a la vista, sin desplazamiento horizontal y barra inferior completa para el `owner`.
- [x] 7.3 Playwright: recargar conserva la venta, dos pestañas, otra persona en el mismo navegador, cierre de sesión con aviso, sin conexión, y un local sin caja (Sur).
- [x] 7.4 Vitest, lint, typecheck, build, `check:client-bundle` y E2E en verde; anotar los números. PR de la tanda B.
  - 2026-12-29: Vitest 278 archivos y 7438 tests; pgTAP 3035 (base recién reseteada); Playwright 353 en verde y 28 salteados por diseño de cada proyecto; lint, formato, typecheck, build y `check:client-bundle` limpios.
  - `catalog-tolerant-search.spec.ts` fallaba a veces: contaba las precargas del menú como si fueran la búsqueda. Ahora las ignora; 15 repeticiones seguidas en verde en PC y celular.
- [ ] 7.5 **[CHECKPOINT — CEO]** Prueba con su celular antes de mergear. Necesita una caja abierta en el ambiente de prueba: coordinarlo con el Ing. Kioscos. Qué probar: escanear, escanear dos veces, buscar por nombre, un producto por peso, un ítem manual, recargar la página y cerrar sesión con la venta cargada.
  - Contra la PC hace falta `https`: con `http` por la red, el build de producción no guarda la sesión (cookie `secure`) y el navegador no da la cámara.

## 8. Tanda C — precio $ 0 (ALTO)

- [x] 8.1 **[CHECKPOINT — CEO]** "Dale" explícito al diseño de D9 antes de escribir código.
  - 2026-12-29: el CEO respondió "Dale" a "¿Me das el \"dale\" para programar el arreglo del precio en $ 0?", con D9 explicado. Autoriza a programar, no a mergear.
- [x] 8.2 RED (pgTAP, `041` y `042`): `set_initial_sale_price` con `0` → 850, `0` → `0`, precio mayor a 0 y dos personas a la vez; `UPDATE` directo del `employee` de `0` a 900, de `0` a `NULL` y sobre un precio mayor a 0; otro comercio; historial con `sale_counter`.
  - 2026-12-29: 14 pruebas nuevas en `041` y 15 en `042`, vistas fallar (la guardia rechazaba `0` → 900 y el `CHECK` rechazaba `sale_counter`). Se sumaron 2 de concurrencia real en `tests/db/initial-price-race.db.test.ts`.
- [x] 8.3 GREEN: migración con la función, la guardia y el `CHECK` de `price_changes.source`. Sin tocar migraciones ya aplicadas.
  - `20261229160000_initial_price_from_zero.sql`.
- [x] 8.4 RED → GREEN (Vitest): `sale_counter` se lee "Puesto en la venta" en el historial.
- [ ] 8.5 `db reset` desde cero (avisando), pgTAP completo, tipos sin diferencias, `test:db:race` y `supabase db advisors` sin avisos nuevos. PR propio, con el "dale" del CEO antes de mergear.
  - 2026-12-29: sin tildar. El `db reset` local lo frenó el modo automático, así que la base desde cero la comprueba el job `db` del CI. La migración se aplicó con `supabase migration up`. pgTAP: 3002 corridas, falla solo `090-dev-seed` (prueba 38) por datos que los E2E dejaron en la base local, y corta ese archivo (faltan 62). Tipos sin diferencias; `test:db:race` 17/17; advisors solo sobre ayudas del schema `tests`; Vitest 278 archivos y 7439 tests; lint, formato, typecheck, build y `check:client-bundle` limpios; E2E del $ 0 en PC y celular.

## 9. Cierre del change

- [ ] 9.1 Actualizar `CHANGES.md`: estado de C-19 y las "Entregas a otros changes" en C-20, C-21, C-22, C-25, C-26 y C-34.
- [ ] 9.2 Con las tres tandas mergeadas, `/opsx:archive pos-sale-screen`. Si C-22 o C-35 cambiaron antes el mismo requisito de `app-shell`, rehacer ese delta sobre la spec actual.
- [ ] 9.3 Avisar al Ing. Kioscos para la ficha de `cepa-hq`.
