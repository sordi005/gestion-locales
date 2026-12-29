# cash-close Specification

## Purpose
Define el cierre de caja con arqueo ciego en la base: cómo se calcula el efectivo esperado y quién lo ve, el cierre con `close_cash_session`, la nota obligatoria sin revelar la diferencia, la espera a las ventas y los movimientos en curso, y los totales por medio y el resumen que quedan congelados al cerrar.
## Requirements
### Requirement: Efectivo esperado con una sola fórmula
La base SHALL calcular el efectivo esperado de una sesión solo en `private.cash_session_breakdown(p_session_id uuid)` (`security invoker`, `stable`, `set search_path = ''`), que devuelve `cash_sales`, `deposits`, `expenses`, `supplier_payments`, `withdrawals`, `refunds` y `expected_cash` en `numeric`. `expected_cash` MUST ser `opening_float + cash_sales + deposits − expenses − supplier_payments − withdrawals − refunds` (RN-CJ-06), donde `cash_sales` es la suma de `payments.amount` de la sesión con `method_kind = 'cash'` y `status = 'confirmed'` (lo aplicado, no lo recibido), y los movimientos son los `registered`. Los componentes sin filas MUST valer 0. El esperado MAY ser negativo.

#### Scenario: Turno de ejemplo de la KB
- **WHEN** una sesión abrió con $20.000, tiene ventas en efectivo por $3.500 (recibidos $5.000) y $4.000 (parte de una venta con Mercado Pago), una venta de $1.800 en efectivo anulada, ventas con débito y transferencia, un aporte de $2.000, un gasto de $1.500, un pago a proveedor de $10.000 y un retiro de $5.000
- **THEN** `cash_sales = 7500` y `expected_cash = 13000`

#### Scenario: Movimiento anulado
- **WHEN** se anula el gasto de $1.500 de esa sesión
- **THEN** `expenses = 0` y `expected_cash = 14500`

#### Scenario: Devolución
- **WHEN** la sesión tiene además un `refund` de $800
- **THEN** el esperado baja $800

#### Scenario: Sesión sin actividad
- **WHEN** la sesión abrió con $5.000 y no tiene ventas ni movimientos
- **THEN** todos los componentes valen 0 y `expected_cash = 5000`

### Requirement: Esperado en vivo oculto al empleado
La base SHALL exponer la vista `public.cash_session_balances` (`security_invoker = true`) con `cash_session_id`, `organization_id`, `location_id`, `opening_float` y las columnas de `private.cash_session_breakdown`, una fila por sesión `open`. MUST devolver filas solo a `owner` y `manager` del local y al `platform_admin`; al `employee` MUST NOT devolverle ninguna (arqueo ciego, RN-CJ-08, DD-38). Las sesiones `closed` MUST NOT aparecer: sus números se leen de las columnas congeladas. `authenticated` MUST tener solo `SELECT`, y `anon` ningún privilegio.

#### Scenario: El dueño ve el esperado
- **WHEN** el `owner` de A consulta `cash_session_balances`
- **THEN** ve una fila por cada sesión abierta de sus locales, con su `expected_cash`

#### Scenario: El empleado no lo ve
- **WHEN** el `employee` de L1 consulta `cash_session_balances` con la caja de L1 abierta
- **THEN** recibe 0 filas

#### Scenario: El encargado de otro local
- **WHEN** el `manager` asignado solo a L1 consulta la vista con las cajas de L1 y L2 abiertas
- **THEN** ve solo la de L1

#### Scenario: Aislamiento entre comercios
- **WHEN** el `owner` de B consulta la vista con la caja de A abierta
- **THEN** no ve ninguna fila de A

#### Scenario: Caja cerrada
- **WHEN** se cierra la sesión
- **THEN** deja de aparecer en la vista para todos los roles

### Requirement: Cerrar la caja con `close_cash_session`
La base SHALL exponer `public.close_cash_session(p_session_id uuid, p_counted_cash numeric, p_count_detail jsonb default null, p_declared_by_method jsonb default null, p_note text default null) returns public.cash_sessions`, `security definer`, `set search_path = ''`, con `EXECUTE` solo para `authenticated`. Cualquier rol con acceso al local y la organización activa MUST poder cerrar (RN-CJ-13), también una sesión olvidada. El acceso MUST verificarse antes de bloquear la sesión. MUST fallar, sin guardar nada, con un mensaje en español y el código de dominio en el `hint`:

