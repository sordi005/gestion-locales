## Resumen para el CEO

Este change arma la pantalla donde el cajero **carga la venta**. Todavía no cobra: el cobro es la pieza siguiente (C-20).

**Qué ve el cajero, paso a paso**

1. Entra a Vendí y cae directo en "Vender". Si la caja está cerrada, la pantalla se lo dice y no deja vender hasta abrirla.
2. Escanea con la cámara del celular, o con el lector si tiene. El producto aparece en la lista con su precio. Si lo escanea otra vez, suma 1.
3. Si no tiene el código a mano, lo busca por nombre y lo toca.
4. El total se ve siempre, en grande.
5. Con los botones `+` y `−` cambia la cantidad. Antes de quitar la última unidad, pregunta.
6. Toca "Cobrar" y pasa al cobro.

**Qué pasa cuando algo no es un escaneo simple**

| Situación | Qué hace la pantalla |
|---|---|
| El código no existe | Ofrece cargarlo (nombre y precio) o venderlo como ítem manual |
| El producto no tiene precio | Pide el precio, lo guarda para la próxima y sigue |
| No se pudo guardar ese precio | Se vende igual y avisa que no quedó guardado |
| Se vende por peso (fiambre) | Pide los kilos y muestra cuánto sale |
| No tiene código (fotocopias) | Ítem manual: qué es y cuánto sale |
| El producto está desactivado | Avisa y deja venderlo como ítem manual (P4) |
| Se recarga la página o se corta internet | La venta sigue ahí, con todo lo cargado |
| Se vence la sesión | Vuelve a ingresar y encuentra su venta |
| Entra otra persona en el mismo aparato | Empieza con la venta vacía: no ve la de la otra |

Las cuatro preguntas (P1 a P4) están al final, ya respondidas: A en todas.

## Context

Verificado contra el código en `1d261ce`:

- **Dominio (C-13)**: `@/features/pos` ya tiene todas las operaciones del carrito, los atajos como datos y `resolveHotkey`. Falta el estado de pantalla y quien escuche el teclado.
- **Caché (C-11)**: `useCatalogCache()` da `search`, `findByBarcode`, `status` y `refresh`; el provider ya está montado en el layout del local. `useScanResolver` (caché y después base) existe, pero **no está exportado** de la feature.
- **Escáner (C-10)**: `Scanner.Root` captura el lector aunque el foco esté en otro lado. Los diálogos abiertos cortan la captura: la ráfaga se escribe en el campo con foco.
- **Alta rápida (C-12)**: en modo alta ofrece "Vender como ítem manual". En modo precio **no**: el componente acepta la función y no la usa. Si falla el guardado, tampoco deja seguir.
- **Precio $ 0**: un `owner` o `manager` puede dejarlo (ficha del producto, alta del catálogo). Lo frenan dos lugares de la base: `set_initial_sale_price` y el trigger `guard_employee_product_write`. La nota de C-13 nombra solo el primero.
- **Limpiezas (C-05)**: las tareas corren al tocar "Cerrar sesión" **y** al abrir `/login`, sin saber cuál de las dos fue.
- **Caja (C-14, C-17)**: no hay ninguna lectura de la caja abierta en la app. El seed tiene una abierta en Norte y ninguna en Sur.
- **Registro (C-16)**: un reintento con el mismo `id` no duplica. Un `id` distinto para la misma venta sí la cobraría dos veces.

## Goals / Non-Goals

**Goals:**
- Armar una venta real de punta a punta, con cualquier producto, sin callejones sin salida.
- No perder un carrito por un accidente, y no mostrárselo a otra persona.
- Dejar el estado y los componentes listos para que C-20 (cobro) y C-21 (celular) sumen sin rehacer.

**Non-Goals:** los de "Fuera de alcance" de la propuesta.

## Decisions

### D1. La página decide; la pantalla vende

`vender/page.tsx` es un Server Component: llama a `requireLocationContext`, lee la caja abierta y elige qué mostrar.

