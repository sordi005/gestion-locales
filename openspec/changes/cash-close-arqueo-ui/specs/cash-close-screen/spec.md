## ADDED Requirements

### Requirement: Página de cierre a ciegas
`/l/[locationId]/caja/cerrar` SHALL ser una página del servidor, para `owner`, `manager` y `employee` del local, que llama a `requireLocationContext` por su cuenta y permite contar y cerrar la sesión abierta. Para **ningún rol** la respuesta del servidor MUST contener el efectivo esperado, su desglose, lo vendido en efectivo, el total vendido ni lo cobrado por cada medio (RN-CJ-08). Sin una sesión abierta MUST decirlo y ofrecer volver a la caja y, a quien puede verlo, el resumen del último cierre. Con la organización suspendida MUST NOT mostrar el formulario. Si una lectura falla, MUST mostrarse la pantalla de error y nunca "no hay caja abierta".

#### Scenario: El dueño tampoco ve el esperado acá
- **WHEN** el `owner` y el `employee` cargan la página con montos elegidos para que el esperado, el efectivo vendido y el total vendido no coincidan con ningún otro dato, y se inspecciona la respuesta completa
- **THEN** en ninguna de las dos aparece alguno de esos montos

#### Scenario: Sin caja abierta
- **WHEN** alguien entra y el local no tiene una sesión abierta
- **THEN** lee que no hay una caja abierta y puede volver a "Caja"

#### Scenario: Local ajeno
- **WHEN** una persona sin acceso al local, pero con acceso a otro, abre la página
- **THEN** recibe el 404 uniforme

#### Scenario: Comercio suspendido
- **WHEN** entra el `owner` de una organización suspendida
- **THEN** no ve ningún formulario para contar ni cerrar

### Requirement: Contar el total o por billetes
El primer paso SHALL pedir cuánta plata hay en el cajón, con el campo vacío; $0 es válido y MUST escribirse. MUST ofrecer contar por billetes de $20.000, $10.000, $2.000, $1.000, $500, $200 y $100, más un monto para monedas y lo suelto, con el total calculado por `countDetailTotalCents` a la vista. Las cantidades MUST ser enteras y mayores o iguales que 0. El detalle MUST enviarse solo si se contó por billetes. El paso MUST pedir que no se cobre mientras se cuenta y recordar que un retiro se carga antes de contar.

#### Scenario: Contar por billetes
- **WHEN** el cajero pone 1 de $10.000, 1 de $2.000 y $700 sueltos
- **THEN** ve un total de $12.700, y al cerrar la sesión guarda `counted_cash = 12700` y ese detalle

#### Scenario: Escribir el total
- **WHEN** escribe $12.700 sin usar los billetes
- **THEN** la sesión se cierra con `counted_cash = 12700` y sin detalle

#### Scenario: Sin contar
- **WHEN** toca "Seguir" con el campo vacío o sin ninguna cantidad cargada
- **THEN** se marca lo que falta y no avanza

#### Scenario: Cajón vacío
- **WHEN** escribe 0
- **THEN** puede seguir y cerrar con $0 contados

### Requirement: Revisar antes de cerrar
El segundo paso SHALL mostrar lo contado, permitir volver a contar sin perder lo escrito, y decir que una caja cerrada no se vuelve a abrir. MUST ofrecer, cerrado y marcado como opcional, un campo por cada medio que no es efectivo, activo o con cobros en esa sesión, para anotar lo que informa la plataforma (RN-CJ-10). Un campo vacío MUST NOT enviarse; $0 MUST enviarse como declarado. MUST NOT mostrarse lo que registró el sistema para ese medio.

#### Scenario: Cerrar sin declarar nada
- **WHEN** el cajero no abre los otros medios y cierra
- **THEN** la caja se cierra y ningún medio tiene `declared_amount`

#### Scenario: Declarar un monto
- **WHEN** la transferencia sumó $6.000 en el sistema y anota $5.000
- **THEN** esa fila queda con `declared_amount = 5000` y el resumen muestra una diferencia de −$1.000

#### Scenario: Declarar cero
- **WHEN** anota 0 en un medio con $4.000 en el sistema
- **THEN** queda declarado $0 con una diferencia de −$4.000

#### Scenario: Volver a contar
- **WHEN** toca "Contar de nuevo"
- **THEN** ve las cantidades que había cargado y puede corregirlas

### Requirement: Diferencia sin revelar
Si la base responde `CJ-E05`, la pantalla SHALL decir que el conteo no coincide, sin montos ni si falta o sobra, y ofrecer contar de nuevo o escribir una nota de 1 a 200 caracteres y cerrar con ella (RN-CJ-09, DD-40). El campo de la nota MUST NOT mostrarse antes de esa respuesta. La respuesta de la acción MUST NOT contener el esperado, la diferencia ni su signo. La sesión MUST seguir abierta.

