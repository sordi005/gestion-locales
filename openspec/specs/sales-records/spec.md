# sales-records Specification

## Purpose
Define cómo quedan guardadas las ventas y sus líneas: solo con la caja abierta, con número correlativo por local, selladas al registrarse, sin edición ni borrado, y visibles solo para su local.
## Requirements
### Requirement: Venta registrada
La base SHALL tener `public.sales` (`id`, `organization_id`, `location_id`, `cash_session_id`, `sale_number`, `sold_at`, `total`, `status` `completed|voided`, `voided_at`, `voided_by`, `void_reason`, `voided_in_session_id`, `fiscal_document_id`, `origin` `online|offline_queue`, `late_sync`, `created_at`, `created_by`). `id` MUST NOT tener valor por defecto: lo genera el cliente (RN-OF-01). `total` MUST ser `numeric(14,2)` mayor que 0, los instantes `timestamptz` y `created_by` obligatorio. La sesión de caja MUST ser del mismo local y comercio que la venta, por FK compuesta.

#### Scenario: Id repetido
- **WHEN** se inserta una venta con un `id` que ya existe
- **THEN** falla con `23505` y el contador de ventas del local no avanza

#### Scenario: Sesión de otro local
- **WHEN** se inserta una venta del local L1 con una sesión abierta del local L2 del mismo comercio
- **THEN** falla por la FK compuesta

### Requirement: Número de venta asignado por la base
Al insertar una venta, la base SHALL asignar `sale_number` como el siguiente correlativo del local (RN-VT-12), actualizar `locations.last_sale_number` e ignorar cualquier valor recibido. `(location_id, sale_number)` MUST ser único. Si la transacción falla, el número MUST NOT consumirse. `authenticated` MUST NOT poder escribir `sale_number` ni `last_sale_number`.

#### Scenario: Correlativo por local
- **WHEN** se registran dos ventas en L1 y una en L2, los dos sin ventas previas
- **THEN** las de L1 tienen los números 1 y 2, y la de L2 el 1

#### Scenario: Venta fallida
- **WHEN** falla una venta y después se registra otra en el mismo local
- **THEN** la numeración no tiene saltos

#### Scenario: Cajero sin permiso sobre el contador
- **WHEN** un `employee` inserta una venta válida de su local
- **THEN** recibe su número, y si intenta actualizar `last_sale_number` recibe `42501`

### Requirement: Vender exige la caja abierta
Insertar una venta MUST fallar con `55000` y `hint = 'VT-E06'` si su sesión no está abierta, para cualquier rol, incluidos `service_role` y `postgres`. La verificación MUST tomar un bloqueo compartido sobre la sesión, de modo que un cierre concurrente espere a las ventas en curso, o la venta espere al cierre y se rechace.

#### Scenario: Caja cerrada
- **WHEN** se inserta una venta en una sesión cerrada, como `employee` o como `postgres`
- **THEN** falla con `55000` y `hint = 'VT-E06'`

#### Scenario: Cierre en el mismo instante
- **WHEN** una conexión cierra la sesión sin confirmar y otra inserta una venta en ella
- **THEN** la venta espera y, confirmado el cierre, falla con `hint = 'VT-E06'`

### Requirement: Líneas de la venta
La base SHALL tener `public.sale_items` (`id`, `organization_id`, `location_id`, `sale_id`, `line_no`, `item_type` `product|manual`, `product_id`, `description`, `category_id`, `quantity`, `unit_price`, `price_source`, `list_price`, `line_total`, `unit_cost`, `cost_basis`, `sold_at`) con los datos congelados de cada línea (RN-VT-07). `quantity` MUST ser `numeric(12,3)` mayor que 0; `unit_price`, `list_price` y `unit_cost` `numeric(14,2)` no negativos; `line_no` mayor o igual a 1 y único por venta; `description` normalizada, de 1 a 200 caracteres. `line_total` MUST ser una columna generada igual a `round(quantity * unit_price, 2)` y `sold_at` MUST copiarse de la venta. Venta, producto y categoría MUST ser del mismo comercio, por FKs compuestas.

