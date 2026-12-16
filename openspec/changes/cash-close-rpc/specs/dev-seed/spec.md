## MODIFIED Requirements

### Requirement: Caja demo para desarrollo local
`supabase/seed.sql` SHALL cargar, después del catálogo demo y con ids fijos (prefijo `e300`): en "Kiosco Demo Norte", una sesión `open` en la "Caja 1" de su local, abierta por su `employee` con $20.000, con un gasto (con descripción), un pago a un proveedor demo, un retiro y un aporte; en "Almacén Demo Sur", ninguna sesión abierta (para ver el estado "abrir caja") y tres sesiones `closed` de días distintos: una sin diferencia, una con sobrante y nota, y la última con un faltante de $300 y nota (esperado $13.000, contado $12.700). Las cerradas MUST tener ventas en efectivo y con otro medio y al menos un movimiento, y MUST cerrarse con la misma función de la base que usa `close_cash_session`, sin montos esperados escritos a mano. Cada local demo MUST tener su "Caja 1" creada por el trigger del alta, no por el seed. El seed MUST insertar con `INSERT` comunes (corren los triggers de apertura, de ventas y de movimientos). Ningún dato demo de caja MUST aparecer en `supabase/migrations/`.

#### Scenario: Base local recién reseteada
- **WHEN** se corre `supabase db reset` y luego `090-dev-seed.test.sql`
- **THEN** cada uno de los tres locales demo tiene una "Caja 1"; Norte tiene una sesión abierta de $20.000 con un movimiento `expense`, uno `supplier_payment`, uno `withdrawal` y uno `deposit`; Sur no tiene sesiones abiertas y tiene tres cerradas, con diferencia 0, positiva y −300, con sus totales por medio

#### Scenario: Próxima apertura en Sur
- **WHEN** en una transacción de prueba se abre la caja de Sur con $12.700
- **THEN** `opening_expected = 12700` y `opening_difference = 0`

#### Scenario: El empleado demo ve su caja
- **WHEN** como `employee.norte@demo.test` (con `tests.as_user` sobre su id) se consultan `cash_sessions` y `cash_movements`
- **THEN** ve la sesión abierta de Norte con sus cuatro movimientos y nada de Sur

### Requirement: Ventas demo para desarrollo local
`supabase/seed.sql` SHALL cargar, después de la caja demo y con ids fijos, cuatro ventas en la sesión abierta de "Kiosco Demo Norte", a nombre de su `employee`: una en efectivo con vuelto; una con Mercado Pago y efectivo que incluya un ítem manual y un precio puesto en el mostrador; una con "Fiado (libreta)"; y una anulada con motivo. Los medios de pago MUST salir del trigger del alta y no del seed. "Almacén Demo Sur" tiene solo las ventas de sus sesiones cerradas. Ningún dato demo MUST aparecer en `supabase/migrations/`.

#### Scenario: Base local recién reseteada
- **WHEN** se corre `supabase db reset` y luego `090-dev-seed.test.sql`
- **THEN** Norte tiene 4 ventas numeradas de 1 a 4, tres `completed` y una `voided`; todas las ventas de Sur están en sesiones cerradas, y las dos organizaciones tienen sus 7 medios

#### Scenario: El empleado demo ve sus ventas
- **WHEN** como `employee.norte@demo.test` se consultan `sales`, `sale_items` y `payments`
- **THEN** ve las de su local y nada de Sur
