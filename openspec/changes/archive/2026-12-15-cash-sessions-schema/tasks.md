> Rama: `feat/C-14-cash-sessions-schema`. Governance **ALTO** (caja y plata): el diseño se le muestra al fundador (0.1) y no se escribe código hasta su OK. Strict TDD: cada "RED" escribe primero el test pgTAP y lo ve fallar **por la razón correcta**; "GREEN" escribe lo mínimo; "TRIANGULATE" suma casos hasta cubrir todos los escenarios del spec; "REFACTOR" ordena con los tests en verde.
>
> Reglas: dinero en `numeric(14,2)`; `organization_id` + `location_id` + RLS + test A↔B en cada tabla; `revoke`/`grant` explícitos en cada tabla y en cada función nueva (también las de `private`); políticas `<tabla>_<comando>` con `(select private.fn(...))` y `org_is_active` en las de escritura; FKs compuestas e indexadas; sin `DELETE`; nada de stock. Base local compartida: avisar al fundador antes de `supabase db reset` o de correr pgTAP; Supabase se arranca solo desde la carpeta principal. Commit local `wip(C-14): …` al terminar cada sección. Skills a cargar: `supabase`, `supabase-postgres-best-practices`. Push, PR y merge solo con el OK de Santiago.

## 0. Aprobación y punto de partida

- [x] 0.1 **[CHECKPOINT — fundador]** El "Resumen para el fundador" de `design.md` se le muestra a Santiago en la sesión de propuesta, que espera su OK antes de abrir el PR. Anotar acá su respuesta y, si cambia algo, actualizar specs, design y estas tareas antes de la 0.2.
  - Respuestas previas del fundador (2026-12-11): sesión olvidada = abierta hace más de 16 horas; el retiro lo registra cualquier rol.
  - Respuesta del fundador (2026-12-11): diseño aprobado sin cambios ("Aprobado, subila").
- [x] 0.2 Mirar qué ya está en marcha (`git worktree list`, `git branch -a`, `gh pr list --state all`, `openspec list`) y confirmar que el PR de esta propuesta está mergeado en `main`. Medir la red de seguridad (Vitest, pgTAP avisando antes, lint, typecheck, build) y anotar los números; si algo falla, PARAR y reportarlo como falla previa.
- [x] 0.3 Leer las migraciones de C-04 y C-08 para copiar sus convenciones (normalización de textos, auditoría, nombres de constraints, `revoke`/`grant`) y la estructura de `022-tenancy-rls.test.sql` y `041-catalog-rls.test.sql` para los tests A↔B.

## 1. Fixtures de caja (harness)

- [x] 1.1 RED: en `010-tests-helpers.test.sql`, casos de `tests.cash_register_of`, `tests.open_cash_session` (con hora vieja) y `tests.close_cash_session_for_tests`, más el `has_function` de `000-setup-tests-hooks.sql`. Fallan porque no existen.
- [x] 1.2 GREEN: los helpers quedan en `000-setup-tests-hooks.sql` (dependen de la migración de la sección 2; si hace falta, escribir 1 y 2 juntas y ver el RED de ambas).

## 2. Cajas (`cash_registers`)

- [x] 2.1 RED (`060-cash-sessions.test.sql`): "Caja 1" al crear un local con `create_location` como super-admin y con `INSERT` directo; backfill de los locales existentes; segunda caja con nombre repetido → `23505`; políticas (empleado de otro local, empleado que renombra, owner que renombra); sin `DELETE`; `tests.assert_cross_tenant_denied('public.cash_registers', …)`.
- [x] 2.2 GREEN: `supabase migration new cash_sessions_schema`; tabla, constraints, índices, normalización del nombre, privilegios, políticas, `private.create_default_cash_register()` (`security definer`, `search_path = ''`, sin `EXECUTE` para la API), trigger `AFTER INSERT` sobre `locations` y backfill.

## 3. Sesiones (`cash_sessions`)

