## Resumen para el fundador

Esta es la pantalla **Caja**: donde se abre la caja para empezar a vender y donde se anota la plata que entra o sale del cajón sin ser una venta.

**Qué ve el cajero, paso a paso**

1. Quiere vender y no hay caja abierta: la pantalla de venta se lo dice y le ofrece el botón "Abrir la caja".
2. Ve "En el último cierre se contaron $ 18.000", con ese monto ya escrito. Cuenta la plata del cajón. Si hay otra cantidad, la corrige y ve "Hay $ 2.000 más que en el último cierre". Queda anotado.
3. Toca "Abrir la caja" y vuelve solo a la venta.
4. Durante el turno toca uno de cuatro botones: **Gasto**, **Pago a proveedor**, **Retiro** o **Aporte**. Pone el monto y los datos que pida ese botón, y guarda.
5. Ve los movimientos y lo cobrado con Mercado Pago, débito y los demás medios. Del efectivo solo lee: "Lo vendido en efectivo se ve al cerrar la caja".

**Qué ve el dueño**: lo mismo, y además el efectivo vendido, cuánta plata debería haber en el cajón con la cuenta detallada, y el botón para anular un movimiento.

```
 Empleado (celular)              Dueño o encargado (celular)
┌──────────────────────────┐    ┌──────────────────────────┐
│ Caja abierta             │    │ Caja abierta             │
│ Ana · hoy 08:10          │    │ Ana · hoy 08:10          │
│ Monto inicial  $ 20.000  │    │ Debería haber  $ 13.000  │
│ [Gasto]  [Pago a prov.]  │    │ (ver la cuenta)          │
│ [Retiro] [Aporte]        │    │ [Gasto]  [Pago a prov.]  │
│ Cobrado en el turno      │    │ [Retiro] [Aporte]        │
│  Mercado Pago  $ 4.000   │    │ Cobrado en el turno      │
│  Débito        $ 2.200   │    │  Efectivo      $ 7.500   │
│  Lo vendido en efectivo  │    │  Mercado Pago  $ 4.000   │
│  se ve al cerrar la caja │    │  Débito        $ 2.200   │
│ Movimientos              │    │ Movimientos              │
│  Gasto: limpieza −$ 1.500│    │  Gasto: limpieza −$ 1.500│
│                          │    │                 [Anular] │
└──────────────────────────┘    └──────────────────────────┘
```

**Qué puede hacer cada uno**

| | Empleado | Encargado | Dueño |
|---|---|---|---|
| Abrir la caja | Sí | Sí | Sí |
| Cargar gasto, pago a proveedor, retiro o aporte | Sí | Sí | Sí |
| Anular un movimiento mal cargado | No (P1) | Sí | Sí |
| Ver el efectivo vendido y cuánto debería haber | No | Sí | Sí |

**Casos que pasan en un kiosco**

- **Dos celulares abren a la vez**: gana el primero. El segundo ve "Ana ya abrió la caja con $ 20.000. Seguís en esa misma caja", y su monto no se guarda.
- **Nadie cerró la caja de ayer**: si lleva más de 16 horas abierta, aparece un aviso con quién y cuándo la abrió. Se puede seguir vendiendo (P2). El botón para cerrarla llega con C-23, el change que sigue.
- **Se corta internet al guardar un gasto**: la pantalla dice "No pudimos confirmar si se guardó" y ofrece reintentar. Reintentar no lo duplica.

**Qué pasa si sale mal**: un movimiento nunca se borra. Si está mal, se anula con un motivo y queda a la vista, tachado.

**Dos límites que conviene saber**

- Ningún kiosco debería usar esta pantalla de verdad hasta que esté C-23: la app va a abrir la caja, pero todavía no la va a cerrar. Para mostrar la apertura y la venta alcanza.
- El conteo a ciegas evita darle el número servido al empleado. No impide que lo calcule a mano sumando las ventas de su local (límite ya aceptado en C-17).

Las tres preguntas (P1, P2 y P3) ya están decididas: están al final de este documento.

## Context

Qué da la base hoy, leído en las migraciones `20261214180007` (C-14), `20261215171639` (C-15) y `20261217171334` (C-17). No se ejecutó nada contra una base.

