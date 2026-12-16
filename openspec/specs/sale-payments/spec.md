# sale-payments Specification

## Purpose
Define los pagos de una venta: suman exactamente el total, un solo efectivo con su vuelto, el tipo real del medio y la caja de su venta; no se editan, se anulan junto con la venta.
## Requirements
### Requirement: Pagos de una venta
La base SHALL tener `public.payments` (`id`, `organization_id`, `location_id`, `sale_id`, `cash_session_id`, `payment_method_id`, `method_kind`, `amount`, `cash_received`, `change_given`, `reference`, `external_provider`, `external_id`, `status` `confirmed|voided`, `created_at`, `created_by`). `amount` MUST ser `numeric(14,2)` mayor que 0. Las FKs compuestas MUST garantizar que el pago tenga el local, el comercio y la sesión de caja de su venta, y que `method_kind` sea el `kind` real de un medio del mismo comercio.

#### Scenario: Tipo falseado
- **WHEN** se inserta un pago con el medio "Débito" y `method_kind = 'cash'`
- **THEN** falla por la FK compuesta

#### Scenario: Otra sesión de caja
- **WHEN** se inserta un pago con una sesión distinta a la de su venta
- **THEN** falla por la FK compuesta

#### Scenario: Medio de otro comercio
- **WHEN** se inserta un pago con un medio de otro comercio
- **THEN** falla por la FK compuesta

### Requirement: Efectivo con recibido y vuelto
Un pago `cash` MUST tener `cash_received` mayor o igual a `amount` y MUST NOT tener `reference`. Un pago de otro tipo MUST NOT tener `cash_received`. `change_given` MUST ser una columna generada igual a `cash_received - amount`, NULL si no es efectivo (RN-PA-05). Una venta MUST tener como máximo un pago `cash` (RN-PA-10).

#### Scenario: Vuelto
- **WHEN** se inserta un pago en efectivo de $ 3.500 con recibido $ 5.000
- **THEN** `change_given` es `1500.00`

#### Scenario: Efectivo incompleto
- **WHEN** se inserta un pago en efectivo sin `cash_received`, o con un recibido menor al monto
- **THEN** falla por un CHECK

#### Scenario: Vuelto en un medio electrónico
- **WHEN** se inserta un pago `qr_wallet` con `cash_received`
- **THEN** falla por un CHECK

#### Scenario: Dos efectivos
- **WHEN** se insertan dos pagos en efectivo en la misma venta
- **THEN** el segundo falla con `23505`

### Requirement: Los pagos suman exacto el total
Al confirmar la transacción, la suma de los pagos `confirmed` de una venta `completed` MUST ser igual a `total` (RN-PA-01). Si no, MUST fallar con `23514` y `hint = 'PA-E01'` sin guardar nada, para cualquier rol.

#### Scenario: Falta plata
- **WHEN** se confirma una venta de $ 8.000 con pagos por $ 7.999,99
- **THEN** falla con `23514` y `hint = 'PA-E01'`

#### Scenario: Sin pagos
- **WHEN** se confirma una venta con líneas y sin pagos
- **THEN** falla con `23514` y `hint = 'PA-E01'`

#### Scenario: Tres medios
- **WHEN** se confirma una venta de $ 12.000 con débito $ 5.000, alias $ 5.000 y efectivo $ 2.000
- **THEN** queda guardada con sus tres pagos

#### Scenario: Anular solo un pago
- **WHEN** se pasa a `voided` un pago de una venta que sigue `completed`
- **THEN** la transacción falla con `hint = 'PA-E01'`

### Requirement: Referencia y enlace externo
`reference` SHALL ser opcional, normalizada y de hasta 100 caracteres; en blanco MUST guardarse como NULL. Sirve para el número de operación o, en "Fiado (libreta)", para el nombre del cliente (SU-17). `external_provider` y `external_id` MUST ir juntos, ser únicos como par y no ser escribibles por `authenticated` en la Etapa 0.

#### Scenario: Venta fiada
- **WHEN** se registra una venta de $ 2.000 con "Fiado (libreta)" y referencia "Marta"
- **THEN** se guarda con `method_kind = 'other'`, sin `cash_received` ni `change_given`

#### Scenario: Cobro externo repetido
- **WHEN** `postgres` inserta dos pagos con el mismo proveedor y el mismo id externo
- **THEN** el segundo falla con `23505`

### Requirement: Pagos inmutables
Un pago MUST NOT editarse ni borrarse. Solo SHALL permitirse `confirmed → voided`; cualquier otro cambio MUST fallar con `55000` para todos los roles. Ningún rol de la API MUST tener `DELETE`. Hasta C-18, ningún rol de usuario MUST poder anular pagos por la API.

#### Scenario: Cambiar el monto o el medio
- **WHEN** `postgres` intenta cambiar `amount` o `payment_method_id`
- **THEN** falla con `55000`

#### Scenario: Volver a confirmar
- **WHEN** se intenta pasar un pago de `voided` a `confirmed`
- **THEN** falla con `55000`

### Requirement: Acceso a los pagos
Quien tiene acceso al local y el super-admin SHALL leer los pagos. SHALL poder insertarlos quien tiene acceso al local, con la organización activa, en la misma transacción que su venta.

#### Scenario: Pago suelto por la API
- **WHEN** un `employee` inserta un pago en una venta ya registrada de su local
- **THEN** falla con `55000`

#### Scenario: Otro comercio
- **WHEN** un usuario de A intenta leer, crear o modificar pagos de B (`tests.assert_cross_tenant_denied`)
- **THEN** ninguna operación cruza

