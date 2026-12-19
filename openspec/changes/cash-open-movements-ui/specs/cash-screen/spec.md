## ADDED Requirements

### Requirement: Pantalla de caja del local
`/l/[locationId]/caja` SHALL ser una página del servidor, para `owner`, `manager` y `employee` del local, que llama a `requireLocationContext` por su cuenta y muestra el estado de la caja activa más antigua del local: abrirla si no tiene una sesión `open`, o la caja en vivo si la tiene. Si el local no tiene ninguna caja activa, MUST decirlo y no ofrecer abrir. La consulta MUST usar la sesión de la persona (RLS), nunca la clave secreta. Si una lectura falla, MUST mostrarse la pantalla de error de la app y nunca "no hay caja abierta".

#### Scenario: Sin caja abierta
- **WHEN** el `employee` de un local sin sesión abierta entra a `/l/<id>/caja`
- **THEN** ve "Abrir la caja" con el campo del monto inicial

#### Scenario: Con caja abierta
- **WHEN** entra con una sesión abierta por "Ana" hace 2 horas con $20.000
- **THEN** ve que la abrió Ana, la hora en la zona del local y el monto inicial, y no ve el formulario para abrir

#### Scenario: Local ajeno
- **WHEN** una persona sin acceso al local, pero con acceso a otro, abre su `/caja`
- **THEN** recibe el 404 uniforme

#### Scenario: No se ve el nombre de quien abrió
- **WHEN** la sesión la abrió alguien cuyo perfil la persona no puede leer
- **THEN** dice "otra persona" en lugar del nombre

#### Scenario: Falla la lectura
- **WHEN** la consulta de la sesión devuelve un error
- **THEN** se muestra la pantalla de error, no el formulario de apertura

### Requirement: Abrir la caja con el monto propuesto
El formulario de apertura SHALL venir con lo contado en el último cierre de esa caja y decir de qué cierre sale (RN-CJ-03). Sin cierre anterior, o si fue forzado, MUST venir vacío y exigir un monto; $0 es válido. Si el monto escrito es distinto del propuesto, MUST mostrar la diferencia entre turnos antes de confirmar, calculada con `openingDifferenceCents`, y MUST permitir abrir igual. La Server Action `openCashSession(locationId, { openingFloatCents })` MUST validar con Zod, resolver la caja en el servidor (el cliente no envía `register_id`) y llamar a `open_cash_session`. Si no se puede saber si se abrió, MUST responder `CJ-E10` y ofrecer reintentar.

#### Scenario: Mismo monto
- **WHEN** el último cierre contó $18.000 y el cajero confirma sin cambiar el campo
- **THEN** la caja se abre con $18.000 y sin diferencia entre turnos

#### Scenario: Otro monto
- **WHEN** el cajero cambia el monto a $20.000
- **THEN** antes de confirmar ve que hay $2.000 más que en el último cierre, y al abrir la sesión guarda `opening_difference = 2000`

#### Scenario: Primera apertura
- **WHEN** la caja nunca se cerró
- **THEN** el campo viene vacío, no se muestra ninguna diferencia y no deja abrir sin escribir un monto

#### Scenario: Monto inválido
- **WHEN** la acción recibe un monto negativo, con fracciones de centavo o fuera de rango
- **THEN** devuelve `CJ-E03` y no se crea ninguna sesión

### Requirement: Dos dispositivos abren a la vez
Si al abrir ya hay una sesión abierta en la caja (`CJ-E01` o `CJ-E02`), `openCashSession` SHALL responder con éxito indicando que ya estaba abierta, por quién y con qué monto, y la pantalla MUST mostrar esa caja con un aviso de que el monto escrito no se guardó. Si la sesión abierta no está olvidada, es de la misma persona y tiene el mismo monto, MUST tratarse como una apertura normal (un reintento).

#### Scenario: El segundo toma la caja abierta
- **WHEN** Ana y Beto tienen el formulario a la vista, Ana abre con $20.000 y después Beto confirma $19.000
- **THEN** hay una sola sesión abierta, de $20.000, y Beto ve que Ana ya la abrió con $20.000 y que sigue en esa misma caja

#### Scenario: Aperturas simultáneas
- **WHEN** dos personas confirman en el mismo instante
- **THEN** se crea una sola sesión y las dos terminan viendo la misma caja abierta, sin un mensaje de error

#### Scenario: Reintento de la misma persona
- **WHEN** Ana abre con $20.000, se pierde la respuesta y vuelve a confirmar $20.000
- **THEN** ve la caja abierta como en una apertura normal

