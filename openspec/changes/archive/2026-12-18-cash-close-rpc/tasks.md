> Governance **ALTO** (plata): diseño aprobado por delegación del fundador (0.1). El merge del código necesita otro "dale" suyo. Strict TDD: cada "RED" escribe primero el test y lo ve fallar **por la razón correcta**; "GREEN" escribe lo mínimo; después se triangulan los escenarios del spec que falten y se ordena con los tests en verde.
>
> Reglas: plata en `numeric(14,2)` y centavos enteros en TS; `organization_id` + RLS + test A↔B; `revoke`/`grant` explícitos en tabla, vista y funciones; políticas `<tabla>_<comando>`; FKs compuestas e indexadas; códigos de dominio en el `hint`. Base local compartida: avisar al fundador antes de `supabase db reset`, pgTAP o `test:db:race`, y arrancar Supabase solo desde la carpeta principal. `pnpm` no arranca en las worktrees: usar `node_modules/.bin/`. Commit `wip(C-17): …` al terminar cada sección. Skills: `supabase`, `supabase-postgres-best-practices`, `vitest`.

## 0. Aprobación y punto de partida

- [x] 0.1 **[CHECKPOINT — fundador]** Mostrarle el "Resumen para el fundador" de `design.md` y esperar su OK y sus respuestas a P1 y P2.
  - 2026-12-16: el fundador delegó la aprobación en el Ing. Kioscos. Textual: "si el ingeniero lo aprueba vamso con eso, yo n osoy el ing". El Ing. Kioscos revisó el commit `179d5bd` y lo aprobó sin cambios de diseño.
  - P1 = A, por delegación: la nota se escribe antes de ver la diferencia.
  - P2 = A, por delegación: el empleado no ve lo vendido en efectivo hasta cerrar. Se construye en C-22.
- [x] 0.2 Mirar qué está en marcha (`git worktree list`, `git branch -a`, `gh pr list --state all`, `openspec list`). Confirmar que están mergeados el PR de esta propuesta y el archivo de C-15, y que C-16 todavía no se esté aplicando: C-17 va primero, porque comparten el Supabase local.
- [x] 0.3 Aplicar las "Correcciones propuestas a la KB" de `design.md` y registrar P1 y P2 como **DD-40** (DD-41 es de C-16).
- [x] 0.4 Medir la red de seguridad (Vitest, pgTAP, lint, typecheck) y anotar los números. Si algo falla, PARAR y reportarlo como falla previa.
  - 2026-12-17, antes de tocar código: pgTAP 2673/2673 (25 archivos), Vitest 245 archivos en verde, lint y typecheck en verde.

## 1. Reglas puras en TypeScript

- [x] 1.1 RED (`src/features/cash/domain/__tests__/cash.test.ts`): tabla con el turno de 13 §6.2 (esperado 13.000, contado 12.700, diferencia −300), pagos anulados y no efectivo, un movimiento de cada tipo, movimientos anulados, esperado negativo; tolerancia 0 y 500 en el borde; diferencia entre turnos con y sin cierre anterior; total de un detalle de billetes.
- [x] 1.2 GREEN: `features/cash/domain/cash.ts` e `index.ts`, con `sumCents` y `Result` de `shared/lib` (D11).
- [x] 1.3 RED → GREEN (`shared/lib/__tests__/result.test.ts`): `CJ-E09` en `DOMAIN_ERROR_CODES` con su mensaje, y el mensaje de `CJ-E05` sin montos ni signo (delta `domain-result`). Agregada en el apply: el change sumaba `CJ-E09` a la KB pero no a la lista de la app, y la spec exige que sean iguales.

## 2. Efectivo esperado

- [x] 2.1 RED (`080-cash-balances.test.sql`): `cash_session_breakdown` con el turno de 13 §6.2, movimiento anulado, devolución, sesión sin actividad; varios pagos **y** varios movimientos a la vez (detecta filas multiplicadas).
- [x] 2.2 GREEN: `supabase migration new cash_close_rpc`; `private.cash_session_breakdown` con su `revoke`/`grant` (D1).
- [x] 2.3 RED: `cash_session_balances` por rol (`owner`, `manager` de otro local, `employee` con 0 filas, super-admin, `owner` de B), caja cerrada ausente, `anon` sin privilegio, sin escritura.
- [x] 2.4 GREEN: vista `security_invoker` con el filtro por rol, y privilegios (D2).

## 3. Totales por medio

- [x] 3.1 RED (`081-cash-close.test.sql`): columnas y tipos (`col_type_is`), `difference` generada, declarado en efectivo rechazado, FKs compuestas; acceso por rol; `UPDATE` de otras columnas (también `postgres`); sin `INSERT` ni `DELETE`; `declared_at` y `declared_by` completados; organización suspendida; `tests.assert_cross_tenant_denied('public.cash_session_method_totals', …)`.
- [x] 3.2 GREEN: tabla, CHECKs con nombre, índices, trigger, privilegios y políticas (D7).

## 4. Cierre con arqueo

