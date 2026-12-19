# sale-registration Specification

## Purpose
Define el registro de una venta con `register_sale` y su Server Action `registerSale`: la venta con sus líneas y sus pagos entra toda junta o no entra, una sola vez por `id` aunque se reintente, con los totales y los pagos controlados de nuevo en la base, la hora corregida si el dispositivo está muy desviado y un código de error de dominio para cada rechazo.
## Requirements
### Requirement: Registro atómico de una venta
La base SHALL tener `public.register_sale(p_location_id uuid, p_payload jsonb) returns jsonb`, `security invoker`, que recibe el payload de `sale-payload` y guarda la venta, sus líneas y sus pagos en una sola transacción. Si algo falla MUST NOT quedar ninguna fila ni consumirse un número de venta. SHALL devolver `id`, `sale_number`, `status`, `sold_at`, `cash_session_id`, `total_cents`, `change_cents` y `already_registered`. MUST NOT escribir los datos que completa la base: `sale_number`, `line_total`, `change_given`, `sale_items.sold_at`, `created_by` y `origin`.

#### Scenario: Venta combinada
- **WHEN** un `employee` registra 2 unidades a $ 1.500 y un ítem manual de $ 300, con $ 1.650 por Mercado Pago y $ 1.650 en efectivo con recibido $ 2.000
- **THEN** quedan una venta de $ 3.300, dos líneas y dos pagos, y la respuesta trae `total_cents: 330000`, `change_cents: 35000` y `already_registered: false`

#### Scenario: Falla a mitad de camino
- **WHEN** una venta se rechaza por cualquier motivo y después se registra otra en el mismo local
- **THEN** de la primera no queda ninguna fila y la segunda recibe el número siguiente, sin saltos

#### Scenario: Dos ventas en la misma transacción
- **WHEN** se llama dos veces seguidas a la RPC con ventas distintas dentro de una transacción
- **THEN** las dos se registran

### Requirement: Reintento con el mismo id
Si ya existe una venta con el `id` del payload y el mismo contenido, `register_sale` MUST devolverla con `already_registered: true`, sin crear ni modificar nada (RN-OF-01). La búsqueda MUST hacerse antes que cualquier control de caja, producto o medio. Dos llamadas simultáneas con el mismo `id` MUST dejar una sola venta y devolver el mismo número. Antes de responder `VT-E06` o ante un choque de clave primaria, la RPC MUST volver a buscar el `id`.

#### Scenario: Reintento simple
- **WHEN** se llama dos veces con el mismo payload
- **THEN** hay una sola venta, las dos respuestas traen el mismo `sale_number` y el contador del local avanzó uno

#### Scenario: Reintentos simultáneos
- **WHEN** llegan varias llamadas a la vez con el mismo payload, por conexiones distintas
- **THEN** todas responden bien con el mismo `sale_number` y la venta siguiente recibe el número inmediato

#### Scenario: La configuración cambió después de registrar
- **WHEN** se reintenta una venta registrada con su caja ya cerrada, o con un producto o un medio desactivados después
- **THEN** devuelve la venta existente

#### Scenario: Reintento con otra caja
- **WHEN** la venta entró en la caja A y el reintento trae la caja B del mismo local
- **THEN** devuelve la venta existente, con `cash_session_id` de A

#### Scenario: Cierre entre el registro y el reintento
- **WHEN** un reintento no encuentra la venta, y antes de mirar la caja otra conexión la registra y la caja se cierra
- **THEN** devuelve la venta existente y no `VT-E06`

#### Scenario: Venta anulada
- **WHEN** se reintenta una venta que ya fue anulada
- **THEN** la devuelve con `status: "voided"` y no crea otra

### Requirement: Mismo id con otro contenido
Si el `id` ya existe y difiere el local, el total, alguna línea o algún pago, `register_sale` MUST fallar con `hint = 'VT-E12'` y dejar intacta la venta existente. La comparación SHALL ignorar `cash_session_id`, `sold_at`, el nombre actual del producto y el orden de los pagos, y SHALL comparar los textos normalizados. El detalle SHALL traer el `sale_number` de la venta existente solo si quien llama puede verla.

#### Scenario: Producto agregado después
- **WHEN** se reenvía una venta registrada con una línea más y el total nuevo
- **THEN** falla con `VT-E12`, el detalle trae el número de la venta y la venta no cambió

#### Scenario: Pago distinto por el mismo total
- **WHEN** se reenvía con el mismo total pagado por otro medio
- **THEN** falla con `VT-E12`

