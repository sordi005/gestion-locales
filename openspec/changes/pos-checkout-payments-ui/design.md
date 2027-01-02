## Resumen para el CEO

**Qué ve el cajero**

1. Toca "Cobrar". Ve el total y, ya elegido, "Efectivo" por todo.
2. Si paga justo en efectivo: "Confirmar" y listo.
3. Si paga con un billete grande: toca el billete y ve el vuelto en grande.
4. Si paga con otro medio: lo toca. Si es una parte, corrige el monto y el resto queda en efectivo.
5. Confirma. Aparece "Venta N.º 123 registrada", el vuelto, y ya puede escanear lo del cliente siguiente.

**Qué pasa cuando algo sale mal**

| Situación | Qué hace la pantalla |
|---|---|
| Se corta internet antes de mandar | Lo dice. La venta no salió y sigue ahí |
| Se corta justo mientras se manda | Dice que no sabe si quedó registrada y ofrece reintentar. No se duplica |
| Se recarga la página en ese momento | Vuelve a la misma venta y pregunta sola al servidor |
| Otro cerró la caja | Lleva a abrirla y registra esa misma venta en la caja nueva |
| La venta ya estaba registrada con otros datos | Muestra su número y ofrece empezar otra |
| Un producto cambió o se desactivó | Vuelve a la lista y marca cuál es |

Las dos preguntas (P1 y P2) están al final, ya respondidas: A en las dos.

## Context

Verificado en `8f854bf`:

- **Regla de cobro (C-13)**: `@/features/payments` ya tiene todo el cálculo (`startCheckout`, `addPayment`, `setPaymentAmount`, `setCashReceived`, `confirmCheckout`). El efectivo es siempre el resto: no se escribe.
- **Payload (C-13)**: `buildSalePayload` lo arma y `withCashSession` cambia solo la caja. Lo que se armó al confirmar es la unidad de reintento.
- **Registro (C-16)**: la acción `registerSale` existe y es idempotente por `id`. `VT-E13` es "no sé si se registró".
- **Venta (C-19)**: el estado no tiene fase de cobro; `checkout` solo deja un aviso. `startNewSale()` es la única forma de cambiar el `id`.
- **Página**: `getSaleAvailability` lee la caja, pero no manda su `id` ni los medios al cliente.
- **Next**: el cliente despacha las Server Actions **de a una**; una que no contesta frena a la siguiente (`docs/01-app/02-guides/server-actions.md`, "Sequential dispatch").

## Goals / Non-Goals

**Goals:**
- Cobrar una venta real, con cualquier combinación de medios, en el celular y en la PC.
- Que un corte, una recarga o un doble toque no cobren dos veces ni pierdan una venta.
- Que la venta más común (efectivo justo) sean dos toques desde el carrito.

**Non-Goals:** los de "Fuera de alcance" de la propuesta.

## Decisions

### D1. El cobro es una fase de la venta, no otra página ni un diálogo

`SaleState` suma `phase`: `cart`, `checkout` (con el `Checkout` de C-13) o `submitting` (D4). En el cobro se ve el total, los pagos y "Volver"; la lista queda como resumen sin controles. Es un solo árbol para los dos anchos, como D14 de C-19: C-21 cambia el layout sin tocar el estado.

*Descartado:* otra ruta. Perdería el carrito en memoria y la pestaña dueña de la venta. *Descartado:* un diálogo, que en el celular queda chico y apaga la captura del lector.

El cobro a medio cargar **no se guarda**: al recargar se vuelve al carrito. Rehacerlo son dos toques, y así no queda guardado un pago que el cajero ya no mira.

### D2. Entrar y volver

"Cobrar" controla el carrito como hoy. Con un código todavía buscándose (`lookingUp`) no entra y avisa: cobraría una venta incompleta. La búsqueda tiene un tope de 4 segundos. Sin productos, el botón "Cobrar" se ve apagado (hallazgo 5 de `docs/impeccable-diagnostico.md`); `F9` sigue avisando que la venta está vacía. "Volver" y `Esc` retroceden **un paso**: quitan el último pago y, sin pagos, vuelven al carrito, con el mismo `id`. *(Cambió el 2027-01-02, pedido del CEO al probarlo: antes descartaban todo.)*

