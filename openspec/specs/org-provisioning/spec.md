# org-provisioning Specification

## Purpose
TBD - created by archiving change tenancy-schema-rls. Update Purpose after archive.
## Requirements
### Requirement: Alta de organización solo por el super-admin
La base SHALL exponer `public.create_organization(p_name text, p_slug text, p_timezone text default 'America/Argentina/Mendoza') returns public.organizations`, `security invoker` con `set search_path = ''`. MUST verificar al inicio que `private.is_platform_admin()` es `true` y, si no, lanzar `42501` con el mensaje "Solo el super-admin puede crear organizaciones" (RN-TE-04); MUST normalizar `p_name` (trim, huecos internos, NBSP, tab y saltos de línea: ver `tenancy-model`), `p_slug` (`trim` + minúsculas) y `p_timezone` (`trim`; NULL o en blanco = la zona por defecto) antes de insertar; MUST insertar con un `INSERT` común (para que corran las políticas y los triggers de la tabla) y devolver la fila creada. `EXECUTE` MUST revocarse de `PUBLIC` y `anon` y otorgarse a `authenticated` y, de forma explícita, a `service_role` (aunque con la secret key sola responde `42501`, porque no hay un super-admin en sesión). Los argumentos NULL MUST validarse al inicio y los errores de validación MUST ser mensajes en español que nombran el dato, nunca el error crudo en inglés de la columna: nombre NULL, vacío (también si es solo tab, salto de línea o NBSP) o de más de 120 caracteres, slug NULL, vacío, inválido, ya usado o de más de 63 caracteres, zona horaria inexistente o no canónica.

#### Scenario: El super-admin crea un comercio
- **WHEN** el `platform_admin` llama `create_organization('Kiosco El Sol', 'kiosco-el-sol')`
- **THEN** devuelve la organización `active` con zona `America/Argentina/Mendoza` y existe un evento `organizations.insert` con su `actor_id`

#### Scenario: Un owner intenta crear un comercio
- **WHEN** el `owner` de A llama `create_organization(...)`
- **THEN** la llamada lanza `42501` con el mensaje del super-admin y no se crea nada

#### Scenario: anon no puede llamarla
- **WHEN** se consulta `has_function_privilege('anon', 'public.create_organization(text,text,text)', 'execute')`
- **THEN** devuelve `false`

#### Scenario: Slug repetido
- **WHEN** el `platform_admin` crea una organización con un slug que ya existe
- **THEN** la llamada falla con un mensaje que dice que ese slug ya está en uso

#### Scenario: Slug con mayúsculas y espacios alrededor
- **WHEN** el `platform_admin` llama con `p_slug = '  Kiosco-Norte '`
- **THEN** la organización queda con slug `kiosco-norte`

#### Scenario: Argumentos NULL
- **WHEN** el `platform_admin` llama `create_organization(NULL, 'x')` o `create_organization('X', NULL)`
- **THEN** la llamada falla con `23514` y un mensaje en español que dice que el nombre (o el slug) no puede estar vacío; con `p_timezone = NULL` la organización se crea con la zona por defecto

#### Scenario: Nombre con espacios raros o demasiado largo
- **WHEN** el `platform_admin` llama con el nombre tab + `Kiosco` + NBSP + `La   Luna` + salto de línea, con un nombre de solo tab y salto de línea, con 121 caracteres o con un slug de 64 caracteres
- **THEN** el primero crea la organización con nombre `Kiosco La Luna`; los otros fallan con `23514` y un mensaje en español que nombra el campo y el límite (120 o 63 caracteres); un nombre de 120 y un slug de 63 caracteres se aceptan

#### Scenario: Invisibles y errores ajenos
- **WHEN** el `platform_admin` llama `create_organization` con un nombre hecho solo de ancho cero, U+202E y guion blando, o `create_location` con "Pu" + guion blando + "erto Viejo" cuando ya existe "Puerto Viejo"
- **THEN** el primero falla con `23514` y "El nombre de la organización no puede estar vacío"; el segundo con `23505` por el nombre repetido

#### Scenario: Solo se traducen los errores propios
- **WHEN** un trigger `AFTER INSERT` ajeno (por ejemplo el de un change futuro) lanza un `unique_violation` o un `foreign_key_violation` de OTRA constraint (o de la misma constraint pero de otra tabla) durante `create_organization` o `create_location`
- **THEN** el error se re-lanza tal cual (mismo código y mensaje), sin traducirlo a "slug en uso", "nombre repetido" ni "la organización no existe"; esas traducciones se hacen solo cuando `constraint_name` y `table_name` son `organizations_slug_key`/`organizations`, `locations_organization_id_lower_name_key`/`locations` y `locations_organization_id_fkey`/`locations`

