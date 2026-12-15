## Resumen para el fundador

Este change arma el lugar donde quedan guardadas las ventas y los pagos. Todavía no hay pantallas. Una "tabla" es como una planilla dentro de la base de datos.

**Qué guarda cada tabla**

| Tabla | Qué guarda | Ejemplo |
|---|---|---|
| Medios de pago | Con qué se puede cobrar en cada comercio | Efectivo, Mercado Pago (QR), Fiado (libreta) |
| Ventas | Una fila por venta: número, hora, total, quién vendió y en qué caja | Venta 123, $ 3.300, Juan |
| Líneas de la venta | Qué se llevó el cliente, con el precio y el costo de ese momento | 2 alfajores a $ 1.500 |
| Pagos | Con qué se pagó, y cuánto se recibió y se dio de vuelto | Mercado Pago $ 1.650 y efectivo $ 1.650 (recibió $ 2.000, vuelto $ 350) |
| Documentos fiscales | Nada todavía: es el lugar reservado para la factura electrónica | |

**Qué reglas cuida la base sola**, aunque la app tenga un error:

- Los pagos suman exactamente el total, y el total es la suma de las líneas.
- Hay como máximo un pago en efectivo, y solo el efectivo lleva vuelto.
- Sin caja abierta no se vende. Si alguien cierra la caja justo mientras otro cobra, la venta entra antes del cierre o se rechaza: nunca queda colgada de una caja ya contada.
- Una venta registrada no se edita, no se borra y no acepta líneas nuevas. Solo se puede anular, con motivo.
- Los números de venta son corridos por local, sin saltos ni repetidos.
- Cada comercio ve solo lo suyo, y cada empleado solo las ventas de su local.

**Qué pasa si algo sale mal**: la venta se guarda entera o no se guarda nada. Si se corta internet o un número no da, no queda media venta. El cajero ve el error y reintenta (C-16 y C-20), y el reintento no duplica la venta.

Hay dos preguntas para vos, P1 y P2, al final de este documento.

## Context

- C-14 dejó cajas, sesiones y movimientos, con la convención de códigos de dominio en el `hint` del error. C-08 dejó el catálogo. C-13 dejó el contrato del payload (`openspec/specs/sale-payload`) en centavos y milésimas, con `price_source`.
- KB: `04` §Pagos, §Ventas, §RLS; `13` §2, §3, §9; RN-VT, RN-PA; DD-05, DD-11, DD-25, DD-31, DD-35, DD-38.
- Restricciones: dinero en `numeric(14,2)`; RLS y test A↔B por tabla; FKs compuestas e indexadas; `revoke`/`grant` explícitos; sin `DELETE` para la API.
- Postgres 17. Supabase no da privilegios por defecto a las tablas nuevas.

## Goals / Non-Goals

**Goals:**
- Tablas y vista donde C-16, C-17 y C-18 solo agreguen sus operaciones, sin `ALTER TABLE`.
- Las invariantes de plata valen para cualquier camino de escritura, también para `service_role` y `postgres`.
- El tipo de medio de pago se puede ampliar para una futura cuenta corriente.

**Non-Goals:**
- Validaciones que dependen del momento del cobro y devuelven un error para el cajero: medio inactivo (PA-E05), referencia exigida (PA-E06), producto inactivo (VT-E05), fracción en un producto por unidad (VT-E03), desvío de `sold_at`. Las hace C-16.
- Permisos de anulación por rol y ventana de 10 minutos (C-18).
- Ventas que llegan después del cierre (`late_sync`): Etapa 1, con su excepción a D5.

## Decisions

### D1. Medios de pago: el efectivo se protege con un CHECK

- Columnas: `id`, `organization_id`, `name` (normalizado, 1 a 60), `kind`, `is_active`, `sort_order` (entero ≥ 1), `requires_reference`, `created_at`, `created_by`.
- Efectivo: índice único parcial `(organization_id) WHERE kind = 'cash' AND is_active`, más `CHECK (kind <> 'cash' OR is_active)`. Juntos garantizan un solo efectivo y que no se desactive. Con el alta automática y sin `DELETE`, siempre hay exactamente uno. `CHECK (kind <> 'cash' OR NOT requires_reference)`: el efectivo no lleva referencia (13 §3.1).
- `kind` es `text` + `CHECK`: sumar `customer_account` en la Etapa 1 es cambiar un CHECK. Un test de Vitest compara el CHECK con `PAYMENT_METHOD_KINDS`.
- `kind` no se edita: el `owner` tiene `UPDATE (name, is_active, sort_order, requires_reference)`. Si se equivocó de tipo, desactiva el medio y crea otro; cambiarlo reescribiría el significado de los pagos viejos.
- Alta automática como en C-14 (D3): `private.ensure_default_payment_methods(org)`, idempotente y `security definer`, llamada por un trigger `AFTER INSERT` sobre `organizations` y por el backfill. Los medios salen en el orden de la KB, con "Fiado (libreta)" (`other`) en el 7.º lugar.