**El "atrás" del celular hace lo mismo.** Cada paso del cobro suma una entrada al historial del navegador: una al abrirlo y una por pago. "Atrás" consume una, y la pantalla retrocede ese paso. Cuando el paso se deshace por otro lado (un botón, `Esc`, la venta registrada), las entradas de más se descartan. No cambia la dirección ni guarda datos de la venta en el historial: solo el número de paso.

Las entradas se agregan al tocar y no al volver: Chrome en Android saltea, al apretar "atrás", las que una página sumó sin que nadie la toque. Por eso un envío suma varias de una vez: "atrás" repetido mientras no hay respuesta las gasta sin salir de la pantalla. Si igual se sale, no se pierde nada: la venta está guardada y se retoma al volver (D6).

*Descartado:* preguntar "¿Salir?" en cada "atrás": es un toque de más en lo que se hace todo el día.

### D3. Los medios y la caja viajan con la página

`getSaleAvailability` suma `cashSessionId` y los medios activos (`readPaymentMethods`, que ya existe).

**Cambia lo que decía `CHANGES.md`**, que pedía sumarlos a la caché del catálogo (C-11). Motivos: sin conexión tampoco se puede cobrar (DD-31), son menos de diez filas y la página ya va al servidor por la caja. La caché obligaría a cambiar cinco lugares y a reconstruir el catálogo en cada dispositivo. Cuando haya cola sin conexión se vuelve a mirar.

Si no se pueden leer, la página falla con su error normal; nunca se muestra un cobro sin medios. `PA-E05` vuelve a leer la página.

### D4. Guardar primero, mandar después

Al confirmar:

1. Se arma el payload (`now` se lee acá, una sola vez).
2. Se guarda en la fila del carrito como `pending`. Si otra pestaña tomó la venta, **no se manda**.
3. Se manda.
4. Con la respuesta se actualiza el estado (D5).

Si guardar falla o tarda más que su tope, se manda igual y sigue el aviso de C-19 de que la venta no se guarda en este aparato: guardar nunca frena una venta.

Si el indicador no dice "En línea", antes del paso 2 se prueba el servidor con `serverIsReachable()`. Si no contesta, no se mandó nada: se dice y se sigue en el cobro. Con el indicador en línea no se prueba, para no sumar demora.

### D5. Qué se hace con cada respuesta

| Respuesta | Qué se sabe | Pantalla |
|---|---|---|
| Registrada | Está | Resumen y carrito nuevo (D8) |
| Registrada, `voided` | Está y se anuló | Lo dice, sin vuelto, y carrito nuevo |
| `VT-E13`, corte o tope de tiempo | **No se sabe** | "No sabemos si se registró" + Reintentar |
| `VT-E01`, `VT-E06` | No hay esa caja | Abrir la caja (D7) |
| `VT-E12` | Está, con otros datos | Su número, si viene, y "Empezar otra venta" |
| `PA-E*` | Rechazada | Sigue en el cobro, con el error en su pago |
| `VT-E02` a `VT-E05`, `VT-E07` | Rechazada | Vuelve al carrito, con la línea marcada |
| `VT-E14` | Rechazada | Sin permiso o cuenta suspendida; la venta queda guardada |

**Un rechazo después de un envío sin respuesta no prueba que la venta no exista** (riesgo anotado por C-16). Por eso el envío guarda `uncertain`. Una vez en `true` no vuelve a `false` hasta una respuesta definitiva (registrada o `VT-E12`). Con `uncertain`:

- los textos dicen "puede haberse registrado";
- se puede corregir y volver a mandar, siempre con el **mismo `id`**: si la primera entró, contesta `VT-E12`;
- cancelar la venta usa la salida de P1.

Mientras la respuesta sea "no se sabe", el carrito está bloqueado y solo se reenvía ese payload.

### D6. Reintentar, con un tope y sin quedar detrás de un envío colgado

