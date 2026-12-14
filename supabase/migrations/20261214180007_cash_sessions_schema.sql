-- C-14 cash-sessions-schema: la caja del local en la base de datos. Tres tablas
-- (cash_registers, cash_sessions, cash_movements), la "Caja 1" automática de cada local, la
-- RPC open_cash_session y las invariantes de caja (una sola sesión abierta por caja, sesión
-- cerrada inmutable, movimientos solo en sesión abierta y solo anulables).
-- Una sola migración, construida por secciones con Strict TDD. Una vez mergeada NUNCA se
-- edita: cualquier corrección va en otra migración.
--
-- Códigos de dominio (KB 13 §10): viajan en el `hint` del error y el mensaje va en español.
--   CJ-E01 ya hay una sesión abierta en la caja · CJ-E02 hay una sesión olvidada abierta ·
--   CJ-E03 monto inicial inválido · CJ-E04 la sesión no está abierta ·
--   CJ-E08 la sesión está cerrada y es inmutable.

-- ---------------------------------------------------------------------------
-- cash_registers: la caja (cajón) de un local (DD-16). Hoy una por local ("Caja 1"), pero
-- el modelo ya admite varias. Las dos UNIQUE son el destino de las FKs compuestas de las
-- sesiones (no se puede colgar una sesión de la caja de otro local ni de otro comercio).
-- ---------------------------------------------------------------------------
create table public.cash_registers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  name text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  -- Sin FK a auth.users a propósito: el rastro sobrevive aunque se borre el usuario.
  created_by uuid default auth.uid(),
  constraint cash_registers_id_organization_id_key unique (id, organization_id),
  constraint cash_registers_id_location_id_organization_id_key
    unique (id, location_id, organization_id),
  constraint cash_registers_location_fkey
    foreign key (location_id, organization_id)
    references public.locations (id, organization_id),
  constraint cash_registers_name_not_blank check (length(trim(name)) > 0),
  constraint cash_registers_name_length_check check (char_length(name) <= 60),
  constraint cash_registers_name_normalized_check check (name = private.normalize_text(name)),
  constraint cash_registers_status_check check (status in ('active', 'inactive'))
);

alter table public.cash_registers enable row level security;

-- Sin privilegios hasta el bloque de grants: la guardia de `anon` de 001- sigue verde.
revoke all on public.cash_registers from anon, authenticated, service_role;

-- Un local no tiene dos cajas con el mismo nombre (sin distinguir mayúsculas).
create unique index cash_registers_location_id_lower_name_key
  on public.cash_registers (location_id, lower(name));
-- Cubre la FK compuesta (location_id, organization_id) y el filtro por organización.
create index cash_registers_location_id_organization_id_idx
  on public.cash_registers (location_id, organization_id);
create index cash_registers_organization_id_idx on public.cash_registers (organization_id);

-- Normaliza el nombre en toda escritura. `security invoker`: authenticated ya puede ejecutar
-- private.normalize_text (los CHECK lo exigen).
create function private.normalize_cash_register_text()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := private.normalize_text(new.name);
  return new;
end;
$$;

revoke execute on function private.normalize_cash_register_text()
  from public, anon, authenticated, service_role;

create trigger cash_registers_normalize_text
  before insert or update of name on public.cash_registers
  for each row execute function private.normalize_cash_register_text();

