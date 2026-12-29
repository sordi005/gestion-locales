# cash-sessions Specification

## Purpose
Define las cajas de cada local y sus sesiones en la base: la "Caja 1" creada sola, una sola sesión abierta por caja, la apertura con la diferencia entre turnos, la sesión olvidada, la inmutabilidad al cerrar y quién ve cada cosa.
## Requirements
### Requirement: Una caja por local creada sola
La base SHALL tener `public.cash_registers` (`id`, `organization_id`, `location_id`, `name`, `status` `active|inactive`, `created_at`, `created_by`) con `UNIQUE (id, organization_id)`, `UNIQUE (id, location_id, organization_id)`, `UNIQUE (location_id, lower(name))` y FK compuesta `(location_id, organization_id) → locations (id, organization_id)`. Un trigger `AFTER INSERT` sobre `locations`, con una función `security definer` en `private` (`search_path = ''`, sin `EXECUTE` para `anon` ni `authenticated`), MUST crear una caja "Caja 1" `active` para cada local nuevo, por cualquier camino de alta (RPC `create_location`, seed o `INSERT` directo). La migración MUST crear también la "Caja 1" de cada local que ya exista. El nombre MUST normalizarse como los demás textos y tener de 1 a 60 caracteres. El modelo MUST admitir varias cajas por local (DD-16).

#### Scenario: Alta de un local por el super-admin
- **WHEN** el `platform_admin` llama `create_location(A, 'Sucursal Norte')`
- **THEN** el local nuevo tiene exactamente una caja, llamada "Caja 1" y `active`, de la organización A

#### Scenario: Locales que ya existían
- **WHEN** se aplica la migración sobre una base con locales creados antes
- **THEN** cada local tiene exactamente una "Caja 1"

#### Scenario: Segunda caja del mismo local
- **WHEN** el `owner` de A crea en L1 una caja "Caja 2" y después otra "caja 2"
- **THEN** la primera se crea y la segunda falla con `23505`

### Requirement: Políticas de `cash_registers`
`cash_registers` SHALL tener RLS con políticas `<tabla>_<comando>`: `SELECT` para quien tiene acceso al local (`has_location_access`) o el `platform_admin`; `INSERT` y `UPDATE` para el `owner` de la organización (con la organización activa) o el `platform_admin`; sin `DELETE`. `authenticated` MUST tener `SELECT`, `INSERT` de `organization_id`, `location_id`, `name` y `status`, `UPDATE` solo de `name` y `status`, y ningún privilegio de `DELETE`.

#### Scenario: Empleado de otro local
- **WHEN** el `employee` asignado solo a L1 consulta `cash_registers`
- **THEN** ve la caja de L1 y no la de L2

#### Scenario: Empleado intenta renombrar
- **WHEN** el `employee` de L1 actualiza el nombre de la caja de L1
- **THEN** la actualización afecta 0 filas

#### Scenario: Aislamiento entre comercios
- **WHEN** se corre `tests.assert_cross_tenant_denied('public.cash_registers', …)` con usuarios de A y de B
- **THEN** la aserción pasa

### Requirement: Sesiones de caja con una sola abierta por caja
La base SHALL tener `public.cash_sessions` con las columnas de `04` §Caja (salvo `has_late_sales`): apertura (`register_id`, `status` `open|closed`, `opened_at`, `opened_by`, `opening_float numeric(14,2) CHECK (>= 0)`, `previous_session_id`, `opening_expected`, `opening_difference`) y cierre (`closed_at`, `closed_by`, `close_kind` `counted|forced`, `expected_cash`, `counted_cash`, `cash_difference`, `difference_note`, `count_detail`, `closing_snapshot`), todo el dinero en `numeric(14,2)`. MUST tener `organization_id` y `location_id`, `UNIQUE (id, location_id, organization_id)` y FK compuesta `(register_id, location_id, organization_id) → cash_registers`, así una sesión no puede ser de la caja de otro local ni de otro comercio. Un índice único parcial `(register_id) WHERE status = 'open'` MUST impedir dos sesiones abiertas en la misma caja. CHECKs MUST garantizar la coherencia del estado: una sesión `open` tiene todas las columnas de cierre en NULL; una `closed` tiene `closed_at`, `closed_by` y `close_kind`; una `counted` tiene además `expected_cash`, `counted_cash` y `cash_difference`. No existe el concepto de turno: la misma sesión MUST poder usarse por todos los usuarios del local y durante varios turnos (SU-04).

