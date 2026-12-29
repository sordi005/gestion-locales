## MODIFIED Requirements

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
