## Resumen para el fundador

Este change arma la operación que **registra una venta**: lo que pasa entre que el cajero toca "Confirmar" y aparece "Venta 124 registrada". Todavía no hay pantallas.

**Cómo funciona, paso a paso**

1. El celular manda la venta: productos, pagos, la caja abierta y un código único que nació con el carrito (el `id`).
2. El servidor vuelve a hacer todas las cuentas. Nunca le cree el total al celular.
3. La base mira si ese código ya está registrado. Si ya está, devuelve esa venta y no crea otra.
4. Controla que la caja esté abierta, que los productos existan y que los medios de pago sirvan.
5. Guarda la venta, las líneas y los pagos **todo junto o nada**, con el nombre, el precio y el costo de ese momento.

**Qué pasa si algo sale mal**

| Situación | Qué hace el sistema |
|---|---|
| Se corta internet y el cajero toca "Confirmar" otra vez | La venta queda una sola vez, con el mismo número |
| Dos toques al mismo tiempo | Igual: una sola venta |
| Alguien cerró la caja mientras se cobraba | No se registra. Avisa, se abre la caja y se reintenta |
| El total o los pagos no dan | No se guarda nada y dice qué falló |
| Desactivaron un producto o un medio durante la venta | No se guarda nada y dice cuál fue |
| El precio cambió en el catálogo mientras el cliente esperaba | Vale el precio que se le cobró, y queda anotado el de lista |
| El stock daría negativo | Se vende igual |

Las tres preguntas (P1 a P3) ya están decididas: están al final.

## Context

- C-15 dejó las tablas y sus invariantes: número, caja abierta con bloqueo, venta sellada, sumas al confirmar y códigos en el `hint`. C-13 dejó el payload en centavos y milésimas, `salePayloadSchema` y `checkSalePayload`.
- KB: 13 §2.3, §10 y §11; F-05; RN-VT-02 a RN-VT-07 y RN-VT-12; RN-PA-01 a RN-PA-10; RN-OF-01, RN-OF-02; RN-PC-06; DD-31.
- `authenticated` puede llamar a la RPC por la Data API **sin pasar por la Server Action**: la RPC no puede confiar en que alguien validó antes.
- Este change no modifica los requisitos de `sales-records` ni `sale-payments` (C-15).
- **Orden**: C-17 (`cash-close-rpc`) se aplica y se archiva antes. C-16 usa su cierre real, su arnés de dos conexiones y su lista de códigos.

## Goals / Non-Goals

**Goals:**
- Una venta se registra entera y una sola vez, con cualquier combinación de reintentos.
- La pantalla distingue siempre "rechazada" de "no sé si se registró" (RN-OF-04).
- El contrato sirve sin cambios para la cola de la Etapa 1.

**Non-Goals:**
- Pantallas, aviso de conexión, `offline_queue`, `late_sync` y ventas con la caja ya cerrada (Etapa 1).
- Decidir quién puede cambiar un precio (PQ-11) o qué hacer con un precio de catálogo en $ 0 (C-19).

## Decisions

### D1. Firma y reparto de trabajo

`public.register_sale(p_location_id uuid, p_payload jsonb) returns jsonb`, `plpgsql`, `volatile`, `security invoker`, `search_path = ''`. `EXECUTE` solo para `authenticated`: `service_role` no tiene `auth.uid()` y una venta sin autor no existe.

- El local va aparte del payload porque KB 13 §2.3 pide verificar que la caja sea **del local**, y el payload no lo trae. Sin él, una pantalla del local A con una caja del B vendería en B sin avisar. El contrato de C-13 no cambia.
- Devuelve `id`, `sale_number`, `status`, `sold_at`, `cash_session_id`, `total_cents`, `change_cents` y `already_registered`: lo que C-20 muestra al terminar.