| Necesidad | Qué hay | ¿Alcanza? |
|---|---|---|
| Abrir | `open_cash_session(register, monto)`: `CJ-E01` (ya abierta) y `CJ-E02` (olvidada) con el id en `detail`, `CJ-E03` (monto) | Sí |
| Monto propuesto | `cash_sessions` se lee con acceso al local, incluido `counted_cash` de las cerradas | Sí |
| Cargar un movimiento | `INSERT` por columnas para cualquier rol, con la caja abierta (`CJ-E04`) y la organización activa | Sí, menos el reintento: no deja mandar el `id` |
| Anular | `UPDATE (status, void_reason)`, solo `owner`/`manager` y caja abierta | Sí |
| Esperado | `cash_session_balances`: 0 filas para el `employee` | Sí |
| Totales por medio en vivo | Nada. `cash_session_method_totals` se llena recién al cerrar | **No** |
| Límite de 16 horas | `private.cash_session_forgotten_after()`, y `private` no está expuesto a la API | **No** |
| Nombre de quien abrió | `profiles`, según `can_view_profile`. Puede no verse (persona deshabilitada) | Sí, con texto de reserva |
| Proveedores | Cualquier miembro lee y da de alta; editan `owner`/`manager` | Sí |

Otros datos del entorno:

- La Data API devuelve **como máximo 1000 filas** (`max_rows` en `supabase/config.toml`) y corta sin dar error.
- `payments` y `sales` se leen con acceso al local: RLS **no** le oculta los pagos en efectivo al `employee`.
- La sesión va en cookies `httpOnly`: las pantallas leen por el servidor.
- El registro de secciones ya declara "Caja" con `built: false`, y `decideHome` la usa como destino de inicio si "Vender" no está construida.
- KB: `13` §5.2, §5.3, §7; `07` F-04 y F-07; RN-CJ-02 a RN-CJ-05, RN-CJ-12 a RN-CJ-14, RN-ES-11; DD-36, DD-38, DD-40.

## Goals / Non-Goals

**Goals:**
- Abrir la caja y cargar un movimiento con una mano, en un celular de 375 px.
- Que el efectivo vendido y el esperado no salgan del servidor hacia un `employee`.
- Que ningún corte de internet duplique un movimiento ni abra dos cajas.
- Dejarles a C-19, C-20, C-23 y C-25 un contrato claro.

**Non-Goals:**
- Cerrar la caja (C-23) o forzar su cierre (C-54).
- Registrar devoluciones (C-25). Si hay una, se muestra.
- Cambiar políticas RLS, triggers o las RPC de C-14 y C-17.
- Actualización en vivo por sockets y carga sin conexión.

## Decisions

### D1. Una ruta, dos estados, resueltos en el servidor

`/l/[locationId]/caja` es un Server Component que llama a `requireLocationContext` y después a `getCashScreen(context)` (`features/cash/queries.ts`, `server-only`). Devuelve una unión: `no_register`, `closed` (con la propuesta de apertura) u `open` (la caja en vivo). Solo los formularios son componentes de cliente. Sin `loading.tsx` en el segmento: rompe el 404 uniforme, y un test lo vigila.

La caja del local es la `active` más antigua (hoy hay una, DD-16). Si no hay ninguna activa, la pantalla lo dice y no ofrece abrir.

*Alternativa*: rutas separadas para abrir y para ver. Se descarta: con dos celulares, el estado cambia entre el clic y la carga, y habría que redirigir entre ellas.

### D2. Hace falta una migración chica

Lo esperable era que no. Hay tres cosas que la pantalla necesita y la API no puede dar bien. Las tres solo agregan: no tocan tablas, datos guardados, políticas ni triggers.

1. **Vista `public.cash_session_live_method_totals`** (`security_invoker`): suma los pagos confirmados de la caja abierta por medio y omite la fila de efectivo para el `employee`, con el mismo filtro de rol que `cash_session_balances`.
   *Sin migración* habría que traer todos los pagos y sumarlos en la app. Con el tope de 1000 filas, una caja con más pagos mostraría **un total menor al real, sin ningún error**. Paginar lo evita, pero lee miles de filas en cada visita y deja el filtro del efectivo solo en la app.
2. **Función `public.cash_session_is_forgotten(p_session_id uuid) returns boolean`** (`security invoker`, `stable`): compara con `private.cash_session_forgotten_after()` y el reloj de la base.
   *Sin migración* habría que repetir "16 horas" en TypeScript. La spec `cash-sessions` lo prohíbe, y el aviso podría contradecir a `CJ-E02`.
