## Resumen para el fundador

La caja del kiosco, en la base de datos. Todavía no hay pantallas (esas vienen en C-22 y C-23): este change arma dónde se guarda todo y qué reglas no se pueden romper.

- **Cada local tiene su "Caja 1"**, creada sola cuando das de alta el local. Si mañana un kiosco tiene dos cajones, el modelo ya lo soporta sin rehacer nada.
- **Martina abre la caja** a la mañana con $20.000 de cambio. El sistema le propone lo que se contó en el último cierre; si ella pone otro monto, queda anotada la diferencia entre turnos (por ejemplo, el dueño se llevó plata sin anotarla).
- **Cambio de turno sin contar**: a las 14 llega Juan y la caja sigue abierta. Juan sigue vendiendo en la misma caja; cada venta dice quién la hizo. El sistema **nunca obliga** a cerrar por turno: el kiosco que cuenta en cada cambio cierra y abre, y el que cuenta una vez por día cierra a la noche.
- **Caja olvidada**: si la caja lleva **más de 16 horas abierta** (por ejemplo, nadie la cerró anoche), no se puede abrir otra: primero hay que contarla y cerrarla. Lo decidiste vos el 2026-12-11.
- **Gastos, pagos a proveedores, retiros y aportes**: los anota cualquiera del kiosco, también el retiro (cuando el dueño le pide plata a Juan). Solo en una caja abierta. **Nunca se borran ni se editan**: el dueño o el encargado los anula con un motivo, y la anulación queda a la vista.
- **Una caja cerrada no se toca más.**
- **Cada comercio ve solo lo suyo**, y cada empleado solo la caja de su local. Se prueba con tests automáticos.

Qué **no** entra: contar y cerrar la caja (C-17 y C-23), el cierre sin contar de una caja olvidada (C-54, después del Día 1: hasta entonces una caja olvidada se cierra contando, como cualquier otra) y las ventas (C-15).

## Context

- C-04 dejó la tenancy (organizaciones, locales, membresías, helpers de RLS en `private`, auditoría) y el punto de extensión para los datos iniciales de cada alta: triggers `AFTER INSERT` sobre `locations` (spec `org-provisioning`, nota D11). C-08 dejó el catálogo, incluido `suppliers` con `UNIQUE (id, organization_id)`.
- La KB fija el modelo (`04` §Caja), las reglas RN-CJ-01 a RN-CJ-14 (`05`), el flujo de caja (`13` §5 y §7) y los errores CJ-E01 a CJ-E08 (`13` §10). DD-14: el efectivo de las ventas no genera movimientos; el esperado se calcula (C-17). DD-16: una caja por local con el modelo listo para varias.
- PQ-05 quedó decidida (DD-36): de 2 a 3 turnos, de 1 a 4 empleados, unos kioscos cuentan en cada turno y otros una vez por día (SU-04). Un solo cajón por local es una suposición (SU-03).
- Decisiones del fundador del 2026-12-11 para este change: (1) una sesión abierta hace **más de 16 horas** cuenta como olvidada; (2) **cualquier rol** registra retiros.
- Restricciones del proyecto: dinero en `numeric(14,2)`; `organization_id` + RLS + test A↔B en toda tabla de negocio; privilegios explícitos (la Data API ya no da privilegios por defecto); políticas `<tabla>_<comando>`; cada función nueva de `private` con su `revoke`/`grant` de `EXECUTE`; FKs con índice (guardia del harness); sin `DELETE` en documentos de plata (DD-25).

## Goals / Non-Goals

**Goals:**
- Tablas `cash_registers`, `cash_sessions` y `cash_movements` según `04` §Caja, con las invariantes en la base: una sesión abierta por caja, movimientos solo en sesión abierta, sesión cerrada inmutable, movimientos solo anulables y sin cruces entre comercios o locales.
- "Caja 1" automática para cada local nuevo y para los que ya existen.
- Apertura libre que sirve para los dos tipos de kiosco (SU-04), con la diferencia entre turnos y la sesión olvidada (más de 16 h).
- RPC `open_cash_session` con errores claros en español y el código de dominio en el `hint`.
- Fixtures de test y datos demo para que C-15, C-17 y C-22 arranquen sin armar caja a mano.