- [x] 3.1 RED: una abierta por caja (`23505`); FK compuesta con la caja de otro local; CHECKs de coherencia del estado; `DEFAULT` de apertura y privilegios por columna (el cliente no fija `opened_by`, `opened_at` ni `opening_expected`); diferencia entre turnos (con valor, cero, NULL sin cierre anterior y NULL tras un cierre `forced`); inmutabilidad (sesión cerrada, columnas de apertura, `closed → open`); sin `UPDATE` ni `DELETE` para `authenticated`; políticas (empleado de su local, de otro local, organización suspendida, caja inactiva); `private.session_is_open`; A↔B de `public.cash_sessions`.
- [x] 3.2 GREEN: tabla, constraints, índices (D7), privilegios, políticas, `private.session_is_open`, trigger `BEFORE INSERT` de apertura (`security definer`) y trigger `BEFORE UPDATE` de inmutabilidad.

## 4. RPC `open_cash_session`

- [x] 4.1 RED: apertura feliz (employee); CJ-E01 con una sesión de 6 h y de 15 h 59 min (`detail` con el id); CJ-E02 con una de 16 h 1 min (mensaje con fecha y quién); CJ-E03 con NULL, `-1` y `100.005`; caja inactiva (`55000`); caja de otro comercio (`P0002`); organización suspendida (`42501`); `anon` sin `EXECUTE`; `private.cash_session_forgotten_after()` devuelve `16 hours`.
- [x] 4.2 GREEN: `private.cash_session_forgotten_after()` y `public.open_cash_session` (`security invoker`, `search_path = ''`), con la traducción del choque con el índice único a CJ-E01.

## 5. Movimientos (`cash_movements`)

- [x] 5.1 RED (`061-cash-movements.test.sql`): cada tipo con sus datos obligatorios y prohibidos; monto ≤ 0; proveedor de otro comercio; movimiento en sesión cerrada (por RLS y como `postgres` con `hint = 'CJ-E04'`); retiro por un `employee`; empleado de otro local; anulación por `manager` y `owner` con motivo (`voided_at`, `voided_by`); anulación rechazada al `employee`, sin motivo, dos veces y con la sesión cerrada; `UPDATE` de `amount`/`type` rechazado; sin `DELETE`; A↔B de `public.cash_movements`.
- [x] 5.2 GREEN: tabla, CHECKs con nombre, normalización de textos, índices, privilegios por columna, políticas, trigger de inserción (sesión abierta) y trigger de anulación.

## 6. Seed y cierre de la sección de base

- [x] 6.1 RED: en `090-dev-seed.test.sql`, los escenarios de "Caja demo para desarrollo local".
- [x] 6.2 GREEN: datos de caja en `supabase/seed.sql` (prefijo `e300`).
- [x] 6.3 Correr la suite pgTAP completa (avisando antes), el test de tooling "toda tabla nueva trae su test A↔B", la guardia de FKs sin índice y la de `anon` sin privilegios. Regenerar los tipos de Supabase si el proyecto los versiona. `supabase db advisors` (o `get_advisors` local) sin avisos nuevos fuera del esquema `tests`.

## 7. Cierre

- [x] 7.1 Definition of Done: pgTAP, Vitest, lint, typecheck y build en verde; anotar los números acá.
  - Línea de base (2026-12-14, antes de tocar nada): pgTAP 19 archivos / 2157 tests; Vitest 245 archivos / 6735 tests; lint y typecheck en verde.
  - Después: pgTAP 21 archivos / 2357 tests (060: 114, 061: 67; +8 en 010, +8 en 090, +3 `has_function` en 000); Vitest 245 / 6735; lint y typecheck en verde; tipos de Supabase regenerados. El build de producción lo corre el job `e2e` del CI.
- [x] 7.2 Actualizar `CHANGES.md` (estado de C-14 y notas para C-15, C-17, C-22 y C-54: códigos en el `hint`, `has_late_sales` pendiente, fixtures de caja disponibles, cierre forzado aún inexistente).
- [x] 7.3 Commits convencionales `feat(C-14): …` y proponer push + PR al fundador.