-- ---------------------------------------------------------------------------
-- "Caja 1" automática (D3). ensure_default_cash_register crea la "Caja 1" activa de un local
-- si todavía no tiene ninguna caja (idempotente); la usan el trigger del alta y el backfill
-- de más abajo. `security definer` porque create_location corre `security invoker` con la
-- sesión del super-admin: así el alta de un local no depende de la política de inserción de
-- cash_registers. Sin EXECUTE para la API: solo la invoca el trigger.
-- ---------------------------------------------------------------------------
create function private.ensure_default_cash_register(p_location_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.cash_registers (organization_id, location_id, name, status)
  select l.organization_id, l.id, 'Caja 1', 'active'
    from public.locations l
   where l.id = p_location_id
     and not exists (
       select 1 from public.cash_registers r where r.location_id = l.id
     );
$$;

revoke execute on function private.ensure_default_cash_register(uuid)
  from public, anon, authenticated, service_role;

create function private.create_default_cash_register()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.ensure_default_cash_register(new.id);
  return null;
end;
$$;

revoke execute on function private.create_default_cash_register()
  from public, anon, authenticated, service_role;

-- Cualquier camino de alta de un local (RPC create_location, seed o INSERT directo) dispara lo
-- mismo: es el punto de extensión que dejó C-04.
create trigger locations_create_default_cash_register
  after insert on public.locations
  for each row execute function private.create_default_cash_register();

-- Backfill: los locales que ya existían (staging) reciben su "Caja 1". Idempotente.
select private.ensure_default_cash_register(l.id) from public.locations l;

-- ---------------------------------------------------------------------------
-- Privilegios de cash_registers (plantilla de C-04): authenticated lee, crea y renombra o
-- desactiva; nadie de la API tiene DELETE ni TRUNCATE. service_role también recibe
-- privilegios explícitos (sin DELETE).
-- ---------------------------------------------------------------------------
grant select, insert, update on public.cash_registers to service_role;
grant select on public.cash_registers to authenticated;
grant insert (organization_id, location_id, name, status) on public.cash_registers to authenticated;
grant update (name, status) on public.cash_registers to authenticated;

-- ---------------------------------------------------------------------------
-- Políticas de cash_registers: `<tabla>_<comando>`, sin DELETE. Las ve quien tiene acceso al
-- local (o el super-admin); las crea y edita el owner con la organización activa (o el
-- super-admin).
-- ---------------------------------------------------------------------------
create policy cash_registers_select on public.cash_registers
  for select to authenticated
  using (
    (select private.has_location_access(location_id))
    or (select private.is_platform_admin())
  );

create policy cash_registers_insert on public.cash_registers
  for insert to authenticated
  with check (
    ((select private.org_role(organization_id)) = 'owner' and (select private.org_is_active(organization_id)))
    or (select private.is_platform_admin())
  );

create policy cash_registers_update on public.cash_registers
  for update to authenticated
  using (
    ((select private.org_role(organization_id)) = 'owner' and (select private.org_is_active(organization_id)))
    or (select private.is_platform_admin())
  )
  with check (
    ((select private.org_role(organization_id)) = 'owner' and (select private.org_is_active(organization_id)))
    or (select private.is_platform_admin())
  );

-- ---------------------------------------------------------------------------
-- cash_sessions: la sesión de caja (de la apertura al cierre). No existe el concepto de
-- turno: la misma sesión la usan todos los empleados del local, durante varios turnos
-- (SU-04). Nace con TODAS las columnas del cierre (en NULL) para que C-17 y C-54 solo
-- escriban. `has_late_sales` no entra: lo trae el change que sincroniza ventas tarde, junto
-- con su excepción a la inmutabilidad.
-- ---------------------------------------------------------------------------
create table public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  register_id uuid not null,
  status text not null default 'open',
  -- Apertura: los pone la base (DEFAULT y trigger), no el cliente.
  opened_at timestamptz not null default now(),
  -- Sin FK a auth.users a propósito: el rastro sobrevive aunque se borre el usuario.
  opened_by uuid default auth.uid(),
  opening_float numeric(14,2) not null,
  previous_session_id uuid,
  opening_expected numeric(14,2),
  opening_difference numeric(14,2),
  -- Cierre: las escriben las RPCs de C-17 (contado) y C-54 (forzado).
  closed_at timestamptz,
  closed_by uuid,
  close_kind text,
  expected_cash numeric(14,2),
  counted_cash numeric(14,2),
  cash_difference numeric(14,2),
  difference_note text,
  count_detail jsonb,
  closing_snapshot jsonb,
  -- Destino de la FK compuesta de cash_movements (y de previous_session_id).
  constraint cash_sessions_id_location_id_organization_id_key
    unique (id, location_id, organization_id),
  -- La caja tiene que ser del mismo local y del mismo comercio que la sesión.
  constraint cash_sessions_register_fkey
    foreign key (register_id, location_id, organization_id)
    references public.cash_registers (id, location_id, organization_id),
  -- La sesión anterior es del mismo local y comercio (que sea de la misma caja lo garantiza
  -- el trigger de apertura).
  constraint cash_sessions_previous_session_fkey
    foreign key (previous_session_id, location_id, organization_id)
    references public.cash_sessions (id, location_id, organization_id),
  constraint cash_sessions_status_check check (status in ('open', 'closed')),
  constraint cash_sessions_opening_float_check check (opening_float >= 0),
  constraint cash_sessions_close_kind_check check (close_kind is null or close_kind in ('counted', 'forced')),
  -- Coherencia del estado: una sesión abierta no tiene nada de cierre...
  constraint cash_sessions_open_has_no_closing_check check (
    status <> 'open' or (
      closed_at is null and closed_by is null and close_kind is null
      and expected_cash is null and counted_cash is null and cash_difference is null
      and difference_note is null and count_detail is null and closing_snapshot is null
    )
  ),
  -- ...una cerrada dice cuándo, quién y cómo se cerró...
  constraint cash_sessions_closed_has_closing_check check (
    status <> 'closed' or (closed_at is not null and closed_by is not null and close_kind is not null)
  ),
  -- ...y un cierre contado trae el esperado, el contado y la diferencia.
  constraint cash_sessions_counted_has_totals_check check (
    close_kind is distinct from 'counted' or (
      expected_cash is not null and counted_cash is not null and cash_difference is not null
    )
  )
);