#### Scenario: Diferencias que no cuentan
- **WHEN** se reenvía con los pagos en otro orden, espacios de más en una referencia y el producto renombrado en el catálogo
- **THEN** devuelve la venta existente

#### Scenario: Id de una venta ajena
- **WHEN** se usa el `id` de una venta de otro comercio
- **THEN** falla con `VT-E12` sin detalle

### Requirement: Caja abierta del local
La sesión de caja MUST existir en `p_location_id` y ser visible para quien llama; si no, `VT-E01`. Si está cerrada, `VT-E06`, también cuando se cierra mientras la venta se registra.

#### Scenario: Caja cerrada
- **WHEN** se registra una venta nueva con una caja cerrada
- **THEN** falla con `VT-E06` y no queda nada guardado

#### Scenario: Caja de otro local
- **WHEN** se registra con `p_location_id` L1 y una caja abierta de L2
- **THEN** falla con `VT-E01`

### Requirement: Validación de líneas y datos congelados
Cada línea `product` SHALL guardar la descripción, la categoría, el precio de lista, el costo y su base vigentes (RN-VT-07), y cada línea `manual` su descripción. La RPC MUST rechazar, con `line_no` en el detalle: cantidad ≤ 0, o fraccionaria en un ítem manual o un producto por unidad (`VT-E03`); precio ≤ 0, descripción manual vacía después de normalizar, o `price_source: "catalog"` en un producto sin precio de lista (`VT-E04`); producto inexistente, inactivo o de otro comercio (`VT-E05`). Un total igual a 0 o fuera de rango SHALL dar `VT-E03`. Sin líneas SHALL fallar con `VT-E02`, y con un total distinto a la suma de las líneas con `VT-E07`, controlado antes que los pagos. Un precio cobrado distinto al de lista (RN-PC-06) y un stock negativo (RN-ST-08) MUST NOT bloquear la venta.

#### Scenario: Datos congelados
- **WHEN** se vende un producto y después cambian su nombre, categoría, precio y costo
- **THEN** la línea conserva los del momento de la venta

#### Scenario: Precio cambiado durante la venta
- **WHEN** llega una línea `catalog` a $ 1.500 y el precio de lista ya es $ 1.700
- **THEN** la venta se registra con `unit_price` 1500 y `list_price` 1700

#### Scenario: Precio puesto en el mostrador
- **WHEN** llega una línea `set_at_sale` de un producto sin precio de lista
- **THEN** se registra con `list_price` NULL y `price_source` `set_at_sale`

#### Scenario: Cantidades
- **WHEN** se venden 1,5 de un producto por kilo a $ 19,99, y aparte 1,5 de un producto por unidad
- **THEN** la primera línea da $ 29,99 y la segunda venta falla con `VT-E03`

#### Scenario: Producto no disponible
- **WHEN** la segunda línea es de un producto inactivo, inexistente o de otro comercio
- **THEN** falla con `VT-E05` y `line_no: 2`

#### Scenario: Total manipulado
- **WHEN** las líneas suman $ 3.300 y llegan `total_cents` y pagos por $ 3.000
- **THEN** falla con `VT-E07`

### Requirement: Validación de pagos
La RPC SHALL aplicar las reglas de `validatePayments` con los medios reales del comercio y los mismos códigos: `PA-E01` (no suman el total o no hay pagos), `PA-E02`, `PA-E03`, `PA-E04`, `PA-E05` (medio inexistente, inactivo, ajeno o de otro tipo), `PA-E06` y `PA-E07`. Los casos de prueba de la RPC y de `checkSalePayload` MUST ser los mismos, y un test SHALL verificarlo.

#### Scenario: Cada código de pago
- **WHEN** se llama a la RPC directamente con un payload que viola una sola regla de cobro, una vez por cada código
- **THEN** falla con ese código y no queda nada guardado

#### Scenario: Fiado con cliente
- **WHEN** se paga con "Fiado (libreta)" y la referencia "  Marta "
- **THEN** el pago guarda `reference` "Marta" y `change_cents` es 0

#### Scenario: Tabla de casos desincronizada
- **WHEN** un caso cambia en la tabla de pgTAP y no en la de Vitest
- **THEN** el test de `tests/tooling` falla

### Requirement: Conversión exacta de centavos y milésimas
La RPC SHALL convertir los centavos a `numeric(14,2)` y las milésimas a `numeric(12,3)` sin coma flotante y sin redondear. Un valor que no es entero MUST rechazarse.

#### Scenario: Extremos
- **WHEN** se registran ventas con montos de 1 centavo y de `MAX_CENTS`, y una cantidad de 1 milésima de un producto por kilo
- **THEN** quedan guardados exactos

