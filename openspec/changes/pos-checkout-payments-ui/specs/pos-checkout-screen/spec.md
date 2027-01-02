## ADDED Requirements

### Requirement: Entrar al cobro y volver
"Cobrar" o `F9` SHALL abrir el cobro dentro de la pantalla de venta si el carrito tiene líneas y un total mayor que 0. Sin líneas, el botón "Cobrar" MUST verse y estar deshabilitado, y `F9` MUST avisar que la venta no tiene productos. Con un código todavía buscándose MUST NOT abrirlo y MUST avisarlo. En el cobro, las líneas MUST verse sin controles para cambiarlas. "Volver", `Esc` con el foco en el panel y el "atrás" del celular o del navegador SHALL retroceder un solo paso: con pagos no efectivos cargados MUST quitar el último y seguir en el cobro; sin ellos MUST volver al carrito, sin cambiar sus líneas ni su `id`. El cobro a medio cargar MUST NOT guardarse en el dispositivo.

#### Scenario: Volver un paso
- **WHEN** en una venta de $ 8.000 se elige Mercado Pago y se toca "Volver"
- **THEN** sigue abierto el cobro, sin Mercado Pago y con el efectivo en $ 8.000

#### Scenario: Volver al carrito
- **WHEN** se abre el cobro, no se carga ningún medio y se toca "Volver"
- **THEN** el carrito tiene las mismas líneas y el mismo `id`, y al cobrar otra vez arranca todo en efectivo

#### Scenario: "Atrás" del celular
- **WHEN** en el cobro con Mercado Pago cargado se aprieta "atrás" dos veces
- **THEN** la primera quita Mercado Pago, la segunda vuelve al carrito, y Vender sigue abierto con la misma venta

#### Scenario: Venta vacía
- **WHEN** se abre Vender sin productos cargados
- **THEN** "Cobrar" está deshabilitado y se habilita al agregar el primero

#### Scenario: Código buscándose
- **WHEN** se toca "Cobrar" mientras se busca un código en la base
- **THEN** no se abre el cobro y se avisa que hay un código buscándose

#### Scenario: Recargar en el cobro
- **WHEN** se recarga la página con el cobro abierto y sin confirmar
- **THEN** se ve el carrito con sus líneas y no se mandó ninguna venta

### Requirement: "Atrás" no interrumpe un envío
Con la venta mandándose, sin respuesta o con la caja cerrada, el "atrás" del celular o del navegador MUST NOT sacar de la pantalla, cancelar el envío ni cambiar la venta. Con una pregunta abierta en el cobro o en el envío, "atrás" SHALL cerrarla sin aceptarla. Registrada la venta, "atrás" MUST NOT volver a mostrar su cobro.

#### Scenario: "Atrás" sin respuesta
- **WHEN** se ve "No sabemos si la venta se registró" y se aprieta "atrás"
- **THEN** se sigue viendo lo mismo, con "Reintentar", y al reintentar queda una sola venta

#### Scenario: "Atrás" después de cobrar
- **WHEN** la venta se registró y se aprieta "atrás"
- **THEN** no aparece el cobro de esa venta

### Requirement: Medios de pago del cobro
El cobro SHALL arrancar con el efectivo por el total (RN-PA-06) y ofrecer los medios activos en su orden. Elegir un medio no efectivo SHALL agregarlo por lo que falta y permitir corregir su monto o quitarlo; el efectivo MUST ser siempre el resto y MUST NOT poder escribirse. Un monto que supera lo pendiente MUST rechazarse con `PA-E02` sin cambiar el pago. Con un pendiente mayor que 0, "Confirmar" MUST estar deshabilitado y MUST verse cuánto falta (RN-PA-01).

Cuando los otros medios cubren todo, la pantalla MUST mostrar cómo repartir el pago: el efectivo queda a la vista en $ 0, los medios siguen habilitados y, si hay efectivo activo, el último pago ofrece el botón "Paga una parte en efectivo". Ese botón, o elegir efectivo, SHALL llevar al monto de ese pago, seleccionado y con la indicación de que el resto va en efectivo. Elegir otro medio SHALL llevar al mismo monto y decir que hay que bajarlo para sumar otro; MUST NOT agregar un pago en $ 0. A 360×640, el monto, el botón y el efectivo MUST verse sin deslizar apenas se elige el medio.

#### Scenario: Paga una parte en efectivo
- **WHEN** en una venta de $ 8.000 se elige Mercado Pago, se toca "Paga una parte en efectivo" y se escribe $ 5.000
- **THEN** quedan Mercado Pago $ 5.000 y efectivo $ 3.000, y se puede confirmar

#### Scenario: Otro medio con todo cubierto
- **WHEN** Mercado Pago cubre todo el total y se toca Débito
- **THEN** no se agrega Débito, el foco queda en el monto de Mercado Pago y se dice que hay que bajarlo

#### Scenario: Mitad Mercado Pago y mitad efectivo
- **WHEN** en una venta de $ 8.000 se elige Mercado Pago, se corrige a $ 4.000 y se marca que entregó $ 5.000
- **THEN** se ve efectivo $ 4.000, vuelto $ 1.000 y "Confirmar" habilitado

#### Scenario: Tres medios
- **WHEN** en una venta de $ 12.000 se cargan Débito $ 5.000 y Transferencia $ 5.000
- **THEN** el efectivo queda en $ 2.000 y se puede confirmar

#### Scenario: Un medio que supera lo pendiente
- **WHEN** en una venta de $ 2.000 se elige Transferencia y se escribe $ 2.500
- **THEN** se ve el mensaje de `PA-E02` y no se puede confirmar ese monto