- contado NULL, negativo, con más de 2 decimales o fuera de `numeric(14,2)`; detalle de billetes inválido; monto declarado inválido; o nota de más de 200 caracteres → `22023`, `hint = 'CJ-E09'`;
- sesión inexistente o de un local sin acceso → `P0002`;
- organización suspendida, o `platform_admin` sin acceso al local → `42501`;
- sesión que ya no está abierta → `55000`, `hint = 'CJ-E04'`, con su id en el `detail`.

Si no falla, MUST guardar `status = 'closed'`, `close_kind = 'counted'`, `closed_at` (la hora posterior al bloqueo), `closed_by = auth.uid()`, `expected_cash`, `counted_cash`, `cash_difference = counted_cash − expected_cash`, `difference_note`, `count_detail`, `closing_snapshot` y los totales por medio, en una sola transacción, y devolver la sesión.

#### Scenario: Cierre con faltante y nota
- **WHEN** el `employee` de L1 cierra la sesión del turno de ejemplo con $12.700 y la nota "Vuelto mal dado"
- **THEN** la sesión queda `closed` con `expected_cash = 13000`, `counted_cash = 12700`, `cash_difference = -300`, la nota y `closed_by` igual a su id

#### Scenario: Cierre sin diferencia
- **WHEN** se cierra esa sesión con $13.000 y sin nota
- **THEN** queda `closed` con `cash_difference = 0`

#### Scenario: Conteo inválido
- **WHEN** se llama con un contado `NULL`, `-1`, `100.005` o `'NaN'`
- **THEN** cada llamada falla con `22023` y `hint = 'CJ-E09'`, y la sesión sigue `open`

#### Scenario: Caja ya cerrada
- **WHEN** se vuelve a llamar con una sesión que ya está `closed`, con los mismos datos o con otros
- **THEN** falla con `55000`, `hint = 'CJ-E04'` y el id en el `detail`, y los números guardados no cambian

#### Scenario: Caja olvidada
- **WHEN** se cierra con arqueo una sesión abierta hace 20 horas
- **THEN** se cierra igual que cualquier otra y después se puede abrir una nueva

#### Scenario: Empleado de otro local u otro comercio
- **WHEN** el `employee` asignado solo a L1 intenta cerrar la caja de L2, o el `owner` de B la de A
- **THEN** la llamada falla con `P0002`, como si la sesión no existiera

#### Scenario: Organización suspendida y super-admin
- **WHEN** intenta cerrar el `owner` de una organización `suspended`, o un `platform_admin` sin membresía
- **THEN** la llamada falla con `42501`

#### Scenario: Sin sesión de usuario
- **WHEN** `anon` intenta ejecutar `close_cash_session`
- **THEN** falla por falta de privilegio

### Requirement: Nota obligatoria sin revelar la diferencia
`close_cash_session` SHALL exigir una nota no vacía cuando `|cash_difference| > organizations.cash_difference_tolerance` (RN-CJ-09; $0 por defecto, es decir, cualquier diferencia, DD-38). Sin nota MUST fallar con `22023` y `hint = 'CJ-E05'`, dejando la sesión abierta para contar de nuevo. El error MUST NOT informar el esperado, la diferencia ni si falta o sobra, ni en el mensaje ni en el `detail` (RN-CJ-08). Una nota enviada sin que haga falta MUST guardarse. La nota MUST normalizarse como los demás textos.

#### Scenario: Diferencia sin nota
- **WHEN** se cierra con $12.700 una sesión cuyo esperado es $13.000, sin nota o con una nota en blanco
- **THEN** falla con `hint = 'CJ-E05'`, la sesión sigue `open` y ni el mensaje ni el `detail` contienen un monto ni el sentido de la diferencia

#### Scenario: El sobrante también la pide
- **WHEN** se cierra con $13.000,01 y sin nota
- **THEN** falla con `hint = 'CJ-E05'`

#### Scenario: Tolerancia configurada
- **WHEN** la organización tiene una tolerancia de $500 y se cierra sin nota con una diferencia de −$500
- **THEN** la sesión se cierra con `cash_difference = -500`; con −$500,01 falla con `CJ-E05`

