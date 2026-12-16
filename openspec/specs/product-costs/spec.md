# product-costs Specification

## Purpose
Define la vista con el precio y el costo vigentes de cada producto, que se congelan en la línea al vender.
## Requirements
### Requirement: Precio y costo vigentes por producto
La base SHALL tener la vista `public.product_costs` con una fila por producto y las columnas `product_id`, `organization_id`, `sale_price`, `reference_cost`, `unit_cost` (`numeric(14,2)`) y `cost_basis` (`text`). Mientras no existan compras, `unit_cost` MUST ser `reference_cost`, y `cost_basis` MUST ser `reference_cost` si hay costo y `none` si no lo hay (RN-PC-07).

#### Scenario: Producto con costo de referencia
- **WHEN** se consulta un producto con precio $ 1.500 y costo de referencia $ 900
- **THEN** `unit_cost` es `900.00` y `cost_basis` es `reference_cost`

#### Scenario: Producto sin costo
- **WHEN** se consulta un producto sin costo de referencia
- **THEN** `unit_cost` es NULL y `cost_basis` es `none`

### Requirement: La vista respeta el aislamiento
La vista MUST crearse con `security_invoker = true`, ser de solo lectura para `authenticated` y `service_role`, y no ser accesible para `anon`.

#### Scenario: Otro comercio
- **WHEN** un usuario de A consulta `product_costs`
- **THEN** ve solo los productos de A

#### Scenario: Anónimo
- **WHEN** `anon` consulta la vista
- **THEN** recibe `42501`