#### Scenario: Redondeo de un producto por peso
- **WHEN** se inserta una línea de `0.333` kg a $ 1.000,50
- **THEN** `line_total` es `333.17`

#### Scenario: Producto de otro comercio
- **WHEN** se inserta una línea con un producto o una categoría de otro comercio
- **THEN** falla por la FK compuesta

#### Scenario: Hora copiada
- **WHEN** se inserta una línea con un `sold_at` distinto al de la venta
- **THEN** queda guardado el de la venta

### Requirement: Coherencia de líneas de producto y manuales
Una línea `product` MUST tener `product_id` y `price_source` (`catalog` o `set_at_sale`). Una línea `manual` MUST tener NULL en `product_id`, `category_id`, `price_source`, `list_price` y `unit_cost`, y cantidad entera. `cost_basis` MUST ser `last_purchase_cost`, `reference_cost` o `none`, y `none` si y solo si `unit_cost` es NULL. `price_source` MUST NOT tener valor por defecto.

#### Scenario: Precio puesto en el mostrador
- **WHEN** se inserta una línea `product` con `price_source = 'set_at_sale'` y `list_price` NULL
- **THEN** se guarda

#### Scenario: Línea de producto incompleta
- **WHEN** se inserta una línea `product` sin `product_id` o sin `price_source`
- **THEN** falla por un CHECK

#### Scenario: Línea manual con datos de catálogo
- **WHEN** se inserta una línea `manual` con `product_id`, con `price_source`, con `unit_cost` o con cantidad `1.5`
- **THEN** falla por un CHECK

#### Scenario: Costo sin origen
- **WHEN** se inserta una línea con `unit_cost` y `cost_basis = 'none'`, o sin `unit_cost` y con `cost_basis = 'reference_cost'`
- **THEN** falla por un CHECK

### Requirement: Una venta que no cierra no se guarda
Al confirmar la transacción, la base SHALL verificar con constraint triggers `DEFERRABLE INITIALLY DEFERRED` que la venta tenga al menos una línea (`hint = 'VT-E02'`) y que la suma de `line_total` sea igual a `total` (`hint = 'VT-E07'`, RN-VT-02). Si no se cumple, MUST fallar con `23514` y no guardar nada. Rige para cualquier rol.

#### Scenario: Venta sin líneas
- **WHEN** se confirma una venta sin líneas
- **THEN** falla con `23514` y `hint = 'VT-E02'`

#### Scenario: Total distinto de las líneas
- **WHEN** se confirma una venta de $ 3.000 con pagos por $ 3.000 y líneas por $ 3.300
- **THEN** falla con `23514` y `hint = 'VT-E07'`

#### Scenario: Venta completa
- **WHEN** se confirma la venta de KB 13 §2.3 (2 × $ 1.500 más $ 300, pagada $ 1.650 con QR y $ 1.650 en efectivo)
- **THEN** queda guardada como `completed` con total `3300.00`

### Requirement: Venta sellada e inmutable
Una venta registrada MUST NOT editarse ni borrarse (DD-10, DD-25). Insertar una línea o un pago en una venta creada en otra transacción MUST fallar con `55000`. `sale_items` MUST rechazar todo `UPDATE`. En `sales` solo SHALL permitirse `completed → voided`; cualquier otro cambio MUST fallar con `55000`. Ningún rol de la API MUST tener `DELETE` ni `TRUNCATE`. Las reglas de los triggers rigen también para `service_role` y `postgres`.

#### Scenario: Línea agregada después
- **WHEN** se inserta una línea de $ 0 en una venta registrada antes
- **THEN** falla con `55000`

#### Scenario: Cambiar el total o una línea
- **WHEN** `postgres` intenta cambiar `total`, `sold_at` o `cash_session_id` de una venta, o el precio de una línea
- **THEN** falla con `55000`