#### Scenario: Zona horaria no canónica
- **WHEN** el `platform_admin` llama con `p_timezone = 'posix/UTC'` o `'Factory'`
- **THEN** la llamada falla con `22023` y un mensaje que nombra la zona; con `'UTC'` se acepta

### Requirement: Alta de local solo por el super-admin
La base SHALL exponer `public.create_location(p_organization_id uuid, p_name text, p_address text default null) returns public.locations`, con las mismas reglas que `create_organization` (solo `platform_admin`, `security invoker`, `INSERT` común, auditada por el trigger de la tabla, `EXECUTE` para `authenticated` y explícito para `service_role`). MUST normalizar `p_name` y `p_address` como la tabla (una dirección en blanco queda NULL). MUST fallar con un mensaje claro en español si la organización es NULL (`23502`) o no existe, si el nombre es NULL, vacío o de más de 120 caracteres, si la dirección supera los 200 o si ya tiene un local con ese nombre (sin distinguir mayúsculas ni espacios raros).

#### Scenario: Primer local de un comercio
- **WHEN** el `platform_admin` llama `create_location(A, 'Centro')`
- **THEN** devuelve el local `active` de A con `last_sale_number = 0` y existe un evento `locations.insert`

#### Scenario: Organización inexistente
- **WHEN** el `platform_admin` llama `create_location` con un `uuid` que no es una organización
- **THEN** la llamada falla con un mensaje que dice que la organización no existe

#### Scenario: Argumentos NULL
- **WHEN** el `platform_admin` llama `create_location(NULL, 'Sin org')` o `create_location(A, NULL)`
- **THEN** la primera falla con `23502` y el mensaje "Falta indicar la organización del local"; la segunda con `23514` y "El nombre del local no puede estar vacío"; con `p_address = NULL` el local se crea sin dirección

#### Scenario: Nombre y dirección normalizados o fuera de límite
- **WHEN** el `platform_admin` llama con nombre `tab + Puerto + NBSP + Viejo` y dirección `Calle + salto + 9`, con un nombre de solo tab y NBSP, con 121 caracteres, con una dirección de 201 caracteres o con `centro` + NBSP cuando ya existe "Centro"
- **THEN** el primero crea el local `Puerto Viejo` con dirección `Calle 9`; los otros fallan en español nombrando el campo y el límite (`23514`), o con `23505` por el nombre repetido

#### Scenario: Un owner intenta crear un local
- **WHEN** el `owner` de A llama `create_location(A, 'Sucursal 2')`
- **THEN** la llamada lanza `42501` y no se crea nada

### Requirement: Punto de extensión para los datos iniciales de cada alta
Los datos que toda organización o local nuevo necesita (medios de pago por defecto en C-15, "Caja 1" en C-14) SHALL agregarse con triggers `AFTER INSERT` sobre `organizations` / `locations` definidos por esos changes, no dentro de las RPCs de este change. Por eso las RPCs MUST crear las filas con un `INSERT` sobre la tabla (nunca con SQL dinámico ni saltándose triggers), y cualquier camino de alta (RPC, API o seed) MUST disparar los mismos triggers.

#### Scenario: Un trigger AFTER INSERT ve el alta hecha por la RPC
- **WHEN** dentro de la transacción de un test se crea un trigger `AFTER INSERT` de prueba sobre `organizations` que anota el `id` insertado, y el `platform_admin` llama `create_organization(...)`
- **THEN** el trigger de prueba registró el `id` devuelto por la RPC

### Requirement: Alta atómica de una membresía con sus locales
La base SHALL exponer `public.admin_add_membership(p_organization_id uuid, p_user_id uuid, p_role text, p_location_ids uuid[] default '{}') returns public.memberships`, `security invoker` con `set search_path = ''`. MUST verificar al inicio que `private.is_platform_admin()` es `true` (si no, `42501` "Solo el super-admin puede dar de alta membresías"); MUST validar el rol (`owner`, `manager`, `employee`; si no, `22023`) y la regla de locales: `owner` sin locales y `manager`/`employee` con al menos uno (si no, `22023` con un mensaje en español); MUST ignorar ids repetidos; cada local MUST existir, ser de esa organización y estar `active` (si no, `23503` "El local no es de este comercio o no está activo"). Con `INSERT` comunes (para que corran RLS, las FKs compuestas y el trigger de auditoría) MUST insertar la membresía y sus `membership_locations` en la misma transacción: si algo falla, no queda nada. Una membresía repetida (`memberships_organization_id_user_id_key`) MUST traducirse a `23505` "Esa persona ya es parte de este comercio"; cualquier otro error de unicidad o de FK MUST subir tal cual. `EXECUTE` MUST revocarse de `PUBLIC`, `anon` y `service_role` y otorgarse a `authenticated`.

