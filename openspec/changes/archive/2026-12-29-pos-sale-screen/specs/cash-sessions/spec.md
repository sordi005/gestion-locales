## ADDED Requirements

### Requirement: Leer la caja abierta de un local
`@/features/cash/server` SHALL exportar `readOpenCashSession(client, { organizationId, locationId })`, `server-only`, que devuelve `{ id, openedAt }` de la sesión `open` del local o `null`. MUST leer con la sesión de la persona (RLS), pedir solo esas columnas (ningún monto) y filtrar por organización y local. Si hubiera más de una, MUST devolver la última abierta. Una falla de lectura MUST lanzar: nunca se confunde con "no hay caja".

#### Scenario: Caja abierta
- **WHEN** el `employee` de Norte la pide para su local
- **THEN** recibe el id y la hora de apertura, sin montos

#### Scenario: Sin caja abierta
- **WHEN** el local solo tiene sesiones cerradas
- **THEN** devuelve `null`

#### Scenario: Falla la lectura
- **WHEN** la base responde con un error
- **THEN** la función lanza
