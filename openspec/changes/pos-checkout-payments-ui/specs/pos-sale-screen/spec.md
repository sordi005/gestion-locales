## ADDED Requirements

### Requirement: Datos del cobro en la pantalla de venta
Con la caja abierta, la página SHALL entregar a la pantalla el `id` de la sesión de caja y los medios de pago activos del comercio, leídos con la sesión de la persona. MUST NOT entregar montos de la caja. Si los medios no se pueden leer, la página MUST fallar con su error y MUST NOT mostrar un cobro sin medios. Al releer la página, el carrito y los pagos cargados MUST conservarse; un pago cuyo medio ya no está activo MUST señalarse.

#### Scenario: Lo que cruza al cliente
- **WHEN** un `employee` abre Vender con la caja abierta
- **THEN** la pantalla recibe el `id` de la caja y los medios activos, y ningún monto de la caja

#### Scenario: Medio desactivado
- **WHEN** el dueño desactivó "Crédito"
- **THEN** no aparece en el cobro

## MODIFIED Requirements

### Requirement: Pasar al cobro
"Cobrar" (`F9`) SHALL controlar el carrito con `checkCartForCheckout` y pasar a la fase de cobro de la misma pantalla, sin navegar (`pos-checkout-screen`). Con el carrito vacío o con total $ 0 MUST decir por qué no se puede. Abrir el cobro MUST NOT cambiar el carrito, su `id` ni registrar nada.

#### Scenario: Carrito vacío
- **WHEN** se toca `F9` sin líneas
- **THEN** se avisa que la venta no tiene productos

#### Scenario: Abrir el cobro no registra
- **WHEN** se toca "Cobrar" con 2 líneas
- **THEN** se ve el cobro, el carrito queda igual y no se llama a `registerSale`
