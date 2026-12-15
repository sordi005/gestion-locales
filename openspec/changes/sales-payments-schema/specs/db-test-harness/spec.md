## ADDED Requirements

### Requirement: Fixtures de medios de pago y ventas
El esquema `tests` SHALL exponer helpers llamados como `postgres`, con `INSERT` comunes (corren los triggers reales):

- `tests.payment_method_of(org uuid, method_name text default 'Efectivo') returns uuid`: el medio con ese nombre; si no existe, lanza un error que lo nombra.
- `tests.create_sale(session uuid, amount numeric default 1000, method_name text default 'Efectivo', seller uuid default null, sold_at timestamptz default now()) returns uuid`: una venta completa en esa sesión, con una línea manual y un pago por el total. Con `seller` NULL, vende quien abrió la caja.

`000-setup-tests-hooks.sql` MUST verificar con `has_function` que existen y `010-tests-helpers.test.sql` MUST probar su comportamiento.

#### Scenario: Venta en una línea
- **WHEN** un test llama `tests.create_sale(S, 2500)` y fuerza las restricciones diferidas
- **THEN** existe una venta `completed` de $ 2.500 con una línea y un pago en efectivo, sin errores

#### Scenario: Medio inexistente
- **WHEN** un test llama `tests.payment_method_of(A, 'Cheque')`
- **THEN** lanza un error que nombra el medio
