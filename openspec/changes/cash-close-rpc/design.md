## Resumen para el fundador

Este change hace la cuenta de la caja y la cierra. Todavía no hay pantallas: es la parte que trabaja por detrás.

**Cómo se cierra una caja**

1. El cajero cuenta la plata y carga el total: $ 12.700.
2. El sistema hace su cuenta con lo que pasó en el turno: $ 13.000.
3. Si no coinciden, pide una nota. No dice cuánto es la diferencia ni si falta o sobra.
4. El cajero vuelve a contar o escribe la nota, y cierra.
5. Recién ahí ve el resumen: esperado $ 13.000, contado $ 12.700, faltan $ 300.

**De dónde salen los $ 13.000** (ejemplo de la KB 13 §6.2)

| Concepto | Efectivo |
|---|---|
| Monto inicial | + 20.000 |
| Ventas en efectivo | + 7.500 |
| Aporte | + 2.000 |
| Gasto | − 1.500 |
| Pago a proveedor | − 10.000 |
| Retiro | − 5.000 |
| **Esperado** | **13.000** |

**Quién ve el esperado**

| | Con la caja abierta | Después de cerrar |
|---|---|---|
| Dueño y encargado | Sí | Sí |
| Empleado | **No** | Sí, con su diferencia |

**Qué reglas cuida la base sola**

- Si alguien está cobrando justo cuando otro cierra, el cierre espera esa venta y la cuenta. Si el cierre ganó, la venta se rechaza con un aviso. Lo mismo con los gastos y retiros.
- Los números de una caja cerrada no cambian más, ni para el dueño. Lo único que se puede cargar después es lo que dice Mercado Pago o el banco, para comparar.
- Nadie puede escribir a mano el esperado ni la diferencia: los calcula la base.

**Qué pasa si algo sale mal**: la caja se cierra entera o sigue abierta. Si se corta internet justo al cerrar y el cajero reintenta, el sistema avisa que ya estaba cerrada y se puede mostrar el resumen.

**Un límite que conviene saber**: el conteo a ciegas evita que el sistema le dé el número servido al empleado. No impide que lo calcule a mano, porque puede ver las ventas de su local.

Las dos preguntas (P1 y P2) ya están decididas: están al final de este documento.

## Context

- C-14 dejó `cash_sessions` con todas las columnas del cierre en NULL, el trigger de inmutabilidad (solo `open → closed` completo) y ningún `UPDATE` para `authenticated`. C-15 dejó `payments` con `cash_session_id` y `method_kind` confiables y la venta que bloquea la sesión con `FOR SHARE`.
- `organizations.cash_difference_tolerance` existe desde C-04 (`numeric(14,2)`, default 0, editable por el `owner`).
- KB: `13` §5.4, §6, §10; `04` §Caja, §RLS; RN-CJ-06 a RN-CJ-13; DD-14, DD-15, DD-25, DD-38, DD-39.
- pgTAP corre cada archivo en una conexión y una transacción: no puede probar esperas entre dos personas.

**La nota y la tolerancia no se contradicen.** El scope pide nota si `|diferencia| > cash_difference_tolerance`. DD-38 decidió que toda diferencia pide nota con tolerancia $ 0 por defecto, y que el dueño puede subirla. Es la misma regla. Lo que sí se contradice es el **momento** de la nota: ver P1.

## Goals / Non-Goals

**Goals:**
- Ninguna venta ni movimiento queda afuera del arqueo ni entra en una caja ya contada.
- El esperado tiene una sola fórmula en la base, y el `employee` no lo recibe antes de cerrar.
- C-22, C-23 y C-54 solo suman pantallas y operaciones, sin `ALTER TABLE`.

**Non-Goals:**
- Impedir que un empleado calcule el esperado sumando las ventas de su local: las necesita para trabajar (KB `04`, notas de RLS).
- Guardar los intentos de conteo que no coincidieron.
- Cierre forzado (C-54) y anulación de ventas (C-18).

## Decisions

### D1. Una sola fórmula: `private.cash_session_breakdown(session)`

Función SQL `stable`, `security invoker`, que devuelve `cash_sales`, `deposits`, `expenses`, `supplier_payments`, `withdrawals`, `refunds` y `expected_cash` de una sesión. Suma `payments.amount` (lo aplicado, no lo recibido) con `method_kind = 'cash'` y `status = 'confirmed'`, y los movimientos `registered`. Pagos y movimientos se suman por separado: un join entre los dos multiplicaría filas.