| Regla | Server Action | RPC | Base (C-15) |
|---|---|---|---|
| Forma del payload | Zod estricto | versión, arreglos, topes 500 y 10 | — |
| Id ya registrado | — | **sí** | clave primaria |
| Caja abierta | — | VT-E01, VT-E06 | VT-E06 con bloqueo |
| Cantidades y precios | `checkSalePayload` | VT-E02, VT-E03, VT-E04 | CHECKs |
| Producto activo, del comercio, fracción por unidad | — | VT-E05, VT-E03 | FK del comercio |
| Total = suma de líneas | VT-E07 | VT-E07, antes que los pagos | VT-E07 diferido |
| Reglas de cobro | `validatePayments` | PA-E01 a PA-E07 | PA-E01, un efectivo, CHECKs |
| Acceso al local y comercio activo | guarda del local | — | RLS |
| Número, total de línea, vuelto, autor | — | **no los escribe** | sí |

La RPC controla en el mismo orden que `checkSalePayload`, así un payload con dos problemas da el mismo código en los dos lados. Repite las reglas de cobro a propósito: es lo que corre si alguien la llama directo, y la que ve el medio y el producto dentro de la misma transacción. Para que las dos versiones no se separen, una **tabla de casos** (payload inválido → código) vive copiada en el pgTAP y en Vitest, y un test de `tests/tooling` verifica que sean iguales, como ya se hace con la elegibilidad de C-64.

**Alternativa descartada**: RPC mínima y reglas solo en TypeScript. Una llamada directa recibiría errores sin código, y el medio podría cambiar entre la lectura y el registro.

### D2. Reintento con el mismo `id`

**Primero se busca, después se controla.** Si la venta existe, ni la caja cerrada ni un producto desactivado después importan: se cobró y hay que decirlo.

**Dos a la vez.** Los dos buscan y no encuentran nada. El segundo queda esperando en el contador del local (trigger de C-15). Cuando el primero confirma, el segundo choca con la clave primaria. El `INSERT` de `sales` va en un bloque con `exception`, que deshace el número tomado; se vuelve a buscar y se devuelve la venta del primero. Si el primero falló, el segundo sigue y registra. Nunca `ON CONFLICT DO NOTHING`: gastaría un número.

**Carrera con el cierre.** Puede pasar: el reintento busca y no encuentra; el primer envío confirma; alguien cierra la caja; el reintento ve la caja cerrada. Responder VT-E06 sería falso y el cajero cobraría de nuevo. Regla: **antes de responder VT-E06 o un choque de clave, se busca otra vez el `id`**. La función es `volatile`, así que cada búsqueda ve lo último confirmado.

Todo el camino vive en `private.find_registered_sale(p_location_id, p_payload)`: devuelve NULL si no existe, el resultado si coincide, o falla con VT-E12.

### D3. Mismo `id`, contenido distinto

Caso real: se confirma, la venta **se registra** pero la respuesta se pierde. El cajero vuelve al carrito, agrega un alfajor y confirma. El `id` es el mismo. La KB dice "devuelve la existente": la pantalla diría "registrada" y el alfajor no estaría ni en la venta ni en la caja.

Se compara el payload con lo guardado y, si difiere, falla con `VT-E12` y el número de la venta existente en el detalle.

- **Se compara**: local, total, líneas (número, tipo, producto, cantidad, precio, origen del precio y, en las manuales, descripción normalizada) y pagos (medio, monto, recibido y referencia normalizada). Los pagos se comparan sin importar el orden.
- **No se compara**: `cash_session_id` (la venta pudo entrar en la caja anterior y el reintento traer la nueva, D6), `sold_at` (la base pudo corregirlo, D7) ni el nombre del producto (pudo cambiar en el catálogo).
- Una venta ya anulada que coincide se devuelve con `status = 'voided'`. C-20 no la muestra como recién cobrada.
- Si el `id` existe y quien llama no puede ver esa venta, la respuesta es `VT-E12` sin detalle.

**Alternativa descartada**: guardar una huella (hash) del payload. Suma una columna, cambia con cualquier detalle del texto y no dice qué difiere.

### D4. Conversión a `numeric`

