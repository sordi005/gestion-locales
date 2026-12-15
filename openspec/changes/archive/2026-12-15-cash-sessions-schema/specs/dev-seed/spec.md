## ADDED Requirements

### Requirement: Caja demo para desarrollo local
`supabase/seed.sql` SHALL cargar, después del catálogo demo y con ids fijos (prefijo `e300`): en "Kiosco Demo Norte", una sesión `open` en la "Caja 1" de su local, abierta por su `employee` con $20.000, con un gasto (con descripción), un pago a un proveedor demo, un retiro y un aporte; en "Almacén Demo Sur", ninguna sesión abierta (para ver el estado "abrir caja"). Cada local demo MUST tener su "Caja 1" creada por el trigger del alta, no por el seed. El seed MUST insertar con `INSERT` comunes (corren los triggers de apertura y de movimientos). Ningún dato demo de caja MUST aparecer en `supabase/migrations/`.

#### Scenario: Base local recién reseteada
- **WHEN** se corre `supabase db reset` y luego `090-dev-seed.test.sql`
- **THEN** cada uno de los tres locales demo tiene una "Caja 1"; Norte tiene una sesión abierta de $20.000 con un movimiento `expense`, uno `supplier_payment`, uno `withdrawal` y uno `deposit`; Sur no tiene sesiones abiertas

#### Scenario: El empleado demo ve su caja
- **WHEN** como `employee.norte@demo.test` (con `tests.as_user` sobre su id) se consultan `cash_sessions` y `cash_movements`
- **THEN** ve la sesión abierta de Norte con sus cuatro movimientos y nada de Sur