**Alternativa descartada**: un trigger que rechace desactivar el efectivo. El CHECK dice lo mismo, es declarativo y no se puede saltear.

### D2. FKs compuestas que también garantizan coherencia

- `sales (cash_session_id, location_id, organization_id) → cash_sessions`; lo mismo para `voided_in_session_id`.
- `sale_items (sale_id, location_id, organization_id) → sales`; producto y categoría con `organization_id`.
- `payments (sale_id, cash_session_id, location_id, organization_id) → sales`: un pago no puede decir otra caja que la de su venta.
- `payments (payment_method_id, organization_id, method_kind) → payment_methods (id, organization_id, kind)`: el tipo copiado en el pago siempre es el real. El arqueo suma por `method_kind`, así que un tipo mal copiado sería un faltante fantasma.
- `cash_movements (sale_id, location_id, organization_id) → sales`.

`sales` declara `UNIQUE (id, location_id, organization_id)` y `UNIQUE (id, cash_session_id, location_id, organization_id)` como destinos. Cada FK lleva su índice.

### D3. Lo que se puede calcular no se escribe

- `sale_items.line_total` es columna generada: `round(quantity * unit_price, 2)`, el mismo redondeo que `lineTotalCents` de C-13.
- `payments.change_given` es columna generada: `cash_received - amount` (NULL si no es efectivo).
- `cash_received` es obligatorio en efectivo (`>= amount`) y está prohibido en los demás. La KB lo admitía NULL, pero el payload de C-13 siempre lo manda. Además, el CHECK de la KB dejaba pasar un vuelto NULL, porque en SQL una comparación con NULL no hace fallar un CHECK.
- `sale_items.sold_at` lo copia un trigger desde la venta.

**Alternativa descartada**: que C-16 los inserte y un CHECK los compare. Más código para llegar a lo mismo.

### D4. El número de venta lo asigna la base, no la RPC

**Problema encontrado**: el scope de C-16 dice que `register_sale` (`security invoker`) hace `UPDATE locations … RETURNING`. Pero `authenticated` solo puede tocar `name` y `address` de `locations`, y el `employee` ni eso. La RPC fallaría siempre por permisos.

**Decisión**: un trigger `BEFORE INSERT` sobre `sales` (`private.prepare_sale_insert`, `security definer`, sin `EXECUTE` para la API) suma 1 a `locations.last_sale_number` y completa `sale_number`, pisando lo que venga. El `UPDATE` bloquea la fila del local hasta el `COMMIT`: dos ventas simultáneas hacen fila y, si una falla, su número vuelve. La auditoría de `locations` ya ignora ese contador (C-04).

**Alternativa descartada**: dar `UPDATE (last_sale_number)` a `authenticated`. Cualquier cajero podría reescribir el contador por la API.

### D5. Caja abierta, sin carrera con el cierre

El mismo trigger bloquea primero la sesión con `SELECT status … FOR SHARE` y rechaza si no está abierta (`55000`, `hint = 'VT-E06'`). No alcanza con `private.session_is_open`: si otra persona está cerrando, esa función todavía ve la caja abierta y la venta entraría después del conteo. Con `FOR SHARE`, la venta espera al cierre, relee y se rechaza; al revés, el cierre espera a las ventas en curso. Dos ventas no se bloquean entre sí en este paso.

**Obligación para C-17**: tomar `FOR UPDATE` sobre la sesión **antes** de calcular el esperado.

### D6. Invariantes al `COMMIT`

`private.check_sale_integrity(sale_id)` corre desde constraint triggers `DEFERRABLE INITIALLY DEFERRED` sobre `sales`, `sale_items` y `payments`. Errores `23514` con su `hint`:

| Condición | `hint` |
|---|---|
| Sin líneas | `VT-E02` |
| `Σ line_total <> total` | `VT-E07` |
| Venta `completed` y `Σ payments` confirmados `<> total` | `PA-E01` |
| Venta `voided` con algún pago todavía `confirmed` | `PA-E01` |

- **Se agrega `Σ líneas = total`**, que `04` §Ventas no lista entre las del trigger pero RN-VT-02 exige.
- **Un solo efectivo**: índice único parcial `payments (sale_id) WHERE method_kind = 'cash'`. El scope lo pedía en el constraint trigger; el índice falla en el acto y no admite carreras.
- Las funciones son `security definer`: el rol con que corre un trigger diferido depende de la versión de Postgres, y una suma filtrada por RLS daría un falso error.