El cliente espera 15 segundos. Pasado el tope, el estado es "no se sabe".

Next manda las acciones de a una, así que un reintento quedaría esperando al envío colgado. Al reintentar:

- si el envío anterior ya terminó, se manda de nuevo;
- si sigue colgado y el envío está guardado, **se recarga la página**: corta la cola, y al abrir la venta se reenvía sola;
- si no está guardado, se espera al anterior y se dice.

Al abrir la pantalla con un `pending`, se reenvía una vez sola: es el mismo payload y no puede duplicar. Si falla, queda el botón.

Una respuesta que llega tarde vale si dice "registrada", porque es la verdad del mismo payload. Si es un rechazo de un intento viejo, se ignora: cada intento lleva un número.

*Descartado:* un Route Handler con `AbortSignal`. Permitiría cortar el envío, pero abre un segundo camino para registrar ventas (regla dura 2) por un caso raro que la recarga resuelve.

### D7. La caja se cerró mientras se cobraba

Con `VT-E06` se vuelve a leer la página. Sin caja abierta aparece el panel de C-19 con "Abrir la caja" (`cashOpenHref` con vuelta a Vender), que además dice que hay una venta esperando. Al volver, el `cashSessionId` de la página es distinto al del payload: se ofrece "Registrar en la caja nueva", que usa `withCashSession`. No va solo, porque el cajero tiene que saber en qué caja entra.

Un `pending` **siempre se reenvía primero con su caja original**: si ya estaba registrada, el servidor la devuelve aunque esa caja esté cerrada.

### D8. Después de cobrar: el carrito nuevo ya está atrás

Con la venta registrada se llama enseguida a `startNewSale()`, que también borra el `pending`. El resumen (`lastSale`) se muestra arriba: número, total, medios y vuelto grande, con los números **del servidor**. Se cierra con "Listo", `Enter` o la primera lectura del cliente siguiente, que ya entra en la venta nueva.

Así, cerrar el navegador mientras se mira el vuelto no deja una venta cobrada en el carrito. C-24 agrega ahí el botón del comprobante.

### D9. Teclado: el foco decide qué es un dígito

Los dígitos eligen el medio o escriben un monto según dónde está el foco (KB 08, D14 de C-13).

- Al entrar, el foco está en el panel: `1`-`9` eligen el medio, `Enter` confirma, `Esc` vuelve.
- Elegir **efectivo** lleva a "Entregó". Elegir **otro medio** lo agrega por lo que falta y lleva a su monto, seleccionado.
- En un campo, los dígitos escriben, `Enter` acepta y vuelve al panel, y `Esc` vuelve al panel sin cambiar el monto.
- Si el medio exige referencia y falta, `Enter` en el monto lleva a la referencia.

Efectivo justo: `F9`, `Enter`. Efectivo con vuelto: `F9`, `1`, `5000`, `Enter`, `Enter`.

**`Enter` mantenido no confirma** (`event.repeat`) y el botón se bloquea al primer toque.

**Lector USB.** Sus dígitos elegirían medios de pago. El escáner sigue montado durante el cobro, así su `Enter` no confirma y lo escrito en un campo se deshace (`barcode-scanner`); la lectura avisa "Volvé al carrito para agregar productos". Además, un dígito elige el medio recién a los 60 ms y solo si no llegó otra tecla: el lector escribe con menos de 30 ms entre teclas, y una persona no nota la espera.

### D10. Efectivo

"Entregó" es opcional: vacío es "justo". Los botones son $ 1.000, $ 2.000, $ 10.000 y $ 20.000, y **suman** (P2). "Borrar" lo vacía. Si no alcanza se ve "Faltan $ X" y no se puede confirmar.

Si los otros medios cubren todo, el efectivo queda a la vista en $ 0, sin "Entregó" ni billetes, y lo escrito no se manda (ya lo resuelve `confirmCheckout`).

