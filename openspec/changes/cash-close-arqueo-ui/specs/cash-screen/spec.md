## MODIFIED Requirements

### Requirement: Abrir la caja con el monto propuesto
Si el último cierre de esa caja fue contado, la apertura SHALL mostrar cuánto se contó y de qué cierre sale (RN-CJ-03), y preguntar si en el cajón hay lo mismo, con dos respuestas: abrir con ese monto, o escribir otra cantidad. MUST NOT venir ningún monto ya escrito en un campo. Al elegir otra cantidad, el campo MUST aparecer vacío. Sin cierre anterior, o si fue forzado, MUST mostrarse directamente el campo vacío y exigir un monto; $0 es válido. Si el monto escrito es distinto del último contado, MUST mostrar la diferencia entre turnos antes de confirmar, calculada con `openingDifferenceCents`, y MUST permitir abrir igual. La Server Action `openCashSession(locationId, { openingFloatCents })` MUST validar con Zod, resolver la caja en el servidor (el cliente no envía `register_id`) y llamar a `open_cash_session`. Si no se puede saber si se abrió, MUST responder `CJ-E10` y ofrecer reintentar.

#### Scenario: Mismo monto
- **WHEN** el último cierre contó $18.000 y el cajero toca "Sí, hay $ 18.000"
- **THEN** la caja se abre con $18.000 y sin diferencia entre turnos

#### Scenario: Otro monto
- **WHEN** el cajero elige "No, hay otra cantidad" y escribe $20.000
- **THEN** antes de confirmar ve que hay $2.000 más que en el último cierre, y al abrir la sesión guarda `opening_difference = 2000`

#### Scenario: Ningún monto escrito de antemano
- **WHEN** el último cierre contó $18.000 y el cajero elige "No, hay otra cantidad"
- **THEN** el campo está vacío, tiene el foco y no deja abrir sin escribir un monto

#### Scenario: Primera apertura
- **WHEN** la caja nunca se cerró
- **THEN** el campo viene vacío, no se hace la pregunta, no se muestra ninguna diferencia y no deja abrir sin escribir un monto

#### Scenario: Monto inválido
- **WHEN** la acción recibe un monto negativo, con fracciones de centavo o fuera de rango
- **THEN** devuelve `CJ-E03` y no se crea ninguna sesión

### Requirement: Caja en vivo por rol sin filtrar el efectivo
La caja en vivo SHALL mostrar a todos quién abrió y cuándo, el monto inicial, la diferencia entre turnos si la hubo, lo cobrado por cada medio que no es efectivo y los movimientos. Solo a `owner` y `manager` MUST mostrarles, además, lo vendido en efectivo, el efectivo esperado con su desglose y el total vendido. Si el esperado es menor que $0, MUST mostrarles también un aviso que explique que un cajón no puede tener plata negativa y qué revisar: el monto inicial, un aporte sin cargar o un movimiento mal cargado. El aviso MUST NOT frenar ninguna operación. Para el `employee`, la respuesta del servidor (HTML, datos de React y resultado de las Server Actions) MUST NOT contener el efectivo vendido, el esperado, su desglose, el total vendido, la cantidad de ventas ni ese aviso o una marca de que corresponde, y la pantalla MUST decir que lo vendido en efectivo se ve al cerrar la caja (DD-38, DD-40). Al cargar un movimiento, la pantalla MUST NOT advertir a ningún rol que un retiro o un gasto supera el efectivo disponible.

#### Scenario: El dueño ve el esperado
- **WHEN** el `owner` ve una caja con monto inicial $20.000, $7.500 vendidos en efectivo, un aporte de $2.000 y salidas por $16.500
- **THEN** ve $13.000 de esperado y cómo se llega a ese número, sin el aviso de efectivo negativo

#### Scenario: Esperado negativo para quien controla
- **WHEN** la caja abrió con $1.000 y tiene un retiro de $1.500, y la mira el `owner` o el `manager`
- **THEN** ve −$500 y el aviso con las tres cosas para revisar, y puede seguir vendiendo, cargando movimientos y cerrando

#### Scenario: Esperado en cero
- **WHEN** el esperado es exactamente $0
- **THEN** no se muestra el aviso

#### Scenario: Esperado negativo para el empleado
- **WHEN** el `employee` carga esa misma caja y se inspecciona la respuesta completa del servidor
- **THEN** no aparece el aviso, ni el esperado, ni un dato que diga que es negativo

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
Si la sesión abierta está olvidada según `cash_session_is_forgotten`, la pantalla SHALL mostrar un aviso con desde cuándo está abierta y quién la abrió, que hay que contarla y cerrarla antes de abrir otra, y que mientras tanto se puede seguir vendiendo en ella. Los movimientos MUST seguir disponibles. El aviso MUST ofrecer "Contar y cerrar la caja" a cualquier rol, salvo con la organización suspendida.

#### Scenario: Abierta hace 17 horas
- **WHEN** cualquier rol entra con una sesión abierta hace 17 horas
- **THEN** ve el aviso con la fecha, la hora y el nombre, el botón "Contar y cerrar la caja" y los cuatro botones de movimientos

#### Scenario: Abierta hace 10 horas
- **WHEN** la sesión lleva 10 horas abierta
- **THEN** no se muestra el aviso