alter table public.cash_sessions enable row level security;

revoke all on public.cash_sessions from anon, authenticated, service_role;

-- Una sola sesión abierta por caja: la garantía real ante dos aperturas simultáneas desde
-- dos dispositivos (open_cash_session traduce este choque a CJ-E01).
create unique index cash_sessions_one_open_per_register_key
  on public.cash_sessions (register_id) where status = 'open';
-- Cubren las dos FKs compuestas (los índices parciales no cuentan para la guardia de FKs).
create index cash_sessions_register_id_location_id_organization_id_idx
  on public.cash_sessions (register_id, location_id, organization_id);
create index cash_sessions_previous_session_id_location_id_organization_id_idx
  on public.cash_sessions (previous_session_id, location_id, organization_id);
-- Sesión anterior de la caja (la busca el trigger de apertura) y historial del local (C-54).
create index cash_sessions_register_id_closed_at_idx
  on public.cash_sessions (register_id, closed_at desc) where status = 'closed';
create index cash_sessions_location_id_opened_at_idx
  on public.cash_sessions (location_id, opened_at desc);
create index cash_sessions_organization_id_idx on public.cash_sessions (organization_id);

-- ---------------------------------------------------------------------------
-- Funciones de private que usan las políticas y la RPC (D4, D5, D6). Cada una con su
-- revoke/grant de EXECUTE (convención de C-04).
-- ---------------------------------------------------------------------------

-- ¿La sesión existe y está abierta? `security definer`: la política de cash_movements la
-- invoca con el rol de quien escribe y tiene que ver la sesión sin depender de su RLS.
create function private.session_is_open(session uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.cash_sessions s
     where s.id = session
       and s.status = 'open'
  );
$$;

-- ¿La caja existe y está activa? La política de inserción de sesiones la usa: una caja
-- desactivada no se puede abrir.
create function private.cash_register_is_active(register uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.cash_registers r
     where r.id = register
       and r.status = 'active'
  );
