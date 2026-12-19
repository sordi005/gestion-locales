## MODIFIED Requirements

### Requirement: Payload determinístico, serializable y listo para reintentar
Para las mismas entradas (`cart`, `checkout`, `methods`, `cashSessionId`, `now`) `buildSalePayload` SHALL devolver payloads iguales y con el mismo texto JSON. El payload SHALL sobrevivir sin cambios a `JSON.stringify`/`JSON.parse` y a `structuredClone` (IndexedDB). El payload armado al confirmar es la **unidad de reintento**: un reintento (corte de red, `VT-E13`, cola de la Etapa 1) MUST reenviar ese mismo payload, con el mismo `id` y el mismo `sold_at`, y no volver a armarlo con otro instante (DD-31; lo cumplen C-20 y C-34). Única excepción: tras `VT-E06`, con una caja nueva abierta, el reintento MUST reemplazar solo `cash_session_id` por el de esa caja, con `withCashSession(payload, cashSessionId)`, y conservar todo lo demás. `withCashSession` SHALL ser pura, no modificar el payload recibido y lanzar `RangeError` si `cashSessionId` no tiene forma de UUID.

#### Scenario: Dos armados iguales
- **WHEN** se llama dos veces `buildSalePayload` con las mismas entradas
- **THEN** los resultados son iguales (`toEqual`) y `JSON.stringify` da el mismo texto

#### Scenario: Ida y vuelta
- **WHEN** un payload armado pasa por `JSON.parse(JSON.stringify(p))` y por `structuredClone(p)`
- **THEN** los dos son iguales al original y siguen pasando `salePayloadSchema`

#### Scenario: Reintento con una caja nueva
- **WHEN** se llama `withCashSession(p, otraCaja)` con un payload válido
- **THEN** el resultado es igual a `p` salvo `cash_session_id`, sigue pasando `salePayloadSchema` y `p` no cambió

#### Scenario: Caja con forma inválida
- **WHEN** se llama `withCashSession(p, "caja-1")`
- **THEN** lanza `RangeError`

### Requirement: Esquema Zod del payload
`sale-payload.ts` SHALL exportar `salePayloadSchema` (Zod 4, objetos estrictos: una clave de más no valida), del que sale el tipo `SalePayload`, para que C-16 valide la entrada externa de la Server Action (regla dura 3). El esquema SHALL controlar la **forma**: `version` igual a `1`; `id` que cumple `isUuidV7`; `cash_session_id`, `product_id` y `payment_method_id` con forma de UUID según `z.guid()`, sin exigir versión ni variante RFC (los ids del seed no la cumplen y la base los acepta); `sold_at` ISO 8601 con zona; montos enteros entre `0` y `MAX_CENTS`; cantidades enteras entre `0` y `MAX_QUANTITY_MILLI`; `line_no` de `1` a `n` sin saltos y en orden; entre 1 y `MAX_SALE_ITEMS` (500) líneas y entre 1 y `MAX_SALE_PAYMENTS` (10) pagos; `description` de hasta 120 caracteres; `reference` de hasta 100 o `null`; `price_source` en `"catalog"` o `"set_at_sale"` en toda línea de producto (y ausente en las manuales); `method_kind` dentro de `PAYMENT_METHOD_KINDS`, con `cash_received_cents` solo en efectivo y `reference` solo en los demás. Las reglas de negocio (cantidades y montos `> 0`, sumas, referencias exigidas) MUST quedar para `checkSalePayload`, que devuelve el código de dominio preciso.

#### Scenario: Payload armado válido
- **WHEN** se pasa por `salePayloadSchema.safeParse` un payload de `buildSalePayload`
- **THEN** `success` es `true` y el dato es igual al de entrada

#### Scenario: Formas inválidas
- **WHEN** se pasa un payload con una clave de más, con `id` UUID v4, con `total_cents: 12.5`, con `quantity_milli: -1000`, con `line_no` `1` y `3`, con `version: 2`, con `items: []`, con un pago `cash` con `reference`, con un pago `debit_card` con `cash_received_cents`, con una línea de producto sin `price_source` y con `price_source: "manual"`
- **THEN** cada uno da `success: false`

#### Scenario: Ceros con forma válida
- **WHEN** se pasa un payload con forma correcta pero `quantity_milli: 0` en una línea
- **THEN** el esquema lo acepta y `checkSalePayload` lo rechaza con `VT-E03`

#### Scenario: Ids del seed
- **WHEN** se pasa un payload válido con `cash_session_id` `00000000-0000-4000-e300-000000000101` y `product_id` `00000000-0000-4000-f000-000000000001`
- **THEN** `success` es `true`

#### Scenario: Id de la base mal formado
- **WHEN** se pasa un payload con `product_id: "P1"`
- **THEN** `success` es `false`
