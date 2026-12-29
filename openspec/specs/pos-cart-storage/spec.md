# pos-cart-storage Specification

## Purpose
Define el carrito guardado en el dispositivo: uno por persona y local, su recuperación, el `id` de la venta que se conserva, una sola pestaña a la vez y su limpieza al cerrar sesión.
## Requirements
### Requirement: Carrito guardado por persona y local
El carrito en curso SHALL guardarse en una base de IndexedDB propia (`pos-cart`) en cada cambio y en el orden de los cambios (RN-OF-03), en una fila por persona y local con la versión del formato, la organización y la hora. MUST NOT guardar costos, datos de clientes ni de otras personas. La pantalla MUST leer solo la fila de la persona con sesión y de ese local, y MUST verificar que los ids de adentro coincidan. Una fila de otro formato, dañada o que no cumple las reglas del carrito MUST descartarse y empezar uno vacío.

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

### Requirement: Recuperar el carrito al abrir
Mientras se lee lo guardado, la pantalla SHALL mostrar un esqueleto y MUST NOT aceptar lecturas. Si el carrito recuperado tiene líneas y más de 30 minutos, MUST avisar de qué hora es y ofrecer "Seguir" o "Empezar de nuevo". MUST NOT borrar un carrito solo por su antigüedad. Si IndexedDB no está disponible o falla, la venta MUST seguir en memoria, con el aviso de que se pierde al cerrar la pantalla.

#### Scenario: Carrito viejo
- **WHEN** se abre la pantalla con un carrito guardado hace 2 horas
- **THEN** se ve la hora a la que quedó y, al elegir "Empezar de nuevo", queda vacío con otro `id`

#### Scenario: Sin IndexedDB
- **WHEN** guardar falla
- **THEN** se puede seguir agregando productos y se ve el aviso

### Requirement: El id de la venta se conserva
El `id` SHALL generarse con `newSaleId()` al empezar una venta y MUST conservarse al agregar, corregir o quitar líneas, al vaciar el carrito línea por línea, al recargar, al volver del cobro y al reenviar (RN-OF-01). Solo MUST cambiar al cancelar con confirmación, al elegir "Empezar de nuevo" o cuando la venta quedó registrada. El cobro SHALL tener una operación explícita para empezar otra venta y MUST NOT haber otra forma de cambiar el `id`.

#### Scenario: Corregir después de un rechazo
- **WHEN** un envío se rechaza, se vuelve al carrito, se quita una línea y se cobra otra vez
- **THEN** el segundo envío lleva el mismo `id` que el primero

#### Scenario: Vaciar a mano
- **WHEN** se quitan una por una todas las líneas y se agrega otro producto
- **THEN** el `id` es el mismo

### Requirement: Una sola pestaña con la venta
Un carrito SHALL editarse en una sola pestaña a la vez. Con Web Locks, una segunda pestaña de la misma persona y local MUST decir que la venta está abierta en otra, sin aceptar lecturas, y ofrecer "Usar acá". Al tomarla, MUST leer lo último guardado, y la pestaña anterior MUST dejar de guardar y de aceptar lecturas. Sin Web Locks, la pantalla MUST funcionar sin esta protección.

#### Scenario: Segunda pestaña
- **WHEN** hay una venta de 2 líneas y se abre "Vender" en otra pestaña
- **THEN** la segunda muestra el aviso; con "Usar acá" muestra las 2 líneas y la primera queda bloqueada

### Requirement: Limpieza del carrito al cerrar sesión
La feature SHALL registrar la limpieza `pos-cart` en `src/app/logout-cleanups.tsx`, desde una entrada angosta que no arrastre la pantalla, Zod ni el dominio a todas las páginas. Con motivo `logout` MUST vaciar todos los carritos del dispositivo y avisar a las otras pestañas, que MUST soltar el suyo de la memoria y no volver a guardarlo. Con motivo `login-screen` MUST NOT borrar nada. Si hay un carrito con líneas, MUST registrar un aviso para el cierre de sesión que no diga qué productos tiene ni de quién es.

#### Scenario: Cerrar sesión borra el carrito
- **WHEN** se cierra sesión con 2 líneas y se confirma
- **THEN** la base `pos-cart` queda vacía

#### Scenario: La sesión venció
- **WHEN** la persona llega a `/login` sin haber tocado "Cerrar sesión"
- **THEN** su carrito sigue guardado y lo encuentra al volver a ingresar

#### Scenario: Otra pestaña abierta
- **WHEN** hay dos pestañas y se cierra sesión en la que no tiene la venta
- **THEN** la otra suelta el carrito y la base sigue vacía después de 2 segundos