| Situación | Qué muestra |
|---|---|
| Organización suspendida | El aviso del marco y un panel "No se pueden cargar ventas" |
| Sin caja abierta | Panel "No hay una caja abierta" (D2) |
| Con caja abierta | `<SaleScreen/>` |

Al cliente cruzan solo `userId`, `orgId`, `locationId`, `role` y `{ id, openedAt }` de la caja. Sin `loading.tsx` en el segmento (lo vigila un test).

### D2. Sin caja: un panel con un botón, no una redirección

KB 03 y RN-VT-06 dicen que la pantalla "lleva a abrirla". Se hace con un panel y un botón "Abrir la caja", que aparece cuando la sección `caja` está construida en el registro. Mientras C-22 no exista, el panel dice que la apertura todavía no está disponible. C-22 marca `caja` como construida y el botón aparece solo, sin tocar C-19.
*Descartado:* redirigir a `/caja`: hoy es un 404 y después deja a la persona en otra pantalla sin explicarle por qué.

La caja puede cerrarse desde otro aparato con la venta armada. La página se vuelve a leer al volver a la pestaña tras más de 60 segundos. El control de verdad es `register_sale` (VT-E06). El carrito no se pierde en ningún caso.

`readOpenCashSession(client, { organizationId, locationId })` va en `features/cash/server.ts`. C-22 necesita la misma lectura: el primero que se aplique la crea y el otro la usa.

### D3. Un reducer puro sobre el dominio

`features/pos/domain/sale-state.ts` guarda `{ cart, selectedKey, prompt, queue, notice }`. No repite ninguna regla del carrito: llama a las funciones de C-13. El `id` de una venta nueva entra en la acción (`start_new_sale`), porque un reducer puede correr dos veces.

Todo producto entra por un solo camino, `offerProduct(product, quantity, scan)`, venga del escáner, de la búsqueda o de la hoja de alta:

1. Desactivado → aviso con ítem manual (D8).
2. Sin precio y no está en el carrito → hoja del precio.
3. Por peso → pide los kilos.
4. Si no → a la lista, y queda como línea seleccionada.

Un producto por peso y sin precio pide primero el precio y después el peso.

**Ajustes del apply (tanda A), sin cambiar reglas:**

- Cada pregunta lleva un `id` y la respuesta lo devuelve (`promptId`): una respuesta que llega tarde no contesta la pregunta siguiente.
- La acción recibe `multiplier` (el `N*`), no una cantidad: en un producto por peso los kilos los escribe el cajero.
- Si el mismo código desconocido o el mismo producto sin precio se leyó varias veces, se contesta una sola vez y vale para todas las lecturas en espera.

**Ajustes del apply (tanda B), sin cambiar reglas:**

- Cada lectura lleva el `id` de la venta para la que se leyó (`forSale`): si la base contesta cuando ya empezó otra venta, no entra en la nueva.
- La hoja del precio informa `priceResult` (`saved`, `taken`, `not_saved`) y el precio escrito. Si al releer el producto sigue en $ 0 (D9), se trata como "no se pudo guardar" y se vende igual.
- No hay fase `checkout` en el estado todavía: "Cobrar" controla el carrito y avisa. La fase la agrega C-20, que también decide qué hacer si se cobra con un código todavía buscándose (`lookingUp`).
- Al cliente cruza además la zona horaria del local: la hora de apertura y la de una venta vieja se muestran en esa zona, no en la del aparato.
- Todos los diálogos descartan la ráfaga del lector, también las confirmaciones (su `Enter` contestaría solo). En la búsqueda, la ráfaga agrega el producto de ese código; si no está en la caché, queda escrita sin resultados.
- Tocar afuera no cierra el diálogo del peso ni el del ítem manual. Con la tecla apretada se repiten solo `+`, `-` y las flechas: `Supr` borra una línea por toque.
- La página pregunta a `getSaleAvailability` (`@/features/pos/server`) y dibuja `<SaleEntry/>`: la venta, "sin caja" o "suspendida". Al cliente no cruzan ni el rol ni el `id` de la caja, porque esta pantalla no los usa; C-20 suma el `id` cuando lo necesite para cobrar.
- Al volver después de 60 segundos se comprueba la red antes de releer la caja (`serverIsReachable`, compartida con C-22): un `router.refresh()` sin red recarga la página entera. Sin red, se relee cuando vuelve.
- Con `vender` construida, `/` lleva a Vender, salvo al dueño en el celular, que sigue yendo a la caja (orden de C-06, sin cambios).