#### Scenario: Intento de abrir desde una pantalla vieja
- **WHEN** un dispositivo con el formulario todavía a la vista confirma la apertura y hay una sesión de 17 horas
- **THEN** no se crea otra sesión y ve la caja abierta con el aviso

## ADDED Requirements

### Requirement: Entrar al cierre y al último resumen
Con una sesión abierta y la organización activa, la caja en vivo SHALL ofrecer a cualquier rol "Cerrar la caja", que lleva a `/l/[locationId]/caja/cerrar`. Con la caja cerrada, MUST ofrecer "Ver el resumen del último cierre" si ese cierre fue contado, solo a `owner`, `manager` y a quien lo cerró. Para los demás, la respuesta del servidor MUST NOT contener el esperado ni la diferencia de ese cierre.

#### Scenario: El empleado puede cerrar
- **WHEN** el `employee` mira la caja abierta de su local
- **THEN** ve "Cerrar la caja" y al tocarlo llega al conteo

#### Scenario: Quien cerró vuelve a su resumen
- **WHEN** el `employee` que cerró la caja entra a "Caja" antes de que se abra otra
- **THEN** ve el enlace al resumen de ese cierre

#### Scenario: Otro empleado
- **WHEN** entra un `employee` que no cerró esa caja
- **THEN** no ve el enlace, y la respuesta no contiene el esperado ni la diferencia

#### Scenario: Comercio suspendido
- **WHEN** el `owner` de una organización suspendida mira una caja abierta
- **THEN** no ve "Cerrar la caja"

### Requirement: Movimiento sin confirmar en una caja que se cerró
Si la persona cierra la hoja de un movimiento o de una anulación sin confirmar y, al volver a pedir los datos, la caja ya está cerrada, el aviso SHALL decir que no se pudo confirmar y que la caja ya se cerró, y MUST NOT mandar a mirar la lista de movimientos, que ya no está a la vista. MUST ofrecer el resumen del cierre a quien puede verlo, y a los demás decirles que lo consulten con el dueño o el encargado.

#### Scenario: El dueño con un gasto sin confirmar
- **WHEN** el `owner` cierra la hoja de un gasto sin confirmar y otra persona ya cerró la caja
- **THEN** lee que la caja se cerró y tiene el enlace al resumen, donde están los movimientos que entraron

#### Scenario: El empleado con un gasto sin confirmar
- **WHEN** le pasa lo mismo a un `employee` que no cerró la caja
- **THEN** lee que lo consulte con el dueño o el encargado, sin un enlace al resumen

#### Scenario: La caja sigue abierta
- **WHEN** cierra la hoja sin confirmar y la caja sigue abierta
- **THEN** el aviso manda a mirar la lista de movimientos, como hasta ahora

### Requirement: Confirmar que un movimiento se guardó
Cuando `registerCashMovement` responde con éxito, también en un reintento, la pantalla SHALL cerrar la hoja y decir que el movimiento se guardó, con su tipo y su monto. La confirmación MUST quedar entera a la vista a 360 × 640 px sin que la persona se desplace, sin que la tape la barra inferior, y MUST anunciarse a los lectores de pantalla sin mover el foco. MUST permanecer hasta que la persona abra otra hoja, anule un movimiento o la descarte; MUST NOT borrarse por un refresco ni por tiempo. Si la caja ya se cerró, MUST mostrarse igual y aclarar que quedó en la caja que se cerró. MUST NOT aparecer con un rechazo, con `CJ-E10` ni al cerrar la hoja sin confirmar, y MUST NOT verse junto con el aviso de que no se pudo confirmar.

#### Scenario: Gasto guardado en un celular chico
- **WHEN** a 360 × 640 px, con varios movimientos cargados, se guarda un gasto de $1.500
- **THEN** la hoja se cierra y "Gasto de $ 1.500,00 guardado" se ve entero sin desplazarse

#### Scenario: Lector de pantalla
- **WHEN** se guarda un retiro de $5.000
- **THEN** la confirmación se anuncia una vez y el foco vuelve al botón "Retiro"

#### Scenario: Dos movimientos iguales seguidos
- **WHEN** se guarda un gasto de $500 y después otro de $500
- **THEN** la primera confirmación se borra al abrir la segunda hoja, y la segunda se muestra y se anuncia de nuevo

#### Scenario: No se sabe si se guardó
- **WHEN** hay una confirmación a la vista, se carga otro gasto y la acción responde `CJ-E10`
- **THEN** no se ve ninguna confirmación, ni en la hoja bloqueada ni al cerrarla sin confirmar

#### Scenario: El reintento sale bien
- **WHEN** tras un `CJ-E10` la persona toca "Reintentar" y la respuesta es un éxito
- **THEN** ve la confirmación normal, y ningún aviso de que no se pudo confirmar

#### Scenario: El reintento sale bien con la caja ya cerrada
- **WHEN** el gasto había entrado, otra persona cerró la caja y el reintento responde con éxito
- **THEN** lee que el gasto se guardó y que quedó en la caja que se cerró

#### Scenario: Movimiento rechazado
- **WHEN** la acción responde `CJ-E04`
- **THEN** lee que el movimiento no se registró, sin ninguna confirmación
