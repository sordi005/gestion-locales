> Governance **ALTO** (plata): no se escribe código sin la aprobación del diseño (0.1), y el merge del código necesita otro "dale" del fundador, después de probarlo en su celular. Strict TDD: cada "RED" escribe primero el test y lo ve fallar **por la razón correcta**; "GREEN" escribe lo mínimo; después se triangulan los escenarios del spec que falten.
>
> Reglas: centavos enteros en TS y `numeric(14,2)` en la base; Zod antes de la base; guarda del local en cada página y acción; nada del efectivo hacia un `employee`; logs sin montos, descripciones ni nombres. Base local compartida: avisar antes de `supabase db reset`, pgTAP o Playwright, y arrancar Supabase solo desde la carpeta principal. `pnpm` no arranca en las worktrees: usar `node_modules/.bin/`. Commit `wip(C-22): …` al terminar cada sección. Skills: `shadcn`, `supabase`, `supabase-postgres-best-practices`, `vitest`, `playwright-best-practices`.

## 0. Aprobación y punto de partida

- [x] 0.1 **[CHECKPOINT — fundador]** Aprobación del "Resumen para el fundador" de `design.md`, respuestas a P1, P2 y P3 y migración de D2.
  - 2026-12-19, textual, en el chat de la sesión de la propuesta: "dale, sí a las tres y a la migración".
  - P1 = A: el empleado no anula; lo hace el dueño o el encargado. Confirmado aparte el mismo día, textual: "Confirmo, no puede". P2 = A: con la caja olvidada se sigue vendiendo, con aviso. P3 = A: el empleado agrega el proveedor escribiendo el nombre. D2: va la migración.
- [x] 0.2 Mirar qué está en marcha (`git worktree list`, `git branch -a`, `gh pr list --state all`, `openspec list`). Si C-19 ya está en `main`, rehacer los deltas `app-shell` y `tenant-context` sobre su texto.
- [x] 0.3 Aplicar las "Correcciones propuestas a la KB" y registrar las respuestas como decisión nueva. Si P1, P2 o P3 no salieron con la opción A, ajustar spec y design antes de escribir código.
- [x] 0.4 Medir la red de seguridad (Vitest, pgTAP, lint, typecheck) y anotar los números. Si algo falla, PARAR y reportarlo como falla previa.
  - 2026-12-28: Vitest 6905 en 254 archivos, pgTAP 2991 en 28, lint y typecheck limpios. Sin fallas previas.

## 1. Base: una migración que solo agrega

- [x] 1.1 RED (`082-cash-screen-support.test.sql`): `cash_session_live_method_totals` por rol (`owner`, `manager` del local y de otro, `employee` sin la fila de efectivo, super-admin, `owner` de B, `anon`), pagos anulados, caja cerrada ausente, igualdad con `cash_sales` de `cash_session_balances`, 1.001 pagos.
- [x] 1.2 GREEN: `supabase migration new cash_screen_support`; la vista `security_invoker` con su `revoke`/`grant` (D2).
- [x] 1.3 RED → GREEN: `public.cash_session_is_forgotten` a los dos lados de las 16 horas, cerrada, ajena y sin `EXECUTE` para `anon`. El test compara su respuesta con CJ-E01 y CJ-E02 de `open_cash_session`.
- [x] 1.4 RED → GREEN (`061-cash-movements.test.sql`): `INSERT` con `id` para `authenticated`; id repetido propio y de otro comercio (`23505`, sin cambios); la lista exacta de columnas insertables suma solo `id`.
- [x] 1.5 `db reset`, pgTAP completo con las guardias, `test:db:race`, tipos regenerados y `supabase db advisors`: explicar en el PR cada aviso nuevo.

## 2. Reglas puras

- [x] 2.1 RED → GREEN (`shared/lib`): `CJ-E10` en el catálogo con su mensaje, y `newCashMovementId` en `ids.ts`.
- [x] 2.2 RED → GREEN (`features/cash/domain`): esquemas Zod de apertura, movimiento, anulación y proveedor, con cada borde del spec; `refund` rechazado.
- [x] 2.3 RED → GREEN: traducción de errores de la base a `CJ-E*`, con errores copiados de la base real (`hint`, `42501`, `23505`, cada CHECK con nombre, `P0002`, desconocido → `CJ-E10`). No lanza con ninguna entrada.
- [x] 2.4 RED → GREEN: armado del DTO de caja en vivo por rol, con un test de tipos que impida leer el esperado en la variante del `employee`; y `volver` (`vender` o nada) con `cashOpenHref`.

## 3. Lecturas del servidor

- [x] 3.1 RED → GREEN (`features/cash/queries.ts`): `getCashScreen` en sus tres estados; último cierre con el mismo orden que el trigger y cierre forzado; nombres no visibles; zona horaria del local; un error de lectura lanza.
- [x] 3.2 RED → GREEN: para el `employee` no se consulta `cash_session_balances`, y el DTO serializado no contiene montos de efectivo, total vendido ni cantidad de ventas.
- [x] 3.3 `readOpenCashSession` en `features/cash/server.ts`: si C-19 ya la creó, usarla; si no, RED → GREEN con el contrato de su delta de `cash-sessions`.