### D4. Cada lectura cuenta

La pantalla "Productos" se queda con la última lectura; en la venta eso perdería productos. Acá:

- lo que está en la caché entra en el momento;
- lo que hay que consultar a la base se resuelve aparte, con un tope de 4 segundos (después vale como desconocido);
- lo que necesita una respuesta del cajero va a una **cola**: se muestra de a uno y en orden de llegada;
- con algo abierto, el escáner está apagado (`enabled={false}`).

### D5. El carrito guardado

Base de IndexedDB propia, `pos-cart`, aparte de la del catálogo, que se vacía al cambiar de formato. Una fila por **persona y local**: `{ version, userId, organizationId, locationId, cart, updatedAt }`.

- Se guarda en cada cambio, en orden. Al abrir se valida con Zod y con las reglas del carrito; una fila dañada se descarta.
- La pantalla lee solo la fila de la persona con sesión. Otra persona nunca recibe ese carrito.
- Mientras se lee, la pantalla muestra un esqueleto y no acepta lecturas.
- Si IndexedDB falla, se vende igual y avisa: "Si cerrás esta pantalla, se pierde la venta".
- Si el carrito recuperado tiene más de 30 minutos, avisa la hora y ofrece "Empezar de nuevo". Nunca se borra solo.

**Ajustes del apply (tanda A):**

- La fila suma `holder`, la pestaña que tiene la venta, y existe desde que se abre la pantalla. Cada escritura comprueba, en la misma transacción, que la fila siga y sea suya. Los avisos entre pestañas pueden llegar tarde; esta comprobación no depende de ellos.
- Si no se puede **leer** lo guardado (o tarda más de 3 segundos), se vende en memoria y esa sesión no escribe: podría pisar una venta que no vio.

*Descartado:* `localStorage` (bloquea la pantalla al escribir y no tiene transacciones) y guardar el carrito en el servidor (no es un documento, KB 13 §2.1).

### D6. El `id` de la venta cambia solo cuando empieza otra venta

El `id` nace con el carrito. Corregir, quitar líneas (aunque quede vacío), recargar o reenviar **no** lo cambian. Solo cambia al cancelar la venta con confirmación, al elegir "Empezar de nuevo" o cuando C-20 avise que la venta quedó registrada.

Es lo que evita cobrar dos veces: si el primer envío entró y se perdió la respuesta, el segundo responde VT-E12 con el número.

**Dos pestañas con el mismo carrito** tendrían el mismo `id`. Un Web Lock por persona y local deja la venta en una sola: la otra dice "La venta está abierta en otra pestaña" y ofrece "Usar acá", que la toma y vuelve a leer lo guardado. Sin Web Locks, la pantalla funciona igual y sin esa protección.

**Ajuste del apply (tanda A):** al abrir se espera hasta 300 ms por el Web Lock, en vez de rendirse en el momento: al recargar, la pestaña anterior tarda un instante en soltarlo.

### D7. Cerrar sesión no es lo mismo que perder la sesión

`runLogoutCleanups(reason)` recibe `"logout"` (tocó "Cerrar sesión") o `"login-screen"` (se abrió `/login`: venció, falló la verificación o entró directo).

| Motivo | Caché del catálogo | Carrito |
|---|---|---|
| `logout` | se vacía | se borra |
| `login-screen` | se vacía, como hoy | **se conserva** |

Con eso se resuelve la nota de C-05: si no se pudo verificar la sesión, no se borra nada que no se pueda reconstruir. Separar por persona alcanza para que nadie vea el carrito de otro.