**Pago combinado a la vista** *(2027-01-02, pedido del CEO al probarlo)*. El medio elegido sigue tomando todo, que es lo más común. Como nada decía que el monto se puede bajar, ese pago muestra "Paga una parte en efectivo": lleva a su monto, seleccionado, y dice que el resto va en efectivo. Los medios no se apagan: tocar otro lleva al mismo monto. *Descartado:* escribir la parte en efectivo; el efectivo es siempre el resto (RN-PA-06) y habría dos montos que se corrigen entre sí.

### D11. Qué se guarda en el dispositivo

El `pending` incluye la referencia del pago, que en un fiado puede ser el nombre de un cliente. C-19 prohíbe guardar datos de clientes junto al carrito. Hace falta esta excepción: reintentar **el mismo** payload la exige. Se acota así:

- existe desde que se confirma hasta que hay una respuesta definitiva;
- se borra al cerrar sesión, como el carrito;
- nunca va a un log, a una URL ni al texto de un aviso.

La fila pasa a la versión 2. Las de versión 1 se leen como carritos sin envío, así que actualizar la app no pierde ventas. Lo que se lee pasa por `salePayloadSchema`, y su `id` tiene que ser el del carrito.

Si el `pending` está dañado pero el carrito sirve, se conserva el carrito con su mismo `id` y `uncertain` en `true`: descartarlo escondería una venta que pudo registrarse.

### D12. Dos tandas, dos PRs

| Tanda | Qué trae | Se ve | Espera a |
|---|---|---|---|
| A | Estado del cobro, envío, guardado y reintento, sin pantalla | No | El "dale" del CEO a este diseño |
| B | Pantalla, teclado, resumen y E2E | Sí | A, y la prueba del CEO |

## Risks / Trade-offs

- **[La recarga de D6 depende de cómo Next encola las acciones]** → La primera tarea lo prueba con un envío colgado de verdad, antes de escribir el resto.
- **[Un cajero cambia de venta sin saber si la anterior entró]** → P1. Hasta C-25 no hay listado donde mirarlo.
- **[`uncertain` se pierde si no se pudo guardar y se cierra la pantalla]** → Queda el aviso permanente de C-19 y el de "Cerrar sesión".
- **[60 ms no alcanzan con un lector lento]** → Lo que se agregue queda a la vista y no se confirma solo. Se mide si un piloto usa lector.
- **[Los medios cambian con la pantalla abierta]** → El servidor rechaza con `PA-E05` y se releen.

## Migration Plan

Sin cambios en la base. Volver atrás es revertir el PR: la versión anterior descarta las filas de versión 2, así que no hay que hacerlo con una venta sin confirmar en un local.

## Entregas a otros changes

- **C-21**: el cobro ya se usa a 360 px; falta el teclado numérico propio y el uso con una mano.
- **C-24**: `lastSale` tiene lugar para el botón del comprobante.
- **C-25**: el listado le da a P1 dónde mirar si la venta entró.
- **C-34**: reintento automático sobre el mismo `pending`.

## Preguntas para el CEO (respondidas)

### P1. Se cortó internet justo al cobrar y no sabemos si la venta quedó. ¿El cajero puede dejarla y seguir con otra?

**Decidido el 2026-12-29: A.** Respuesta del CEO: "lo que tú recomiendes" (corregido el tipeo), sobre la recomendación A.

- **A (recomendada)**: primero tiene que reintentar. Si vuelve a fallar, aparece "Dejarla y empezar otra", que avisa: "Puede haber quedado registrada. Anotala para revisarla". En el kiosco: el mostrador no se traba nunca, y queda claro que hay algo para revisar.
- **B**: no puede seguir hasta que el sistema conteste. En el kiosco: nunca queda una venta en duda, pero si algo falla el cajero no puede vender en ese aparato.

### P2. Los botones de billetes, ¿suman o reemplazan?

**Decidido el 2026-12-29: A, y el diseño aprobado.** Respuesta del CEO: "Dale", a programar el cobro con los botones que suman.

- **A (recomendada)**: suman. Dos toques en $ 2.000 son $ 4.000. En el kiosco: sirve cuando pagan con varios billetes; si se equivoca, toca "Borrar".
- **B**: reemplazan. En el kiosco: un toque de más no molesta, pero con dos billetes hay que escribir el monto.