#### Scenario: Employee con un local
- **WHEN** el `platform_admin` llama `admin_add_membership(A, u, 'employee', array[L1])`
- **THEN** devuelve la membresía `active`, existe la fila `(membresía, L1)` en `membership_locations` y los eventos `memberships.insert` y `membership_locations.insert` tienen su `actor_id`

#### Scenario: Owner sin locales
- **WHEN** el `platform_admin` llama con `'owner'` y `array[]::uuid[]`, y otra vez con `'owner'` y `array[L1]`
- **THEN** la primera crea la membresía sin filas en `membership_locations`; la segunda falla con `22023`

#### Scenario: Local de otra organización
- **WHEN** el `platform_admin` llama `admin_add_membership(A, u, 'manager', array[L1, LB])` con `LB` de la organización B
- **THEN** falla con `23503` y no queda ni la membresía ni la asignación a `L1`

#### Scenario: Local inactivo
- **WHEN** uno de los locales pedidos está `inactive`
- **THEN** falla con `23503` y no se crea nada

#### Scenario: Ya es parte del comercio
- **WHEN** el usuario ya tiene una membresía (activa o deshabilitada) en A
- **THEN** falla con `23505` y "Esa persona ya es parte de este comercio"

#### Scenario: Un owner intenta sumar gente
- **WHEN** el `owner` de A llama `admin_add_membership(A, …)`
- **THEN** falla con `42501` y no se crea nada

### Requirement: Búsqueda de una cuenta por email solo para el super-admin
La base SHALL exponer `public.admin_find_user_by_email(p_email text) returns table (user_id uuid, email_confirmed boolean)`, `security definer` con `set search_path = ''`, que exige `private.is_platform_admin()` (si no, `42501`). MUST buscar en `auth.users` por `lower(trim(p_email))`, excluir cuentas con `deleted_at`, devolver a lo sumo una fila y MUST NOT devolver el email, los metadatos ni fechas. `email_confirmed` es `email_confirmed_at is not null`. `EXECUTE` MUST revocarse de `PUBLIC`, `anon` y `service_role` y otorgarse a `authenticated`.

#### Scenario: Cuenta confirmada con mayúsculas
- **WHEN** el `platform_admin` busca `  Owner.Norte@Demo.TEST `
- **THEN** obtiene una fila con el id de `owner.norte@demo.test` y `email_confirmed = true`

#### Scenario: Cuenta invitada sin aceptar
- **WHEN** busca el email de un usuario invitado que nunca confirmó
- **THEN** obtiene su id con `email_confirmed = false`

#### Scenario: Email desconocido
- **WHEN** busca un email sin cuenta
- **THEN** obtiene 0 filas

#### Scenario: Otro rol pregunta
- **WHEN** el `owner` de A llama la función, y `anon` y `service_role` consultan `has_function_privilege` sobre ella
- **THEN** el owner recibe `42501` y los dos privilegios son `false`

### Requirement: Equipo de una organización para el super-admin
La base SHALL exponer `public.admin_list_members(p_organization_id uuid) returns table (membership_id uuid, user_id uuid, full_name text, email text, role text, status text, location_ids uuid[], invitation_pending boolean, created_at timestamptz)`, `security definer` con `set search_path = ''`, que exige `private.is_platform_admin()` (si no, `42501`). MUST devolver todas las membresías de esa organización (activas y deshabilitadas), con `location_ids` vacío para quien no tiene asignaciones e `invitation_pending = email_confirmed_at is null`, ordenadas por estado (activas primero), rol y nombre. MUST NOT devolver membresías de otras organizaciones. `EXECUTE` MUST revocarse de `PUBLIC`, `anon` y `service_role` y otorgarse a `authenticated`.

#### Scenario: Equipo de A
- **WHEN** el `platform_admin` llama `admin_list_members(A)`
- **THEN** recibe solo las membresías de A, cada una con el email de su cuenta y sus locales