- [x] 4.1 RED (`081-cash-close.test.sql`): CHECKs nuevos de `cash_sessions` (diferencia inventada, contado negativo, nota en blanco o larga, esperado negativo permitido). GREEN: CHECKs (D9).
- [x] 4.2 RED: cierre con faltante y nota, sin diferencia, caja olvidada; cada dato congelado; totales por medio (activos en $0, inactivo con pagos, nombre congelado); `closing_snapshot`; evento de auditoría sin la nota.
- [x] 4.3 GREEN: `private.freeze_counted_close` y `public.close_cash_session` con `FOR UPDATE` y el cálculo en otra sentencia (D3, D4).
- [x] 4.4 RED → GREEN: matriz de acceso (`employee`, `manager`, `owner`, otro local, otro comercio, suspendida, super-admin, `anon`, `service_role` sin `EXECUTE`) y `authenticated` todavía sin `UPDATE` sobre `cash_sessions`.
- [x] 4.5 RED → GREEN: validaciones `CJ-E09` (contado, detalle de billetes, declarado, nota) y `CJ-E04` al cerrar dos veces, sin cambios en lo guardado.
- [x] 4.6 RED → GREEN: nota obligatoria `CJ-E05` con tolerancia 0 y 500, faltante y sobrante; el mensaje y el `detail` sin montos ni signo (capturar el error completo, no solo el código); recontar y cerrar; nada guardado tras el rechazo (D5).
- [x] 4.7 Después del cierre: venta nueva (`VT-E06`) y movimiento nuevo (`CJ-E04`) rechazados; anular como `postgres` una venta de la sesión cerrada no cambia nada de lo congelado.

## 5. Carreras con dos conexiones

- [x] 5.1 Agregar `pg` y `@types/pg` (versión exacta, dependencias de desarrollo), `vitest.db.config.ts`, el script `test:db:race` y el arnés de `tests/db/` (conexiones, identidad del usuario, `waitUntilBlockedBy`, limpieza). RED → GREEN de la guardia de host local, que corre en el proyecto `unit`. El lockfile se genera con el pnpm que fija `packageManager`, nunca a mano; si no arranca, resolver eso primero, sin cambiar la versión. C-16 reutiliza este arnés.
- [x] 5.2 Venta contra cierre, en los dos órdenes, y dos cierres a la vez. Ver el RED cambiando `FOR UPDATE` por una lectura sin bloqueo en la base local, y restaurarlo.
- [x] 5.3 RED: movimiento contra cierre y anulación contra cierre, en los dos órdenes, **con los triggers de C-14**. Tienen que fallar el movimiento que llega con el cierre en curso (hoy entra en la caja cerrada) y las dos anulaciones. El cierre que llega con un movimiento en curso ya espera hoy, por la FK: ese caso nace en verde y queda como protección.
- [x] 5.4 GREEN: `private.lock_open_session` y reemplazo de `guard_cash_movement_insert` y `guard_cash_movement_update` (D6). `061-cash-movements.test.sql` sigue en verde, con su test A↔B.
- [x] 5.5 RED → GREEN (`tests/tooling/ci-workflow.test.ts`): paso `test:db:race` en el job `db`, después de pgTAP y sin `continue-on-error`.
- [x] 5.6 Correr `test:db:race` y pgTAP dos veces seguidas sin `db reset`: todo en verde y sin datos sueltos.

## 6. Seed

- [x] 6.1 RED (`090-dev-seed.test.sql`): tres cajas cerradas en Sur (0, sobrante y −300), con sus totales por medio y coherentes con `cash_session_breakdown`; la próxima apertura propone $12.700; Norte sin cambios. Ajustar las aserciones que hoy esperan Sur sin sesiones ni ventas y las que cuentan los movimientos de toda la base.
- [x] 6.2 GREEN: cajas cerradas demo en `supabase/seed.sql` con `private.freeze_counted_close` (D12).

## 7. Cierre del change

- [x] 7.1 `db reset` desde cero, pgTAP completo con las guardias de RLS, de `anon` y de FKs sin índice, y `test:db:race`. Regenerar los tipos. `supabase db advisors`: explicar en el PR cada aviso nuevo. Hecho 2026-12-17: pgTAP 2809/2809 (27 archivos), `test:db:race` 7/7, tipos sin diff, advisors solo en el esquema `tests` (ver design, "Ajustes técnicos").
- [x] 7.2 Confirmar con una consulta de solo lectura que staging no tiene sesiones que incumplan los CHECKs nuevos. Hecho 2026-12-17: staging tiene 0 sesiones de caja.
- [x] 7.3 Vitest, lint, typecheck y build en verde; anotar los números. Hecho 2026-12-17: Vitest 248 archivos y 6785 tests; lint, typecheck y Prettier sin errores; build OK (con las variables públicas de prueba, como en el CI).
- [x] 7.4 Actualizar `CHANGES.md` (estado de C-17 y las "Entregas a otros changes" en C-18, C-22, C-23 y C-54) y la tabla de controles de `AGENTS.md`.
- [x] 7.5 Commits `feat(C-17): …`, PR con el CI en verde y el "dale" del fundador antes de mergear (ALTO). Hecho 2026-12-18: PR #70 mergeado con 0bdf9e9, los cinco checks en verde y el "dale" del fundador, dado en la sesión del Ing. Kioscos.