La usan la vista y el cierre. Al ser `security invoker`, desde la vista ve lo que ve el usuario, y desde el cierre, todo.

**Alternativa descartada**: la fórmula en la vista y otra copia en la RPC. Dos copias de la cuenta de la plata terminan difiriendo.

### D2. El esperado en vivo no le llega al `employee`

`cash_session_balances` (`security_invoker = true`) devuelve las sesiones **abiertas** solo a `owner`/`manager` del local y al super-admin. Para el `employee` devuelve cero filas.

- Se filtra la fila entera y no solo `expected_cash`: con las ventas en efectivo y los movimientos a la vista, el esperado es una suma.
- Tiene que estar en la base. Si se ocultara solo en la pantalla, cualquiera lo leería por la API.
- Las cerradas no están en la vista: se leen de las columnas congeladas. Recalcularlas daría otro número cuando C-18 anule una venta después del cierre.

Después del cierre, `expected_cash`, `counted_cash` y `cash_difference` los lee cualquiera con acceso al local, por la política que ya existe (DD-38).

### D3. `close_cash_session` es `security definer`

Firma: `close_cash_session(p_session_id uuid, p_counted_cash numeric, p_count_detail jsonb default null, p_declared_by_method jsonb default null, p_note text default null) returns public.cash_sessions`.

`04` §RLS la lista entre las RPC `security invoker`. No puede serlo:

- Para cerrar con los permisos de quien llama, `authenticated` necesitaría `UPDATE` sobre `cash_sessions`. Entonces cualquiera podría cerrar por la API directa con un esperado inventado, salteando la RPC.
- `SELECT … FOR UPDATE` también exige ese privilegio.
- El `employee` no puede leer el esperado (D2), pero la RPC lo necesita para él.

Con `security definer`, `authenticated` sigue **sin ningún `UPDATE`** sobre `cash_sessions`: la única puerta es la RPC. A cambio, la RPC valida el acceso a mano, antes de bloquear nada: `auth.uid()`, `private.has_location_access` y `private.org_is_active`. `search_path = ''`; `EXECUTE` solo para `authenticated`.

**Alternativa descartada**: `security invoker` + `UPDATE` por columnas + un trigger que calcule el cierre. También es segura, pero deja dos puertas de entrada y esconde el cálculo en un trigger.

### D4. Orden del cierre

1. Validar lo que no depende de la base: contado no NULL, ≥ 0, con hasta 2 decimales y dentro de `numeric(14,2)`.
2. Buscar la sesión y el permiso.
3. **`SELECT … FOR UPDATE`** sobre la sesión. Acá espera a las ventas y los movimientos en curso.
4. Si ya no está abierta, `CJ-E04`.
5. **En otra sentencia**, calcular con D1. En `READ COMMITTED` cada sentencia de una función `volatile` mira la base de nuevo, así que ve lo confirmado durante la espera. Juntar el bloqueo y la suma en una sola consulta volvería a abrir la carrera: queda comentado en el código.
6. Diferencia, tolerancia y nota.
7. Insertar los totales por medio, pasar la sesión a `closed` y escribir la auditoría.

`closed_at` usa `clock_timestamp()` después del bloqueo y no `now()`, que es la hora en que empezó a esperar.

Los pasos 5 a 7 viven en `private.freeze_counted_close(...)`, sin `EXECUTE` para la API, que recibe quién cierra y cuándo. La RPC es la puerta (permisos, validaciones, bloqueo) y esa función es la cuenta. El seed la usa para dejar cajas cerradas en días anteriores con el cálculo real.

| Situación | Error | `hint` |
|---|---|---|
| Contado, detalle, declarado o nota inválidos | `22023` | `CJ-E09` (nuevo) |
| Sesión inexistente o de un local sin acceso | `P0002` | |
| Organización suspendida, o super-admin sin acceso al local | `42501` | |
| La sesión ya está cerrada | `55000`, con el id en `detail` | `CJ-E04` |
| Diferencia mayor que la tolerancia y sin nota | `22023` | `CJ-E05` |

`CJ-E03` es "monto inicial inválido", por eso el contado lleva un código propio. Dos cierres a la vez: el segundo espera y recibe `CJ-E04`. Es lo mismo que pasa en un reintento tras un corte: C-23 lee la sesión y muestra el resumen.

### D5. Conteo a ciegas también en los errores

`CJ-E05` dice que el conteo no coincide. **No** informa el esperado, la diferencia ni el signo, ni en el mensaje ni en el `detail`. Un rechazo deshace todo, así que el cajero puede contar de nuevo. La nota se puede mandar aunque no haga falta, y se guarda.

