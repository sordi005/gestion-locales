## MODIFIED Requirements

### Requirement: Historial de precios del producto
La ficha del producto SHALL mostrar a `owner` y `manager` los últimos 20 cambios de `price_changes` de ese producto, del más nuevo al más viejo, con fecha y hora local (`formatLocalDateTime`), precio anterior ("—" si no había) y nuevo con `formatArs`, origen en castellano (`manual` → "Cambio manual", `quick_create` → "Alta rápida", `bulk_update` → "Actualización masiva", `bulk_revert` → "Reversión", `catalog_import` → "Importación", `sale_counter` → "Puesto en la venta") y quién lo hizo (nombre del perfil si es visible; si no, "Otra persona"; sin usuario, "Sistema"). El historial MUST leerse solo para esos roles y MUST NOT cruzar al cliente de un `employee`. El historial completo y la reversión son de C-53.

#### Scenario: Historial después de dos cambios
- **WHEN** el `owner` cambia el precio dos veces y abre la ficha
- **THEN** ve las dos filas `Cambio manual` arriba, con su nombre, antes del alta

#### Scenario: Perfil no visible
- **WHEN** el `manager` ve un cambio hecho por alguien cuyo perfil RLS no le deja leer
- **THEN** la fila dice "Otra persona"

#### Scenario: Precio $ 0 corregido en la venta
- **WHEN** un empleado corrigió un $ 0 a $ 850,00 desde la venta y el `owner` abre la ficha
- **THEN** ve la fila "Puesto en la venta" de $ 0,00 a $ 850,00