### Requirement: Volver a la venta después de abrir
La página SHALL aceptar el parámetro `volver` con el único valor `vender`; cualquier otro MUST ignorarse. Tras una apertura propia con `volver=vender`, y si la sección "Vender" está construida, MUST ir a la venta del mismo local reemplazando la entrada del historial. En los demás casos MUST quedarse en la caja y ofrecer "Ir a vender" (solo si "Vender" está construida). Al cargarse, la página MUST NOT redirigir por su cuenta. `features/cash` MUST exportar `cashOpenHref(locationId, { returnTo })` para armar el enlace.

#### Scenario: Venía de vender
- **WHEN** el cajero abre la caja desde `/l/<id>/caja?volver=vender` con "Vender" construida
- **THEN** llega a `/l/<id>/vender`, y "atrás" no lo devuelve al formulario

#### Scenario: Otra persona abrió antes
- **WHEN** viene de vender y al confirmar la caja ya estaba abierta por otra persona
- **THEN** se queda en la caja, ve el aviso y tiene el botón "Ir a vender"

#### Scenario: Destino inventado
- **WHEN** la URL trae `volver=https://otro-sitio.example` o `volver=//otro-sitio.example`
- **THEN** se ignora y, después de abrir, queda en la caja

#### Scenario: Vender todavía no existe
- **WHEN** abre con `volver=vender` y la sección "Vender" no está construida
- **THEN** queda en la caja, sin enlaces a una página inexistente

### Requirement: Caja en vivo por rol sin filtrar el efectivo
La caja en vivo SHALL mostrar a todos quién abrió y cuándo, el monto inicial, la diferencia entre turnos si la hubo, lo cobrado por cada medio que no es efectivo y los movimientos. Solo a `owner` y `manager` MUST mostrarles, además, lo vendido en efectivo, el efectivo esperado con su desglose y el total vendido. Para el `employee`, la respuesta del servidor (HTML, datos de React y resultado de las Server Actions) MUST NOT contener el efectivo vendido, el esperado, su desglose, el total vendido ni la cantidad de ventas, y la pantalla MUST decir que lo vendido en efectivo se ve al cerrar la caja (DD-38, DD-40). La pantalla MUST NOT advertir a ningún rol que un retiro o un gasto supera el efectivo disponible.

#### Scenario: El dueño ve el esperado
- **WHEN** el `owner` ve una caja con monto inicial $20.000, $7.500 vendidos en efectivo, un aporte de $2.000 y salidas por $16.500
- **THEN** ve $13.000 de esperado y cómo se llega a ese número

#### Scenario: El empleado no recibe el número
- **WHEN** el `employee` carga una caja con montos elegidos para que el efectivo vendido, el esperado y el total vendido no coincidan con ningún otro dato, y se inspecciona la respuesta completa del servidor
- **THEN** no aparece ninguno de los tres, en ningún formato (pesos o centavos)

#### Scenario: El empleado ve los otros medios
- **WHEN** el turno tiene $4.000 con Mercado Pago y $2.200 con débito
- **THEN** el `employee` ve esos dos montos y el texto de que el efectivo se ve al cerrar

#### Scenario: Sin cobros con otros medios
- **WHEN** la caja abierta no tiene pagos con medios que no sean efectivo
- **THEN** el `employee` lee que no hay cobros con otros medios, sin que el texto afirme si hubo o no ventas

#### Scenario: Retiro mayor que el efectivo
- **WHEN** el `employee` carga un retiro mayor que el esperado
- **THEN** se registra sin ninguna advertencia sobre el efectivo disponible

### Requirement: Caja olvidada
Si la sesión abierta está olvidada según `cash_session_is_forgotten`, la pantalla SHALL mostrar un aviso con desde cuándo está abierta y quién la abrió, que hay que contarla y cerrarla antes de abrir otra, y que mientras tanto se puede seguir vendiendo en ella. Los movimientos MUST seguir disponibles. Hasta que exista el cierre (C-23), MUST NOT mostrar un botón de cierre, ni siquiera deshabilitado.

#### Scenario: Abierta hace 17 horas
- **WHEN** cualquier rol entra con una sesión abierta hace 17 horas
- **THEN** ve el aviso con la fecha, la hora y el nombre, y los cuatro botones de movimientos

#### Scenario: Abierta hace 10 horas
- **WHEN** la sesión lleva 10 horas abierta
- **THEN** no se muestra el aviso

#### Scenario: Intento de abrir desde una pantalla vieja
- **WHEN** un dispositivo con el formulario todavía a la vista confirma la apertura y hay una sesión de 17 horas
- **THEN** no se crea otra sesión y ve la caja abierta con el aviso