$$;

-- Desde cuándo una sesión abierta cuenta como olvidada (RN-CJ-12). Decisión del fundador del
-- 2026-12-11: más de 16 horas, el mismo límite que el aviso de RN-CJ-14. Es el ÚNICO lugar
-- donde vive el número: open_cash_session y los avisos de C-22 lo leen de acá.
create function private.cash_session_forgotten_after()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '16 hours';
$$;

-- Datos de apertura que completa la base (D4), pisando lo que venga en el INSERT: así
-- cualquier camino (RPC, PostgREST, seed) deja la misma diferencia entre turnos.
--   previous_session_id  la última sesión CERRADA de la misma caja (por closed_at)
--   opening_expected     lo contado en ese cierre (NULL si no hay cierre anterior o fue forzado)
--   opening_difference   opening_float - opening_expected (NULL si no hay esperado)
-- `security definer`: tiene que leer la sesión anterior aunque quien abre no la vea (por
-- ejemplo, un employee recién asignado al local).
create function private.prepare_cash_session_opening()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous record;
begin
  select s.id, s.close_kind, s.counted_cash
    into v_previous
    from public.cash_sessions s
   where s.register_id = new.register_id
     and s.status = 'closed'
   order by s.closed_at desc, s.opened_at desc
   limit 1;

  if found then
    new.previous_session_id := v_previous.id;
    new.opening_expected := case when v_previous.close_kind = 'counted' then v_previous.counted_cash end;
  else
    new.previous_session_id := null;
    new.opening_expected := null;
  end if;

  new.opening_difference := new.opening_float - new.opening_expected;
  return new;
end;
$$;

revoke execute on function private.prepare_cash_session_opening()
  from public, anon, authenticated, service_role;

create trigger cash_sessions_prepare_opening
  before insert on public.cash_sessions
  for each row execute function private.prepare_cash_session_opening();

-- Sesión cerrada inmutable (RN-CJ-11): una cerrada no cambia nunca (ni se reabre) y los datos
-- de apertura de una abierta tampoco. Solo pasa `open -> closed` (los CHECK exigen que traiga
-- los datos del cierre completos). Rige también para quien no pasa por RLS (service_role,
-- postgres).
create function private.guard_cash_session_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'closed' then
    if to_jsonb(new) is distinct from to_jsonb(old) then
      raise exception 'La caja ya está cerrada y no se puede modificar'
        using errcode = '55000', hint = 'CJ-E08';
    end if;
    return new;
  end if;

  if new.organization_id is distinct from old.organization_id
     or new.location_id is distinct from old.location_id
     or new.register_id is distinct from old.register_id
     or new.opened_at is distinct from old.opened_at
     or new.opened_by is distinct from old.opened_by
     or new.opening_float is distinct from old.opening_float
     or new.previous_session_id is distinct from old.previous_session_id
     or new.opening_expected is distinct from old.opening_expected
     or new.opening_difference is distinct from old.opening_difference then
    raise exception 'Los datos de apertura de la caja no se pueden cambiar'
      using errcode = '55000';
  end if;

  return new;
end;
$$;

revoke execute on function private.guard_cash_session_update()
  from public, anon, authenticated, service_role;

create trigger cash_sessions_guard_update
  before update on public.cash_sessions
  for each row execute function private.guard_cash_session_update();

-- ---------------------------------------------------------------------------
-- Permisos de ejecución de las funciones de private que invocan las políticas y la RPC:
-- las políticas corren con el rol de quien escribe, y la RPC (security invoker) lee el
-- límite de sesión olvidada.
-- ---------------------------------------------------------------------------
revoke execute on function
  private.session_is_open(uuid),
  private.cash_register_is_active(uuid),
  private.cash_session_forgotten_after()
from public, anon, authenticated, service_role;

grant execute on function
  private.session_is_open(uuid),
  private.cash_register_is_active(uuid),
  private.cash_session_forgotten_after()