Es lo decidido en P1.

### D6. Movimientos: de `session_is_open` a un bloqueo

Nueva `private.lock_open_session(session) returns boolean`: `security definer`, `volatile`, `SELECT status … FOR SHARE`, y devuelve si está `open`. `guard_cash_movement_insert` y `guard_cash_movement_update` la usan en lugar de `session_is_open` y pasan a `security definer`, como la de ventas de C-15: `FOR SHARE` exige un privilegio que `authenticated` no tiene.

- **Por qué hace falta**: hoy el trigger ve la caja abierta, el movimiento espera al cierre en la FK y después **entra** en la caja ya contada. Anular un movimiento ni siquiera espera, en ningún orden.
- Dos movimientos, o un movimiento y una venta, no se bloquean entre sí.
- Las políticas siguen usando `session_is_open`: son la segunda barrera y no necesitan esperar.
- Sin abrazo mortal (dos operaciones que se esperan mutuamente): el cierre bloquea solo la sesión y lee pagos y movimientos sin bloquearlos.

`prepare_sale_insert` no se toca: ya está probada y en `main`.

### D7. Totales por medio

`cash_session_method_totals`: `cash_session_id`, `organization_id`, `location_id`, `payment_method_id`, `method_kind`, `method_name`, `system_amount`, `payments_count`, `declared_amount`, `difference` (generada: declarado − sistema), `declared_at`, `declared_by`. PK `(cash_session_id, payment_method_id)` y FKs compuestas a la sesión y al medio (con su tipo).

- Una fila por cada medio **activo** o con pagos confirmados en la sesión, aunque dé $ 0: si Mercado Pago muestra plata y el sistema no, la fila tiene que existir para anotarlo.
- `method_name` queda congelado: el dueño puede renombrar un medio y el resumen viejo no tiene que cambiar.
- El efectivo no se declara (`CHECK`): su conteo es `counted_cash`.
- `p_declared_by_method` es un objeto `{"<id del medio>": monto}`. Un medio sin fila, el efectivo o un monto inválido dan `CJ-E09`.
- Sin `INSERT` ni `DELETE` para la API. `UPDATE (declared_amount)` para `owner`/`manager` con la organización activa. Un trigger rechaza cualquier otro cambio, también de `postgres`, y completa quién y cuándo.

### D8. Detalle de billetes y resumen congelado

- `count_detail` (opcional): `{"denominations": [{"value": 1000, "quantity": 12}], "loose": 700}`. `loose` son las monedas y lo suelto. Si viene, tiene que sumar exactamente lo contado (`CJ-E09`): un detalle que no suma es un error de carga.
- `closing_snapshot`: el desglose de D1, cantidad y total de ventas, cantidad y total de anuladas, cantidad de movimientos por tipo y la tolerancia aplicada. No repite los totales por medio, que tienen su tabla.

### D9. Coherencia y auditoría

- CHECKs nuevos en `cash_sessions`: `counted_cash >= 0`, `cash_difference = counted_cash - expected_cash`, y nota normalizada, no vacía y de hasta 200 caracteres. El esperado **puede ser negativo** (un retiro mayor que lo registrado): es un dato útil, no un error.
- `audit_events`: `cash_sessions.closed`, con quién cerró, esperado, contado, diferencia y si hubo nota. El texto de la nota no se copia.

### D10. Cómo se prueba la carrera de forma automática

Vitest con el driver `pg` y dos conexiones reales a la base local, en `tests/db/`, con configuración propia (`vitest.db.config.ts`) y el script `test:db:race`. `pnpm test` y `pnpm check` siguen sin necesitar Docker. En el CI corre en el job `db`, después de pgTAP.

- La conexión A hace su parte y no confirma. La B arranca la suya. Una tercera consulta `pg_blocking_pids` hasta ver que **B espera a A**: sin `sleep`, que hace tests que fallan a veces. Recién ahí A confirma y se mira el resultado de B.
- Casos: venta contra cierre, movimiento contra cierre y anulación de movimiento contra cierre, cada uno en los dos órdenes; y dos cierres a la vez.
- Para que B vea los datos, hay que confirmarlos. Cada test crea su organización con un nombre único y la borra al final, también si falla, conectado como `supabase_admin` con `session_replication_role = replica` (la auditoría no se deja borrar de otra forma). Sin esa limpieza se rompería la segunda corrida de pgTAP.
- El arnés se niega a conectarse a otro host que no sea `127.0.0.1` o `localhost`.

