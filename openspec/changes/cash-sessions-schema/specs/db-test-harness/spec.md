## ADDED Requirements

### Requirement: Fixtures de caja en una línea
El esquema `tests` SHALL exponer helpers para armar caja de prueba, llamados como `postgres` y con `INSERT`/`UPDATE` comunes (corren los triggers reales de apertura, inmutabilidad y movimientos):

- `tests.cash_register_of(location uuid) returns uuid`: la "Caja 1" del local; si el local no tiene caja, lanza un error que nombra el local.
- `tests.open_cash_session(location uuid, opening numeric default 0, opened_by uuid default null, opened_at timestamptz default now()) returns uuid`: abre una sesión en la "Caja 1" del local, con `opened_by` del usuario indicado (o el primer `owner` activo de la organización si es NULL) y la hora indicada, para probar sesiones viejas.
- `tests.close_cash_session_for_tests(session uuid, counted numeric) returns void`: cierra la sesión como `counted` con `expected_cash = counted`, `cash_difference = 0`, `closed_at = now()` y `closed_by = opened_by`, para probar la apertura siguiente antes de que exista el cierre real de C-17.

`000-setup-tests-hooks.sql` MUST verificar con `has_function` que existen (y documentarlos en su encabezado) y `010-tests-helpers.test.sql` MUST probar su comportamiento.

#### Scenario: Sesión vieja en una línea
- **WHEN** un test llama `tests.open_cash_session(L1, 1000, E, now() - interval '17 hours')`
- **THEN** existe una sesión `open` en la "Caja 1" de L1, abierta por `E` hace 17 horas

#### Scenario: Cierre para encadenar aperturas
- **WHEN** un test abre una sesión, la cierra con `tests.close_cash_session_for_tests(S, 18000)` y abre otra con $20.000
- **THEN** la sesión nueva tiene `opening_expected = 18000` y `opening_difference = 2000`

#### Scenario: Local sin caja
- **WHEN** un test llama `tests.cash_register_of(<uuid que no es un local>)`
- **THEN** la llamada lanza un error que nombra el local