#### Scenario: Dos aperturas en la misma caja
- **WHEN** se insertan dos sesiones `open` para la misma caja
- **THEN** la segunda falla con `23505`

#### Scenario: Caja de otro local
- **WHEN** se inserta una sesión con `location_id` L1 y la caja de L2
- **THEN** la inserción falla por la FK compuesta

#### Scenario: Sesión cerrada incompleta
- **WHEN** se inserta o se pasa a `closed` una sesión sin `closed_at`
- **THEN** la operación falla por un CHECK

### Requirement: Datos de apertura completados por la base
Al insertar una sesión, la base SHALL fijar `opened_at` (`now()`), `opened_by` (`auth.uid()`) y `status = 'open'` por `DEFAULT`, y un trigger `BEFORE INSERT` MUST completar, pisando lo que venga en el `INSERT`: `previous_session_id` (la última sesión cerrada de la misma caja por `closed_at`), `opening_expected` (el `counted_cash` de esa sesión, NULL si no hay o si fue `forced`) y `opening_difference = opening_float − opening_expected` (NULL si no hay esperado). `authenticated` MUST tener `INSERT` solo de `organization_id`, `location_id`, `register_id` y `opening_float` (RN-CJ-03).

#### Scenario: Diferencia entre turnos
- **WHEN** la última sesión cerrada de la caja contó $18.000 y se abre una nueva con $20.000
- **THEN** la sesión nueva tiene `previous_session_id` de esa sesión, `opening_expected = 18000` y `opening_difference = 2000`

#### Scenario: Mismo monto que el cierre anterior
- **WHEN** se abre con $18.000 después de un cierre que contó $18.000
- **THEN** `opening_difference = 0`

#### Scenario: Primera sesión de la caja
- **WHEN** se abre la primera sesión de una caja con $5.000
- **THEN** `previous_session_id`, `opening_expected` y `opening_difference` son NULL

#### Scenario: El cliente intenta inventar la apertura
- **WHEN** un usuario autenticado inserta una sesión indicando `opened_by` de otra persona u `opening_expected`
- **THEN** la inserción falla por falta de privilegio sobre esas columnas

### Requirement: Sesión cerrada inmutable
Un trigger `BEFORE UPDATE` sobre `cash_sessions` SHALL rechazar con `55000` y un mensaje en español: cualquier cambio sobre una sesión `closed`, cualquier cambio de las columnas de apertura (`organization_id`, `location_id`, `register_id`, `opened_at`, `opened_by`, `opening_float`, `previous_session_id`, `opening_expected`, `opening_difference`) y el paso de `closed` a `open`. Solo MUST dejar pasar `open → closed` con los datos de cierre completos (RN-CJ-11). `authenticated` MUST NOT tener `UPDATE` ni `DELETE` sobre `cash_sessions`: el cierre con arqueo se hace solo con `close_cash_session`, y el forzado lo habilita C-54 con su RPC.

#### Scenario: Reabrir una sesión cerrada
- **WHEN** como `postgres` se intenta pasar una sesión `closed` a `open` o cambiar su `counted_cash`
- **THEN** el trigger lo rechaza con `55000`

#### Scenario: Cambiar el monto inicial de una sesión abierta
- **WHEN** como `postgres` se intenta cambiar `opening_float` de una sesión `open`
- **THEN** el trigger lo rechaza con `55000`

#### Scenario: Usuario intenta modificar o borrar
- **WHEN** el `owner` de A hace `UPDATE` o `DELETE` sobre una sesión de A, abierta o cerrada
- **THEN** ambas fallan por falta de privilegio

