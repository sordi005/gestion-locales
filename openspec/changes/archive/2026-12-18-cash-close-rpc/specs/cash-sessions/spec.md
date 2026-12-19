## MODIFIED Requirements

### Requirement: Sesión cerrada inmutable
Un trigger `BEFORE UPDATE` sobre `cash_sessions` SHALL rechazar con `55000` y un mensaje en español: cualquier cambio sobre una sesión `closed`, cualquier cambio de las columnas de apertura (`organization_id`, `location_id`, `register_id`, `opened_at`, `opened_by`, `opening_float`, `previous_session_id`, `opening_expected`, `opening_difference`) y el paso de `closed` a `open`. Solo MUST dejar pasar `open → closed` con los datos de cierre completos (RN-CJ-11). `authenticated` MUST NOT tener `UPDATE` ni `DELETE` sobre `cash_sessions`: el cierre con arqueo se hace solo con `close_cash_session`, y el forzado lo habilita C-54 con su RPC.

#### Scenario: Reabrir una sesión cerrada
- **WHEN** como `postgres` se intenta pasar una sesión `closed` a `open` o cambiar su `counted_cash`
- **THEN** el trigger lo rechaza con `55000`

#### Scenario: Cambiar el monto inicial de una sesión abierta
- **WHEN** como `postgres` se intenta cambiar `opening_float` de una sesión `open`
- **THEN** el trigger lo rechaza con `55000`

#### Scenario: Usuario intenta modificar o borrar
- **WHEN** el `owner` de A hace `UPDATE` o `DELETE` sobre una sesión de A, abierta o cerrada
- **THEN** ambas fallan por falta de privilegio

## ADDED Requirements

### Requirement: Números del cierre coherentes
CHECKs con nombre sobre `cash_sessions` SHALL exigir, para cualquier camino de escritura, que `counted_cash` sea mayor o igual que 0, que `cash_difference` sea exactamente `counted_cash − expected_cash` en un cierre `counted`, y que `difference_note`, si tiene valor, esté normalizada, no esté vacía y tenga hasta 200 caracteres. `expected_cash` MAY ser negativo.

#### Scenario: Diferencia inventada
- **WHEN** como `postgres` se cierra una sesión con esperado 13.000, contado 12.700 y diferencia 0
- **THEN** la operación falla por un CHECK

#### Scenario: Esperado negativo
- **WHEN** una sesión abrió con $1.000, tuvo un retiro de $1.500 y se cierra contando $0 con una nota
- **THEN** se cierra con `expected_cash = -500` y `cash_difference = 500`