to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Privilegios de cash_sessions (D4): authenticated lee e inserta solo la apertura
-- (organization_id, location_id, register_id, opening_float); opened_at, opened_by y status
-- salen de los DEFAULT y lo demás lo completa el trigger. Sin UPDATE ni DELETE: el cierre lo
-- habilitan C-17 y C-54 con sus RPCs. service_role: SELECT, INSERT y UPDATE explícitos.
-- ---------------------------------------------------------------------------
grant select, insert, update on public.cash_sessions to service_role;
grant select on public.cash_sessions to authenticated;
grant insert (organization_id, location_id, register_id, opening_float)
  on public.cash_sessions to authenticated;

-- Políticas: SELECT para quien tiene acceso al local o el super-admin; INSERT para cualquier
-- rol con acceso al local (RN-CJ-13), con la organización activa, a su nombre y en una caja
-- activa. Sin UPDATE ni DELETE en este change.
create policy cash_sessions_select on public.cash_sessions
  for select to authenticated
  using (
    (select private.has_location_access(location_id))
    or (select private.is_platform_admin())
  );

create policy cash_sessions_insert on public.cash_sessions
  for insert to authenticated
  with check (
    (select private.has_location_access(location_id))
    and (select private.org_is_active(organization_id))
    and opened_by = (select auth.uid())
    and (select private.cash_register_is_active(register_id))
  );

-- ---------------------------------------------------------------------------
-- RPC open_cash_session (D5). Contrato para C-22:
--
--   public.open_cash_session(p_register_id uuid, p_opening_float numeric)
--     returns public.cash_sessions
--
--   · `security invoker`: RLS sigue siendo la frontera (corre con los permisos de quien llama).
--     Lo que aporta la RPC es la validación, los mensajes en español y los códigos de dominio,
--     que viajan en el `hint` (C-22 los mapea sin parsear mensajes).
--   · Errores:
--       22023 + hint CJ-E03   monto NULL, negativo, con más de 2 decimales o que no entra en
--                             numeric(14,2). Se valida antes de que numeric redondee en silencio.
--       P0002                 la caja no existe o quien llama no la ve.
--       55000                 la caja está desactivada.
--       55000 + hint CJ-E01   ya hay una sesión abierta (hace 16 horas o menos) en la caja;
--                             `detail` = id de esa sesión. También si otra apertura ganó en el
--                             mismo instante (choque con el índice único).
--       55000 + hint CJ-E02   la sesión abierta lleva más de private.cash_session_forgotten_after()
--                             (RN-CJ-12): el mensaje dice desde cuándo (hora del local) y quién
--                             la abrió; `detail` = id. Hay que contarla y cerrarla primero.
--       42501                 la política rechaza la apertura (organización suspendida, sin acceso
--                             al local, caja inactiva).
--   · Si no falla, inserta la sesión (los datos de apertura los completa la base) y la devuelve.
-- ---------------------------------------------------------------------------
create function public.open_cash_session(
  p_register_id uuid,
  p_opening_float numeric
)
returns public.cash_sessions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_register public.cash_registers;
  v_open public.cash_sessions;
  v_session public.cash_sessions;
  v_timezone text;
  v_opener text;
  v_constraint text;