### Requirement: Políticas de `cash_sessions`
`cash_sessions` SHALL tener RLS: `SELECT` para quien tiene acceso al local o el `platform_admin`; `INSERT` para quien tiene acceso al local (cualquier rol, RN-CJ-13), con la organización activa, `opened_by = auth.uid()` y la caja `active`; sin `UPDATE` ni `DELETE` en este change.

#### Scenario: Empleado abre la caja de su local
- **WHEN** el `employee` de L1 inserta una sesión en la caja de L1
- **THEN** la sesión se crea con `opened_by` igual a su id

#### Scenario: Empleado intenta abrir la caja de otro local
- **WHEN** el `employee` asignado solo a L1 inserta una sesión en la caja de L2
- **THEN** la inserción falla por RLS

#### Scenario: Organización suspendida
- **WHEN** A está `suspended` y su `owner` intenta abrir una sesión
- **THEN** la inserción falla por RLS

#### Scenario: Aislamiento entre comercios
- **WHEN** se corre `tests.assert_cross_tenant_denied('public.cash_sessions', …)` con usuarios de A y de B
- **THEN** la aserción pasa

### Requirement: Abrir la caja con `open_cash_session`
La base SHALL exponer `public.open_cash_session(p_register_id uuid, p_opening_float numeric) returns public.cash_sessions`, `security invoker`, `set search_path = ''`, con `EXECUTE` para `authenticated` y `service_role` y sin `EXECUTE` para `anon`. MUST fallar con un mensaje en español y el código de dominio en el `hint`:

- monto NULL, negativo o con más de 2 decimales → `22023`, `hint = 'CJ-E03'`;
- caja inexistente o no visible para quien llama → `P0002`; caja `inactive` → `55000`;
- ya hay una sesión abierta en la caja desde hace `private.cash_session_forgotten_after()` (16 horas) o menos → `55000`, `hint = 'CJ-E01'`, con el id de esa sesión en el `detail`;
- la sesión abierta lleva más de 16 horas (sesión olvidada, RN-CJ-12) → `55000`, `hint = 'CJ-E02'`, con el id de esa sesión en el `detail` y un mensaje que nombra cuándo se abrió y quién la abrió;
- otra apertura ganó en el mismo instante (choque con el índice único) → el mismo error que CJ-E01.

Si no falla, MUST insertar la sesión (con los datos de apertura de la base) y devolverla.

#### Scenario: Apertura normal
- **WHEN** el `employee` de L1 llama `open_cash_session(<caja de L1>, 20000)` y la caja no tiene sesión abierta
- **THEN** devuelve una sesión `open` de L1 con `opening_float = 20000` abierta por él

#### Scenario: Cambio de turno sin cerrar
- **WHEN** hay una sesión abierta hace 6 horas y otro empleado llama `open_cash_session` en esa caja
- **THEN** la llamada falla con `hint = 'CJ-E01'` y el `detail` trae el id de la sesión abierta, que sigue `open`

#### Scenario: Caja olvidada
- **WHEN** hay una sesión abierta hace 16 horas y 1 minuto y alguien llama `open_cash_session` en esa caja
- **THEN** la llamada falla con `hint = 'CJ-E02'` y el `detail` trae el id de la sesión olvidada

#### Scenario: Justo en el límite
- **WHEN** la sesión abierta lleva 15 horas y 59 minutos
- **THEN** la llamada falla con `hint = 'CJ-E01'`, no con CJ-E02

#### Scenario: Monto inválido
- **WHEN** se llama con `NULL`, con `-1` o con `100.005`
- **THEN** cada llamada falla con `22023` y `hint = 'CJ-E03'`, sin crear nada

#### Scenario: Caja desactivada
- **WHEN** el `owner` desactivó la caja y alguien llama `open_cash_session` en ella
- **THEN** la llamada falla con `55000` y no se crea la sesión

#### Scenario: Caja de otro comercio
- **WHEN** el `owner` de B llama `open_cash_session` con la caja de A
- **THEN** la llamada falla con `P0002`, como si la caja no existiera

