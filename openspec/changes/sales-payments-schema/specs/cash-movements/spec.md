## MODIFIED Requirements

### Requirement: Movimientos de efectivo de una sesión
La base SHALL tener `public.cash_movements` (`id`, `organization_id`, `location_id`, `cash_session_id`, `type`, `amount`, `description`, `expense_category`, `supplier_id`, `purchase_id`, `sale_id`, `occurred_at`, `status` `registered|voided`, `voided_at`, `voided_by`, `void_reason`, `created_at`, `created_by`) para el efectivo del cajón que no viene de ventas (RN-CJ-04, RN-CJ-05). `type` MUST ser uno de `expense`, `supplier_payment`, `withdrawal`, `deposit`, `refund`; `amount` MUST ser `numeric(14,2)` mayor que 0 (el signo lo da el tipo: solo `deposit` suma). Las ventas en efectivo MUST NOT generar movimientos (DD-14). La FK compuesta `(cash_session_id, location_id, organization_id) → cash_sessions` MUST impedir colgar un movimiento de la sesión de otro local o comercio, y `(supplier_id, organization_id) → suppliers (id, organization_id)` MUST impedir usar un proveedor ajeno. La FK compuesta `(sale_id, location_id, organization_id) → sales` MUST impedir una devolución de una venta inexistente, de otro local o de otro comercio. `purchase_id` queda sin FK hasta C-31.

#### Scenario: Monto no positivo
- **WHEN** se inserta un movimiento con `amount = 0` o negativo
- **THEN** la inserción falla por un CHECK

#### Scenario: Proveedor de otro comercio
- **WHEN** un usuario de A inserta un `supplier_payment` con un proveedor de B
- **THEN** la inserción falla por la FK compuesta

#### Scenario: Devolución de una venta inexistente
- **WHEN** se inserta un `refund` con un `sale_id` que no es una venta
- **THEN** la inserción falla por la FK compuesta

#### Scenario: Devolución de una venta de otro local
- **WHEN** se inserta en la caja de L1 un `refund` de una venta de L2
- **THEN** la inserción falla por la FK compuesta
