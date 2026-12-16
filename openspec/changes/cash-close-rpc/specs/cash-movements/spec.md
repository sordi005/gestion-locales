## MODIFIED Requirements

### Requirement: Movimientos solo en una sesión abierta
Un movimiento SHALL registrarse solo en una sesión `open`: la política de `INSERT` MUST exigir `private.session_is_open(cash_session_id)` y un trigger `BEFORE INSERT` MUST rechazar con `55000` y `hint = 'CJ-E04'` el movimiento en una sesión no abierta también para quien no pasa por RLS (seed, `service_role`, `postgres`). El trigger MUST bloquear la sesión con `FOR SHARE` (`private.lock_open_session`, `security definer`, sin `EXECUTE` para la API) antes de mirar su estado: si otra persona está cerrando la caja, el movimiento espera y se rechaza; si el movimiento llegó primero, el cierre lo espera y lo cuenta. Dos movimientos, o un movimiento y una venta, MUST NOT bloquearse entre sí por la sesión. `occurred_at` (`now()`), `status` (`registered`) y `created_by` (`auth.uid()`) MUST salir de `DEFAULT`: `authenticated` MUST tener `INSERT` solo de `organization_id`, `location_id`, `cash_session_id`, `type`, `amount`, `description`, `expense_category`, `supplier_id`, `purchase_id` y `sale_id`.

#### Scenario: Gasto en la caja abierta
- **WHEN** el `employee` de L1 registra un gasto de $1.500 "Artículos de limpieza" en la sesión abierta de L1
- **THEN** el movimiento queda `registered` con `created_by` igual a su id

#### Scenario: Movimiento en una sesión cerrada
- **WHEN** un usuario de L1 intenta registrar un aporte en una sesión `closed` de L1
- **THEN** la inserción falla con `55000` y `hint = 'CJ-E04'`, tanto por la API como como `postgres` (el trigger corre antes que la política, que igual exige la sesión abierta)

#### Scenario: Movimiento mientras otro cierra
- **WHEN** una conexión cerró la sesión sin confirmar y otra registra un gasto en ella
- **THEN** el gasto espera y, al confirmarse el cierre, falla con `hint = 'CJ-E04'`, sin quedar en la sesión cerrada

#### Scenario: Cierre mientras otro registra
- **WHEN** una conexión registró un gasto de $500 sin confirmar y otra cierra la sesión
- **THEN** el cierre espera y su `expected_cash` descuenta los $500

### Requirement: Movimientos que solo se anulan
Un movimiento SHALL NOT editarse ni borrarse (DD-25): `authenticated` MUST tener `UPDATE` solo de `status` y `void_reason` y ningún privilegio de `DELETE`. La política de `UPDATE` MUST permitirlo solo a `owner`/`manager` del local, con la organización activa y la sesión abierta (RN-CJ-13). Un trigger `BEFORE UPDATE` MUST dejar pasar solo `registered → voided` con `void_reason` no vacío, completar `voided_at = now()` y `voided_by = auth.uid()`, y rechazar con `55000` cualquier otro cambio, anular dos veces y anular en una sesión que no está abierta. Para saber si la sesión está abierta MUST bloquearla con `FOR SHARE`, igual que al registrar, así una anulación y un cierre simultáneos se esperan.

#### Scenario: El encargado anula un gasto
- **WHEN** el `manager` de L1 anula un gasto de la sesión abierta con motivo "Cargado dos veces"
- **THEN** el gasto queda `voided` con `voided_by` igual a su id y `voided_at` con valor

#### Scenario: El empleado intenta anular
- **WHEN** el `employee` de L1 intenta anular un movimiento de la sesión abierta
- **THEN** la actualización afecta 0 filas

#### Scenario: Anular sin motivo o dos veces
- **WHEN** el `owner` anula sin `void_reason`, o anula un movimiento ya `voided`
- **THEN** el trigger lo rechaza con `55000`

#### Scenario: Cambiar el monto
- **WHEN** un usuario autenticado intenta actualizar `amount` o `type` de un movimiento
- **THEN** falla por falta de privilegio, y como `postgres` el trigger lo rechaza

#### Scenario: Anular en una sesión cerrada
- **WHEN** como `postgres` se anula un movimiento cuya sesión está `closed`
- **THEN** el trigger lo rechaza con `55000`

#### Scenario: Anular mientras otro cierra
- **WHEN** una conexión cerró la sesión sin confirmar y el `manager` anula un gasto de esa sesión desde otra
- **THEN** la anulación espera y, al confirmarse el cierre, falla con `hint = 'CJ-E04'`, y el gasto sigue `registered`

#### Scenario: Cierre mientras otro anula
- **WHEN** una conexión anuló un gasto de $500 sin confirmar y otra cierra la sesión
- **THEN** el cierre espera y su `expected_cash` no descuenta los $500
