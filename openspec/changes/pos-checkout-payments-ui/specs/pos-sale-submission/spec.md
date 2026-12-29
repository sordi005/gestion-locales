## ADDED Requirements

### Requirement: Guardar el envío antes de mandarlo
Al confirmar, la pantalla SHALL armar el payload una sola vez con `buildSalePayload` y guardarlo en el dispositivo **antes** de llamar a `registerSale`. Si otra pestaña tomó la venta o se cerró la sesión, MUST NOT mandarla. Si no se puede guardar, SHALL mandarla igual y mantener el aviso de que la venta no queda guardada. Un segundo toque en "Confirmar" MUST NOT mandar otra venta. El payload MUST NOT aparecer en un log ni en una URL.

#### Scenario: Doble toque
- **WHEN** se toca "Confirmar" dos veces seguidas
- **THEN** se hace un solo envío

#### Scenario: Otra pestaña tomó la venta
- **WHEN** se confirma y al guardar se descubre que la venta es de otra pestaña
- **THEN** no se manda nada y se ve el aviso de C-19

#### Scenario: No se puede guardar
- **WHEN** el almacenamiento del dispositivo falla al confirmar
- **THEN** la venta se manda igual y el aviso sigue a la vista

### Requirement: Sin conexión no se manda
Si el indicador no está en línea, al confirmar la pantalla SHALL comprobar que el servidor contesta. Si no contesta, MUST NOT mandar ni guardar un envío, MUST decir que no hay conexión y que la venta no se mandó, y SHALL seguir en el cobro con los mismos pagos.

#### Scenario: Confirmar sin internet
- **WHEN** no hay red y se confirma un cobro
- **THEN** se ve que no se mandó, los pagos siguen cargados y se puede volver al carrito

### Requirement: No se sabe si la venta se registró
Ante `VT-E13`, un error de red o 15 segundos sin respuesta, la pantalla MUST decir que no se sabe si la venta se registró y MUST NOT mostrarla como registrada ni como rechazada (RN-OF-04). El carrito MUST quedar bloqueado y "Reintentar" MUST mandar el mismo payload, con el mismo `id` y el mismo `sold_at` (DD-31). Si el envío anterior sigue sin terminar y está guardado, "Reintentar" SHALL recargar la página. Una respuesta tardía que confirma la venta MUST aceptarse; un rechazo de un intento anterior MUST ignorarse.

#### Scenario: Se perdió la respuesta
- **WHEN** la venta se registra, la respuesta se pierde y se toca "Reintentar"
- **THEN** se ve registrada con su número y en la base hay una sola venta

#### Scenario: Envío colgado
- **WHEN** pasan 15 segundos sin respuesta, el envío sigue abierto y se toca "Reintentar"
- **THEN** la página se recarga y la venta se vuelve a mandar con el mismo `id`

#### Scenario: Respuesta tardía
- **WHEN** a los 20 segundos llega la confirmación del primer envío
- **THEN** la pantalla pasa a venta registrada

### Requirement: Retomar un envío al abrir la pantalla
Si al abrir hay un envío guardado sin respuesta definitiva, la pantalla SHALL mostrarlo en lugar del carrito y mandarlo una vez sola con su caja original. MUST NOT ofrecer "Empezar de nuevo" por antigüedad. Si no hay caja abierta, el panel SHALL decir que hay una venta esperando.

#### Scenario: Recarga con la respuesta pendiente
- **WHEN** se recarga la página mientras se manda una venta que el servidor ya registró
- **THEN** al abrir se ve registrada, sin duplicarse y sin tocar nada

#### Scenario: Se venció la sesión
- **WHEN** la sesión vence al confirmar y la persona vuelve a ingresar
- **THEN** al abrir Vender se retoma el mismo envío

### Requirement: Rechazos de la venta
Un rechazo SHALL mostrar su mensaje en castellano y dejar corregir con el mismo `id`. Un `PA-E*` MUST dejar en el cobro, con el error en su pago si trae `index`; `PA-E05` MUST además releer los medios. Un `VT-E02`, `VT-E03`, `VT-E04`, `VT-E05` o `VT-E07` MUST volver al carrito con la línea de `line_no` seleccionada, si viene. `VT-E14` MUST conservar la venta. Si antes hubo un envío sin respuesta, el mensaje MUST decir que la venta puede haberse registrado, y el estado incierto MUST conservarse hasta una respuesta definitiva.

#### Scenario: Producto desactivado durante la venta
- **WHEN** la respuesta es `VT-E05` con `line_no: 2`
- **THEN** se ve el carrito con la segunda línea seleccionada y el mensaje

#### Scenario: Medio desactivado
- **WHEN** la respuesta es `PA-E05`
- **THEN** se releen los medios y se puede elegir otro sin perder el carrito

#### Scenario: Rechazo después de un envío sin respuesta
- **WHEN** el primer envío quedó sin respuesta y el reintento da `PA-E05`
- **THEN** el mensaje dice que puede haberse registrado, y al corregir y mandar otra vez va el mismo `id`

### Requirement: La venta ya estaba registrada con otros datos
Ante `VT-E12`, la pantalla SHALL decir que la venta ya se registró y no cambió, con su número si viene, y ofrecer solo "Empezar otra venta", que MUST borrar el envío guardado y cambiar el `id`.

#### Scenario: Con número
- **WHEN** la respuesta es `VT-E12` con `sale_number: 57`
- **THEN** se ve "N.º 57" y "Empezar otra venta" deja un carrito vacío con otro `id`

### Requirement: La caja se cerró durante el cobro
Ante `VT-E06` o `VT-E01`, la pantalla SHALL releer la caja del local. Sin caja abierta MUST llevar a abrirla con vuelta a Vender. Con otra caja abierta MUST ofrecer "Registrar en la caja nueva", que manda el mismo payload cambiando solo la caja (DD-41), y MUST NOT hacerlo sin que la persona lo toque.

#### Scenario: Caja cerrada desde otro aparato
- **WHEN** otra persona cierra la caja durante el cobro, se confirma, se abre una caja nueva y se toca "Registrar en la caja nueva"
- **THEN** la venta entra en la caja nueva, con el mismo `id` y la misma hora de cobro

#### Scenario: Ya había entrado en la caja anterior
- **WHEN** la venta se registró, se perdió la respuesta, la caja se cerró y se retoma el envío
- **THEN** se ve registrada con su número y no se ofrece la caja nueva

### Requirement: Dejar una venta sin confirmar
Con un envío sin respuesta, "Dejarla y empezar otra" SHALL aparecer recién después de un reintento que tampoco tuvo respuesta. MUST pedir confirmación, con el foco en seguir esperando, y decir que la venta puede haber quedado registrada, con su hora y su total. Ninguna otra acción MUST empezar otra venta mientras el estado sea incierto.

#### Scenario: Primer intento sin respuesta
- **WHEN** el primer envío queda sin respuesta
- **THEN** se ve "Reintentar" y no se ofrece dejarla

#### Scenario: Segundo intento sin respuesta
- **WHEN** el reintento tampoco tiene respuesta y se confirma "Dejarla y empezar otra"
- **THEN** queda un carrito vacío con otro `id` y sin envío guardado