begin
  -- numeric(14,2) redondea en silencio: se valida antes. NaN cae en el tope (es mayor que todo).
  if p_opening_float is null
     or p_opening_float < 0
     or p_opening_float >= 1000000000000
     or p_opening_float <> round(p_opening_float, 2) then
    raise exception 'El monto inicial no es válido: tiene que ser un número desde 0, con hasta 2 decimales'
      using errcode = '22023', hint = 'CJ-E03';
  end if;

  select * into v_register from public.cash_registers r where r.id = p_register_id;
  if not found then
    raise exception 'La caja no existe'
      using errcode = 'P0002';
  end if;
  if v_register.status <> 'active' then
    raise exception 'La caja está desactivada'
      using errcode = '55000';
  end if;

  select * into v_open
    from public.cash_sessions s
   where s.register_id = p_register_id and s.status = 'open';
  if found then
    if now() - v_open.opened_at > private.cash_session_forgotten_after() then
      select coalesce(l.timezone, o.timezone, 'America/Argentina/Mendoza')
        into v_timezone
        from public.locations l
        join public.organizations o on o.id = l.organization_id
       where l.id = v_open.location_id;
      select p.full_name into v_opener from public.profiles p where p.id = v_open.opened_by;

      raise exception 'Hay una caja abierta desde el % por %: contala y cerrala antes de abrir otra',
        to_char(v_open.opened_at at time zone coalesce(v_timezone, 'America/Argentina/Mendoza'), 'DD/MM/YYYY HH24:MI'),
        coalesce(v_opener, 'otra persona')
        using errcode = '55000', hint = 'CJ-E02', detail = v_open.id::text;
    end if;

    raise exception 'Ya hay una caja abierta: seguí vendiendo en esa'
      using errcode = '55000', hint = 'CJ-E01', detail = v_open.id::text;
  end if;

  begin
    insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
    values (v_register.organization_id, v_register.location_id, v_register.id, p_opening_float)
    returning * into v_session;
  exception
    when unique_violation then
      -- Otra apertura ganó en el mismo instante: mismo error que CJ-E01. Cualquier otro
      -- error de unicidad se re-lanza tal cual.
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'cash_sessions_one_open_per_register_key' then
        select * into v_open
          from public.cash_sessions s
         where s.register_id = p_register_id and s.status = 'open';
        -- (el RAISE no acepta un detail NULL: sin la sesión ganadora a la vista, va vacío)
        raise exception 'Ya hay una caja abierta: seguí vendiendo en esa'
          using errcode = '55000', hint = 'CJ-E01', detail = coalesce(v_open.id::text, '');
      end if;
      raise;
    when insufficient_privilege then
      raise exception 'No tenés permiso para abrir la caja'
        using errcode = '42501';
  end;

  return v_session;
end;
$$;