La hace la RPC, en un solo lugar: `(cents::numeric / 100)::numeric(14,2)` y `(milli::numeric / 1000)::numeric(12,3)`. Las dos divisiones son exactas. Al devolver, `(valor * 100)::bigint`.

**Trampa**: `(payload -> 'total_cents')::bigint` **redondea** 12.5 a 13 en silencio. Se leen con `->>` o `jsonb_to_recordset` con columnas `bigint`, que rechazan un decimal. La Server Action manda el payload tal cual, sin pasar por `fromCents`.

El redondeo de cada línea es el de la columna generada `line_total` (mitad lejos de cero), igual que `lineTotalCents`. La tabla de casos incluye 1,5 kg a $ 19,99 = $ 29,99.

**Alternativa descartada**: convertir en TypeScript y mandar textos decimales. Habría dos contratos, y la cola de la Etapa 1 guardaría uno distinto del que se envía.

### D5. Server Action `registerSale(locationId, payload)`

1. `requireLocationContext(locationId)`, escrita en el cuerpo (lo controla `route-guards`).
2. `salePayloadSchema`. Si falla: el mismo criterio de `buildSalePayload` (VT-E03 o PA-E07 con `reason: "invalid_shape"`), extraído a una función compartida.
3. Leer los medios del comercio con la sesión del usuario y correr `checkSalePayload`. Si falla, se devuelve el error, **salvo PA-E05 y PA-E06**, que siguen a la RPC.
4. Llamar a la RPC y validar su respuesta con Zod.

**Por qué esa excepción**: PA-E05 (medio desactivado) y PA-E06 (ahora pide referencia) dependen de la configuración del momento. Si la venta se registró, se perdió la respuesta y el dueño desactivó el medio, cortar ahí diría "rechazada" sobre una venta que existe. Los demás errores dependen solo del payload: si hubiera estado mal, nunca se habría registrado.

Por lo mismo, la acción no corta por comercio suspendido: lo rechaza RLS, después de la búsqueda.

### D6. Caja cerrada durante el cobro

- `VT-E01`: no hay una caja con ese id en ese local que el usuario pueda ver. Cubre caja de otro local, de otro comercio o inexistente, sin revelar cuál.
- `VT-E06`: la caja existe y está cerrada. Lo dice el trigger del `INSERT` (`prepare_sale_insert`, C-15), que la toma con `FOR SHARE`. La RPC no lee el estado (ver "Ajustes técnicos").

**Contradicción encontrada**: la spec `sale-payload` manda reenviar **el mismo payload** tras VT-E06 con la caja reabierta. Ese payload lleva el id de la caja cerrada y una caja cerrada no se reabre (RN-CJ-11): se rechazaría siempre. F-05 solo pide el mismo `id`. Se corrige la spec: cambia **únicamente** `cash_session_id`; `id`, `sold_at`, líneas y pagos quedan iguales. Es P2.

### D7. Hora de la venta

`sold_at` se respeta si está dentro de ±10 minutos de `now()` (exactamente 10 se respeta). Si no, la venta usa `now()` y la original queda en `sales.device_sold_at`, que es NULL cuando no hubo corrección.

- RN-OF-02 pide "registrar el desvío" y C-15 no dejó dónde. Una columna nullable entra en el mismo `INSERT`, queda sellada por el trigger de inmutabilidad y se consulta fácil. Necesita `GRANT INSERT (device_sold_at)`.
- **Consecuencia**: una venta cobrada a las 14:00 que recién entra a las 14:20 por un corte queda a las 14:20, con las 14:00 en la columna. El servidor no puede distinguir un reloj mal puesto de un reintento tardío. Es P3.

**Alternativas descartadas**: un evento en `audit_events` (nadie de la API puede escribir ahí, y un reloj mal puesto lo llenaría); mandar también la hora del envío para medir el reloj (cambia el contrato; se evalúa con la cola de la Etapa 1).

### D8. Validaciones de producto y datos congelados

Se lee `products` con `product_costs` y RLS, filtrando por el comercio de la caja, en una sola consulta para todas las líneas.