### Requirement: Registrar un movimiento
La pantalla SHALL permitir a cualquier rol registrar un gasto, un pago a proveedor, un retiro o un aporte en la sesión abierta. El monto MUST ser mayor que 0; el gasto MUST llevar descripción; el pago a proveedor MUST llevar proveedor; en los demás casos la descripción es opcional. Toda descripción tiene hasta 200 caracteres. La Server Action `registerCashMovement` MUST validar con Zod, rechazar `refund` con `CJ-E06` (lo registra C-25) e insertar con el `id` del cliente en la sesión indicada, sin pasar el movimiento a otra sesión si esa se cerró.

#### Scenario: Gasto del empleado
- **WHEN** el `employee` carga un gasto de $1.500 "Artículos de limpieza"
- **THEN** aparece en la lista como una salida, con su nombre y la hora

#### Scenario: Gasto sin descripción
- **WHEN** se confirma un gasto sin descripción o con solo espacios
- **THEN** se marca el campo y no se registra nada

#### Scenario: Monto cero
- **WHEN** se confirma cualquier movimiento con $0
- **THEN** se marca el monto y no se registra nada

#### Scenario: Aporte del dueño
- **WHEN** el `owner` carga un aporte de $2.000
- **THEN** aparece como una entrada y el esperado sube $2.000

#### Scenario: La caja se cerró mientras tanto
- **WHEN** otra persona cierra la caja y después se confirma un gasto desde una pantalla vieja
- **THEN** la acción devuelve `CJ-E04`, el gasto no se registra y la pantalla se actualiza

#### Scenario: Sesión de otro local
- **WHEN** la acción recibe el id de una sesión de otro local
- **THEN** no se registra nada

### Requirement: Reintentar un movimiento sin duplicarlo
`registerCashMovement` SHALL ser idempotente por `id`: si ya existe un movimiento con ese `id` y los mismos datos, MUST responder con éxito sin crear otro, también si la sesión ya se cerró. Con otros datos MUST responder `CJ-E06`. Si no se puede saber si se guardó, MUST responder `CJ-E10`, y el formulario MUST quedar bloqueado con los mismos datos, ofreciendo reintentar o cerrar y ver los movimientos. Mientras se envía, el botón MUST quedar deshabilitado.

#### Scenario: Se perdió la respuesta
- **WHEN** un gasto de $5.000 se guarda, la respuesta no llega y la persona toca "Reintentar"
- **THEN** recibe un éxito y hay un solo gasto de $5.000

#### Scenario: La caja se cerró antes del reintento
- **WHEN** el gasto se guardó, la respuesta se perdió, otra persona cerró la caja y se reintenta
- **THEN** la respuesta es un éxito y no `CJ-E04`, porque el gasto está en esa caja

#### Scenario: Mismo id con otro monto
- **WHEN** llega el `id` de un gasto de $5.000 ya guardado, con un monto de $6.000
- **THEN** responde `CJ-E06` y el gasto sigue en $5.000

#### Scenario: Doble toque
- **WHEN** la persona toca dos veces "Guardar"
- **THEN** se registra un solo movimiento

### Requirement: Proveedor nuevo al pagar
Al cargar un pago a proveedor, la pantalla SHALL permitir buscar entre los proveedores del comercio sin distinguir mayúsculas ni acentos y, si no está, agregarlo escribiendo solo el nombre (RN-PR-01). Si hay nombres parecidos MUST mostrarlos antes de agregar. La Server Action `createCashSupplier(locationId, { name })` MUST usar la organización del contexto y, si el nombre ya existe, devolver el proveedor existente. Al navegador MUST llegar solo el `id` y el nombre de cada proveedor, nunca teléfono ni notas.

#### Scenario: Agregar uno nuevo
- **WHEN** el `employee` escribe "Distribuidora Sur", que no existe, y la agrega
- **THEN** queda elegida para ese pago y aparece en la lista la próxima vez

#### Scenario: Nombre parecido
- **WHEN** existe "Distribuidora Sur" y escribe "distribuidora súr"
- **THEN** se le ofrece la existente antes de agregar

#### Scenario: Otro lo agregó recién
- **WHEN** dos personas agregan "Distribuidora Sur" a la vez
- **THEN** queda un solo proveedor y las dos lo usan

### Requirement: Anular un movimiento
La pantalla SHALL ofrecer anular un movimiento `registered` de la sesión abierta solo a `owner` y `manager`, con un motivo obligatorio de hasta 200 caracteres. Las devoluciones MUST NOT ofrecer la anulación acá. `voidCashMovement` MUST verificar que la base haya cambiado la fila: si no cambió ninguna, MUST averiguar por qué y responder éxito si ya estaba anulado, `CJ-E04` si la sesión se cerró o `CJ-E07` si no hay permiso. Los anulados MUST seguir en la lista, tachados, con su motivo y quién los anuló, y sin sumar.