revoke execute on function public.open_cash_session(uuid, numeric) from public, anon;
grant execute on function public.open_cash_session(uuid, numeric) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- cash_movements: el efectivo del cajón que NO viene de ventas (RN-CJ-04, RN-CJ-05): gastos,
-- pagos a proveedores, retiros, aportes y devoluciones. Las ventas en efectivo no generan
-- movimientos (DD-14: el esperado se calcula en C-17). El signo lo da el tipo: solo `deposit`
-- suma. `purchase_id` y `sale_id` quedan sin FK hasta C-31 y C-15.
-- ---------------------------------------------------------------------------
create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  cash_session_id uuid not null,
  type text not null,
  amount numeric(14,2) not null,
  description text,
  expense_category text,
  supplier_id uuid,
  purchase_id uuid,
  sale_id uuid,
  occurred_at timestamptz not null default now(),
  status text not null default 'registered',
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  created_at timestamptz not null default now(),
  -- Sin FK a auth.users a propósito: el rastro sobrevive aunque se borre el usuario.
  created_by uuid default auth.uid(),
  -- La sesión tiene que ser del mismo local y del mismo comercio que el movimiento (las FKs
  -- no pasan por RLS: solo así la base impide colgarlo de la sesión de otro local o comercio).
  constraint cash_movements_session_fkey
    foreign key (cash_session_id, location_id, organization_id)
    references public.cash_sessions (id, location_id, organization_id),
  -- El proveedor tiene que ser del mismo comercio.
  constraint cash_movements_supplier_fkey
    foreign key (supplier_id, organization_id)
    references public.suppliers (id, organization_id),
  constraint cash_movements_type_check
    check (type in ('expense', 'supplier_payment', 'withdrawal', 'deposit', 'refund')),
  constraint cash_movements_amount_check check (amount > 0),
  -- Datos obligatorios y prohibidos según el tipo (con nombre: C-22 los traduce a CJ-E06).
  constraint cash_movements_expense_description_check
    check (type <> 'expense' or description is not null),
  constraint cash_movements_supplier_payment_supplier_check
    check (type <> 'supplier_payment' or supplier_id is not null),
  constraint cash_movements_refund_sale_check
    check (type <> 'refund' or sale_id is not null),
  constraint cash_movements_supplier_only_in_payment_check
    check (type = 'supplier_payment' or (supplier_id is null and purchase_id is null)),
  constraint cash_movements_sale_only_in_refund_check
    check (type = 'refund' or sale_id is null),
  -- Textos normalizados y acotados (el trigger corre antes; esto es el respaldo).
  constraint cash_movements_description_length_check
    check (description is null or char_length(description) <= 200),
  constraint cash_movements_description_normalized_check
    check (description is null or (description <> '' and description = private.normalize_text(description))),
  constraint cash_movements_expense_category_length_check
    check (expense_category is null or char_length(expense_category) <= 60),
  constraint cash_movements_expense_category_normalized_check
    check (expense_category is null or (expense_category <> '' and expense_category = private.normalize_text(expense_category))),
  constraint cash_movements_void_reason_length_check
    check (void_reason is null or char_length(void_reason) <= 200),
  constraint cash_movements_void_reason_normalized_check
    check (void_reason is null or (void_reason <> '' and void_reason = private.normalize_text(void_reason))),
  constraint cash_movements_status_check check (status in ('registered', 'voided')),
  -- Coherencia de la anulación: una anulada dice cuándo y por qué; una registrada no trae nada.
  constraint cash_movements_voided_has_reason_check
    check (status <> 'voided' or (voided_at is not null and void_reason is not null)),
  constraint cash_movements_registered_has_no_void_check
    check (status <> 'registered' or (voided_at is null and voided_by is null and void_reason is null))
);

alter table public.cash_movements enable row level security;

revoke all on public.cash_movements from anon, authenticated, service_role;

-- Cada FK compuesta con su índice (la guardia de FKs sin índice lo exige), el historial del
-- local y el filtro por organización.
create index cash_movements_cash_session_id_location_id_organization_id_idx
  on public.cash_movements (cash_session_id, location_id, organization_id);
create index cash_movements_supplier_id_organization_id_idx
  on public.cash_movements (supplier_id, organization_id);
create index cash_movements_location_id_occurred_at_idx
  on public.cash_movements (location_id, occurred_at desc);
create index cash_movements_organization_id_idx on public.cash_movements (organization_id);

-- Normaliza los textos (en blanco = NULL). `security invoker`: authenticated ya puede ejecutar
-- private.normalize_text.
create function private.normalize_cash_movement_text()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.description := nullif(private.normalize_text(new.description), '');
  new.expense_category := nullif(private.normalize_text(new.expense_category), '');
  new.void_reason := nullif(private.normalize_text(new.void_reason), '');
  return new;
end;
$$;

revoke execute on function private.normalize_cash_movement_text()
  from public, anon, authenticated, service_role;

create trigger cash_movements_normalize_text
  before insert or update of description, expense_category, void_reason on public.cash_movements
  for each row execute function private.normalize_cash_movement_text();

-- Un movimiento solo se registra en una sesión abierta (CJ-E04), también para quien no pasa
-- por RLS (seed, service_role, postgres). Corre antes de la política de INSERT: quien intenta
-- registrar en una sesión cerrada recibe este error con el código de dominio.
create function private.guard_cash_movement_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.session_is_open(new.cash_session_id) then
    raise exception 'La caja no está abierta: no se pueden registrar movimientos'
      using errcode = '55000', hint = 'CJ-E04';
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_cash_movement_insert()
  from public, anon, authenticated, service_role;