3. **`GRANT INSERT (id)` sobre `cash_movements`** a `authenticated`: permite que el celular genere el id, como ya hace la venta (DD-31).
   *Sin migración* un reintento después de un corte puede cargar el mismo gasto dos veces. La caja daría una diferencia falsa, y el empleado no puede anularlo.

El `id` no abre una puerta nueva: la clave primaria impide pisar uno existente, y RLS, las FKs compuestas y los triggers siguen decidiendo todo lo demás.

**Plan B, si se prefiere no tocar la base**: paginar los pagos, copiar el límite con un test que lo compare con la migración y, ante un corte, obligar a mirar la lista antes de volver a cargar. Funciona, pero evitar el duplicado queda en manos del cajero. No se recomienda.

### D3. El conteo a ciegas se resuelve en la consulta, no en la pantalla

- `getCashScreen` arma un DTO por rol, como unión: `{ cash: "hidden" }` para el `employee` y `{ cash: "visible", breakdown, ... }` para `owner` y `manager`. TypeScript impide dibujar un esperado que no está.
- Para el `employee` **ni se consulta** `cash_session_balances`. El filtro de la vista de totales es la barrera en la base.
- Lo que se oculta no es solo el efectivo. Tampoco viajan el **total vendido** ni la **cantidad de ventas**: con el total y los otros medios, el efectivo sale de una resta.
- Las acciones tampoco lo filtran: devuelven ids y estados, nunca el esperado.
- **Sin aviso de "no alcanza la plata"** al cargar un retiro o un gasto, para ningún rol. Para el empleado sería una forma de adivinar el esperado probando montos. La base permite que el esperado quede negativo (C-17).
- Se prueba mirando la respuesta cruda del servidor (HTML y datos de React), no solo lo visible.

### D4. Abrir la caja

- El campo viene con lo contado en el último cierre: la última `closed` de la caja por `closed_at desc, opened_at desc`, el mismo orden que el trigger. Si el cierre fue forzado o es la primera vez, viene vacío y hay que escribir un monto; $ 0 vale, pero se escribe.
- La diferencia entre turnos se muestra mientras se escribe, con `openingDifferenceCents`. La que queda guardada la calcula la base, por si cambió el último cierre mientras tanto.
- `openCashSession(locationId, { openingFloatCents })` resuelve la caja del local en el servidor: el navegador no elige `register_id`. Valida con Zod y llama a la RPC.

| Respuesta de la base | Qué devuelve la acción | Qué ve la persona |
|---|---|---|
| Sesión creada | `ok`, `opened` | Vuelve a la venta o ve la caja en vivo |
| `CJ-E01` | `ok`, `already_open`, con quién y cuánto | "Ana ya abrió la caja con $ 20.000. Seguís en esa misma caja" |
| `CJ-E01`, abierta por la misma persona y con el mismo monto | `ok`, `opened` | Como una apertura normal: era un reintento |
| `CJ-E02` | `ok`, `already_open`, olvidada | La caja abierta, con el aviso de D6 |
| `CJ-E03` | error `CJ-E03` | El mensaje en el campo |
| `42501` | error `CJ-E07` | Sin permiso |
| Corte o error desconocido | error `CJ-E10` | "No pudimos confirmar si se guardó", con "Reintentar" |

Que otro haya abierto antes **no es un error**: el objetivo, tener una caja abierta, se cumplió. La garantía es el índice único de C-14.

### D5. Volver a la venta

- El botón "Abrir la caja" de la venta (C-19) lleva a `/l/[id]/caja?volver=vender`. `volver` acepta **solo** el valor `vender`; cualquier otro se ignora. No es una URL, así que nadie puede armar un link que lleve a otro sitio.
- Después de abrir: con `volver=vender` y "Vender" construida, va directo a la venta con `replace` (así "atrás" no vuelve al formulario). Sin `volver`, queda en la caja, con un botón "Ir a vender".
- En `already_open` **no** salta solo: primero muestra quién la abrió y con cuánto, y ofrece el botón. Si los montos no coinciden, conviene que lo lean.
- **La caja nunca redirige por su cuenta al cargarse.** Si ya hay una abierta, muestra el botón. Así C-19 y C-22 no pueden quedar en un ida y vuelta infinito.
- El carrito lo guarda C-19 en el dispositivo, así que no se pierde. El mismo camino sirve para C-20 cuando la caja se cerró durante el cobro (`VT-E06`).
- Mientras "Vender" no esté construida, no se ofrece el botón.

### D6. Caja olvidada, mientras no exista C-23