- Al cerrar sesión se borran **todos** los carritos del aparato: la limpieza no conoce el id de la persona y KB 08 pide borrarlos. Caso raro que se acepta: a A se le venció la sesión con una venta armada, entra B y cierra sesión; la venta de A se pierde.
- Antes de cerrar, el botón pregunta si hay algo que se pierde (`registerLogoutWarning`). Si hay una venta sin cobrar, pide confirmar (P2). El aviso no dice qué productos tiene.
- Las otras pestañas reciben un aviso, sueltan el carrito de la memoria y dejan de guardar. Sin esto, lo volverían a escribir.
- La entrada `@/features/pos/logout-cleanup` es angosta, como la del catálogo: se carga en todas las páginas.

**Ajustes del apply (tanda A):**

- El aviso también cubre una venta que no se pudo guardar y está solo en memoria.
- La pantalla de error (`src/app/error.tsx`) cerraba sesión sin correr las limpiezas y dependía de `/login`, que ahora conserva la venta. Usa `LogoutForm`, con el mismo aviso y la misma limpieza.
- Las consultas de aviso tienen un tope de 1 segundo: nunca traban el cierre de sesión.

**Para C-20:** un envío sin respuesta (VT-E13) no se puede borrar ni cancelar. C-20 suma ese estado a la fila guardada y la limpieza lo respeta.

### D8. Precio que no se guarda, e inactivos

La hoja del precio termina de una de estas formas, y la venta sabe cuál:

| Resultado | Línea |
|---|---|
| Guardado por el cajero | `set_at_sale`, con ese precio |
| Otra persona lo puso antes | `catalog`, con el precio que quedó y un aviso |
| No se pudo guardar | "Vender igual": `set_at_sale`, con aviso de que no quedó guardado |
| Eligió ítem manual | `manual`, con el nombre del producto |

Un producto desactivado no entra como producto (VT-E05, también en la base). La pantalla ofrece el ítem manual con el nombre y el precio ya puestos (P4). Si va por peso, el importe queda **vacío**: el precio del catálogo es del kilo entero y el ítem manual no pide peso, así que el cajero escribe cuánto sale. Propuesto al fundador, que respondió el 2026-12-29: "ok , eso lo vamos a ver bien en las pruebas completas". **A confirmar en las pruebas completas.**

### D9. Precio $ 0 (P1 = A)

Una migración, sin tablas nuevas:

- `set_initial_sale_price` acepta un producto con precio `NULL` **o** `0`. Si era `0`, exige un precio mayor a 0 y lo registra con origen `sale_counter`.
- `guard_employee_product_write` deja al `employee` pasar de `NULL` **o** `0` a un precio mayor a 0.
- El `CHECK` de `price_changes.source` suma `sale_counter`. En el historial se lee "Puesto en la venta".

Cambiar un precio mayor a 0 sigue siendo del dueño o del encargado. Es un permiso sobre plata: va en su propio PR, con pgTAP y el "dale" del CEO. Mientras tanto, un producto en $ 0 se vende igual por el camino "no se pudo guardar": la pantalla no depende de esta tanda.

**Ajustes del apply (tanda C), sin cambiar reglas:**

- La función actualiza solo si el precio sigue siendo el que leyó: la segunda de dos personas recibe `55000`, y con el comercio suspendido sigue siendo `42501`.
- El origen `sale_counter` lo pone la función, que es el único camino de la pantalla. Un `UPDATE` directo del `employee` de $ 0 a un precio queda `quick_create` (con precio anterior, nuevo y quién), como marca la regla de origen de C-08.
- La pantalla de venta no cambió. Lo cubre un E2E en `sale.spec.ts`.

### D10. Teclado

`<Hotkeys/>` en `shared/ui` escucha en `window`, en la fase normal. La captura del lector va antes y frena lo suyo.

| Dónde está el foco | Qué atajos corren |
|---|---|
| Campo del código | Todos. `Supr` solo si el campo está vacío |
| Otro campo de texto | Solo `F2`, `F8` y `F9` |
| Diálogo u hoja abiertos | Ninguno: el diálogo maneja su `Enter` y su `Esc` |

