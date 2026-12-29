# cash-movements Specification

## Purpose
Define los movimientos de efectivo que no son ventas (gastos, pagos a proveedor, retiros, aportes y devoluciones): solo con la caja abierta, cualquier rol los registra, nunca se editan ni se borran, se anulan con motivo.
## Requirements
### Requirement: Movimientos de efectivo de una sesión
La base SHALL tener `public.cash_movements` (`id`, `organization_id`, `location_id`, `cash_session_id`, `type`, `amount`, `description`, `expense_category`, `supplier_id`, `purchase_id`, `sale_id`, `occurred_at`, `status` `registered|voided`, `voided_at`, `voided_by`, `void_reason`, `created_at`, `created_by`) para el efectivo del cajón que no viene de ventas (RN-CJ-04, RN-CJ-05). `type` MUST ser uno de `expense`, `supplier_payment`, `withdrawal`, `deposit`, `refund`; `amount` MUST ser `numeric(14,2)` mayor que 0 (el signo lo da el tipo: solo `deposit` suma). Las ventas en efectivo MUST NOT generar movimientos (DD-14). La FK compuesta `(cash_session_id, location_id, organization_id) → cash_sessions` MUST impedir colgar un movimiento de la sesión de otro local o comercio, y `(supplier_id, organization_id) → suppliers (id, organization_id)` MUST impedir usar un proveedor ajeno. La FK compuesta `(sale_id, location_id, organization_id) → sales` MUST impedir una devolución de una venta inexistente, de otro local o de otro comercio. `purchase_id` queda sin FK hasta C-31.

#### Scenario: Monto no positivo
- **WHEN** se inserta un movimiento con `amount = 0` o negativo
- **THEN** la inserción falla por un CHECK

#### Scenario: Proveedor de otro comercio
- **WHEN** un usuario de A inserta un `supplier_payment` con un proveedor de B
- **THEN** la inserción falla por la FK compuesta

#### Scenario: Devolución de una venta inexistente
- **WHEN** se inserta un `refund` con un `sale_id` que no es una venta
- **THEN** la inserción falla por la FK compuesta

#### Scenario: Devolución de una venta de otro local
- **WHEN** se inserta en la caja de L1 un `refund` de una venta de L2
- **THEN** la inserción falla por la FK compuesta

### Requirement: Datos obligatorios según el tipo
CHECKs con nombre SHALL exigir: `expense` con `description` no vacía; `supplier_payment` con `supplier_id`; `refund` con `sale_id`; `supplier_id` y `purchase_id` solo en `supplier_payment`; `sale_id` solo en `refund`. `description` (hasta 200 caracteres), `expense_category` (hasta 60) y `void_reason` (hasta 200) MUST normalizarse como los demás textos.

#### Scenario: Gasto sin descripción
- **WHEN** se inserta un `expense` con `description` NULL o en blanco
- **THEN** la inserción falla por el CHECK del gasto

#### Scenario: Pago a proveedor sin proveedor
- **WHEN** se inserta un `supplier_payment` sin `supplier_id`
- **THEN** la inserción falla por el CHECK del pago a proveedor

#### Scenario: Datos que no corresponden al tipo
- **WHEN** se inserta un `withdrawal` con `supplier_id` o un `deposit` con `sale_id`
- **THEN** la inserción falla por un CHECK

#### Scenario: Retiro y aporte sin descripción
- **WHEN** se inserta un `withdrawal` o un `deposit` sin descripción
- **THEN** se crean

### Requirement: Movimientos solo en una sesión abierta
Un movimiento SHALL registrarse solo en una sesión `open`: la política de `INSERT` MUST exigir `private.session_is_open(cash_session_id)` y un trigger `BEFORE INSERT` MUST rechazar con `55000` y `hint = 'CJ-E04'` el movimiento en una sesión no abierta también para quien no pasa por RLS (seed, `service_role`, `postgres`). El trigger MUST bloquear la sesión con `FOR SHARE` (`private.lock_open_session`, `security definer`, sin `EXECUTE` para la API) antes de mirar su estado: si otra persona está cerrando la caja, el movimiento espera y se rechaza; si el movimiento llegó primero, el cierre lo espera y lo cuenta. Dos movimientos, o un movimiento y una venta, MUST NOT bloquearse entre sí por la sesión. `occurred_at` (`now()`), `status` (`registered`) y `created_by` (`auth.uid()`) MUST salir de `DEFAULT`: `authenticated` MUST tener `INSERT` solo de `id` (opcional: lo genera el cliente para reintentar sin duplicar; si no viene, lo pone el `DEFAULT`), `organization_id`, `location_id`, `cash_session_id`, `type`, `amount`, `description`, `expense_category`, `supplier_id`, `purchase_id` y `sale_id`.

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

#### Scenario: Id generado por el cliente
- **WHEN** el `employee` de L1 registra un gasto indicando el `id`, y después vuelve a insertar con el mismo `id`
- **THEN** el primero se crea con ese `id` y el segundo falla con `23505` sobre la clave primaria, sin crear ni cambiar nada

#### Scenario: Id de un movimiento de otro comercio
- **WHEN** un usuario de B inserta un movimiento con el `id` de uno de A
- **THEN** falla con `23505` y el movimiento de A no cambia ni se le muestra

### Requirement: Cualquier rol registra movimientos
La política de `INSERT` de `cash_movements` SHALL permitir a cualquier rol con acceso al local (`owner`, `manager`, `employee`) registrar cualquier tipo de movimiento, incluido el retiro (decisión del fundador del 2026-12-11), siempre con la organización activa (RN-CJ-13).

#### Scenario: El empleado anota un retiro del dueño
- **WHEN** el `employee` de L1 registra un `withdrawal` de $20.000 en la sesión abierta de L1
- **THEN** el movimiento se crea

#### Scenario: Empleado de otro local
- **WHEN** el `employee` asignado solo a L1 registra un gasto en la sesión abierta de L2
- **THEN** la inserción falla por RLS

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

### Requirement: Políticas de lectura y aislamiento de `cash_movements`
`cash_movements` SHALL permitir `SELECT` a quien tiene acceso al local o al `platform_admin`, y no tener política de `DELETE`.

#### Scenario: Aislamiento entre comercios
- **WHEN** se corre `tests.assert_cross_tenant_denied('public.cash_movements', …)` con usuarios de A y de B
- **THEN** la aserción pasa

#### Scenario: Empleado de otro local
- **WHEN** el `employee` asignado solo a L1 consulta `cash_movements`
- **THEN** no ve los movimientos de L2

