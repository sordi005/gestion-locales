## ADDED Requirements

### Requirement: Ventas en vivo por medio de pago sin el efectivo para el empleado
La base SHALL exponer la vista `public.cash_session_live_method_totals` (`security_invoker = true`) con `cash_session_id`, `organization_id`, `location_id`, `payment_method_id`, `method_kind`, `method_name`, `amount` (suma del monto aplicado) y `payments_count`: una fila por sesión `open` y medio con al menos un pago `confirmed`. Los pagos `voided` MUST NOT sumar. La fila con `method_kind = 'cash'` MUST devolverse solo a `owner` y `manager` del local y al `platform_admin`; al `employee` MUST NOT devolvérsela (DD-40, RN-ES-11). Las sesiones `closed` MUST NOT aparecer: sus totales se leen de `cash_session_method_totals`. `authenticated` MUST tener solo `SELECT`, y `anon` ningún privilegio.

#### Scenario: El dueño ve todos los medios
- **WHEN** la caja de L1 tiene pagos confirmados por $7.500 en efectivo (2 pagos), $4.000 con Mercado Pago y $2.200 con débito, y el `owner` consulta la vista
- **THEN** ve tres filas con esos montos, y la de efectivo con `payments_count = 2`

#### Scenario: El empleado no recibe la fila del efectivo
- **WHEN** el `employee` de L1 consulta la vista con esa misma caja
- **THEN** ve solo las filas de Mercado Pago y débito

#### Scenario: Pago anulado
- **WHEN** un pago en efectivo de $1.800 de la caja abierta está `voided`
- **THEN** la suma del efectivo no lo incluye

#### Scenario: Más pagos que el tope de la API
- **WHEN** una caja abierta tiene 1.001 pagos confirmados de $10 con Mercado Pago
- **THEN** la vista devuelve una fila con `amount = 10010` y `payments_count = 1001`

#### Scenario: Suma igual al desglose del esperado
- **WHEN** el `owner` compara la fila de efectivo con `cash_sales` de `cash_session_balances` para la misma caja
- **THEN** los montos son iguales

#### Scenario: Aislamiento entre comercios y locales
- **WHEN** consultan la vista el `owner` de B y el `manager` asignado solo a L2, con ventas en la caja abierta de L1 de A
- **THEN** ninguno recibe filas de L1

#### Scenario: Caja cerrada
- **WHEN** se cierra la sesión
- **THEN** deja de aparecer en la vista para todos los roles