#### Scenario: Ejemplo de la KB
- **WHEN** el esperado es $13.000, el `employee` cuenta $12.700, cierra, lee el aviso, escribe "Vuelto mal dado" y cierra con la nota
- **THEN** la caja queda cerrada con esa nota y recién ahí ve que faltan $300

#### Scenario: Mismo aviso si falta o sobra
- **WHEN** se intenta cerrar sin nota con $12.700 y después con $13.300
- **THEN** la respuesta de la acción y el texto en pantalla son iguales en los dos casos

#### Scenario: Recontar y acertar
- **WHEN** tras el aviso vuelve a contar y escribe $13.000
- **THEN** la caja se cierra sin que se le pida una nota

#### Scenario: Nota en blanco
- **WHEN** intenta cerrar con la nota vacía o con solo espacios
- **THEN** se marca el campo y la caja sigue abierta

### Requirement: Acción `closeCashSession`
La Server Action `closeCashSession(locationId, input)` SHALL llamar a la guarda del local, responder `CJ-E07` sin escribir si la organización está suspendida, validar con Zod en centavos enteros y llamar a `close_cash_session` con la sesión de la persona. MUST devolver solo el estado y el id de la sesión: ningún monto del cierre. Los importes MUST llegar a la base exactos al centavo, también los del detalle y los declarados. MUST NOT escribir en los logs montos, notas ni nombres.

#### Scenario: La respuesta no trae los números
- **WHEN** se inspecciona la respuesta de un cierre exitoso con montos elegidos para que no coincidan con otro dato
- **THEN** no contiene el esperado ni la diferencia

#### Scenario: Entrada inválida
- **WHEN** recibe un contado negativo o con fracciones de centavo, una cantidad de billetes negativa, un monto declarado negativo o una nota de 201 caracteres
- **THEN** devuelve `CJ-E09` sin llamar a la base

#### Scenario: Centavos exactos
- **WHEN** se cierra con un contado y un detalle de $999.999.999.999,99
- **THEN** la base guarda ese monto sin ninguna diferencia

#### Scenario: Sesión de otro local
- **WHEN** recibe el id de una sesión de otro local, abierta o cerrada
- **THEN** no cierra nada ni informa quién la cerró

#### Scenario: Comercio suspendido
- **WHEN** se la invoca en una organización suspendida
- **THEN** responde `CJ-E07` y la caja sigue abierta

### Requirement: Reintentos y dos cierres a la vez
Si la sesión ya estaba cerrada (`CJ-E04`), la acción SHALL responder como un cierre normal cuando la cerró la misma persona con el mismo contado, y en cualquier otro caso MUST informar que ya estaba cerrada y por quién. La pantalla MUST decir entonces que ese conteo no se guardó. Si no se puede saber si se cerró, MUST responder `CJ-E10` y la pantalla MUST quedar bloqueada con los mismos datos, ofreciendo reintentar o ir a la caja. Mientras se envía, el botón MUST quedar deshabilitado.

#### Scenario: Se perdió la respuesta
- **WHEN** el cierre se guarda, la respuesta no llega y la persona toca "Reintentar"
- **THEN** ve el resumen de ese cierre, como si hubiera llegado la primera vez

#### Scenario: Otra persona cerró antes
- **WHEN** Ana y Beto cuentan a la vez, Beto cierra primero y Ana confirma
- **THEN** Ana lee que Beto ya cerró la caja y que su conteo no se guardó, y quedan los números de Beto

#### Scenario: La misma persona con otro conteo
- **WHEN** cerró desde una pestaña con $12.700 y confirma $13.000 en otra
- **THEN** lee que ya la había cerrado y que este conteo no se guardó, con el enlace al resumen

#### Scenario: Recargar después de un corte
- **WHEN** el cierre se guardó, la respuesta se perdió y la persona recarga la página
- **THEN** lee que no hay una caja abierta y tiene el enlace al resumen de su cierre

#### Scenario: Doble toque
- **WHEN** toca dos veces "Cerrar la caja"
- **THEN** hay un solo cierre y termina en el resumen

### Requirement: El conteo sobrevive a cambiar de app
La pantalla SHALL conservar en la pestaña, por persona y por sesión de caja, lo contado y lo declarado, y recuperarlo si la página se vuelve a cargar. La nota MUST NOT guardarse. Lo guardado MUST borrarse al cerrar la caja, al saber que ya estaba cerrada y al cerrar sesión a propósito. Si el almacenamiento del navegador no está disponible, la pantalla MUST funcionar igual.

