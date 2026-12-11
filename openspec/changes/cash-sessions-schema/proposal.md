## Why

Para vender hace falta una caja abierta (RN-VT-06): sin sesión de caja no hay dónde colgar las ventas de C-15 ni cómo saber cuánta plata tiene que haber en el cajón. C-14 es el primer paso del tramo de venta y caja del camino crítico al Día 1, y la segunda ronda de visitas (DD-36) necesita mostrar la venta y la caja andando. El relevamiento cerró PQ-05: hay de 2 a 3 turnos y unos kioscos cuentan la plata en cada cambio de turno y otros una sola vez por día (SU-04). Por eso la caja se abre y se cierra cuando el kiosco quiere y nunca obliga a cerrar por turno.

## What Changes

- **Cajas (`cash_registers`)**: una "Caja 1" por local, creada sola al dar de alta un local (trigger `AFTER INSERT` sobre `locations`, función `security definer` en `private`, nota D11 de C-04) y completada para los locales que ya existen (backfill). El modelo admite varias cajas por local aunque la Etapa 0 use una (DD-16, SU-03).
- **Sesiones de caja (`cash_sessions`)**: una sola sesión abierta por caja (índice único parcial). La sesión guarda quién y cuándo la abrió, el monto inicial y, de forma automática, lo contado en el cierre anterior (`opening_expected`) y la diferencia entre turnos (`opening_difference`, RN-CJ-03). Ya trae las columnas del cierre (`close_kind`, `expected_cash`, `counted_cash`, `cash_difference`, `difference_note`, `count_detail`, `closing_snapshot`), vacías: las llenan C-17 (cierre con arqueo) y C-54 (cierre forzado). Una sesión cerrada no cambia nunca más (RN-CJ-11).
- **Apertura libre, sin turnos obligatorios (SU-04)**: no hay concepto de "turno" en la base. Si la caja ya está abierta, el que llega sigue vendiendo en la misma sesión; cada venta guardará quién la hizo (C-15). Una sesión abierta hace **más de 16 horas** cuenta como **olvidada** (decisión del fundador del 2026-12-11, el mismo límite que el aviso de RN-CJ-14).
- **RPC `open_cash_session(p_register_id, p_opening_float)`** (`security invoker`): valida el monto (CJ-E03), rechaza si ya hay una sesión abierta (CJ-E01, "seguí vendiendo en esa") o si la abierta está olvidada (CJ-E02, "contala y cerrala primero") y devuelve la sesión nueva con la diferencia entre turnos ya calculada. Los códigos viajan en el `hint` del error para que C-22 los traduzca.
- **Movimientos de caja (`cash_movements`)**: gasto (con descripción), pago a proveedor (con proveedor), retiro, aporte y devolución (con la venta), solo de efectivo y siempre en una sesión **abierta** (RN-CJ-04, RN-CJ-05). Cualquier rol del local los registra, también el retiro (decisión del fundador del 2026-12-11). Nunca se editan ni se borran: solo se anulan, por `owner`/`manager`, con motivo y con la sesión abierta (RN-CJ-13, DD-25).
- **Seguridad**: las tres tablas con `organization_id`, `location_id`, RLS, FKs compuestas que impiden cruzar comercios o locales, privilegios por columna y test A↔B. Dinero en `numeric(14,2)`. Nada de stock.
- **Helpers de test y seed**: fixtures de caja en una línea para los tests de C-15, C-17 y siguientes; el seed deja una caja abierta en Kiosco Demo Norte con un movimiento de cada tipo de efectivo, y Almacén Demo Sur sin caja abierta (para ver el "abrir caja").
- **Fuera de alcance (non-goals)**: cierre con arqueo, efectivo esperado (`cash_session_balances`) y totales por medio (`cash_session_method_totals`): C-17. Pantallas de apertura, movimientos y caja en vivo: C-22. Pantalla de cierre con arqueo ciego: C-23. Cierre forzado de una sesión olvidada: C-54. Ventas, pagos y la FK de `cash_movements.sale_id`: C-15. FK de `purchase_id`: C-31. Varias cajas por local en la UI y la tolerancia de arqueo (PQ-15): changes posteriores.

## Capabilities

### New Capabilities
- `cash-sessions`: las cajas de cada local (alta automática de "Caja 1"), las sesiones de caja (una abierta por caja, apertura libre, sesión olvidada, diferencia entre turnos, inmutabilidad al cerrar), la RPC `open_cash_session` con sus errores y las políticas de acceso.
- `cash-movements`: los movimientos de efectivo de una sesión abierta (tipos, datos obligatorios por tipo, quién los registra), su anulación por `owner`/`manager` y la prohibición de editarlos o borrarlos.

### Modified Capabilities
- `db-test-harness`: suma fixtures de caja en una línea (`tests.cash_register_of`, `tests.open_cash_session`, `tests.close_cash_session_for_tests`).
- `dev-seed`: suma la caja demo (sesión abierta con movimientos en Norte, sin sesión abierta en Sur).

## Impact

- **Base**: una migración nueva (`supabase migration new cash_sessions_schema`) con 3 tablas, sus índices, triggers, políticas y privilegios por columna, `private.session_is_open`, `private.cash_session_forgotten_after` y la RPC `public.open_cash_session`. Tests pgTAP nuevos (`060-cash-sessions.test.sql`, `061-cash-movements.test.sql`) y ajustes en `000-setup-tests-hooks.sql`, `010-tests-helpers.test.sql` y `090-dev-seed.test.sql`.
- **Código de la app**: ninguno. No hay pantallas ni Server Actions (son de C-22 y C-23); los tipos generados de Supabase se regeneran si el proyecto los versiona.
- **Staging**: la migración llega con el merge a `main` (workflow `deploy-staging`); el backfill crea la "Caja 1" del local de "Kiosco Demo".
- **Dependencias del roadmap**: depende de C-04 y C-08 (archivados). Desbloquea C-15 (ventas y pagos) y, por detrás, C-16, C-17, C-19, C-22 y C-23.
- **Governance**: **ALTO** (caja y plata). El diseño se le muestra al fundador y se espera su aprobación antes de escribir código (tarea 0.1).