- El foco vuelve al campo del código al abrir y después de cada acción, solo con mouse o panel táctil de precisión (`pointer: fine`). En el celular no: abriría el teclado en cada toque.
- `Esc` con el carrito vacío no hace nada. Con líneas, pregunta, y el foco arranca en "Seguir con la venta".
- `F4` no hace nada hasta C-26 y no aparece en la ayuda.

### D11. Búsqueda, peso e ítem manual

- **Búsqueda (`F2`)**: un diálogo con un campo y la lista de `search`. `↑`/`↓` eligen y `Enter` agrega. `Enter` busca con el texto del momento, no con la lista dibujada: el lector escribe ahí y manda el `Enter` antes de que se redibuje.
- **Cantidad y peso**: un solo diálogo. En kilos muestra el total mientras se escribe y la lectura en gramos ("0,250 kg = 250 g"). De 20 kg para arriba pide confirmar (P3).
- **Ítem manual (`F8`)**: descripción e importe, los dos obligatorios.
- Peso e ítem manual descartan una ráfaga del lector, como ya hace el alta rápida: si no, un código de 13 dígitos quedaría como peso.

### D12. Cobrar, sin el cobro todavía

`F9` y el botón controlan el carrito con `checkCartForCheckout`. Si está bien, pasan a la fase `checkout` de **la misma pantalla**, que C-20 completa. Hasta entonces se avisa "El cobro todavía no está disponible" y el carrito queda igual.
*Descartado:* una ruta `/vender/cobrar`. Cada venta esperaría al servidor y, con mala conexión, no se podría ni abrir el cobro.

### D13. Conexión y sesión

El indicador es permanente y sale de `navigator.onLine` y del estado de la caché. C-34 suma el latido y el reintento sin cambiar la interfaz.

| Estado | Texto |
|---|---|
| Bien | "En línea" |
| Sin red, o la última sincronización falló | "Sin conexión: podés armar la venta" |
| `unauthenticated` | "Tu sesión venció. La venta queda guardada", con link para ingresar |
| `no-access` | "Ya no tenés acceso a este local", sin aceptar lecturas |

### D14. Un solo árbol, dos anchos

La pantalla se arma con piezas que leen el mismo contexto (`SaleProvider`): escáner, lista, total, acciones y diálogos. El ancho lo resuelve el CSS. No hay un componente para PC y otro para celular: montar dos veces el escáner duplicaría la captura y los ids.

**Qué queda listo para que C-21 no rehaga nada**

| Ya queda en C-19 | Lo suma C-21 |
|---|---|
| Estado, guardado, cola, diálogos | Nada: los usa igual |
| `Scanner.Camera` en modo continuo, visible en el celular | Fijarla arriba y ajustar el alto |
| Lista, total y "Cobrar" en una columna desde 360 px | Lista colapsable; total y botón fijos |
| Botones de al menos 44 px | Uso con una mano y teclado numérico propio |
| `+`, `−`, quitar, buscar e ítem manual sin teclado | Grilla grande (con C-26) |

### D15. Orden con C-21: se mantiene, con un piso de celular

Casi todos cobran con el celular (DD-36), así que se evaluó hacer primero ese layout. **Recomendación: no cambiar el orden**, porque C-21 también incluye el cobro en el celular y ese no existe hasta C-20. Lo que sí cambia es que C-19 se entrega **usable en el celular**: el CEO puede probarla con su teléfono desde esta pieza y no recién en C-21.

### D16. Tres tandas, tres PRs

| Tanda | Qué trae | Nivel | Espera a |
|---|---|---|---|
| A | Estado, guardado, pestañas, cierre de sesión | MEDIO | La propuesta mergeada |
| B | Pantalla, diálogos, teclado, E2E | MEDIO | A y la prueba del CEO |
| C | Precio $ 0 en la base | ALTO | El "dale" del CEO |

A y B son dos sesiones de apply. C es corta, usa el Supabase local y puede ir antes o después. El change se archiva con las tres.

## Risks / Trade-offs