- Inexistente, inactivo o ajeno → `VT-E05`. Cantidad no entera en `unit = 'unit'` → `VT-E03`.
- `unit_price_cents <= 0` → `VT-E04`. También una línea `catalog` de un producto sin precio de lista: un producto con precio no puede quedar sin precio (RN-PC-02), así que ese dato es falso.
- Total 0 (un peso ínfimo que redondea a cero) o fuera de rango → `VT-E03`, como en C-13.
- **Precio distinto al de lista**: se acepta (RN-PC-06). La línea guarda los dos. El servidor no puede saber si el catálogo cambió hace un minuto o si alguien tocó el pedido; la diferencia queda a la vista del dueño (RN-ES-09).
- El stock no se mira (RN-ST-08).

### D9. Errores: del `hint` al mensaje

La RPC lanza con `errcode`, mensaje en español, `hint` = código y `detail` = JSON chico (`line_no`, `index`, `field` o `sale_number`). En TypeScript, una función pura, `mapRegisterSaleError(error)`:

| Llega de la base | Sale |
|---|---|
| `hint` es un código `VT-E*` o `PA-E*` | `domainError(hint, details)`, con los detalles filtrados por una lista de claves permitidas |
| `42501` sin `hint` | `VT-E14` |
| Cualquier otra cosa (red, timeout, restricción sin código, respuesta que no valida) | `VT-E13`, y se loguea código y nombre de la restricción |

- El mensaje siempre sale de `DOMAIN_ERROR_MESSAGES`, nunca de Postgres. La referencia de un fiado es un dato personal: no va en `detail` ni en logs (regla dura 15).
- `VT-E13` significa "no sé". Mensaje: "No pudimos confirmar la venta. Volvé a intentar: no se va a duplicar." Es la única respuesta que C-20 y C-34 reintentan tal cual.
- `dbErrorLogFields` se mueve de `catalog` a `shared`, porque una feature no importa el dominio interno de otra.

**Alternativa descartada**: un tipo de error propio de ventas. C-20 tendría que manejar dos catálogos; los tres casos son errores de venta y van en la tabla de la KB.

### D10. Controles diferidos

Al final de las inserciones, la RPC pasa a `IMMEDIATE` los tres constraint triggers de C-15 por su nombre con esquema (con `search_path = ''` no se encuentran de otra forma): `public.sales_check_integrity`, `public.sale_items_check_integrity` y `public.payments_check_integrity`. Es para que una suma mala falle adentro y con su `hint`, y después los vuelve a `DEFERRED`. Sin ese segundo paso, otra llamada en la misma transacción fallaría con VT-E02 al insertar la venta, antes de sus líneas (pasa en pgTAP). Se nombran, en lugar de `ALL`, para no tocar restricciones ajenas.

### D11. Ids demo

`z.uuid()` de Zod 4 exige la variante RFC y rechaza `…-e300-…` y `…-f000-…`. `sale-payload.ts` pasa a `z.guid()` en caja, producto y medio, como ya hacen `catalog` y `platform-admin`. El `id` de la venta sigue exigiendo UUID v7.

**Alternativa descartada**: cambiar los ids del seed. Los usan tests de pgTAP, Vitest y Playwright, y Postgres los acepta igual.

### D12. Tests

- **pgTAP** (`074`): todo lo que se ve con una conexión. Nunca usa el seed.
- **Simultáneos por la Data API**: pgTAP tiene una sola conexión. Un spec de Playwright del proyecto `api` manda pedidos en paralelo por la Data API: el mismo `id` varias veces → una venta; varios `id` → números seguidos. Usa el tenant descartable de `tenant-fixture`.
- **Carreras controladas**: con el arnés de dos conexiones que crea C-17 (`tests/db/`, `test:db:race`, D10 de `cash-close-rpc`), que corre en el CI. Casos: el reintento que espera al primer envío, el primero cancelado y el reintento contra el cierre real.
- **Cómo forzar el reintento contra el cierre**: hay que frenar al reintento después de su primera búsqueda. Otra conexión toma la fila de la caja con `FOR UPDATE`; el reintento busca, no encuentra y queda esperando en el trigger. En esa misma transacción se registra la venta, se cierra la caja con `close_cash_session` y se confirma. El reintento tiene que devolver la venta y no VT-E06.