#### Scenario: Recontar después del aviso
- **WHEN** tras un `CJ-E05` se vuelve a llamar con $13.000
- **THEN** la sesión se cierra con diferencia 0

#### Scenario: El empleado ve su diferencia al cerrar
- **WHEN** el `employee` que cerró consulta la sesión
- **THEN** ve `expected_cash`, `counted_cash` y `cash_difference`

### Requirement: El cierre incluye todo lo que estaba en curso
`close_cash_session` SHALL bloquear la sesión con `FOR UPDATE` antes de calcular el esperado, y MUST calcularlo en una sentencia posterior al bloqueo, para ver lo confirmado durante la espera. Ninguna venta, movimiento ni anulación de movimiento MUST quedar en una sesión cerrada sin estar contemplada en su `expected_cash`.

#### Scenario: Venta en curso y después el cierre
- **WHEN** una conexión registró una venta en efectivo de $1.000 sin confirmar y otra llama `close_cash_session`
- **THEN** el cierre espera y, al confirmarse la venta, `expected_cash` la incluye

#### Scenario: Cierre en curso y después una venta
- **WHEN** una conexión cerró la sesión sin confirmar y otra registra una venta en ella
- **THEN** la venta espera y, al confirmarse el cierre, falla con `hint = 'VT-E06'`

#### Scenario: Dos cierres a la vez
- **WHEN** dos conexiones cierran la misma sesión con conteos distintos
- **THEN** la segunda espera y falla con `hint = 'CJ-E04'`, y quedan los números de la primera

### Requirement: Detalle de billetes coherente con lo contado
`p_count_detail` SHALL ser opcional. Si viene, MUST ser un objeto con `denominations` (lista de `{"value", "quantity"}`, con `value` mayor que 0 con hasta 2 decimales y `quantity` entera mayor o igual que 0) y, opcional, `loose` (monto mayor o igual que 0 con hasta 2 decimales), sin otras claves, y MUST sumar exactamente `p_counted_cash`. Si no, falla con `22023` y `hint = 'CJ-E09'`.

#### Scenario: Detalle que suma
- **WHEN** se cierra con $12.700 y `{"denominations": [{"value": 1000, "quantity": 12}], "loose": 700}`
- **THEN** la sesión guarda ese `count_detail`

#### Scenario: Detalle que no suma o mal formado
- **WHEN** el detalle suma $12.600, tiene una cantidad negativa o fraccionaria, o no es un objeto
- **THEN** falla con `hint = 'CJ-E09'` y la sesión sigue `open`

### Requirement: Totales por medio congelados al cerrar
La base SHALL tener `public.cash_session_method_totals` (`cash_session_id`, `organization_id`, `location_id`, `payment_method_id`, `method_kind`, `method_name`, `system_amount`, `payments_count`, `declared_amount`, `difference`, `declared_at`, `declared_by`), con PK `(cash_session_id, payment_method_id)`, dinero en `numeric(14,2)`, instantes en `timestamptz` y FKs compuestas e indexadas a la sesión y al medio con su tipo. Al cerrar, MUST crearse una fila por cada medio activo de la organización o con pagos confirmados en la sesión, con el monto y la cantidad de esos pagos y el nombre del medio en ese momento. `difference` MUST ser una columna generada, `declared_amount − system_amount`. El efectivo MUST NOT tener `declared_amount`. `p_declared_by_method` MUST ser un objeto `{"<payment_method_id>": monto}`, con montos mayores o iguales que 0 y hasta 2 decimales; un medio sin fila, el efectivo o un monto inválido MUST fallar con `hint = 'CJ-E09'`.

#### Scenario: Totales del turno de ejemplo
- **WHEN** se cierra el turno de ejemplo, con $4.000 por Mercado Pago (QR), $2.200 por débito y $6.000 por transferencia
- **THEN** hay una fila de efectivo con $7.500 y 2 pagos, una por cada uno de esos medios con su monto y un pago, y los demás medios activos en $0

#### Scenario: Declarado al cerrar
- **WHEN** se cierra declarando $5.000 para Transferencia/Alias
- **THEN** esa fila tiene `declared_amount = 5000`, `difference = -1000` y `declared_by` igual a quien cerró