#### Scenario: Centavos con decimales
- **WHEN** se llama a la RPC con `total_cents: 12.5`
- **THEN** falla y no se guarda nada

### Requirement: Hora de la venta
Si `sold_at` difiere de la hora del servidor en 10 minutos o menos, la venta SHALL guardarla y `sales.device_sold_at` queda en NULL. Si difiere en más, para adelante o para atrás, `sold_at` SHALL ser la hora del servidor y `device_sold_at` la recibida (RN-OF-02). Las líneas SHALL llevar el mismo `sold_at` que la venta.

#### Scenario: Borde de los 10 minutos
- **WHEN** llegan ventas con `sold_at` a −10 min, −10 min 1 s, +10 min y +10 min 1 s del servidor
- **THEN** la primera y la tercera conservan su hora con `device_sold_at` NULL, y las otras dos usan la del servidor y guardan la recibida

### Requirement: Acceso al registro de ventas
Solo `authenticated` SHALL poder ejecutar `register_sale`. La RPC MUST respetar RLS: registra quien tiene acceso al local, con el comercio activo y a su propio nombre. Las funciones de apoyo en `private` MUST NOT tener más privilegios que los que la RPC necesita.

#### Scenario: Cualquier rol del local
- **WHEN** registran una venta el `owner`, un `manager` y un `employee` del local
- **THEN** las tres se guardan con `created_by` de cada uno

#### Scenario: Empleado de otro local o de otro comercio
- **WHEN** alguien sin acceso a L1 registra con la caja de L1
- **THEN** falla con `VT-E01` y no se guarda nada

#### Scenario: Comercio suspendido
- **WHEN** un miembro de un comercio suspendido registra una venta nueva
- **THEN** falla con `42501` y no se guarda nada

#### Scenario: Sin sesión
- **WHEN** `anon` o `service_role` llaman a la RPC
- **THEN** reciben `42501`

### Requirement: Server Action registerSale
`src/features/pos` SHALL exponer la Server Action `registerSale(locationId, payload)`, que devuelve `ActionResult<RegisteredSale>`. SHALL, en orden: exigir acceso al local con `requireLocationContext`, validar la forma con `salePayloadSchema`, revalidar con `checkSalePayload` y los medios del comercio, llamar a `register_sale` y validar su respuesta. Un error de `checkSalePayload` MUST devolverse sin llamar a la RPC, salvo `PA-E05` y `PA-E06`, que MUST seguir a la RPC porque la venta pudo haberse registrado antes de que cambiara el medio.

#### Scenario: Payload inválido
- **WHEN** llega un payload con una clave de más o con el total manipulado
- **THEN** devuelve el error de dominio sin llamar a la RPC

#### Scenario: Medio desactivado en un reintento
- **WHEN** se reintenta una venta ya registrada y su medio está inactivo
- **THEN** la acción llama a la RPC y devuelve la venta existente

#### Scenario: Venta registrada
- **WHEN** la RPC responde bien
- **THEN** devuelve `ok` con id, número, estado, hora, total, vuelto y `alreadyRegistered`, con los montos en centavos enteros

### Requirement: Traducción de errores del registro
Una función pura SHALL traducir los errores de la RPC: un `hint` `VT-E*` o `PA-E*` del catálogo da ese código; `42501` da `VT-E14`; cualquier otra falla, incluidos red, tiempo agotado y una respuesta que no valida, da `VT-E13`. El mensaje MUST salir de `DOMAIN_ERROR_MESSAGES` y los `details` MUST limitarse a claves permitidas. Ni la respuesta ni los logs MUST contener texto de la base, el payload ni la referencia de un pago.

#### Scenario: Código en el hint
- **WHEN** la RPC falla con `hint` `VT-E05` y detalle `{"line_no": 2}`
- **THEN** devuelve `VT-E05` con el mensaje del catálogo y `details: { line_no: 2 }`

#### Scenario: Resultado desconocido
- **WHEN** se corta la conexión con la base o vence el tiempo
- **THEN** devuelve `VT-E13` y el log lleva solo el tipo de error, el código y la restricción

#### Scenario: Texto que no tiene que salir
- **WHEN** la base falla con un mensaje o un detalle que incluyen la referencia "Marta"
- **THEN** "Marta" no aparece en la respuesta ni en el log

#### Scenario: Hint o detalle inesperados
- **WHEN** el `hint` no es un código del catálogo o el detalle no es JSON
- **THEN** no lanza: devuelve `VT-E13` en el primer caso y el código sin `details` en el segundo

