## MODIFIED Requirements

### Requirement: El `employee` solo hace alta rápida y pone el precio inicial
Un trigger `BEFORE INSERT OR UPDATE` sobre `products` (`private.guard_employee_product_write()`, `security invoker`, primero entre los `BEFORE` de la tabla) SHALL aplicar, cuando `private.org_role(organization_id) = 'employee'`, estas reglas (RN-CA-05, RN-PC-01, RBAC 03):
- en INSERT, `reference_cost`, `reference_cost_source`, `preferred_supplier_id`, `quick_sale_position` y `quick_sale_label` MUST ser NULL (puede cargar nombre, marca, categoría, unidad, controles de stock y vencimiento y precio);
- en UPDATE, MUST poder cambiar únicamente `sale_price`, y solo si el valor anterior era NULL, o era `0` y el nuevo es mayor a 0; cualquier otra columna cambiada (comparando la fila sin `sale_price`, `sale_price_updated_at`, `reference_cost_updated_at` ni `updated_at`) o un producto que ya tenía un precio mayor a 0 MUST rechazarse con `42501` y un mensaje en español.
Para `owner`, `manager` y escrituras sin usuario (`postgres`, `service_role`, seed) el trigger MUST NOT restringir nada. La regla MUST valer igual por la RPC de precio inicial y por un `UPDATE` directo de la API.

#### Scenario: Alta rápida con precio desde la venta
- **WHEN** el `employee` de A inserta un producto con nombre y `sale_price = 1500` y le agrega un código
- **THEN** ambos inserts se aceptan

#### Scenario: Alta rápida con datos de administración
- **WHEN** el `employee` de A inserta un producto con `reference_cost`, con `preferred_supplier_id` o con `quick_sale_position`
- **THEN** cada insert se rechaza con `42501`

#### Scenario: Precio inicial por UPDATE directo
- **WHEN** el `employee` de A ejecuta `update products set sale_price = 900 where id = <producto sin precio>`
- **THEN** afecta 1 fila y el producto queda con precio 900

#### Scenario: Cambiar un precio existente
- **WHEN** el `employee` de A ejecuta `update products set sale_price = 1000` sobre un producto que ya tiene precio
- **THEN** la base responde `42501` y el precio no cambia

#### Scenario: Cambiar otra columna junto con el precio inicial
- **WHEN** el `employee` de A pone precio a un producto sin precio y en la misma sentencia le cambia el nombre, o desactiva un producto
- **THEN** la base responde `42501`

#### Scenario: El dueño no tiene la restricción
- **WHEN** el `owner` de A cambia el precio y el nombre de un producto que ya tenía precio
- **THEN** la actualización se acepta

#### Scenario: Corregir un precio en $ 0
- **WHEN** el `employee` de A ejecuta `update products set sale_price = 900` sobre un producto con `sale_price = 0`
- **THEN** afecta 1 fila y el producto queda con precio 900

#### Scenario: Sacar el $ 0 sin poner un precio
- **WHEN** el `employee` de A pasa a NULL el precio de un producto con `sale_price = 0`
- **THEN** la base responde `42501` y el precio sigue en 0