La pantalla muestra la caja en vivo, con un aviso arriba: "Esta caja está abierta desde el 18/12 08:10 (la abrió Ana). Hay que contarla y cerrarla antes de abrir otra. Mientras tanto podés seguir vendiendo en esta". **Sin botón de cierre apagado** ni promesas de fecha. C-23 suma "Contar y cerrar la caja" en ese lugar.

`CJ-E02` solo puede llegar desde una pantalla vieja (el formulario no se ofrece si hay una caja abierta) y termina en ese mismo aviso.

Hasta C-23, una caja de prueba en staging se cierra llamando a `close_cash_session` con la sesión de un usuario del local, nunca editando filas a mano.

### D7. Cargar un movimiento

- Cuatro botones abren directo la hoja del tipo elegido: un toque menos que elegir el tipo adentro. `refund` no se ofrece, y la acción lo rechaza (es de C-25).
- Campos: monto (mayor que 0) y, según el tipo, descripción obligatoria (gasto), proveedor (pago a proveedor) o descripción opcional (los demás). En "Aporte" se recuerda que el cobro de un fiado en efectivo va ahí, con "Pago de fiado" (DD-39). La categoría del gasto no se pide: nada la usa todavía.
- `registerCashMovement(locationId, { id, sessionId, type, amountCents, description, supplierId })`. El `id` se genera al abrir la hoja (`newCashMovementId`, UUID v7).
- **Orden en el servidor**: guarda del local → `writable` → Zod → buscar el `id` → insertar → si la base rechaza o choca la clave, **buscar el `id` otra vez** antes de contestar. Sin esas búsquedas, el reintento de un movimiento guardado justo antes del cierre contestaría "la caja no está abierta", cuando en realidad entró.
- Si el `id` ya existe con los mismos datos, la respuesta es un éxito. Con otros datos, `CJ-E06`.
- Ante `CJ-E10` la hoja queda **bloqueada**, con "Reintentar" (el mismo pedido) o "Cerrar y ver los movimientos". Si dejara editar, el reintento ya no sería el mismo movimiento.
- Ante `CJ-E04` la caja se cerró: se avisa y se recarga. El movimiento **no** se pasa solo a otra caja.

### D8. Anular un movimiento

`voidCashMovement(locationId, { movementId, reason })`, solo `owner` y `manager`, con motivo obligatorio (hasta 200 caracteres). El botón no existe para el `employee`, que lee "Si te equivocaste, pedile al dueño o al encargado que lo anule" (según P1).

**Trampa de la base**: si la caja se cerró o no hay permiso, RLS no da error: actualiza **0 filas**. La acción pide de vuelta la fila y, si no vino, relee el movimiento y su caja: ya anulado → éxito (era un reintento); caja cerrada → `CJ-E04`; si no → `CJ-E07`. Nunca dice "listo" con 0 filas.

Los anulados se ven tachados, con motivo y quién los anuló, y no suman.

### D9. Proveedor que no está en la lista

Un buscador sobre los nombres de los proveedores del comercio (solo `id` y `name` viajan). Si no aparece, ofrece "Agregar «Distribuidora Sur»". Si hay nombres parecidos, los muestra antes (RN-PR-01). `createCashSupplier(locationId, { name })` usa el permiso que ya existe; si el nombre ya estaba (`23505`), devuelve ese proveedor. Va aparte del movimiento: si el segundo paso falla, queda un proveedor sin pagos, que no molesta. Depende de P3. C-33 puede reutilizarlo.

### D10. Varios dispositivos sin sockets

La caja cambia desde otros celulares. La pantalla se vuelve a pedir al volver a primer plano y con "Actualizar", y muestra "Actualizado 14:32". Después de cada acción, `revalidatePath`. Sin Realtime ni consultas cada tantos segundos: lo que importa lo controla la base, no la pantalla.

### D11. Celular primero

- Una columna a 375 px, sin desplazamiento horizontal; botones de 44 px o más; texto de los campos de 16 px o más, para que iOS no haga zoom; teclado numérico en el monto (`MoneyInput`).
- La acción principal queda visible y no tapada por la barra inferior.
- shadcn/ui: `Sheet` para cargar, `AlertDialog` para anular, `Alert` para los avisos, `Field` para los formularios. `Field` no está instalado: se suma en el apply si no pisa nada.
- En PC, todo con teclado: foco inicial en el monto, `Enter` confirma, `Esc` cierra.
- Los montos se muestran con `formatArs` y las horas en la zona del local, que hoy no viene en el contexto de tenant: la lee `getCashScreen` (la del local o, si no tiene, la de la organización).

