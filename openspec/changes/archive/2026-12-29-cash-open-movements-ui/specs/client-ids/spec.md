## ADDED Requirements

### Requirement: Id de movimiento de caja generado en el cliente
`src/shared/lib/ids.ts` SHALL exportar `newCashMovementId(options?: { now?: number; random?: Uint8Array }): string`, que devuelve un UUID versión 7 con el mismo formato y las mismas garantías que `newSaleId`. Es la llave para reintentar la carga de un movimiento de caja sin duplicarlo: el cliente MUST generarlo una vez por movimiento, al abrir el formulario, y MUST reutilizarlo en cada reintento.

#### Scenario: Formato reconocible
- **WHEN** se llama `newCashMovementId()` y el resultado pasa por `isUuidV7`
- **THEN** da `true`

#### Scenario: Determinístico con azar fijo
- **WHEN** se llama dos veces con el mismo `now` y los mismos 16 bytes de `random`
- **THEN** devuelve el mismo id las dos veces