**Non-Goals:**
- Cierre con arqueo, `cash_session_balances`, `cash_session_method_totals` y la tolerancia de diferencia (C-17, PQ-15).
- Cierre forzado (C-54). Marcar ventas que llegan después del cierre (`has_late_sales`): lo agrega el change que sincroniza ventas tarde, junto con su excepción a la inmutabilidad.
- Pantallas y Server Actions (C-22, C-23). Una RPC para registrar movimientos: no hace falta, se insertan directo con RLS (D6).
- Alta de más cajas o renombrar desde la UI. Turnos como entidad. Stock.

## Decisions

### D1. Tres tablas, con las columnas del cierre desde ahora

`cash_registers`, `cash_sessions` y `cash_movements` siguen `04` §Caja. `cash_sessions` nace con todas las columnas del cierre (NULL) para que C-17 y C-54 solo escriban, sin `ALTER TABLE` sobre una tabla con datos. `cash_session_method_totals` queda para C-17, que es quien la llena y define su RLS. `has_late_sales` no entra: su único escritor (ventas sincronizadas tarde) rompería la inmutabilidad de D4 y conviene que ese change traiga la columna y su excepción juntas.

**Alternativa descartada**: crear también `cash_session_method_totals` acá. No tiene escritor ni lector hasta C-17 y su política depende de cómo cierra C-17.

### D2. FKs compuestas con el local: nadie cruza comercio ni local

`cash_registers` declara `UNIQUE (id, organization_id)` y `UNIQUE (id, location_id, organization_id)`. Las hijas apuntan con FKs compuestas:

- `cash_registers (location_id, organization_id) → locations (id, organization_id)`.
- `cash_sessions (register_id, location_id, organization_id) → cash_registers (id, location_id, organization_id)`; `cash_sessions` declara a su vez `UNIQUE (id, location_id, organization_id)`.
- `cash_movements (cash_session_id, location_id, organization_id) → cash_sessions (id, location_id, organization_id)`.
- `cash_movements (supplier_id, organization_id) → suppliers (id, organization_id)`.
- `previous_session_id` con FK compuesta a `cash_sessions` (misma caja la garantiza el trigger de D3).

Así una sesión no puede apuntar a la caja de otro local y un movimiento no puede caer en la sesión de otro comercio aunque alguien escriba directo por PostgREST (las FKs no pasan por RLS, RN-TE-08). `purchase_id` y `sale_id` quedan `uuid` sin FK: las agregan C-31 y C-15. Cada FK lleva su índice.

**Alternativa descartada**: copiar `location_id` con un trigger desde la caja. Una FK es más simple y además se prueba sola.

### D3. "Caja 1" por trigger `security definer` y backfill

`private.create_default_cash_register()` es `security definer`, `set search_path = ''`, sin `EXECUTE` para `anon` ni `authenticated` (la invoca solo el trigger `AFTER INSERT` sobre `locations`). Inserta `('Caja 1', 'active')` para el local nuevo. Va `security definer` porque `create_location` corre `security invoker` con la sesión del super-admin (D11 de C-04): así el alta de un local no depende de la política de inserción de `cash_registers`. La misma migración hace el backfill para los locales existentes (`INSERT … SELECT` desde `locations` sin caja).

`cash_registers`: `name` normalizado y acotado como los demás textos (1 a 60 caracteres), `UNIQUE (location_id, lower(name))`, `status` `active|inactive`. Políticas: `SELECT` LOC o ADM; `INSERT` y `UPDATE` ADM u O (renombrar o inactivar); sin `DELETE`. Privilegios: `authenticated` con `SELECT`, `INSERT` y `UPDATE (name, status)`.

**Alternativa descartada**: crear la caja dentro de `create_location`. Rompe el punto de extensión de C-04 (todo camino de alta, incluido el seed, tiene que disparar lo mismo).

### D4. Sesiones: los datos de apertura los pone la base, no el cliente