## 4. Server Actions

- [x] 4.1 RED → GREEN: `openCashSession`, con cada fila de la tabla de D4, incluido el reintento de la misma persona.
- [x] 4.2 RED → GREEN: `registerCashMovement`, con la búsqueda del `id` antes y después de un rechazo (D7): reintento, reintento con la caja ya cerrada, mismo id con otros datos, sesión de otro local.
- [x] 4.3 RED → GREEN: `voidCashMovement`, con 0 filas actualizadas en sus tres causas (D8).
- [x] 4.4 RED → GREEN: `createCashSupplier`, con nombre existente y organización del contexto (según P3).
- [x] 4.5 RED → GREEN: suspendida y sin permiso responden `CJ-E07` sin tocar la base; el log no lleva datos. `tests/tooling/route-guards.test.ts` en verde, sin excepciones nuevas.

## 5. Pantalla

- [x] 5.1 Confirmar con `shadcn add --dry-run` qué archivos toca `field`. No usar `--overwrite`.
- [x] 5.2 RED → GREEN (Testing Library): formulario de apertura, con monto propuesto, diferencia entre turnos, vacío y errores.
- [x] 5.3 RED → GREEN: caja en vivo por rol, caja olvidada, sin ventas, solo lectura, anulados tachados.
- [x] 5.4 RED → GREEN: hoja de movimiento por tipo, envío único, bloqueo con `CJ-E10` y reintento con el mismo `id`.
- [x] 5.5 RED → GREEN: buscador y alta de proveedor (según P3); diálogo de anulación.
- [x] 5.6 RED → GREEN: refresco al volver a primer plano sin perder lo escrito, y hora de actualización.
- [x] 5.7 Página `/l/[locationId]/caja` con su guarda y `volver`, y `caja` en `built: true` en el mismo commit. Ajustar los tests que esperan el inicio del local (`home-route`, `navigation`, `shell-model`, `tenant-home.spec.ts` y los de ingreso).

- [x] 5.8 RED → GREEN: "Más" en la barra inferior (D13): función pura que reparte las secciones, panel y sección actual. Probar a 360 px con cinco secciones.
- [x] 5.9 Si C-19 ya está en `main`: su botón "Abrir la caja" usa `cashOpenHref` con `returnTo: "vender"`, con un test de ida y vuelta que conserve el carrito. Si no, dejarlo anotado en C-19 en `CHANGES.md`.

## 6. De punta a punta (Playwright, con tenants descartables)

- [x] 6.1 PC solo teclado: abrir con otro monto, gasto, aporte, pago a un proveedor nuevo, anular como `owner`.
- [x] 6.2 Dos navegadores abren a la vez: una sola sesión, y el segundo ve el aviso.
- [x] 6.3 Conteo a ciegas: con montos únicos e inconfundibles, el `employee` no los recibe ni en el HTML, ni en los datos de React, ni en la respuesta de una acción; el `owner` sí los ve (prueba de que el test mira el lugar correcto).
- [x] 6.4 Caja olvidada: sesión con `opened_at` viejo creada por el cliente admin del test; aviso visible y movimientos disponibles.
- [x] 6.5 Corte de red después de guardar un gasto: `CJ-E10`, reintento y un solo gasto.
- [x] 6.6 Celular a 375 × 812 px (fijar el tamaño en el spec: el proyecto `mobile` usa 412 px): flujo completo sin desplazamiento horizontal y con botones de 44 px.

## 7. Cierre del change

- [x] 7.1 `openspec validate cash-open-movements-ui --strict`, Vitest, pgTAP, `test:db:race`, Playwright, lint, typecheck, build y `check:client-bundle`.
- [x] 7.2 Revisión con dos jueces (`judgment-day`), con foco en lo que llega al navegador del `employee` y en los reintentos.
- [x] 7.3 PR con la explicación en simple. **[CHECKPOINT — fundador]** Prueba en su celular, como empleado y como dueño: abrir, cargar un gasto y un pago a un proveedor nuevo, anular, y comprobar que el empleado no ve el efectivo. Esperar su "dale". Hecho 2026-12-29: el fundador la probó en su celular como empleado y como dueño de Almacén Demo Sur (7 movimientos y una anulación, comparados contra la base sin diferencias, según el reporte del Ing. Kioscos) y dio su "sí" al merge. PR #79 mergeado con adab930.
- [x] 7.4 Después del merge: comprobar la migración en staging, actualizar `CHANGES.md` (estado y notas para C-19, C-20, C-23, C-25 y C-33), archivar el change y actualizar la ficha en `cepa-hq`. Hecho 2026-12-29: staging estaba pausado; el fundador lo reactivó, se volvió a correr "Deploy staging" (en verde) y una consulta de solo lectura confirmó la migración `20261228174807`, la vista (`security_invoker`), la función (`security invoker`) y el permiso de insertar el `id`, los tres para `authenticated` y ninguno para `anon`.