Consecuencia útil: PostgREST ejecuta cada pedido en una transacción y escribe una sola tabla, así que nadie puede crear una venta a mano por la API. Solo una RPC escribe las tres tablas juntas.

### D7. Venta sellada: no se agregan líneas ni pagos después

Las sumas no alcanzan: una línea de $ 0 agregada a una venta vieja las mantiene y restaría stock. Un trigger `BEFORE INSERT` en `sale_items` y `payments` exige que la venta se haya creado en la misma transacción (`sales.created_at = now()`, porque `now()` es fijo durante la transacción y `created_at` no es escribible por la API). Si no, `55000`.

**Alternativas descartadas**: comparar `xmin` (se rompe con los bloques `exception`, que abren subtransacciones); quitar el `INSERT` a `authenticated` y hacer `register_sale` `security definer` (contradice `04` §RLS y deja a RLS fuera del camino de la plata).

### D8. Anulación: acá la cerradura, en C-18 la llave

- `sales`: el trigger `BEFORE UPDATE` solo deja pasar `completed → voided`, con motivo normalizado no vacío (`VT-E10`). Completa `voided_at` y `voided_by`. Una venta ya anulada da `VT-E09`. Cualquier otra columna se rechaza.
- `payments`: solo `confirmed → voided`. `sale_items`: ningún `UPDATE`. D6 obliga a anular venta y pagos juntos.
- Privilegios: `sales UPDATE (status, void_reason, voided_in_session_id)` y `payments UPDATE (status)`. El scope listaba también `voided_at` y `voided_by`; los pone la base, como en C-14, para que no se puedan falsear.
- **Sin política de `UPDATE` hasta C-18**: nadie de la API puede anular todavía. La regla por rol y ventana (DD-38) entra con su RPC, su auditoría y su matriz de tests.

### D9. Acceso

| Tabla | SELECT | INSERT |
|---|---|---|
| `payment_methods` | miembros de la organización, super-admin | `owner` con la organización activa |
| `sales`, `sale_items`, `payments` | acceso al local, super-admin | acceso al local, organización activa; en `sales` además a su nombre y con la sesión abierta |
| `fiscal_documents` | `owner`/`manager` del local | nadie |

- `payment_methods` suma `UPDATE` para el `owner`. Ninguna tiene `DELETE`.
- `04` §RLS pone solo LOC en ventas, pero `03` §RBAC le da lectura al super-admin. Se sigue `03`, igual que en C-14.
- El `INSERT` de `sales` no incluye `sale_number`, `status`, `origin`, `late_sync`, `created_*`, `fiscal_document_id` ni columnas de anulación. `created_by` es `NOT NULL`: sin autor no hay control ni anulación propia.

### D10. Líneas: producto y manual

- `product`: `product_id` y `price_source` obligatorios. `list_price` puede ser NULL (producto sin precio de catálogo).
- `manual`: sin producto, categoría, precio de lista ni costo, y cantidad entera.
- `price_source` es **nullable y sin DEFAULT**. La nota de C-13 proponía `NOT NULL DEFAULT 'catalog'` "solo líneas product", que dejaría "catalog" en las manuales y taparía un olvido de C-16.
- `cost_basis = 'none'` si y solo si `unit_cost` es NULL.
- `description` hasta 200: el nombre de un producto llega a 200, aunque el payload limite las manuales a 120.
- `unit_price >= 0`, como la KB. El dominio de C-13 hoy rechaza $ 0; la base no lo endurece porque el precio $ 0 sigue pendiente para C-19.

### D11. `product_costs`, pensada para crecer

Vista `security_invoker = true`: `product_id`, `organization_id`, `sale_price`, `reference_cost`, `unit_cost`, `cost_basis`. Hoy `unit_cost` es `reference_cost`. `CREATE OR REPLACE VIEW` solo permite agregar columnas al final y no cambiar tipos, así que `unit_cost` y `cost_basis` nacen con tipo explícito. C-31 cambia su cálculo y agrega `last_purchase_cost` al final, sin tocar C-16.

### D12. Índices

- `sales`: `(location_id, sold_at DESC)`, único `(location_id, sale_number)` y los de las FKs (sesión, sesión de anulación, documento fiscal).
- `sale_items`: único `(sale_id, line_no)`, `(location_id, product_id, sold_at)` y los de las FKs.
- `payments`: `(cash_session_id, payment_method_id)` para el arqueo, único parcial del efectivo, único parcial `(external_provider, external_id)` y los de las FKs.
- `(organization_id)` en todas. `cash_movements`: el de su FK nueva.