#### Scenario: Owner de A
- **WHEN** el `owner` de A la llama
- **THEN** recibe `42501` (el owner ve a su equipo por las políticas de `memberships`, no por esta RPC)

### Requirement: Registro de una invitación entregada
La base SHALL exponer `public.admin_record_invitation(p_membership_id uuid, p_delivery text, p_account text, p_resend boolean default false) returns void`, `security definer` con `set search_path = ''`, que exige `private.is_platform_admin()` (si no, `42501`). MUST validar `p_delivery` en (`email`, `link`) y `p_account` en (`new`, `pending`) (si no, `22023`), que un reenvío (`p_resend = true`) venga con `p_account = 'pending'` (si no, `22023`) y que la membresía exista (si no, `P0002`). MUST insertar en `audit_events` una fila con `action = 'invitations.sent'` (o `'invitations.resent'` si `p_resend`), `entity = 'memberships'`, `entity_id = p_membership_id`, `organization_id` de la membresía, `actor_id = auth.uid()` y `payload = jsonb_build_object('delivery', p_delivery, 'account', p_account)` (exactamente esas dos claves: no recibe JSON libre). `EXECUTE` MUST revocarse de `PUBLIC`, `anon` y `service_role` y otorgarse a `authenticated`.

#### Scenario: Invitación por link
- **WHEN** el `platform_admin` llama `admin_record_invitation(m, 'link', 'new')`
- **THEN** existe un evento `invitations.sent` con la organización de `m`, su `actor_id` y `payload = {"delivery": "link", "account": "new"}`

#### Scenario: Reenvío
- **WHEN** el `platform_admin` llama `admin_record_invitation(m, 'email', 'pending', p_resend => true)`
- **THEN** existe un evento `invitations.resent` con la organización de `m`, su `actor_id` y `payload = {"delivery": "email", "account": "pending"}`, y ningún `invitations.sent` nuevo

#### Scenario: Valores fuera de la lista
- **WHEN** llama con `p_delivery = 'sms'`, con `p_resend = true` y `p_account = 'new'`, o con una membresía inexistente
- **THEN** falla con `22023`, `22023` o `P0002` y no se registra nada

#### Scenario: El owner ve la invitación en su historial
- **WHEN** el `owner` de A consulta `audit_events` después de una invitación y de un reenvío a A
- **THEN** ve los eventos `invitations.sent` e `invitations.resent`, que no contienen ningún email, link ni token

### Requirement: Deshabilitar y reactivar una membresía con la sesión del super-admin
El `platform_admin` SHALL poder cambiar `memberships.status` en las dos direcciones (`active` → `disabled` y `disabled` → `active`) con un `UPDATE` común desde su propia sesión (privilegio de columna `status` y política ADM de `UPDATE` de C-04), sin RPC nueva y sin la secret key. Cada cambio MUST quedar registrado por el trigger de C-04 como `memberships.update` con `payload = {"status": {"old": …, "new": …}}` y `actor_id = auth.uid()`. Un `UPDATE` filtrado por el estado de origen que no encuentra fila (ya estaba en el estado pedido) MUST afectar 0 filas y no registrar ningún evento. Reactivar MUST NOT tocar `membership_locations`. Para cualquier otro rol (`owner`, `manager`, `employee`) el mismo `UPDATE` MUST afectar 0 filas. El acceso del miembro MUST cortarse o volver en la consulta siguiente (los helpers leen `memberships.status` en cada consulta, RN-AU-04).

#### Scenario: Deshabilitar y reactivar
- **WHEN** el `platform_admin` pone en `disabled` la membresía de `beto` (`employee` de A en L1) y después la vuelve a `active`
- **THEN** tras el primer cambio `private.org_role(A)` de `beto` es NULL y no lee L1; tras el segundo vuelve a ser `employee`, lee L1 y sus `membership_locations` siguen iguales; existen dos eventos `memberships.update` con `{status: {old: active, new: disabled}}` y `{status: {old: disabled, new: active}}`, los dos con el `actor_id` del admin

#### Scenario: Reactivar una membresía activa
- **WHEN** el `platform_admin` ejecuta `update memberships set status = 'active' where id = m and status = 'disabled'` sobre una membresía ya activa
- **THEN** afecta 0 filas y no se registra ningún evento

#### Scenario: Un owner intenta reactivar
- **WHEN** el `owner` de A ejecuta el mismo `UPDATE` sobre una membresía deshabilitada de A
- **THEN** afecta 0 filas y la membresía sigue `disabled`
