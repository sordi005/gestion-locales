## MODIFIED Requirements

### Requirement: Catálogo cerrado de códigos de error de dominio
`result.ts` SHALL exportar `DOMAIN_ERROR_CODES`, la lista de solo lectura con exactamente los códigos de KB 13 §10: `VT-E01` a `VT-E14`, `PA-E01` a `PA-E07` y `CJ-E01` a `CJ-E09` (30 códigos, sin repetidos), el tipo `DomainErrorCode` derivado de esa lista, y `DOMAIN_ERROR_MESSAGES`, un registro que asigna a **cada** código un mensaje no vacío en español para mostrar al usuario. `VT-E12` SHALL significar que el `id` de la venta ya se registró con otro contenido, `VT-E13` que no se pudo confirmar si la venta se registró y reintentar es seguro, y `VT-E14` que la persona no tiene permiso para vender en ese local o la cuenta está suspendida. `CJ-E09` SHALL significar que lo cargado para cerrar la caja no es válido (contado, detalle de billetes, monto declarado por medio o nota). El mensaje de `CJ-E05` MUST decir que el conteo no coincide sin informar montos ni si falta o sobra (arqueo ciego, DD-40). El tipo `DomainError` SHALL ser `{ code: DomainErrorCode; message: string; details?: ... }` con `details` limitado a valores serializables (texto, número, booleano o `null`), y la función `domainError(code, details?)` MUST armarlo con el mensaje del catálogo. `ActionResult<T>` SHALL ser `Result<T, DomainError>`.

#### Scenario: El catálogo coincide con la KB
- **WHEN** un test compara `DOMAIN_ERROR_CODES` con la tabla de KB 13 §10 copiada en el test
- **THEN** son iguales, en el mismo orden, sin repetidos y con 30 elementos

#### Scenario: Todo código tiene mensaje
- **WHEN** se recorre `DOMAIN_ERROR_CODES`
- **THEN** cada código tiene en `DOMAIN_ERROR_MESSAGES` un texto no vacío, y `DOMAIN_ERROR_MESSAGES` no tiene claves que no estén en la lista

#### Scenario: El aviso de diferencia no la revela
- **WHEN** se lee `DOMAIN_ERROR_MESSAGES["CJ-E05"]`
- **THEN** dice que el conteo no coincide, y no tiene dígitos, el signo `$` ni las palabras "falta", "sobra" o "esperado"

#### Scenario: Armar un error de dominio
- **WHEN** se llama `domainError("PA-E01")` y `domainError("CJ-E09", { field: "counted_cash" })`
- **THEN** el primero es `{ code: "PA-E01", message: DOMAIN_ERROR_MESSAGES["PA-E01"] }` sin `details`, y el segundo trae además `details: { field: "counted_cash" }`

#### Scenario: Código desconocido en tiempo de compilación
- **WHEN** un archivo de test llama `domainError("VT-E99")` con `// @ts-expect-error`
- **THEN** el typecheck pasa (el código inexistente es un error de tipos)

### Requirement: Reconocer un código de dominio que llega de afuera
`result.ts` SHALL exportar `isDomainErrorCode(value: unknown): value is DomainErrorCode`, que da `true` solo para un texto que es exactamente uno de los códigos del catálogo. Sirve para traducir errores que vienen de una RPC o de un payload sin usar `any`.

#### Scenario: Códigos válidos e inválidos
- **WHEN** se evalúa `isDomainErrorCode` sobre `"VT-E01"`, `"VT-E14"`, `"CJ-E08"`, `"CJ-E09"`, `"vt-e01"`, `"VT-E15"`, `"IMP-E05"`, `""`, `null`, `undefined`, `7` y `{ code: "VT-E01" }`
- **THEN** solo los cuatro primeros dan `true`
