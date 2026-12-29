## ADDED Requirements

### Requirement: Ayuda solo con los atajos disponibles
`hotkeyHelp` SHALL aceptar un segundo parámetro opcional con las acciones disponibles y devolver solo esas, en el orden de `HOTKEYS`; sin él, MUST devolver todas, como hoy. Las entradas de solo ayuda (`add_by_code`, `add_quantity`) SHALL filtrarse igual. Un atajo sin acción conectada MUST NOT aparecer en la ayuda ni bloquear su tecla.

#### Scenario: Venta rápida sin construir
- **WHEN** se pide la ayuda del carrito sin la acción `quick_sale`
- **THEN** no aparece `F4` y el resto mantiene su orden

#### Scenario: Sin filtro
- **WHEN** se llama `hotkeyHelp("cart")`
- **THEN** devuelve todas las entradas del carrito