- **Privilegios por columna**: `authenticated` tiene `INSERT (organization_id, location_id, register_id, opening_float)` y nada más. `opened_at` (`now()`), `opened_by` (`auth.uid()`) y `status` (`open`) salen de los `DEFAULT`; el cliente no puede inventarlos. Sin `UPDATE` ni `DELETE` para `authenticated` en este change: el cierre lo agregan C-17 y C-54 con sus RPCs y sus privilegios.
- **Trigger `BEFORE INSERT`** (`private.prepare_cash_session_opening`): busca la última sesión cerrada de la misma caja (`closed_at` más reciente) y completa `previous_session_id`, `opening_expected` (su `counted_cash`; NULL si no hay cierre anterior o si fue forzado) y `opening_difference = opening_float − opening_expected` (NULL si no hay esperado). Pisa cualquier valor que venga en el `INSERT`, así cualquier camino (RPC, PostgREST, seed) queda igual. Corre `security definer` para leer la sesión anterior aunque quien abre no la vea (por ejemplo, un `employee` recién asignado al local).
- **Una sola abierta por caja**: índice único parcial `(register_id) WHERE status = 'open'`. Es la garantía real ante dos aperturas simultáneas desde dos dispositivos.
- **Inmutabilidad (RN-CJ-11)**: trigger `BEFORE UPDATE` que rechaza (`55000`, mensaje en español): cualquier cambio en una sesión `closed`; cambiar las columnas de apertura (`organization_id`, `location_id`, `register_id`, `opened_*`, `opening_*`, `previous_session_id`); y volver de `closed` a `open`. Solo deja pasar `open → closed` con `closed_at`, `closed_by` y `close_kind` completos. `DELETE` no tiene política ni privilegio.
- **CHECKs**: `opening_float >= 0`; coherencia del estado (`status = 'open'` ⇔ todas las columnas de cierre en NULL; `closed` ⇒ `closed_at`, `closed_by`, `close_kind` no NULL; `close_kind = 'counted'` ⇒ `counted_cash`, `expected_cash` y `cash_difference` no NULL).
- **Políticas**: `SELECT` LOC o ADM; `INSERT` LOC con `org_is_active`, `opened_by = auth.uid()` y la caja `active` (vía `private`, porque la caja inactiva no se puede abrir). Sin `UPDATE` ni `DELETE` en este change.

**Alternativa descartada**: que la RPC calcule `opening_expected`. Un `INSERT` directo por PostgREST se saltearía el cálculo y la diferencia entre turnos quedaría trucha.

### D5. `open_cash_session` y la sesión olvidada

`public.open_cash_session(p_register_id uuid, p_opening_float numeric) returns public.cash_sessions`, `security invoker`, `set search_path = ''`, `EXECUTE` para `authenticated` y `service_role`. Pasos:

1. Monto: NULL, negativo o con más de 2 decimales → `22023`, `hint = 'CJ-E03'`, "El monto inicial no es válido". (Se valida antes de que `numeric(14,2)` redondee en silencio.)
2. Caja: si RLS no la deja ver o no existe → `P0002`, "La caja no existe". Si está `inactive` → `55000`, "La caja está desactivada".
3. Sesión abierta de esa caja:
   - abierta hace 16 h o menos → `55000`, `hint = 'CJ-E01'`, "Ya hay una caja abierta: seguí vendiendo en esa". El `detail` lleva el id de la sesión para que la UI la tome.
   - abierta hace más de 16 h → `55000`, `hint = 'CJ-E02'`, "Hay una caja abierta desde el [fecha y hora del local] por [nombre]: contala y cerrala antes de abrir otra". El `detail` lleva el id.
4. `INSERT` (el trigger de D4 completa la apertura). Si choca con el índice único (otra apertura ganó en el mismo instante) → mismo error CJ-E01. Si la política lo rechaza (organización suspendida) → `42501`.

El límite vive en `private.cash_session_forgotten_after() returns interval` (`'16 hours'`, `immutable`), el mismo que usará el aviso de RN-CJ-14 en C-22. Así, si un piloto necesita otro valor, se cambia en un solo lugar o se pasa a la configuración de la organización sin tocar la RPC.