### Requirement: Límite de sesión olvidada en un solo lugar
La base SHALL exponer `private.cash_session_forgotten_after() returns interval`, que hoy devuelve `16 hours` (decisión del fundador del 2026-12-11, el mismo límite que el aviso de RN-CJ-14). `open_cash_session` y cualquier otro código que decida si una sesión está olvidada MUST usar esta función y no repetir el número. Como `private` no está expuesto a la API, la base SHALL exponer además `public.cash_session_is_forgotten(p_session_id uuid) returns boolean`, `security invoker`, `stable`, `set search_path = ''`, con `EXECUTE` para `authenticated` y `service_role` y sin `EXECUTE` para `anon`: `true` si la sesión está `open` y lleva más de ese límite, `false` si no, y NULL si no existe o quien llama no la ve. MUST usar el reloj de la base y la misma comparación que `open_cash_session`.

#### Scenario: Valor vigente
- **WHEN** un test llama `private.cash_session_forgotten_after()`
- **THEN** devuelve `16 hours`

#### Scenario: A los dos lados del límite
- **WHEN** el `employee` de L1 consulta `cash_session_is_forgotten` de una sesión abierta hace 15 horas y 59 minutos y de otra abierta hace 16 horas y 1 minuto
- **THEN** devuelve `false` y `true`, igual que `open_cash_session` responde CJ-E01 y CJ-E02

#### Scenario: Sesión cerrada o ajena
- **WHEN** se consulta una sesión `closed` de hace tres días y, como `owner` de B, una sesión abierta de A
- **THEN** la primera da `false` y la segunda NULL

### Requirement: Saber si una sesión está abierta
La base SHALL exponer `private.session_is_open(session uuid) returns boolean`, `security definer`, `stable`, `set search_path = ''`, con `EXECUTE` solo para `authenticated` y `service_role`: `true` si la sesión existe y está `open`, `false` en cualquier otro caso. Las políticas la MUST invocar como `(select private.session_is_open(...))`.

#### Scenario: Sesión abierta, cerrada e inexistente
- **WHEN** se consulta una sesión `open`, una `closed` y un `uuid` que no es una sesión
- **THEN** devuelve `true`, `false` y `false`

### Requirement: Números del cierre coherentes
CHECKs con nombre sobre `cash_sessions` SHALL exigir, para cualquier camino de escritura, que `counted_cash` sea mayor o igual que 0, que `cash_difference` sea exactamente `counted_cash − expected_cash` en un cierre `counted`, y que `difference_note`, si tiene valor, esté normalizada, no esté vacía y tenga hasta 200 caracteres. `expected_cash` MAY ser negativo.

#### Scenario: Diferencia inventada
- **WHEN** como `postgres` se cierra una sesión con esperado 13.000, contado 12.700 y diferencia 0
- **THEN** la operación falla por un CHECK

#### Scenario: Esperado negativo
- **WHEN** una sesión abrió con $1.000, tuvo un retiro de $1.500 y se cierra contando $0 con una nota
- **THEN** se cierra con `expected_cash = -500` y `cash_difference = 500`

### Requirement: Leer la caja abierta de un local
`@/features/cash/server` SHALL exportar `readOpenCashSession(client, { organizationId, locationId })`, `server-only`, que devuelve `{ id, openedAt }` de la sesión `open` del local o `null`. MUST leer con la sesión de la persona (RLS), pedir solo esas columnas (ningún monto) y filtrar por organización y local. Si hubiera más de una, MUST devolver la última abierta. Una falla de lectura MUST lanzar: nunca se confunde con "no hay caja".

#### Scenario: Caja abierta
- **WHEN** el `employee` de Norte la pide para su local
- **THEN** recibe el id y la hora de apertura, sin montos

#### Scenario: Sin caja abierta
- **WHEN** el local solo tiene sesiones cerradas
- **THEN** devuelve `null`

#### Scenario: Falla la lectura
- **WHEN** la base responde con un error
- **THEN** la función lanza