create trigger cash_movements_guard_insert
  before insert on public.cash_movements
  for each row execute function private.guard_cash_movement_insert();

-- Un movimiento nunca se edita ni se borra (DD-25): solo pasa `registered -> voided` con un
-- motivo no vacío, y la base completa quién y cuándo. Rechaza cualquier otro cambio, anular
-- dos veces y anular en una sesión que no está abierta (defensa en profundidad además de la
-- política).
create function private.guard_cash_movement_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_reason text;
begin
  if (to_jsonb(old) - 'status' - 'void_reason' - 'voided_at' - 'voided_by')
     is distinct from (to_jsonb(new) - 'status' - 'void_reason' - 'voided_at' - 'voided_by') then
    raise exception 'Un movimiento no se edita: si hay un error, anulalo con un motivo y registralo de nuevo'
      using errcode = '55000';
  end if;

  if old.status <> 'registered' then
    raise exception 'El movimiento ya está anulado'
      using errcode = '55000';
  end if;

  if new.status <> 'voided' then
    raise exception 'Un movimiento solo se puede anular'
      using errcode = '55000';
  end if;

  v_reason := nullif(private.normalize_text(new.void_reason), '');
  if v_reason is null then
    raise exception 'Para anular un movimiento hay que indicar el motivo'
      using errcode = '55000';
  end if;

  if not private.session_is_open(old.cash_session_id) then
    raise exception 'La caja no está abierta: no se pueden anular movimientos'
      using errcode = '55000', hint = 'CJ-E04';
  end if;

  new.void_reason := v_reason;
  new.voided_at := now();
  new.voided_by := (select auth.uid());
  return new;
end;
$$;

revoke execute on function private.guard_cash_movement_update()
  from public, anon, authenticated, service_role;

create trigger cash_movements_guard_update
  before update on public.cash_movements
  for each row execute function private.guard_cash_movement_update();

-- ---------------------------------------------------------------------------
-- Privilegios de cash_movements (D6): authenticated lee, inserta solo las columnas del alta
-- (occurred_at, status y created_by salen de los DEFAULT) y actualiza solo status y
-- void_reason (la anulación). Nadie de la API tiene DELETE ni TRUNCATE. service_role:
-- SELECT, INSERT y UPDATE explícitos.
-- ---------------------------------------------------------------------------
grant select, insert, update on public.cash_movements to service_role;
grant select on public.cash_movements to authenticated;
grant insert (
  organization_id, location_id, cash_session_id, type, amount, description,
  expense_category, supplier_id, purchase_id, sale_id
) on public.cash_movements to authenticated;
grant update (status, void_reason) on public.cash_movements to authenticated;

-- Políticas: SELECT para quien tiene acceso al local o el super-admin. INSERT para cualquier
-- rol con acceso al local (también el retiro: decisión del fundador del 2026-12-11), con la
-- organización activa y la sesión abierta. UPDATE (anular) solo owner/manager del local, con
-- la organización activa y la sesión abierta (RN-CJ-13). Sin DELETE.
create policy cash_movements_select on public.cash_movements
  for select to authenticated
  using (
    (select private.has_location_access(location_id))
    or (select private.is_platform_admin())
  );

create policy cash_movements_insert on public.cash_movements
  for insert to authenticated
  with check (
    (select private.has_location_access(location_id))
    and (select private.org_is_active(organization_id))
    and (select private.session_is_open(cash_session_id))
  );

create policy cash_movements_update on public.cash_movements
  for update to authenticated
  using (
    (select private.location_role(location_id)) in ('owner', 'manager')
    and (select private.org_is_active(organization_id))
    and (select private.session_is_open(cash_session_id))
  )
  with check (
    (select private.location_role(location_id)) in ('owner', 'manager')
    and (select private.org_is_active(organization_id))
    and (select private.session_is_open(cash_session_id))
  );