### D12. Errores y registros

- Código nuevo `CJ-E10`: "No pudimos confirmar si se guardó". Es el equivalente de `VT-E13`. Reutilizar `CJ-E04` mentiría: diría que la caja está cerrada.
- Un comercio suspendido no puede escribir: la pantalla muestra todo sin botones, y la acción contesta `CJ-E07` sin intentar la escritura.
- En los logs, solo paso, código y restricción (`dbErrorLogFields`). Nunca la descripción ni el nombre del proveedor: "Pago de fiado de Juan" es un dato personal.

### D13. La barra de abajo del celular suma "Más"

Con "Vender" y "Caja", el dueño llega a cinco secciones más "Cuenta": piden 372 px como mínimo y no entran en un celular de 360 px (medido por C-19). Con cinco o más secciones, la barra muestra "Vender", "Caja", "Productos", "Más" y "Cuenta": las tres que se usan atendiendo quedan a un toque, y el resto va adentro de "Más". La elección es una función pura de `features/tenancy/domain`. Achicar los botones no sirve: los siguientes changes suman más secciones.

### Entregas a otros changes

- **C-19** (propuesta en sordi005/gestion-locales#77, revisada el 2026-12-19):
  - La lectura de la caja abierta es la de C-19, `readOpenCashSession(client, { organizationId, locationId })` en `@/features/cash/server`, especificada en su delta de `cash-sessions`. El primero que se aplica la crea; el otro la usa. C-22 lee aparte el nombre, los montos y si está olvidada.
  - C-19 no redirige: muestra un panel con "Abrir la caja". Ese botón tiene que usar `cashOpenHref(locationId, { returnTo: "vender" })`; con `/caja` a secas, el cajero no vuelve solo a la venta. Lo conecta el segundo de los dos que se aplique.
  - Una caja olvidada cuenta como abierta (P2).
  - Los dos cambian `app-shell` y los tests de inicio, y C-22 además `tenant-context`: el segundo que llega a `main` rehace su delta sobre lo que dejó el primero.
- **C-20**: ante `VT-E06`, el mismo link.
- **C-21**: la revisión a 375 px de la caja queda hecha acá.
- **C-23**: suma el cierre en la caja en vivo y en el aviso de D6.
- **C-25**: registra el `refund` con `newCashMovementId` y el mismo patrón de reintento. **Ojo**: un historial de ventas con totales por medio le daría al empleado el efectivo del turno.
- **C-33**: el buscador de proveedores y el alta por nombre.

### Correcciones propuestas a la KB

Se aplican en la tarea 0.3, con la aprobación del diseño:

- `13` §10: `CJ-E10`.
- `04` §Vistas y §RLS: la vista, la función y el `INSERT` del `id`.
- `07` F-04: el segundo dispositivo ve un aviso; caja olvidada según P2. F-07: alta de proveedor según P3.
- `03` (matriz) y `05` RN-CJ-13: confirmar o cambiar "el empleado no anula", según P1.
- `09`: una decisión nueva (`DD-*`, el número que siga) con las respuestas.

## Risks / Trade-offs

- [Se abre la caja y todavía no se cierra] → C-23 va enseguida. Ningún piloto usa C-22 sin C-23.
- [El empleado suma las ventas a mano y calcula el efectivo] → Límite aceptado en C-17. C-22 no le da ningún total que lo haga más fácil.
- [El monto propuesto invita a abrir sin contar] → Es la regla RN-CJ-03. El texto pide contar. Se observa en el piloto.
- [La pantalla puede estar desactualizada] → Muestra la hora y se refresca al volver. La base rechaza lo que ya no corresponde.
- [Con "Caja" construida antes que "Vender", el inicio de quien tiene un solo local pasa a ser la caja] → Es lo que ya dice `tenant-context`. Dura hasta C-19. Hay que ajustar los tests que esperan el inicio del local.
- [Conflictos con C-19] → Anotados en "Entregas".
- [Una migración en un change de pantalla] → Solo agrega, con pgTAP por rol y entre comercios.

## Migration Plan

1. Mergear esta propuesta, con el diseño aprobado.
2. En el apply, `supabase migration new cash_screen_support`. Avisar antes de `db reset` o pgTAP: la base local es compartida.
3. El fundador prueba en su celular antes del merge.
4. El merge a `main` actualiza staging. La migración es compatible con la app anterior. La app nueva sí la necesita: hasta que se aplique, la pantalla de caja da error.
5. Volver atrás: revertir la app alcanza. La vista, la función y el permiso pueden quedar sin uso.

## Notas del apply (2026-12-28)

Ajustes técnicos que no cambian ninguna regla de negocio:

- Un local sin caja activa muestra "no tiene ninguna caja activa" y `openCashSession` responde `CJ-E07`. Un error de la base que no se reconoce responde `CJ-E10`: no se afirma ni que se guardó ni que falló.
- `voidCashMovement` no anula devoluciones (`refund`) tampoco en el servidor: esas las maneja C-25.
- Movimientos y proveedores se leen de a 1000 (`max_rows` de la Data API) hasta traerlos todos.
- Si la caja se cierra mientras se arma la pantalla, se muestra cerrada.
- "Más" lleva `aria-current="true"` cuando la sección abierta está adentro, y el enlace de adentro `aria-current="page"`. Con el registro de hoy nadie ve "Más" (el dueño tiene cuatro secciones): aparece cuando C-19 construya "Vender". Lo prueban los tests de componente.
- `src/shared/ui/field.tsx` se creó desde `shadcn view field`: `shadcn add field` pisaba `label` y `separator`, que están adaptados.
- Mientras "Vender" no exista, quien tiene un solo local entra directo a la caja (`tenant-context`); se ajustaron los E2E que esperaban el inicio del local.
- Antes de refrescar se comprueba que haya red (`HEAD /api/ping`, ruta pública que responde 204 sin leer nada, declarada en `route-guards`): sin red, `router.refresh()` termina en una recarga completa y se perdería el id del reintento. El refresco solo espera a que se cierre la hoja abierta, y se repite al volver la red.
- Un movimiento o una anulación sin confirmar no se pueden cerrar sin red: adentro está el único reintento que no duplica. Con red, al cerrarla se piden los movimientos de nuevo y un aviso dice que hay que mirar la lista.
- Si un reintento recibe `CJ-E07` (el comercio se suspendió en el medio), la hoja sigue bloqueada: el primer envío pudo guardarse. El orden de D7 no cambia.
- Revisión con dos jueces: la ronda 1 encontró los tres puntos de arriba y otros menores; en la ronda 2 no quedó nada crítico y los avisos reales se corrigieron con su test. Queda para C-23 el texto del aviso cuando la caja se cerró desde otro dispositivo.

## Open Questions

Ninguna abierta. El fundador aprobó el 2026-12-19, en el chat de esta sesión: "dale, sí a las tres y a la migración". Se toma como la opción recomendada (A) en P1, P2 y P3, y la migración de D2.

Cómo se plantearon:

**P1. El empleado cargó mal un gasto ($ 50.000 en vez de $ 5.000). ¿Puede anularlo él?**
- **A (recomendada, la regla de hoy): no, lo anula el dueño o el encargado.** Si el dueño no está en el local, entra desde su celular y lo anula. Si nadie puede, el empleado carga un aporte por la diferencia y lo explica. Nadie quita un gasto propio sin que lo vea otro.
- **B: sí, solo los suyos y en los primeros 10 minutos**, igual que las ventas. Es más cómodo cuando atiende solo, y el anulado queda a la vista. Pero suma otra regla en la base y atrasa un poco el change.

**P2. La caja quedó abierta desde ayer. ¿Se puede seguir vendiendo en ella?**
- **A (recomendada): sí, con un aviso fijo en la pantalla de caja.** Nunca se frena una venta con un cliente esperando. El costo: si nadie la cierra, se mezclan dos días en un mismo conteo.
- **B: no, hasta contarla y cerrarla.** Las cuentas quedan más prolijas, pero el empleado que llega a la mañana tiene que contar la plata de otro antes de vender. Además no se puede activar hasta que exista C-23.

**P3. Hay que pagarle a un proveedor que no está en la lista. ¿Qué hace el empleado?**
- **A (recomendada): lo agrega ahí mismo escribiendo el nombre**, y Vendí avisa si hay uno parecido. En un kiosco nuevo la lista arranca vacía, así que sin esto el botón no sirve. El riesgo son nombres repetidos, que se unifican en C-56.
- **B: solo elige de la lista.** Queda ordenado, pero el empleado lo va a cargar como "gasto" y el dueño pierde cuánto le paga a cada proveedor.

Pregunta técnica: **¿va la migración de D2?** Sí, aprobada.