#### Scenario: Comercio sin efectivo activo
- **WHEN** los medios que llegan no incluyen uno de efectivo
- **THEN** el cobro arranca con todo pendiente y "Confirmar" deshabilitado

### Requirement: Efectivo entregado y vuelto
Con un monto en efectivo mayor que 0, el cobro SHALL ofrecer "Entregó" como campo opcional y botones de $ 1.000, $ 2.000, $ 10.000 y $ 20.000 que suman a lo entregado, más "Borrar". Vacío MUST valer como pago justo. El vuelto MUST mostrarse destacado y MUST anunciarse a los lectores de pantalla. Si lo entregado no alcanza MUST verse cuánto falta y MUST NOT poder confirmarse (RN-PA-05). Con el efectivo en 0, MUST verse solo su monto, sin "Entregó" ni billetes.

#### Scenario: Paga con un billete mayor
- **WHEN** en una venta de $ 3.500 en efectivo se escribe que entregó $ 5.000
- **THEN** se ve un vuelto de $ 1.500

#### Scenario: Varios billetes
- **WHEN** en una venta de $ 11.500 se toca $ 10.000 y después $ 2.000
- **THEN** se ve entregado $ 12.000 y vuelto $ 500

#### Scenario: Paga justo
- **WHEN** se confirma una venta en efectivo sin escribir cuánto entregó
- **THEN** la venta se registra con vuelto $ 0

#### Scenario: No alcanza
- **WHEN** en una venta de $ 3.500 se escribe que entregó $ 3.000
- **THEN** se ve que faltan $ 500 y no se puede confirmar

### Requirement: Referencia del pago
Cada pago no efectivo SHALL tener un campo de referencia de hasta 100 caracteres (RN-PA-07). SHALL ser opcional, salvo que el medio la exija: en ese caso MUST estar marcado como obligatorio, y confirmar sin ella MUST mostrar `PA-E06` en ese pago y llevar el foco al campo (RN-PA-09).

#### Scenario: Referencia obligatoria
- **WHEN** se confirma con un medio que exige referencia y el campo está vacío
- **THEN** no se manda la venta, se ve el mensaje en ese pago y el foco queda en la referencia

#### Scenario: Referencia opcional
- **WHEN** se confirma una transferencia sin número de operación en un medio que no lo exige
- **THEN** la venta se registra

### Requirement: Cobrar solo con el teclado
En la PC el cobro SHALL poder completarse sin mouse. Al abrirse, el foco MUST estar en el panel del cobro: `1` a `9` eligen el medio según `paymentMethodSlots`, `Enter` confirma si no falta nada y `Esc` retrocede un paso. Elegir efectivo MUST llevar el foco a "Entregó", salvo que los otros medios cubran todo; elegir otro medio, a su monto, con el texto seleccionado. En un campo, los dígitos MUST escribir en él, y `Enter` MUST aceptar el monto y devolver el foco al panel. Una tecla `Enter` mantenida MUST NOT confirmar. Con puntero táctil MUST NOT enfocarse ningún campo solo al abrir.

#### Scenario: Efectivo con vuelto
- **WHEN** en una venta de $ 3.500 se tocan `F9`, `1`, `5000`, `Enter` y `Enter`
- **THEN** la venta se registra con vuelto $ 1.500

#### Scenario: Pago combinado
- **WHEN** en una venta de $ 8.000 se tocan `F9`, `3`, `4000`, `Enter` y `Enter`
- **THEN** la venta se registra con Mercado Pago $ 4.000 y efectivo $ 4.000

#### Scenario: Enter mantenido
- **WHEN** se deja apretado `Enter` en el monto de un pago
- **THEN** el foco vuelve al panel y la venta no se confirma hasta un `Enter` nuevo

### Requirement: Una lectura no cambia el cobro
Durante el cobro, una lectura del lector USB MUST NOT agregar productos, elegir medios, cambiar montos ni confirmar la venta. SHALL avisar que hay que volver al carrito para agregar productos.

#### Scenario: Se escanea en pleno cobro
- **WHEN** con el foco en el panel del cobro el lector manda `7790001000019` y `Enter`
- **THEN** los pagos quedan igual, la venta no se manda y se ve el aviso

#### Scenario: Se escanea con el foco en un monto
- **WHEN** el foco está en un monto de $ 4.000 y el lector manda un código
- **THEN** el monto sigue en $ 4.000

### Requirement: Resumen de la venta registrada
Con la venta confirmada por el servidor, la pantalla SHALL mostrar su número, el total, los medios y el vuelto destacado, con el número, el total y el vuelto que devolvió el servidor. En ese momento MUST haber ya una venta nueva, vacía y con otro `id`. El resumen MUST cerrarse con "Listo", con `Enter` o con la primera lectura, que MUST entrar en la venta nueva. Si la venta devuelta está anulada, MUST decirlo y MUST NOT mostrar vuelto.

#### Scenario: Cliente siguiente
- **WHEN** se ve el resumen de la venta N.º 123 y se escanea un producto
- **THEN** el resumen se cierra y la venta nueva tiene solo ese producto

#### Scenario: Se cierra el navegador mirando el vuelto
- **WHEN** se cierra la pestaña con el resumen a la vista y se vuelve a abrir Vender
- **THEN** el carrito está vacío

#### Scenario: Venta anulada
- **WHEN** un reintento devuelve la venta con estado `voided`
- **THEN** se dice que esa venta fue anulada y no se muestra vuelto