- **"Vender" pasa a ser el inicio antes de que exista el cobro** → no hay clientes usándolo. Si molestara, es una línea del registro.
- **Barra inferior del celular**: con C-19 el dueño tiene 4 secciones y "Cuenta", que entran en 360 px con los mínimos actuales. Con "Caja" (C-22) serían 5 y "Cuenta": 372 px de mínimo, no entran. C-22 tiene que agregar "Más".
- **El navegador puede borrar IndexedDB** (iPhone sin instalar la app) → la caché ya pide almacenamiento persistente. Se pierde un carrito, nunca una venta registrada.
- **Productos inactivos vendidos como ítem manual no bajan stock** → queda en calidad de datos (RN-ES-10).
- **`navigator.onLine` dice "en línea" con un wifi sin internet** → lo completa C-34.
- **Otras piezas tocan el mismo requisito de `app-shell`** (C-22 marca `caja`) → quien archive segundo rehace su delta sobre la spec ya actualizada.

## Entregas a otros changes

- **C-20**: completar la fase `checkout`; usar `useSale()` y `startNewSale()` solo con la venta registrada o tras VT-E12; sumar el envío sin respuesta a la fila guardada y hacer que la limpieza y la cancelación lo respeten.
- **C-21**: D14.
- **C-22**: marcar `caja` como construida activa el botón del panel; usar `readOpenCashSession`; agregar "Más" en la barra inferior.
- **C-25**: "anular y rehacer" abre un carrito con otro `id` y las mismas líneas; no puede pisar una venta en curso.
- **C-26**: conectar `F4` pasando su acción a `<Hotkeys/>`; la ayuda lo muestra sola. `offerProduct` es la entrada de cada botón.
- **C-34**: reemplazar la fuente del indicador.

## Preguntas para el CEO (respondidas)

**Decidido el 2026-12-19: A en las cuatro.** Respuesta textual del CEO: "dale con la A en las cuatro". Las opciones quedan como registro.

### P1. Un producto quedó cargado con precio $ 0. ¿Lo puede corregir el empleado en el mostrador?

Hoy el empleado puede poner el **primer** precio de un producto que no tiene. Pero si alguien lo dejó en $ 0, el sistema cree que ya tiene precio y no lo deja.

- **A (recomendada)**: $ 0 es lo mismo que "sin precio". El empleado lo pone una vez, queda guardado para la próxima y en el historial figura quién fue. En el kiosco: se arregla solo en la primera venta.
- **B**: lo corrige solo el dueño o el encargado. En el kiosco: se vende igual con el precio que escribe el cajero, pero lo va a pedir **en cada venta** hasta que el dueño lo arregle.

En ninguna opción el empleado puede cambiar un precio que ya existe.

### P2. El cajero cierra sesión con una venta a medio cargar. ¿Qué hacemos?

- **A (recomendada)**: avisar "Hay una venta sin cobrar en este dispositivo. Si cerrás sesión, se pierde" y dejar elegir. En el kiosco: un toque de más, solo cuando hay algo cargado.
- **B**: borrarla sin avisar. En el kiosco: si fue sin querer, hay que escanear todo de nuevo.

En las dos, la persona siguiente empieza con la venta vacía.

### P3. En los productos por peso, ¿el cajero escribe kilos o gramos?

- **A (recomendada)**: kilos, como suele mostrarlos la balanza: `0,250`. Al lado se lee "250 g" y cuánto sale. De 20 kg para arriba pregunta si está bien, por si escribieron los gramos. En el kiosco: se copia lo que dice la balanza.
- **B**: gramos: `250`. En el kiosco: se escribe sin coma, pero hay que convertir si la balanza muestra kilos.

Conviene confirmarlo en la visita (PQ-12 sigue abierta). Cambiar de una a otra después es chico.

### P4. Escanean un producto que el dueño desactivó. ¿Se puede vender?

- **A (recomendada)**: avisar que está desactivado y dejar venderlo como ítem manual, con el nombre y el precio ya puestos. En el kiosco: no se pierde la venta; no baja stock y el dueño lo ve como ítem manual.
- **B**: no dejar venderlo hasta que el dueño o el encargado lo reactive. En el kiosco: si el dueño no está, el cliente se va sin el producto, o el cajero lo carga a mano igual con `F8`.