**Por qué 16 horas (decisión del fundador)**: entre turnos del mismo día nunca molesta, sirve igual para el kiosco que cierra por turno y para el que cierra una vez por día, y no depende de la medianoche (un kiosco que cierra a las 2 no ve una caja "olvidada" a las 0:01). Alternativas presentadas: "abierta otro día" (falla con los kioscos que cierran pasada la medianoche) y "nunca olvidada" (se juntan días de plata en una sola caja).

**Por qué los códigos van en el `hint`**: ya es la convención del proyecto (C-64 usa `hint` para el campo), y C-22 puede mapear `hint` → `Result` sin parsear mensajes.

### D6. Movimientos: inserción directa con RLS, solo anulables

- **Columnas**: las de `04` §Caja, con `amount numeric(14,2) CHECK (amount > 0)`, `occurred_at` (`now()`), `status` (`registered|voided`), `voided_at`, `voided_by`, `void_reason`, `created_at`, `created_by`.
- **Datos por tipo (CHECKs con nombre, para que C-22 los traduzca a CJ-E06)**: `expense` exige `description` no vacía; `supplier_payment` exige `supplier_id`; `refund` exige `sale_id`; `supplier_id` y `purchase_id` solo en `supplier_payment`; `sale_id` solo en `refund`. Textos normalizados y acotados (`description` hasta 200, `expense_category` hasta 60, `void_reason` hasta 200).
- **Privilegios**: `authenticated` con `INSERT (organization_id, location_id, cash_session_id, type, amount, description, expense_category, supplier_id, purchase_id, sale_id)` y `UPDATE (status, void_reason)`. El resto sale de `DEFAULT` o del trigger.
- **Políticas**: `SELECT` LOC o ADM. `INSERT` LOC con `org_is_active` y `private.session_is_open(cash_session_id)` (cualquier rol, también el retiro: decisión del fundador). `UPDATE` con `location_role` `owner`/`manager`, `org_is_active` y la sesión abierta. Sin `DELETE`.
- **Trigger de anulación** (`BEFORE UPDATE`): solo deja pasar `registered → voided` con `void_reason` no vacío, y completa `voided_at = now()` y `voided_by = auth.uid()`. Rechaza cualquier otro cambio, anular dos veces y anular en una sesión cerrada (defensa en profundidad además de la política).
- **Trigger de inserción**: rechaza un movimiento en una sesión no abierta también para quien no pasa por RLS (seed, `service_role`), con `55000`, `hint = 'CJ-E04'`.
- `private.session_is_open(session uuid) returns boolean`: `security definer`, `stable`, `set search_path = ''`, se invoca como `(select private.session_is_open(...))`; `EXECUTE` solo para `authenticated` y `service_role`.

**Alternativa descartada**: una RPC `register_cash_movement`. No agrega garantías (todo está en CHECKs, triggers y políticas) y C-22 puede insertar con el cliente del servidor. Si C-33 (compra pagada desde la caja) necesita atomicidad, la agrega su RPC.

### D7. Índices

`cash_registers (location_id)`; `cash_sessions (register_id) WHERE status = 'open'` (único); `cash_sessions (register_id, closed_at DESC) WHERE status = 'closed'` (sesión anterior); `cash_sessions (location_id, opened_at DESC)` (historial, C-54); `cash_movements (cash_session_id)`; `cash_movements (location_id, occurred_at DESC)`; índices de cada FK que falte (`organization_id`, `supplier_id`, `previous_session_id`), así la guardia de FKs sin índice sigue en verde.

### D8. Fixtures de test y seed

- **Fixtures** (`000-setup-tests-hooks.sql`, como `postgres`, con `INSERT` comunes): `tests.cash_register_of(location uuid) returns uuid` (la "Caja 1" del local); `tests.open_cash_session(location uuid, opening numeric default 0, opened_by uuid default null, opened_at timestamptz default now()) returns uuid`; `tests.close_cash_session_for_tests(session uuid, counted numeric) returns void` (cierre `counted` mínimo para probar la apertura siguiente antes de que exista C-17; C-17 lo puede reemplazar por su RPC real).
- **Seed**: en "Kiosco Demo Norte", una sesión abierta en la "Caja 1" de Local Centro, abierta por el `employee` con $20.000, con un gasto, un pago a proveedor (a un proveedor demo), un retiro y un aporte. La devolución necesita una venta y la siembra C-15 o C-18. En "Almacén Demo Sur", ninguna sesión abierta. Ids fijos con prefijo `e300`.

