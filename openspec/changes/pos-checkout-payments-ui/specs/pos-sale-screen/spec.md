## ADDED Requirements

### Requirement: Datos del cobro en la pantalla de venta
Con la caja abierta, la página SHALL entregar a la pantalla el `id` de la sesión de caja y los medios de pago activos del comercio, leídos con la sesión de la persona. MUST NOT entregar montos de la caja. Si los medios no se pueden leer, la página MUST fallar con su error y MUST NOT mostrar un cobro sin medios. Al releer la página, el carrito y los pagos cargados MUST conservarse; un pago cuyo medio ya no está activo MUST señalarse.

#### Scenario: Lo que cruza al cliente
- **WHEN** un `employee` abre Vender con la caja abierta
- **THEN** la pantalla recibe el `id` de la caja y los medios activos, y ningún monto de la caja

#### Scenario: Medio desactivado
- **WHEN** el dueño desactivó "Crédito"
- **THEN** no aparece en el cobro