### D13. Fixtures, seed y tests

- Fixtures: `tests.payment_method_of(org, method_name)` y `tests.create_sale(...)`, que crea una venta completa en una línea.
- Seed en Norte: cuatro ventas (efectivo con vuelto; Mercado Pago más efectivo con ítem manual y precio de mostrador; fiada; anulada). Cada venta va en un solo bloque `DO`, por los triggers diferidos. La devolución necesita una venta anulada después del cierre: la siembra C-18.
- pgTAP corre cada archivo en una transacción que nunca hace `COMMIT`: las invariantes se prueban con `SET CONSTRAINTS ALL IMMEDIATE` dentro de la sentencia que tiene que fallar. El sello (D7) se prueba con una venta creada como `postgres` con `created_at` viejo.
- **Límite**: la carrera de D5 necesita dos conexiones y pgTAP usa una. Acá se prueba a mano con dos `psql` y se anota; el test automático va en C-17, cuando exista el cierre.

### Entregas a otros changes

- **C-16**: no toca `locations` ni escribe `sale_number`, `line_total`, `change_given` o `sale_items.sold_at`. Busca el `id` antes de insertar. Si dos reintentos chocan, atrapa la violación de clave primaria y devuelve la existente: nunca `ON CONFLICT DO NOTHING`, que gastaría un número. Termina con `SET CONSTRAINTS ALL IMMEDIATE` para traducir los `hint`.
- **C-17**: `FOR UPDATE` antes de calcular (D5). El trigger de `cash_movements` de C-14 usa `session_is_open` sin bloqueo y tiene la misma carrera con el cierre: conviene que C-17 lo pase a `FOR SHARE`.
- **C-18**: agrega las políticas de `UPDATE`, pasa `voided_in_session_id` y anula venta y pagos en la misma transacción.
- **C-26**: `kind` no se edita. Reordenar no choca, porque `sort_order` no es único.

## Risks / Trade-offs

- [El contador del local pone en fila las ventas simultáneas de un mismo local] → La espera dura lo que tarda en guardarse la otra venta, y hay pocos cajeros por local.
- [Funciones `security definer` nuevas] → `search_path = ''`, sin `EXECUTE` para la API, y hacen una sola cosa. RLS corre después del trigger: si rechaza, también se deshace el número.
- [Una devolución debe ser en el mismo local de la venta] → Coherente con caja y stock por local.
- [El nombre del cliente en la referencia de un fiado es un dato personal] → Lo ven el personal de ese local y el super-admin. Nunca va a logs (regla dura 15).
- ["Fiado" cuenta como vendido aunque no esté cobrado] → Queda separado por medio. El saldo sigue en la libreta (DD-35).
- [La migración falla si hay un `refund` con `sale_id` inventado] → Todavía no hay pantalla que lo cree. Se revisa staging antes del merge.

## Migration Plan

1. Mergear el archivo de C-14 y esta propuesta, con la aprobación del fundador.
2. Crear la migración con `supabase migration new sales_payments_schema`. Avisar antes de `db reset` o pgTAP (base local compartida).
3. Antes del merge, confirmar que staging no tiene movimientos con `sale_id`.
4. Staging se actualiza solo con el merge a `main`.
5. Vuelta atrás: una migración nueva que quite la FK de `cash_movements`, la vista, los triggers y las tablas. Antes del piloto no hay ventas reales.

## Open Questions

**P1. ¿"Fiado (libreta)" aparece en todos los kioscos desde el primer día?** SU-17 dejó el detalle a este change, y el scope habla de 6 medios mientras el plan de la compuerta de negocio suma Fiado.
- **Recomendación: sí**, activo y último de la lista; el nombre del cliente es opcional. Dos de los tres kioscos relevados dan fiado, y el dueño que no da lo desactiva.
- Alternativa: que no aparezca y lo agregue cada dueño. Riesgo: el cajero marca "Efectivo" y la caja no cierra.

**P2. Cuando el cliente paga su fiado en efectivo, ¿cómo se anota?** La KB no lo dice. Si no se anota, a la caja le sobra plata.
- **Recomendación: como "aporte"** a la caja, con la descripción "Pago de fiado". Ya existe en C-14, no necesita código y no cuenta la venta dos veces. Si paga por Mercado Pago no se anota en la caja: solo se tacha de la libreta.
- Alternativa: un tipo de movimiento propio, que separa esos cobros en el cierre pero agrega trabajo.
- No cambia las tablas de C-15. Va a la KB y a la capacitación.

Las respuestas se anotan en la tarea 0.1 y en la KB.