**Alternativas descartadas**: `dblink` dentro de pgTAP (evita la dependencia, pero su conexión depende de cómo pide contraseña la imagen de Supabase, y seguir dos conexiones desde SQL es difícil de leer); dos pedidos HTTP en paralelo (no se puede frenar uno a mitad, así que la carrera aparece a veces); probarlo a mano como en C-15 (no protege de una regresión).

C-16 también tiene que probar la numeración bajo concurrencia. C-17 se aplica primero y crea el arnés; C-16 lo reutiliza.

### D11. Dominio en TypeScript

`features/cash/domain/cash.ts`, puro y en centavos: `expectedCashCents`, `cashDifferenceCents`, `requiresDifferenceNote`, `openingDifferenceCents` y `countDetailTotalCents`. La base es la que decide; esto es para que la pantalla muestre y valide igual. El ejemplo de 13 §6.2 está en los dos lados, en Vitest y en pgTAP.

### D12. Seed

Las cajas cerradas van en "Almacén Demo Sur", que sigue sin caja abierta: al abrirla se ve la propuesta de lo contado en el cierre anterior (C-22). Norte no cambia, así que sus ventas siguen numeradas de 1 a 4. Son tres, en días distintos: sin diferencia, con sobrante y, la última, el faltante de $ 300 (esperado 13.000, contado 12.700).

### Entregas a otros changes

- **C-16**:
  - El delta `domain-result` de C-16 reemplaza su ejemplo `domainError("CJ-E05", { difference_cents })`: `CJ-E05` va sin montos ni detail. La lista de C-17 tiene 27 códigos (con `CJ-E09`).
  - Arnés de dos conexiones en `tests/db/harness.ts` (`createCashFixture`, `beginAs`, `waitUntilBlockedBy`, `settle`, `insertCashSale`), corrido con `pnpm test:db:race` en el job `db`.
  - El `INSERT` de la venta ya toma la caja con `FOR SHARE` (`private.prepare_sale_insert`, C-15). Si `register_sale` lee el estado de la caja antes de insertar, lo hace con `private.lock_open_session`, nunca con un `select` suelto: si no, puede ver "abierta" mientras el cierre congela el arqueo, y la venta queda afuera del esperado o entra después del cierre.
  - Se prueba en los dos órdenes, con el arnés.
- **C-18**: `void_sale` toma la sesión de la venta con `private.lock_open_session` **antes** de decidir si la anulación es con la caja abierta o posterior al cierre. Sin eso, la anulación tiene esta misma carrera. La función nace sin `EXECUTE` para la API, así que C-18 la llama desde un trigger `security definer`. No entra acá porque hoy nadie puede anular por la API. La carrera entre el cierre y la anulación de una **venta** queda fuera de C-17: `tests/db/cash-close-race.db.test.ts` prueba la anulación de un movimiento; C-18 suma los dos órdenes con `void_sale`.
- **C-22**: el esperado en vivo sale de `cash_session_balances`; para el `employee` no hay filas, y la pantalla no tiene que mostrarle el efectivo vendido (P2).
- **C-23**: `CJ-E05` llega sin montos. `CJ-E04` trae el id en `detail` para mostrar el resumen. Formatos de `count_detail` y `p_declared_by_method` en D7 y D8.
- **Antes del piloto (C-23 o un change propio)**: limitar o guardar los intentos de conteo. `CJ-E05` no muestra montos, pero el empleado puede probar contados hasta que el cierre no pida nota y así adivinar el esperado. C-17 no guarda los intentos (ver Risks).
- **C-54**: puede reutilizar `cash_session_breakdown`. `freeze_counted_close` es solo para el cierre contado.

### Correcciones propuestas a la KB

No se tocan en esta propuesta. Se aplican en la tarea 0.3, con el OK del fundador:

- `04` §RLS: `close_cash_session` pasa a ser `security definer` (D3). §Caja: columnas nuevas de `cash_session_method_totals`. §Vistas: quién ve `cash_session_balances`.
- `13` §10: `CJ-E09`, conteo o declaración inválidos.
- `13` §5.4, `07` F-08 y `06` US-042: momento de la nota, según P1. `05` RN-ES-11: según P2.

## Ajustes técnicos del apply (2026-12-17)

Ninguno cambia una regla de negocio; quedan anotados para la revisión.