**Alternativa descartada**: probar las carreras a mano con dos `psql`. No protege de una regresión.
- **Vitest**: traducción de errores, orden de la acción, excepción PA-E05/PA-E06, y que ningún texto de la base llegue a la respuesta ni al log.

### Entregas a otros changes

- **C-17** (va antes): deja el cierre con `FOR UPDATE`, el arnés y la lista de códigos con sus `CJ-E*` nuevos. El delta de `domain-result` de C-16 se rehace sobre esa lista antes de archivar.
- **C-18**: un reintento puede devolver una venta `voided`. `device_sold_at` queda sellada por el trigger existente.
- **C-19**: el precio de catálogo en $ 0 sigue siendo suyo; la RPC rechaza cobrar $ 0 (VT-E04).
- **C-20**: VT-E13 → reintentar el mismo payload. VT-E06 → abrir caja y cambiar solo `cash_session_id`. VT-E12 → mostrar la venta existente y ofrecer un carrito nuevo. Revisar `status` y `already_registered`.
- **C-34 y Etapa 1**: el reintento automático vale solo con VT-E13 o sin respuesta. `offline_queue` necesita un privilegio que hoy no existe.

## Ajustes técnicos del apply (2026-12-18)

Ninguno cambia una regla de negocio; quedan anotados para la revisión.

- **El estado de la caja no se lee en la RPC.** Lo decide el trigger de C-15, que ya toma la caja con `FOR SHARE`, espera al cierre en curso y rechaza con `VT-E06`. Un control previo sería redundante y habría obligado a abrir `private.lock_open_session` a `authenticated`: ese permiso no se tocó.
- **La carrera del reintento contra el cierre** no se puede frenar bloqueando `products`, como decía D12: al insertar una línea, la clave foránea toma un bloqueo sobre `products` aunque la línea sea manual, y la prueba se trababa a sí misma. Se frena con la fila de la caja.
- **`detail` suma la clave `reason`** (`invalid_shape`, `not_positive`, `not_whole_unit`, `out_of_range`, `zero_total`), con los mismos valores que ya usa `checkSalePayload`. En TypeScript, `field` y `reason` pasan solo si son de una lista cerrada, y los números solo si son enteros.
- **Tres funciones de apoyo en `private`**, todas `security invoker`: `is_json_integer`, `check_sale_payload_shape` y `find_registered_sale`. Necesitan `EXECUTE` para `authenticated` porque la RPC corre con los permisos de quien vende; no dan acceso a nada nuevo y `private` no está publicado en la API. Las listas blancas de `021`, `041` y `071` las suman.
- **Un monto o una cantidad con decimales se rechaza**: convertir `12.5` a entero en Postgres lo redondea a 13 sin avisar. También `1500.0`, que vale lo mismo pero no se puede pasar a `bigint` y fallaba sin código.
- **Sabotaje de las pruebas de carrera**: sin el bloque `exception` del `INSERT` fallan 3 de las 7 carreras nuevas (reintento simultáneo, mismo id con otro contenido y reintento contra el cierre) y el spec de 8 envíos en paralelo, que recibe `23505`. Sin volver a diferir cada uno de los tres controles de C-15, falla la prueba de `074` que arma otra venta en la misma transacción; con el de pagos es la única que lo detecta.
- **Tiempo**: una venta de 500 líneas y 10 pagos tarda 0,25 s en la base local; su reintento, 0,12 s.
- **Avisos de `supabase db advisors`**: solo `function_search_path_mutable` en funciones del esquema `tests`, como antes. Nada en `public` ni en `private`.

## Risks / Trade-offs