#### Scenario: Volver de Mercado Pago
- **WHEN** el cajero carga los billetes, el celular descarta la pestaña mientras mira otra app, y vuelve
- **THEN** las cantidades siguen ahí

#### Scenario: Otra persona en el mismo aparato
- **WHEN** entra otra persona en esa pestaña con la misma caja abierta
- **THEN** empieza el conteo vacío

#### Scenario: Caja siguiente
- **WHEN** se cierra la caja, se abre otra y se entra a cerrarla
- **THEN** el conteo empieza vacío

### Requirement: Resumen del turno
`/l/[locationId]/caja/cierre/[sessionId]` SHALL mostrar el cierre contado de una sesión a partir de los datos congelados, sin recalcularlos: si faltó, sobró o cerró justa y por cuánto; el esperado con su desglose; lo contado y el detalle de billetes si lo hay; la nota; quién abrió y quién cerró, con la hora del local; la cantidad y el total de ventas y de anuladas; cada medio con cobros o con monto declarado, y su diferencia; y los movimientos, con los anulados tachados. Si el esperado es negativo, MUST explicarlo. MUST verlo solo `owner`, `manager` y quien cerró; cualquier otra persona, una sesión abierta, inexistente o de otro local MUST recibir el 404 uniforme.

#### Scenario: Turno de ejemplo
- **WHEN** el `employee` cierra el turno de 13 §6.2 con $12.700 y una nota
- **THEN** ve "Faltan $ 300", esperado $13.000, contado $12.700, su nota, efectivo $7.500, Mercado Pago $4.000, débito $2.200, transferencia $6.000, 4 ventas por $19.700 y 1 anulada por $1.800

#### Scenario: Cierre justo
- **WHEN** se cierra con $13.000
- **THEN** dice que la caja cerró justa y no muestra una nota vacía

#### Scenario: Otro empleado del local
- **WHEN** un `employee` que no cerró esa caja abre la dirección del resumen
- **THEN** recibe el 404 uniforme

#### Scenario: El encargado mira el cierre de un empleado
- **WHEN** el `manager` del local abre ese resumen
- **THEN** lo ve completo

#### Scenario: Una venta se anula después
- **WHEN** después del cierre se anula una venta en efectivo de esa sesión
- **THEN** los números del resumen no cambian

#### Scenario: Esperado negativo
- **WHEN** la caja abrió con $1.000, tuvo un retiro de $1.500 y se cerró contando $0 con una nota
- **THEN** el resumen dice que sobran $500 y explica por qué la cuenta dio menos de $0

### Requirement: Imprimir y terminar el turno
El resumen SHALL ofrecer imprimirse con el navegador y MUST NOT asumir que hay una impresora. Al imprimir MUST NOT salir el menú, el encabezado, la barra inferior ni los botones, y el desglose MUST salir desplegado. MUST ofrecer "Cerrar sesión" a la persona (RN-AU-03), con los avisos que ya tiene esa acción, y MUST NOT cerrarla sola.

#### Scenario: Vista de impresión
- **WHEN** se emula la impresión del resumen
- **THEN** se ven el resultado, la cuenta, los medios y los movimientos, y no se ven el menú ni los botones

#### Scenario: Cambio de turno
- **WHEN** quien cerró toca "Cerrar sesión" en el resumen
- **THEN** llega a la pantalla de ingreso, y si tenía una venta sin cobrar, antes lo avisa

### Requirement: Vender después del cierre
Una vez cerrada la sesión, ninguna venta nueva SHALL entrar en ella, tampoco desde un dispositivo que tenía la pantalla de venta abierta, y el resumen MUST quedar igual.

#### Scenario: Venta rechazada tras el cierre
- **WHEN** se cierra la caja y otro dispositivo envía una venta para esa sesión
- **THEN** la venta se rechaza con `VT-E06` y el resumen no cambia

### Requirement: Cierre con una mano y con teclado
A 375 × 812 px, el conteo, la revisión y el resumen SHALL usarse sin desplazamiento horizontal, con controles táctiles de 44 px de alto como mínimo, campos con texto de 16 px o más y teclado numérico para montos y cantidades. La acción principal MUST NOT quedar tapada por la barra inferior. En PC, el cierre completo MUST poder hacerse solo con el teclado. Al cambiar de paso y al llegar un aviso, el foco MUST ir a ese paso o aviso, y MUST anunciarse a un lector de pantalla.

#### Scenario: Celular chico
- **WHEN** se cuenta por billetes, se declara un medio y se cierra a 375 × 812 px
- **THEN** no hay desplazamiento horizontal en ningún paso y los controles miden 44 px o más

#### Scenario: Solo teclado
- **WHEN** en `desktop-keyboard` se cierra con una diferencia de −$300 y una nota, sin usar el mouse
- **THEN** termina en el resumen, con el foco en el resultado