- **Escribir en la vista** `cash_session_balances` da `55000` (vista no actualizable) y no `42501`: Postgres revisa eso antes que el privilegio. El privilegio se prueba aparte con `table_privs_are`.
- **La foto de los medios** en `private.freeze_counted_close` se arma en una variable `jsonb` y no en una tabla temporal: menos piezas, el mismo resultado y nada que limpiar.
- **Helpers nuevos de pgTAP** en el esquema `tests`: `create_mixed_sale`, `void_sale` y `load_example_shift` (el turno de 13 §6.2). Las listas blancas de funciones de `private` (`021`, `041`) suman `cash_session_breakdown`, que la vista necesita ejecutar como `authenticated`.
- **Sabotaje de los tests de carrera:** sin el `FOR UPDATE` del cierre fallan 4 de 7; sin el `FOR SHARE` de `lock_open_session` fallan 3. El caso "cierre en curso y después una venta" sigue en verde sin el `FOR UPDATE`, porque el `UPDATE` del cierre ya bloquea la fila: el `FOR UPDATE` cuida el otro orden (la venta primero).
- **Avisos de `supabase db advisors`:** solo `function_search_path_mutable` sobre funciones del esquema `tests` (las de antes y las tres nuevas), que no existe en staging ni en producción. Nada nuevo en `public` ni en `private`.

## Risks / Trade-offs

- [Función `security definer` que toca plata] → Valida identidad, acceso y organización antes de bloquear, con matriz de roles y test entre comercios. `authenticated` no gana ningún privilegio sobre `cash_sessions`.
- [Un empleado puede probar varios conteos hasta que el sistema no pida nota] → Es el costo de dejar recontar. Podría llegar al mismo número sumando las ventas. Si en el piloto importa, se guardan los intentos en otro change.
- [Un cierre espera a una venta trabada] → La venta dura milisegundos. Si algo se cuelga, corta el límite de tiempo de la base y la caja sigue abierta.
- [La garantía de D4 depende del nivel de aislamiento `READ COMMITTED`] → Es el que usa la API de Supabase por defecto. Queda comentado en la función.
- [Dependencia nueva `pg`] → Solo de desarrollo, versión fija.
- [Los tests de carrera confirman datos en la base local compartida] → Limpieza garantizada y aviso al fundador antes de correrlos, como con pgTAP.

## Migration Plan

1. Mergear esta propuesta (diseño aprobado el 2026-12-16; el archivo de C-15 ya está en `main`). Se aplica antes que C-16.
2. Crear la migración con `supabase migration new cash_close_rpc`. Avisar antes de `db reset` o pgTAP.
3. Antes del merge, confirmar que staging no tiene sesiones cerradas que incumplan los CHECKs nuevos (hoy no hay forma de cerrar una desde la app).
4. Staging se actualiza solo con el merge a `main`.
5. Vuelta atrás: una migración nueva que quite la RPC, la vista, la tabla y los CHECKs, y restaure los dos triggers de C-14. Las cajas ya cerradas conservan sus números en `cash_sessions`.

## Open Questions

Ninguna que frene el change. El 2026-12-16 el fundador delegó la aprobación en el Ing. Kioscos, que aprobó el diseño con las dos opciones recomendadas: **P1 = A** y **P2 = A** (frase textual en la tarea 0.1). Quedan como DD-40 en la KB con la tarea 0.3.

**P1. ¿La nota se escribe antes o después de ver la diferencia?** DD-38 dice que el empleado ve su diferencia "apenas cierra". La KB (`13` §5.4, F-08) muestra primero la diferencia y después pide la nota, con la caja todavía abierta: ahí el empleado podría volver atrás y cambiar lo contado para que dé justo.
- **A (decidida)**: el sistema dice "no coincide" sin números; el cajero recuenta o deja una nota, cierra y recién ahí ve la diferencia. Mantiene el conteo a ciegas. En contra: escribe la nota sin saber si falta o sobra.
- **B**: lo contado queda fijo, el cajero ve la diferencia y después escribe la nota. La nota sale más precisa. En contra: no puede corregir un error de conteo, y si cierra la app queda una caja sin nota. También obliga a un estado intermedio en la base.

**P2. Durante el turno, ¿el empleado ve cuánto se vendió en efectivo?** RN-ES-11 (una suposición de la KB) le deja ver los totales de su caja abierta. Con el efectivo vendido, el monto inicial y los movimientos, el esperado es una suma.
- **A (decidida)**: durante el turno ve los totales de los demás medios, y el del efectivo recién al cerrar.
- **B**: ve todos. Es más cómodo, pero el conteo a ciegas queda de adorno.

P2 se construye en C-22. La vista de este change ya la respeta.
