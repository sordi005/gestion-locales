## MODIFIED Requirements

### Requirement: Carrito guardado por persona y local
El carrito en curso SHALL guardarse en una base de IndexedDB propia (`pos-cart`) en cada cambio y en el orden de los cambios (RN-OF-03), en una fila por persona y local con la versión del formato, la organización y la hora. La fila SHALL incluir también el envío de la venta que todavía no tuvo respuesta definitiva: su payload y si el resultado es incierto. MUST NOT guardar costos ni datos de otras personas. La referencia de un pago, que puede nombrar a un cliente, MUST guardarse solo dentro de ese envío y borrarse con él. La pantalla MUST leer solo la fila de la persona con sesión y de ese local, y MUST verificar que los ids de adentro coincidan. Una fila del formato anterior, sin envío, MUST leerse como un carrito sin envío. Cualquier otro formato, o un carrito dañado o que no cumple sus reglas, MUST descartarse y empezar uno vacío. Si solo el envío está dañado o su `id` no es el del carrito, MUST conservarse el carrito con su `id` y marcarse como incierto.

#### Scenario: Recargar no pierde la venta
- **WHEN** hay 3 líneas, una por peso y una manual, y se recarga la página
- **THEN** están las mismas líneas, cantidades, precios y el mismo `id`

#### Scenario: Otra persona en el mismo aparato
- **WHEN** a Ana se le vence la sesión con 2 líneas cargadas y Beto ingresa en el mismo navegador
- **THEN** Beto ve una venta vacía y, cuando Ana vuelve a ingresar sin que nadie haya cerrado sesión, ve sus 2 líneas

#### Scenario: Dos locales
- **WHEN** la misma persona arma una venta en un local y abre otro local
- **THEN** cada local tiene su propio carrito

#### Scenario: Fila dañada
- **WHEN** la fila guardada tiene una cantidad negativa o un `id` que no es UUID v7
- **THEN** la pantalla abre con un carrito vacío y no falla

#### Scenario: Actualización de la app
- **WHEN** se abre la pantalla con una fila del formato anterior de 2 líneas
- **THEN** están las 2 líneas y el mismo `id`

#### Scenario: Envío dañado
- **WHEN** el carrito guardado es válido y el envío no
- **THEN** se conservan las líneas y el `id`, y la venta queda marcada como que puede haberse registrado

#### Scenario: La referencia no queda guardada
- **WHEN** se registra una venta fiada con un nombre en la referencia
- **THEN** la fila guardada ya no contiene ese nombre

### Requirement: El id de la venta se conserva
El `id` SHALL generarse con `newSaleId()` al empezar una venta y MUST conservarse al agregar, corregir o quitar líneas, al vaciar el carrito línea por línea, al recargar, al volver del cobro y al reenviar (RN-OF-01). Solo MUST cambiar al cancelar con confirmación, al elegir "Empezar de nuevo", cuando la venta quedó registrada, tras `VT-E12` o al dejar una venta sin confirmar. Con un envío incierto, cancelar y "Empezar de nuevo" MUST NOT cambiarlo: la única salida es dejar la venta sin confirmar (`pos-sale-submission`). El cobro SHALL tener una operación explícita para empezar otra venta y MUST NOT haber otra forma de cambiar el `id`.

#### Scenario: Corregir después de un rechazo
- **WHEN** un envío se rechaza, se vuelve al carrito, se quita una línea y se cobra otra vez
- **THEN** el segundo envío lleva el mismo `id` que el primero

#### Scenario: Vaciar a mano
- **WHEN** se quitan una por una todas las líneas y se agrega otro producto
- **THEN** el `id` es el mismo

#### Scenario: Cancelar con un envío incierto
- **WHEN** un envío quedó sin respuesta, el reintento se rechaza, se vuelve al carrito y se toca `Esc`
- **THEN** no se ofrece cancelar como una venta común, sino dejarla con el aviso de que puede haberse registrado

### Requirement: Limpieza del carrito al cerrar sesión
La feature SHALL registrar la limpieza `pos-cart` en `src/app/logout-cleanups.tsx`, desde una entrada angosta que no arrastre la pantalla, Zod ni el dominio a todas las páginas. Con motivo `logout` MUST vaciar todos los carritos del dispositivo y avisar a las otras pestañas, que MUST soltar el suyo de la memoria y no volver a guardarlo. Con motivo `login-screen` MUST NOT borrar nada. Si hay un carrito con líneas, MUST registrar un aviso para el cierre de sesión que no diga qué productos tiene ni de quién es. Si hay un envío sin respuesta definitiva, el aviso MUST decir que hay una venta que no se sabe si quedó registrada.

#### Scenario: Cerrar sesión borra el carrito
- **WHEN** se cierra sesión con 2 líneas y se confirma
- **THEN** la base `pos-cart` queda vacía

#### Scenario: La sesión venció
- **WHEN** la persona llega a `/login` sin haber tocado "Cerrar sesión"
- **THEN** su carrito sigue guardado y lo encuentra al volver a ingresar

#### Scenario: Otra pestaña abierta
- **WHEN** hay dos pestañas y se cierra sesión en la que no tiene la venta
- **THEN** la otra suelta el carrito y la base sigue vacía después de 2 segundos

#### Scenario: Cerrar sesión con un envío sin respuesta
- **WHEN** se toca "Cerrar sesión" con un envío sin respuesta
- **THEN** el aviso dice que esa venta puede no haberse registrado, sin productos ni nombres