#### Scenario: El encargado anula
- **WHEN** el `manager` anula un gasto de $1.500 con el motivo "Cargado dos veces"
- **THEN** el gasto queda tachado con el motivo y su nombre, y el esperado sube $1.500

#### Scenario: El empleado no tiene el botón
- **WHEN** el `employee` mira la lista
- **THEN** no ve la opción de anular, y lee que se lo pida al dueño o al encargado

#### Scenario: El empleado llama a la acción igual
- **WHEN** un `employee` invoca `voidCashMovement` directamente sobre un movimiento registrado
- **THEN** recibe `CJ-E07` y el movimiento no cambia

#### Scenario: Sin motivo
- **WHEN** se confirma la anulación con el motivo vacío
- **THEN** se marca el campo y no se anula nada

#### Scenario: Caja cerrada en el medio
- **WHEN** la caja se cierra entre que el `owner` abre el diálogo y confirma
- **THEN** recibe `CJ-E04` y nunca un mensaje de éxito

### Requirement: Comercio suspendido en la caja
Con la organización suspendida, la pantalla SHALL mostrar la caja en solo lectura, sin formularios ni botones de escritura, y cada Server Action de caja MUST responder `CJ-E07` sin intentar escribir.

#### Scenario: Solo lectura
- **WHEN** el `owner` de una organización suspendida entra con una caja abierta
- **THEN** ve la caja y sus movimientos, sin botones para cargar ni anular

#### Scenario: Acción directa
- **WHEN** se invoca `openCashSession` en una organización suspendida
- **THEN** responde `CJ-E07` y no se crea ninguna sesión

### Requirement: Caja abierta disponible para la venta
`features/cash/server` SHALL exportar `getOpenCashSession(locationId)`, que devuelve `{ id, openedAt, openedByName, forgotten }` de la sesión abierta del local, o `null` si no hay. Una sesión olvidada MUST contar como abierta. Si la lectura falla, MUST lanzar un error y nunca devolver `null`. MUST NOT incluir montos.

#### Scenario: Con y sin caja
- **WHEN** se consulta un local con una sesión abierta y otro sin ninguna
- **THEN** devuelve los datos de la primera y `null` para el segundo

#### Scenario: Error de lectura
- **WHEN** la base devuelve un error
- **THEN** la función lanza, y la venta no interpreta que no hay caja

### Requirement: Datos al día entre dispositivos
La pantalla SHALL mostrar a qué hora se actualizó, ofrecer "Actualizar" y volver a pedir los datos cuando la app vuelve a primer plano. Tras cada acción exitosa MUST mostrar el estado nuevo. Un refresco MUST NOT borrar lo que se está escribiendo en un formulario abierto.

#### Scenario: Otro celular cargó un gasto
- **WHEN** el encargado carga un gasto y el dueño vuelve a la app con la caja a la vista
- **THEN** el dueño ve el gasto sin recargar a mano

#### Scenario: Escribiendo mientras se actualiza
- **WHEN** la pantalla se refresca con la hoja de un gasto abierta y a medio completar
- **THEN** los datos escritos siguen ahí

### Requirement: Uso con una mano a 375 px y con teclado
A 375 × 812 px, la pantalla SHALL usarse sin desplazamiento horizontal, con controles táctiles de 44 px de alto como mínimo, campos con texto de 16 px o más y teclado numérico para los montos. La acción principal MUST quedar visible y no tapada por la barra inferior. En PC, abrir la caja, cargar un movimiento y anular MUST poder hacerse solo con el teclado, con nombres accesibles en todos los controles.

#### Scenario: Celular chico
- **WHEN** se abre la caja y se carga un gasto a 375 × 812 px
- **THEN** no hay desplazamiento horizontal en ningún paso y los botones principales miden 44 px o más

#### Scenario: Solo teclado
- **WHEN** en `desktop-keyboard` se abre la caja, se carga un gasto y se anula como `owner` sin usar el mouse
- **THEN** los tres pasos se completan y el foco vuelve a un lugar lógico al cerrar cada hoja

### Requirement: Errores de caja sin datos personales en los registros
Las acciones de caja SHALL devolver siempre un `ActionResult` con un código del catálogo, sin texto de la base, y MUST NOT escribir en los logs montos, descripciones, motivos ni nombres: solo el paso, el tipo de error, el código y la restricción.

#### Scenario: Error inesperado
- **WHEN** la base devuelve un error desconocido al cargar un aporte con la descripción "Pago de fiado de Juan"
- **THEN** la persona ve el mensaje de `CJ-E10` y el log no contiene "Juan" ni el monto