#### Scenario: Declaración inválida
- **WHEN** se declara un monto para el efectivo, para un medio de otra organización o un monto negativo
- **THEN** falla con `hint = 'CJ-E09'` y la sesión sigue `open`

#### Scenario: Medio renombrado o desactivado después
- **WHEN** el `owner` renombra o desactiva un medio después del cierre
- **THEN** la fila conserva el nombre y los montos del cierre

### Requirement: Solo lo declarado se edita después del cierre
`cash_session_method_totals` SHALL tener RLS: `SELECT` para quien tiene acceso al local o el `platform_admin`; `UPDATE` para `owner` y `manager` del local con la organización activa; sin `INSERT` ni `DELETE` para la API. `authenticated` MUST tener `UPDATE` solo de `declared_amount`. Un trigger MUST rechazar con `55000` el cambio de cualquier otra columna, también para `postgres`, y completar `declared_at` y `declared_by`.

#### Scenario: El dueño carga lo que dice el banco
- **WHEN** el `owner` pone `declared_amount = 6000` en la fila de Transferencia/Alias de una sesión cerrada
- **THEN** se guarda con `difference = 0`, `declared_by` igual a su id y `declared_at` con valor, y la sesión no cambia

#### Scenario: El empleado no lo edita
- **WHEN** el `employee` de L1 intenta actualizar `declared_amount`
- **THEN** la actualización afecta 0 filas

#### Scenario: Cambiar lo que calculó el sistema
- **WHEN** un usuario autenticado intenta actualizar `system_amount`, o insertar o borrar una fila
- **THEN** falla por falta de privilegio; y como `postgres` el trigger rechaza el cambio de `system_amount`

#### Scenario: Aislamiento entre comercios
- **WHEN** se corre `tests.assert_cross_tenant_denied('public.cash_session_method_totals', …)` con usuarios de A y de B
- **THEN** la aserción pasa

### Requirement: Resumen congelado y auditoría del cierre
Al cerrar, `closing_snapshot` SHALL guardar el desglose del esperado, la cantidad y el total de ventas `completed`, la cantidad y el total de ventas anuladas, la cantidad de movimientos registrados por tipo y la tolerancia aplicada. MUST escribirse un evento `cash_sessions.closed` en `audit_events`, con la organización, quién cerró, el id de la sesión, el esperado, el contado, la diferencia y si hubo nota, sin el texto de la nota.

#### Scenario: Cambios posteriores
- **WHEN** después del cierre se anula una venta en efectivo de esa sesión
- **THEN** `expected_cash`, `cash_difference`, `closing_snapshot` y los totales por medio no cambian

#### Scenario: Queda auditado
- **WHEN** el `employee` cierra la caja con una nota
- **THEN** hay un evento `cash_sessions.closed` con su id como `actor_id` y sin el texto de la nota

#### Scenario: Un intento fallido no deja rastro
- **WHEN** un cierre falla con `CJ-E05`
- **THEN** no hay evento de auditoría ni totales por medio de esa sesión

### Requirement: Reglas de caja puras en TypeScript
`src/features/cash/domain/cash.ts` SHALL exponer, sin I/O y en centavos enteros, las mismas reglas que la base: el esperado a partir del monto inicial, los pagos y los movimientos; la diferencia; si una diferencia exige nota según la tolerancia; la diferencia entre turnos (NULL si no hay cierre contado anterior); y el total de un detalle de billetes. `src/features/cash/index.ts` MUST ser su entrada pública.

#### Scenario: Mismo resultado que la base
- **WHEN** se calcula el turno de ejemplo de 13 §6.2 en Vitest y en pgTAP
- **THEN** los dos dan esperado $13.000 y diferencia −$300

#### Scenario: Qué suma y qué no
- **WHEN** se calcula con pagos anulados, pagos que no son en efectivo, movimientos anulados y un movimiento de cada tipo
- **THEN** solo cuentan los pagos en efectivo confirmados y los movimientos registrados, con su signo

#### Scenario: Borde de la tolerancia
- **WHEN** la tolerancia es $500 y la diferencia es −$500, $500 o −$500,01
- **THEN** solo la última exige nota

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

