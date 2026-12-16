## ADDED Requirements

### Requirement: Ventas demo para desarrollo local
`supabase/seed.sql` SHALL cargar, después de la caja demo y con ids fijos, cuatro ventas en la sesión abierta de "Kiosco Demo Norte", a nombre de su `employee`: una en efectivo con vuelto; una con Mercado Pago y efectivo que incluya un ítem manual y un precio puesto en el mostrador; una con "Fiado (libreta)"; y una anulada con motivo. Los medios de pago MUST salir del trigger del alta y no del seed. "Almacén Demo Sur" queda sin ventas. Ningún dato demo MUST aparecer en `supabase/migrations/`.

#### Scenario: Base local recién reseteada
- **WHEN** se corre `supabase db reset` y luego `090-dev-seed.test.sql`
- **THEN** Norte tiene 4 ventas numeradas de 1 a 4, tres `completed` y una `voided`, Sur ninguna, y las dos organizaciones tienen sus 7 medios

#### Scenario: El empleado demo ve sus ventas
- **WHEN** como `employee.norte@demo.test` se consultan `sales`, `sale_items` y `payments`
- **THEN** ve las de su local y nada de Sur
