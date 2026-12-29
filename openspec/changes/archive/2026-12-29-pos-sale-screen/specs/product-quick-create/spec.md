## MODIFIED Requirements

### Requirement: Poner el precio a un producto encontrado sin precio
Cuando el flujo de origen encuentra un producto sin precio y necesita uno (la venta, RN-PC-01; o la pantalla "Productos"), la hoja SHALL abrirse en modo "Poné el precio" (`mode="price"`, con el producto) para cualquier rol, se haya encontrado el producto por código o por nombre: muestra el nombre (y el código si hubo lectura; sin lectura, `scan` es `null`), pide solo el precio ("Precio por kilo" si el producto es `kg`) y guarda con `setInitialSalePrice` por el id del producto. MUST NOT ofrecer cambiar nombre, marca ni unidad. Si otra persona le puso precio en el medio (`CA-E08`), la hoja MUST volver a leer el producto por id con `findProductById` (vista básica, los tres roles), avisar "Otra persona ya le puso precio." y terminar con ese producto y su precio actual; si no se puede releer, la hoja MUST quedar abierta con el aviso y sin poder guardar (no se cierra con el producto viejo, que diría "Sin precio"). Con origen `sale`, la hoja MUST ofrecer también "Vender como ítem manual" y, si el guardado falla por cualquier motivo que no sea un precio inválido ni `CA-E08`, "Vender igual a $ …" con el precio escrito, sin guardarlo; en `CA-E08` sin relectura, MUST dejar vender igual con el precio escrito. `onDone` MUST decir cómo terminó (`priceResult`: `"saved"`, `"taken"` si lo puso otra persona o `"not_saved"`) y el precio escrito. Con otro origen MUST NOT aparecer ninguna de las dos opciones. `setInitialSalePrice` MUST rechazar con `CA-E06` (sin llamar a la RPC) un producto desactivado.

#### Scenario: Empleado pone el primer precio
- **WHEN** el `employee` abre la hoja en modo precio para un producto sin precio y guarda $ 900,00
- **THEN** se llama a `setInitialSalePrice` y `onDone` recibe el producto con 90000 centavos

#### Scenario: Primer precio de un producto por peso
- **WHEN** se abre el modo precio para un producto `kg` sin precio
- **THEN** el campo se llama "Precio por kilo" y no hay campos de nombre, marca ni unidad

#### Scenario: Otra persona ya lo puso
- **WHEN** `setInitialSalePrice` responde `CA-E08` (con o sin código leído)
- **THEN** la hoja relee el producto por id y termina con él, su precio actual y el aviso "Otra persona ya le puso precio."

#### Scenario: Otra persona ya lo puso y no se puede releer
- **WHEN** `setInitialSalePrice` responde `CA-E08` y la relectura falla
- **THEN** la hoja sigue abierta con "Otra persona ya le puso precio." y "Guardar" deshabilitado

#### Scenario: Producto desactivado
- **WHEN** se llama a `setInitialSalePrice` con un producto desactivado
- **THEN** responde `CA-E06` y no se llama a la RPC

#### Scenario: Un primer precio de $0 está bloqueado
- **WHEN** en la hoja (alta o modo "Poné el precio", también "Precio por kilo") la persona escribe 0 y toca "Guardar"
- **THEN** el campo muestra "El precio tiene que ser mayor a $0." y no se llama a `createProduct` ni a `setInitialSalePrice`; con un precio mayor a $0 guarda; en el alta, un precio vacío fuera de la venta sigue permitido. En el servidor, `setInitialSalePrice` (cualquier rol) y `createProduct` del `employee` rechazan `salePriceCents` 0 con `CA-E01` y el mismo texto en `fieldErrors.salePriceCents`, sin llamar a la RPC ni escribir; `createProduct` del `owner` y el `manager` en el catálogo de C-09 no cambia

#### Scenario: Poner precio a un producto encontrado por nombre
- **WHEN** el `employee` busca por nombre un producto activo sin precio (que puede no tener código), toca "Poner precio" y guarda $ 2.300,00
- **THEN** la hoja abre en modo precio sin código, se llama a `setInitialSalePrice` con el id del producto y la tarjeta muestra $ 2.300,00 sin "Poner precio"

#### Scenario: Vender igual si no se pudo guardar
- **WHEN** en la venta se escribe $ 1.200,00 y el guardado falla por la red
- **THEN** aparece "Vender igual a $ 1.200,00" y, al tocarlo, `onDone` recibe `priceResult: "not_saved"` y 120000 centavos

#### Scenario: Ítem manual desde el modo precio
- **WHEN** la hoja se abre en modo precio con origen `sale`
- **THEN** aparece "Vender como ítem manual", también si el producto se eligió por nombre; con origen `catalog` no aparece