- [Reglas de cobro escritas en TypeScript y en SQL] → Tabla de casos compartida y verificada (D1).
- [Un empleado podría mandar un precio cambiado llamando a la API] → Queda el precio de lista al lado y el autor de la venta. Bloquearlo necesita PQ-11.
- [Un producto desactivado en el medio frena la venta] → Es lo que dice VT-E05; el detalle trae la línea y la pantalla puede ofrecer un ítem manual.
- [El control de sumas corre una vez por fila] → Con 1 a 3 líneas no se nota. Se mide una venta de 500 líneas en el apply.
- [VT-E12 confirma que un `id` existe] → Hay que adivinar un UUID v7, y no se informa nada más.
- [Dos envíos del mismo `id` a la vez, justo cuando se desactiva el medio o el producto] → El segundo puede recibir PA-E05 o VT-E05 aunque el primero termine registrando la venta. Volver a buscar el `id` no lo cierra del todo: el primero puede no estar confirmado. La defensa es del cliente (C-20, C-34): tras un envío sin respuesta, un rechazo no prueba que la venta no exista, y el carrito conserva el mismo `id` al corregir y reenviar. Si la primera entró, responde VT-E12 con su número.
- [`authenticated` puede insertar directo en `sales`, `sale_items` y `payments`] → Viene de C-15 y la RPC lo necesita por ser `security invoker`. Alguien del propio comercio podría guardar un `list_price` o un `unit_cost` falsos; no cruza comercios. Queda como pendiente antes del piloto en C-36.
- [Una descripción manual con solo caracteres invisibles, como U+200B] → La rechaza la base (VT-E04) y no `checkSalePayload`, que usa `trim()`. La venta no se guarda igual; solo cambia quién la frena. Cubierto en `074`.

## Migration Plan

1. Mergear esta propuesta (diseño aprobado el 2026-12-16), después de la de C-17. El apply espera a que C-17 esté aplicado y archivado.
2. Migración nueva con `supabase migration new register_sale_rpc`. Avisar antes de `db reset` o pgTAP (base compartida).
3. Staging se actualiza con el merge. La columna es nullable: no toca filas existentes.
4. Vuelta atrás: una migración que borre la RPC y sus apoyos. La columna puede quedar.

## Open Questions

Ninguna que frene el change. **Aprobadas por delegación el 2026-12-16**: el fundador contestó "si el ingeniero lo aprueba si" a la pregunta por el diseño con las tres recomendaciones, y el Ing. Kioscos que coordina lo aprobó sobre el commit 7c5c958, con dos ajustes técnicos (D10 y D12). Quedan como DD-41 en la KB. El merge del código necesita otro "dale" del fundador.

**P1 (decidida). Si una venta ya quedó registrada y el cajero la reenvía cambiada, ¿qué hacemos?** Decidido: **avisar** "Esta venta ya se registró como la N.º 124" y no tocarla. Si faltó algo, se cobra en una venta nueva; si está mal, se anula. Alternativa descartada: responder "registrada" con la vieja, como dice hoy la KB; el producto agregado se pierde sin que nadie lo note.

**P2 (decidida). Si la caja se cerró mientras se cobraba, ¿en qué caja entra la venta?** Decidido: **en la caja nueva** que se abre para reintentar. El arqueo cerrado no cambia (RN-CJ-11). Detalle a tener en cuenta: si el cajero ya había puesto esa plata en el cajón antes del conteo, la caja cerrada muestra un sobrante y la nueva un faltante por el mismo monto. Alternativa descartada: aceptar la venta en la caja cerrada; es el mecanismo de la Etapa 1 y hoy no existe.

**P3 (decidida). Si la hora del celular difiere más de 10 minutos de la real, ¿qué hora queda?** Decidido: **la del servidor**, guardando también la del celular. Así un reloj mal puesto no ensucia las estadísticas. El costo: una venta que entra tarde por un corte de más de 10 minutos figura con la hora en que entró. Alternativa descartada: respetar siempre la del celular; un teléfono con la fecha mal manda ventas a otro día.