#### Scenario: Borrar
- **WHEN** `authenticated` o `service_role` intentan borrar una venta o una línea
- **THEN** reciben `42501`

### Requirement: Transición a anulada
Pasar una venta a `voided` MUST exigir un motivo no vacío de hasta 200 caracteres (`hint = 'VT-E10'` si falta) y la base MUST completar `voided_at` y `voided_by`. Anular una venta ya anulada MUST fallar con `hint = 'VT-E09'`. `voided_in_session_id`, si está, MUST ser una sesión del mismo local. Una venta `completed` MUST NOT tener datos de anulación. Al confirmar, una venta `voided` MUST tener todos sus pagos `voided`. Hasta que exista la operación de anulación (C-18), ningún rol de usuario MUST poder anular por la API.

#### Scenario: Anulación válida
- **WHEN** `postgres` pasa a `voided` una venta con motivo y todos sus pagos en la misma transacción
- **THEN** queda anulada, con `voided_at` completo y sus líneas intactas

#### Scenario: Sin motivo
- **WHEN** se anula una venta con el motivo vacío o en blanco
- **THEN** falla con `hint = 'VT-E10'`

#### Scenario: Dos veces
- **WHEN** se anula una venta ya anulada
- **THEN** falla con `hint = 'VT-E09'`

#### Scenario: Anular la venta y no sus pagos
- **WHEN** se confirma una venta `voided` con un pago `confirmed`
- **THEN** falla con `23514`

#### Scenario: Todavía no se anula por la API
- **WHEN** un `owner` actualiza `status` de una venta de su local por la API
- **THEN** no cambia ninguna fila

### Requirement: Acceso a las ventas
Quien tiene acceso al local y el super-admin SHALL leer `sales` y `sale_items`. SHALL poder insertarlas quien tiene acceso al local, con la organización activa y, en `sales`, a su propio nombre y con la sesión abierta. `authenticated` MUST NOT poder escribir `sale_number`, `status`, `origin`, `late_sync`, `fiscal_document_id`, `created_at`, `created_by` ni las columnas de anulación al insertar.

#### Scenario: Empleado de otro local
- **WHEN** un `employee` asignado solo a L1 consulta o inserta ventas de L2
- **THEN** no ve ninguna y la inserción falla con `42501`

#### Scenario: Organización suspendida
- **WHEN** un miembro de una organización suspendida inserta una venta
- **THEN** falla con `42501`

#### Scenario: Vender a nombre de otro
- **WHEN** un `employee` intenta fijar `created_by` al insertar
- **THEN** falla con `42501`

#### Scenario: Otro comercio
- **WHEN** un usuario de A intenta leer, crear o modificar `sales` y `sale_items` de B (`tests.assert_cross_tenant_denied`)
- **THEN** ninguna operación cruza

### Requirement: Lugar reservado para documentos fiscales
La base SHALL tener `public.fiscal_documents` (`id`, `organization_id`, `location_id`, `sale_id`, `doc_type`, `status` `pending|authorized|rejected` o NULL, `related_document_id`, `provider_payload`, `created_at`) sin uso en la Etapa 0 (DD-05), con FKs compuestas hacia la venta y el documento relacionado. Solo `owner` y `manager` del local SHALL leerla, y ningún rol de la API MUST poder escribirla.

#### Scenario: Nadie escribe
- **WHEN** `owner`, `employee` o `service_role` intentan insertar un documento fiscal
- **THEN** reciben `42501`

#### Scenario: Lectura por rol
- **WHEN** existe un documento de L1 y lo consultan su `manager` y su `employee`
- **THEN** el `manager` lo ve y el `employee` no

#### Scenario: Otro comercio
- **WHEN** un `owner` de A intenta leer o escribir documentos de B (`tests.assert_cross_tenant_denied`)
- **THEN** ninguna operación cruza