### D9. Tests (Strict TDD en el apply)

- `060-cash-sessions.test.sql`: "Caja 1" automática al crear un local con `create_location` (como super-admin) y por el backfill; una sola abierta por caja (dos `INSERT` abiertos → `23505`); apertura feliz con y sin cierre anterior (diferencia entre turnos con valor, cero y NULL); CJ-E01 (15 h 59 min), CJ-E02 (16 h 1 min), CJ-E03 (NULL, negativo, tres decimales); caja inactiva; caja de otro local para un `employee`; organización suspendida; el cliente no puede fijar `opened_by`, `opened_at` ni `opening_expected`; sesión cerrada inmutable y sin vuelta atrás; `UPDATE` y `DELETE` sin privilegio; A↔B de `cash_registers` y `cash_sessions`.
- `061-cash-movements.test.sql`: cada tipo con sus datos obligatorios y sus prohibiciones; monto ≤ 0; movimiento en sesión cerrada rechazado (por RLS y por el trigger como `postgres`); retiro por un `employee`; anulación por `owner`/`manager` con motivo; anulación rechazada a un `employee`, sin motivo, dos veces o con la sesión cerrada; `UPDATE` de `amount` o `type` rechazado; `DELETE` sin privilegio; proveedor de otro comercio rechazado por la FK; A↔B de `cash_movements`.
- `010-tests-helpers.test.sql` y `090-dev-seed.test.sql` suman los casos de D8.
- Sin Vitest: no hay código TS nuevo (el dominio puro de caja es de C-17).

## Risks / Trade-offs

- [Un kiosco abierto más de 16 h seguidas sin cerrar ve "caja olvidada" al final del día si alguien intenta abrir otra] → Solo pasa al *abrir*: vender en la sesión abierta nunca se frena. El límite está en un solo lugar (D5) y se observa en el piloto (SU-04).
- [Hasta C-54 no hay cierre forzado: una caja olvidada se cierra contando] → Para el piloto alcanza; si alguien no puede contar, el dueño cuenta al llegar. Queda escrito para C-22.
- [Dos cajeros en la misma sesión comparten la diferencia del arqueo (DD-16)] → Cada venta y cada movimiento guarda quién lo hizo; el control del dueño (C-49) lo muestra por usuario.
- [Retiro por cualquier rol: un empleado podría anotar un retiro falso para tapar un faltante] → Decisión del fundador; queda `created_by`, el dueño lo ve y solo `owner`/`manager` anulan.
- [`numeric(14,2)` redondea en silencio un `INSERT` directo de movimiento con 3 decimales] → La RPC de apertura valida; para movimientos, Zod en C-22 rechaza antes de la base. Se documenta en el spec.
- [`security definer` en el trigger de la caja y en el de apertura] → `search_path = ''`, sin `EXECUTE` para la API, y tests que prueban que solo hacen lo suyo.
- [Columnas del cierre sin escritor hasta C-17] → CHECKs de coherencia desde ahora; C-17 solo agrega su RPC y sus privilegios.

## Migration Plan

1. `supabase migration new cash_sessions_schema` en la rama del apply; la migración crea todo y hace el backfill de "Caja 1".
2. Base local compartida: avisar al fundador antes de `supabase db reset` y de correr pgTAP (no se corre desde esta sesión de propuesta).
3. Staging: la migración se aplica sola con el merge a `main` (`deploy-staging`). El backfill crea la caja del local de "Kiosco Demo"; no hay datos de caja previos.
4. Vuelta atrás: una migración nueva que borra las tres tablas, las funciones y el trigger sobre `locations` (no hay datos reales de caja antes del piloto).

## Open Questions

Ninguna que frene el change. Las dos preguntas abiertas se respondieron el 2026-12-11 (sesión olvidada a las 16 h; retiro por cualquier rol). Quedan para otros changes: tolerancia y arqueo ciego (PQ-15, C-17/C-23) y quién anula ventas (PQ-07, C-18).
