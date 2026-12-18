-- C-17 cash-close-rpc: efectivo esperado, cierre de caja con arqueo y totales por medio.
-- Diseño aprobado el 2026-12-16 (DD-40, por delegación del fundador). Ver
-- openspec/changes/cash-close-rpc/design.md (D1 a D12).
--
-- Códigos de dominio en el `hint` (KB 13 §10):
--   CJ-E04 la sesión no está abierta · CJ-E05 nota obligatoria por diferencia (sin montos)
--   CJ-E09 conteo o declaración inválidos al cerrar

-- ---------------------------------------------------------------------------
-- D1. Una sola fórmula del efectivo esperado (RN-CJ-06):
--   opening_float + ventas en efectivo + aportes − gastos − pagos a proveedor − retiros − devoluciones
-- Ventas en efectivo = payments.amount (lo APLICADO, no lo recibido) con method_kind = 'cash' y
-- status = 'confirmed'. Movimientos: los `registered`. Pagos y movimientos se suman en
-- subconsultas separadas: un join entre los dos multiplicaría filas.
-- `security invoker`: desde la vista ve lo que ve el usuario; desde el cierre (security
-- definer), todo. La usan la vista, el cierre y C-54.
-- ---------------------------------------------------------------------------
create function private.cash_session_breakdown(p_session_id uuid)
returns table (
  cash_sales numeric,
  deposits numeric,
  expenses numeric,
  supplier_payments numeric,
  withdrawals numeric,
  refunds numeric,
  expected_cash numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.cash_sales,
         m.deposits,
         m.expenses,
         m.supplier_payments,
         m.withdrawals,
         m.refunds,
         s.opening_float + p.cash_sales + m.deposits
           - m.expenses - m.supplier_payments - m.withdrawals - m.refunds
    from public.cash_sessions s
   cross join lateral (
     select coalesce(sum(pa.amount), 0) as cash_sales
       from public.payments pa
      where pa.cash_session_id = s.id
        and pa.method_kind = 'cash'
        and pa.status = 'confirmed'
   ) p
   cross join lateral (
     select coalesce(sum(mv.amount) filter (where mv.type = 'deposit'), 0) as deposits,
            coalesce(sum(mv.amount) filter (where mv.type = 'expense'), 0) as expenses,
            coalesce(sum(mv.amount) filter (where mv.type = 'supplier_payment'), 0) as supplier_payments,
            coalesce(sum(mv.amount) filter (where mv.type = 'withdrawal'), 0) as withdrawals,
            coalesce(sum(mv.amount) filter (where mv.type = 'refund'), 0) as refunds
       from public.cash_movements mv
      where mv.cash_session_id = s.id
        and mv.status = 'registered'
   ) m
   where s.id = p_session_id;
$$;

revoke execute on function private.cash_session_breakdown(uuid)
  from public, anon, authenticated, service_role;
-- La vista es security_invoker: quien la consulta necesita ejecutar la función.
grant execute on function private.cash_session_breakdown(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- D2. Esperado en vivo, oculto al employee. Solo sesiones ABIERTAS, y solo para owner/manager
-- del local y el super-admin: el employee recibe 0 filas (arqueo ciego, DD-15, DD-38, DD-40).
-- Se filtra la fila entera y no solo expected_cash: con el desglose a la vista, el esperado es
-- una suma. Las cerradas no están: sus números se leen de las columnas congeladas (si se
-- recalcularan, una anulación posterior al cierre, C-18, cambiaría el número).
-- ---------------------------------------------------------------------------
create view public.cash_session_balances
with (security_invoker = true)
as
select s.id as cash_session_id,
       s.organization_id,
       s.location_id,
       s.opening_float,
       b.cash_sales,
       b.deposits,
       b.expenses,
       b.supplier_payments,
       b.withdrawals,
       b.refunds,
       b.expected_cash
  from public.cash_sessions s
 cross join lateral private.cash_session_breakdown(s.id) b
 where s.status = 'open'
   and (
     (select private.location_role(s.location_id)) in ('owner', 'manager')
     or (select private.is_platform_admin())
   );

revoke all on public.cash_session_balances from public, anon, authenticated, service_role;
grant select on public.cash_session_balances to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- D9. Números del cierre coherentes, para cualquier camino de escritura. El esperado PUEDE ser
-- negativo (un retiro mayor que lo registrado): es un dato útil, no un error.
-- ---------------------------------------------------------------------------
alter table public.cash_sessions
  add constraint cash_sessions_counted_cash_check
    check (counted_cash is null or counted_cash >= 0),
  add constraint cash_sessions_cash_difference_check
    check (close_kind is distinct from 'counted' or cash_difference = counted_cash - expected_cash),
  add constraint cash_sessions_difference_note_length_check
    check (difference_note is null or char_length(difference_note) <= 200),
  add constraint cash_sessions_difference_note_normalized_check
    check (difference_note is null or (difference_note <> '' and difference_note = private.normalize_text(difference_note)));

-- ---------------------------------------------------------------------------
-- D7. Totales por medio: una foto, al cerrar, de cuánto registró el sistema en cada medio y,
-- opcional, cuánto dice Mercado Pago, el banco o el posnet (RN-CJ-10). `method_name` queda
-- congelado: renombrar el medio después no cambia el resumen. El efectivo no se declara: su
-- conteo es counted_cash.
-- ---------------------------------------------------------------------------
create table public.cash_session_method_totals (
  cash_session_id uuid not null,
  organization_id uuid not null,
  location_id uuid not null,
  payment_method_id uuid not null,
  method_kind text not null,
  method_name text not null,
  system_amount numeric(14,2) not null,
  payments_count int not null,
  declared_amount numeric(14,2),
  difference numeric(14,2) generated always as (declared_amount - system_amount) stored,
  declared_at timestamptz,
  -- Sin FK a auth.users a propósito: el rastro sobrevive aunque se borre el usuario.
  declared_by uuid,
  constraint cash_session_method_totals_pkey primary key (cash_session_id, payment_method_id),
  -- La sesión es del mismo local y comercio; el medio, del mismo comercio y con su tipo real.
  constraint cash_session_method_totals_session_fkey
    foreign key (cash_session_id, location_id, organization_id)
    references public.cash_sessions (id, location_id, organization_id),
  constraint cash_session_method_totals_payment_method_fkey
    foreign key (payment_method_id, organization_id, method_kind)
    references public.payment_methods (id, organization_id, kind),
  constraint cash_session_method_totals_system_amount_check check (system_amount >= 0),
  constraint cash_session_method_totals_payments_count_check check (payments_count >= 0),
  constraint cash_session_method_totals_declared_amount_check
    check (declared_amount is null or declared_amount >= 0),
  constraint cash_session_method_totals_cash_not_declared_check
    check (method_kind <> 'cash' or declared_amount is null),
  constraint cash_session_method_totals_declared_coherent_check
    check ((declared_amount is null) = (declared_at is null)),
  constraint cash_session_method_totals_method_name_not_blank check (length(trim(method_name)) > 0)
);

alter table public.cash_session_method_totals enable row level security;

revoke all on public.cash_session_method_totals from anon, authenticated, service_role;

-- Cada FK compuesta con su índice (la guardia de FKs sin índice lo exige) y el filtro por
-- organización y por local.
create index cash_session_method_totals_session_location_org_idx
  on public.cash_session_method_totals (cash_session_id, location_id, organization_id);
create index cash_session_method_totals_payment_method_org_kind_idx
  on public.cash_session_method_totals (payment_method_id, organization_id, method_kind);
create index cash_session_method_totals_organization_id_idx
  on public.cash_session_method_totals (organization_id);
create index cash_session_method_totals_location_id_idx
  on public.cash_session_method_totals (location_id);

-- Después del cierre solo cambia lo declarado: cualquier otro cambio se rechaza, también para
-- postgres. Quién y cuándo los completa la base. `difference` queda afuera de la comparación:
-- es generada y en un trigger BEFORE todavía no tiene su valor.
create function private.guard_cash_session_method_total_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(old) - 'declared_amount' - 'declared_at' - 'declared_by' - 'difference')
     is distinct from (to_jsonb(new) - 'declared_amount' - 'declared_at' - 'declared_by' - 'difference') then
    raise exception 'Los totales del sistema de una caja cerrada no se pueden cambiar'
      using errcode = '55000', hint = 'CJ-E08';
  end if;

  if new.declared_amount is distinct from old.declared_amount then
    new.declared_at := case when new.declared_amount is null then null else now() end;
    new.declared_by := case when new.declared_amount is null then null else (select auth.uid()) end;
  else
    new.declared_at := old.declared_at;
    new.declared_by := old.declared_by;
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_cash_session_method_total_update()
  from public, anon, authenticated, service_role;

create trigger cash_session_method_totals_guard_update
  before update on public.cash_session_method_totals
  for each row execute function private.guard_cash_session_method_total_update();

-- Privilegios: authenticated lee y actualiza solo declared_amount. Sin INSERT ni DELETE para la
-- API: las filas las crea el cierre. service_role: SELECT y UPDATE explícitos.
grant select, update on public.cash_session_method_totals to service_role;
grant select on public.cash_session_method_totals to authenticated;
grant update (declared_amount) on public.cash_session_method_totals to authenticated;

create policy cash_session_method_totals_select on public.cash_session_method_totals
  for select to authenticated
  using (
    (select private.has_location_access(location_id))
    or (select private.is_platform_admin())
  );

create policy cash_session_method_totals_update on public.cash_session_method_totals
  for update to authenticated
  using (
    (select private.location_role(location_id)) in ('owner', 'manager')
    and (select private.org_is_active(organization_id))
  )
  with check (
    (select private.location_role(location_id)) in ('owner', 'manager')
    and (select private.org_is_active(organization_id))
  );

-- ---------------------------------------------------------------------------
-- D4, D7, D8, D9. La cuenta del cierre contado: esperado, diferencia, tolerancia y nota, totales
-- por medio, resumen congelado, cierre y auditoría. La llama close_cash_session DESPUÉS de
-- bloquear la sesión y el seed (cajas cerradas en días anteriores, con el cálculo real). Sin
-- EXECUTE para la API: recibe quién cierra y cuándo, y no valida permisos ni bloquea.
--
-- Supone que la sesión está abierta, bloqueada por quien llama y que el contado, el detalle y la
-- nota ya se validaron. Valida acá lo que depende de la base: los medios declarados y la nota
-- obligatoria (CJ-E05, que NO dice montos ni si falta o sobra: arqueo ciego, DD-40).
--
-- Cada consulta de esta función mira la base de nuevo (función volatile en READ COMMITTED): por
-- eso ve lo que se confirmó mientras close_cash_session esperaba el bloqueo.
-- ---------------------------------------------------------------------------
create function private.freeze_counted_close(
  p_session_id uuid,
  p_counted_cash numeric,
  p_count_detail jsonb,
  p_declared_by_method jsonb,
  p_note text,
  p_closed_by uuid,
  p_closed_at timestamptz
)
returns public.cash_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
  v_breakdown record;
  v_tolerance numeric;
  v_difference numeric;
  v_key text;
  v_methods jsonb;
  v_snapshot jsonb;
begin
  select * into strict v_session from public.cash_sessions s where s.id = p_session_id;

  select * into strict v_breakdown from private.cash_session_breakdown(p_session_id);
  v_difference := p_counted_cash - v_breakdown.expected_cash;

  select o.cash_difference_tolerance into strict v_tolerance
    from public.organizations o where o.id = v_session.organization_id;

  if abs(v_difference) > v_tolerance and p_note is null then
    raise exception 'El conteo no coincide: contá de nuevo o escribí una nota para cerrar la caja'
      using errcode = '22023', hint = 'CJ-E05';
  end if;

  -- Medios de la foto: los activos y los que tienen pagos confirmados en la sesión.
  select coalesce(jsonb_agg(jsonb_build_object(
           'payment_method_id', m.id,
           'method_kind', m.kind,
           'method_name', m.name,
           'system_amount', coalesce(p.amount, 0),
           'payments_count', coalesce(p.payments, 0)
         )), '[]')
    into v_methods
    from public.payment_methods m
    left join (
      select pa.payment_method_id, sum(pa.amount) as amount, count(*)::int as payments
        from public.payments pa
       where pa.cash_session_id = p_session_id and pa.status = 'confirmed'
       group by pa.payment_method_id
    ) p on p.payment_method_id = m.id
   where m.organization_id = v_session.organization_id
     and (m.is_active or p.payment_method_id is not null);

  -- Lo declarado tiene que ser de un medio de la foto que no sea efectivo.
  if p_declared_by_method is not null then
    for v_key in select jsonb_object_keys(p_declared_by_method) loop
      if not exists (
        select 1 from jsonb_array_elements(v_methods) c
         where c ->> 'payment_method_id' = v_key and c ->> 'method_kind' <> 'cash'
      ) then
        raise exception 'Hay un monto declarado para un medio que no corresponde'
          using errcode = '22023', hint = 'CJ-E09';
      end if;
    end loop;
  end if;

  insert into public.cash_session_method_totals (
    cash_session_id, organization_id, location_id, payment_method_id, method_kind, method_name,
    system_amount, payments_count, declared_amount, declared_at, declared_by
  )
  select p_session_id, v_session.organization_id, v_session.location_id, c.payment_method_id,
         c.method_kind, c.method_name, c.system_amount, c.payments_count, d.amount,
         case when d.amount is not null then p_closed_at end,
         case when d.amount is not null then p_closed_by end
    from jsonb_to_recordset(v_methods) as c (
      payment_method_id uuid, method_kind text, method_name text, system_amount numeric, payments_count int
    )
    cross join lateral (
      select (p_declared_by_method ->> c.payment_method_id::text)::numeric as amount
    ) d;

  -- Resumen congelado (D8): el desglose, las ventas, los movimientos por tipo y la tolerancia.
  -- Los totales por medio no se repiten: tienen su tabla.
  select jsonb_build_object(
           'breakdown', jsonb_build_object(
             'cash_sales', v_breakdown.cash_sales,
             'deposits', v_breakdown.deposits,
             'expenses', v_breakdown.expenses,
             'supplier_payments', v_breakdown.supplier_payments,
             'withdrawals', v_breakdown.withdrawals,
             'refunds', v_breakdown.refunds,
             'expected_cash', v_breakdown.expected_cash
           ),
           'sales', (
             select jsonb_build_object(
                      'completed_count', count(*) filter (where sa.status = 'completed'),
                      'completed_total', coalesce(sum(sa.total) filter (where sa.status = 'completed'), 0),
                      'voided_count', count(*) filter (where sa.status = 'voided'),
                      'voided_total', coalesce(sum(sa.total) filter (where sa.status = 'voided'), 0)
                    )
               from public.sales sa
              where sa.cash_session_id = p_session_id
           ),
           'movements', (
             select jsonb_object_agg(t.type, (
                      select count(*) from public.cash_movements mv
                       where mv.cash_session_id = p_session_id and mv.status = 'registered' and mv.type = t.type
                    ))
               from unnest(array['deposit', 'expense', 'supplier_payment', 'withdrawal', 'refund']) as t (type)
           ),
           'tolerance', v_tolerance
         )
    into v_snapshot;

  update public.cash_sessions s
     set status = 'closed',
         close_kind = 'counted',
         closed_at = p_closed_at,
         closed_by = p_closed_by,
         expected_cash = v_breakdown.expected_cash,
         counted_cash = p_counted_cash,
         cash_difference = v_difference,
         difference_note = p_note,
         count_detail = p_count_detail,
         closing_snapshot = v_snapshot
   where s.id = p_session_id
  returning * into v_session;

  -- Auditoría (D9): sin el texto de la nota.
  insert into public.audit_events (organization_id, actor_id, action, entity, entity_id, payload)
  values (
    v_session.organization_id,
    p_closed_by,
    'cash_sessions.closed',
    'cash_sessions',
    p_session_id,
    jsonb_build_object(
      'location_id', v_session.location_id,
      'expected_cash', v_session.expected_cash,
      'counted_cash', v_session.counted_cash,
      'cash_difference', v_session.cash_difference,
      'has_note', v_session.difference_note is not null
    )
  );

  return v_session;
end;
$$;

revoke execute on function private.freeze_counted_close(uuid, numeric, jsonb, jsonb, text, uuid, timestamptz)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- D3, D4. RPC close_cash_session. Contrato para C-23:
--
--   public.close_cash_session(p_session_id uuid, p_counted_cash numeric,
--     p_count_detail jsonb default null, p_declared_by_method jsonb default null,
--     p_note text default null) returns public.cash_sessions
--
--   · `security definer`: authenticated NO tiene UPDATE sobre cash_sessions (si lo tuviera,
--     cualquiera cerraría por la API con un esperado inventado), y el employee no lee el
--     esperado. Por eso valida a mano, ANTES de bloquear: identidad, acceso al local y
--     organización activa. EXECUTE solo para authenticated.
--   · Formatos: p_count_detail = {"denominations": [{"value": 1000, "quantity": 12}], "loose": 700}
--     (tiene que sumar exactamente lo contado); p_declared_by_method = {"<id del medio>": monto}.
--   · Errores:
--       22023 + CJ-E09   contado, detalle, declarado o nota inválidos
--       P0002            la sesión no existe o es de un local sin acceso
--       42501            organización suspendida, super-admin sin acceso al local o sin usuario
--       55000 + CJ-E04   la sesión ya no está abierta; `detail` = su id (un reintento tras un
--                        corte: C-23 lee la sesión y muestra el resumen). Dos cierres a la vez:
--                        el segundo espera y recibe este error.
--       22023 + CJ-E05   diferencia mayor que la tolerancia y sin nota: SIN montos ni signo
--   · Un rechazo no guarda nada: el cajero puede contar de nuevo.
--
-- La garantía de que ninguna venta ni movimiento queda afuera depende de READ COMMITTED (el
-- nivel por defecto de la API): el FOR UPDATE espera a los que tienen la sesión tomada con
-- FOR SHARE, y la cuenta se hace en OTRA sentencia (freeze_counted_close), que ve lo confirmado
-- durante la espera. NO juntar el bloqueo y la suma en una sola consulta: la suma usaría la foto
-- de antes de la espera y la venta quedaría afuera del arqueo.
-- ---------------------------------------------------------------------------
create function public.close_cash_session(
  p_session_id uuid,
  p_counted_cash numeric,
  p_count_detail jsonb default null,
  p_declared_by_method jsonb default null,
  p_note text default null
)
returns public.cash_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_note text;
  v_detail_total numeric := 0;
  v_item jsonb;
  v_key text;
  v_value jsonb;
  v_session record;
  v_status text;
begin
  -- 1. Lo que no depende de la base. numeric(14,2) redondea en silencio: se valida antes. NaN
  --    cae en el tope (es mayor que todo).
  if p_counted_cash is null
     or p_counted_cash < 0
     or p_counted_cash >= 1000000000000
     or p_counted_cash <> round(p_counted_cash, 2) then
    raise exception 'Lo contado no es válido: tiene que ser un número desde 0, con hasta 2 decimales'
      using errcode = '22023', hint = 'CJ-E09';
  end if;

  -- Los JSON se validan en dos pasos: primero los tipos, después las conversiones. Postgres
  -- no garantiza el orden de un OR: un `::numeric` o un `jsonb_object_keys` junto al chequeo
  -- de tipo podría correr antes y dar 22P02 o 22023 sin hint en vez de CJ-E09.
  if p_count_detail is not null then
    if jsonb_typeof(p_count_detail) <> 'object' then
      raise exception 'El detalle de billetes no es válido'
        using errcode = '22023', hint = 'CJ-E09';
    end if;
    if jsonb_typeof(p_count_detail -> 'denominations') is distinct from 'array'
       or exists (select 1 from jsonb_object_keys(p_count_detail) k where k not in ('denominations', 'loose'))
       or (p_count_detail ? 'loose' and jsonb_typeof(p_count_detail -> 'loose') <> 'number') then
      raise exception 'El detalle de billetes no es válido'
        using errcode = '22023', hint = 'CJ-E09';
    end if;

    for v_item in select * from jsonb_array_elements(p_count_detail -> 'denominations') loop
      if jsonb_typeof(v_item) <> 'object'
         or jsonb_typeof(v_item -> 'value') is distinct from 'number'
         or jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
        raise exception 'El detalle de billetes no es válido'
          using errcode = '22023', hint = 'CJ-E09';
      end if;
      if exists (select 1 from jsonb_object_keys(v_item) k where k not in ('value', 'quantity'))
         or (v_item ->> 'value')::numeric <= 0
         or (v_item ->> 'value')::numeric >= 1000000000000
         or (v_item ->> 'value')::numeric <> round((v_item ->> 'value')::numeric, 2)
         or (v_item ->> 'quantity')::numeric < 0
         or (v_item ->> 'quantity')::numeric >= 1000000000
         or (v_item ->> 'quantity')::numeric <> trunc((v_item ->> 'quantity')::numeric) then
        raise exception 'El detalle de billetes no es válido'
          using errcode = '22023', hint = 'CJ-E09';
      end if;
      v_detail_total := v_detail_total + (v_item ->> 'value')::numeric * (v_item ->> 'quantity')::numeric;
    end loop;

    if p_count_detail ? 'loose' then
      if (p_count_detail ->> 'loose')::numeric < 0
         or (p_count_detail ->> 'loose')::numeric >= 1000000000000
         or (p_count_detail ->> 'loose')::numeric <> round((p_count_detail ->> 'loose')::numeric, 2) then
        raise exception 'El detalle de billetes no es válido'
          using errcode = '22023', hint = 'CJ-E09';
      end if;
      v_detail_total := v_detail_total + (p_count_detail ->> 'loose')::numeric;
    end if;

    if v_detail_total <> p_counted_cash then
      raise exception 'El detalle de billetes no suma lo contado'
        using errcode = '22023', hint = 'CJ-E09';
    end if;
  end if;

  if p_declared_by_method is not null then
    if jsonb_typeof(p_declared_by_method) <> 'object' then
      raise exception 'Los montos declarados por medio no son válidos'
        using errcode = '22023', hint = 'CJ-E09';
    end if;
    for v_key, v_value in select * from jsonb_each(p_declared_by_method) loop
      if v_key !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
         or jsonb_typeof(v_value) <> 'number' then
        raise exception 'Los montos declarados por medio no son válidos'
          using errcode = '22023', hint = 'CJ-E09';
      end if;
      if (v_value #>> '{}')::numeric < 0
         or (v_value #>> '{}')::numeric >= 1000000000000
         or (v_value #>> '{}')::numeric <> round((v_value #>> '{}')::numeric, 2) then
        raise exception 'Los montos declarados por medio no son válidos'
          using errcode = '22023', hint = 'CJ-E09';
      end if;
    end loop;
  end if;

  v_note := nullif(private.normalize_text(p_note), '');
  if char_length(v_note) > 200 then
    raise exception 'La nota puede tener hasta 200 caracteres'
      using errcode = '22023', hint = 'CJ-E09';
  end if;

  -- 2. La sesión y el permiso, ANTES de bloquear nada.
  if v_uid is null then
    raise exception 'Tenés que iniciar sesión para cerrar la caja'
      using errcode = '42501';
  end if;

  select s.organization_id, s.location_id into v_session
    from public.cash_sessions s where s.id = p_session_id;
  if not found then
    raise exception 'La caja no existe'
      using errcode = 'P0002';
  end if;

  if not private.has_location_access(v_session.location_id) then
    if private.is_platform_admin() then
      raise exception 'No tenés permiso para cerrar la caja de este local'
        using errcode = '42501';
    end if;
    raise exception 'La caja no existe'
      using errcode = 'P0002';
  end if;

  if not private.org_is_active(v_session.organization_id) then
    raise exception 'La organización está suspendida: no se puede cerrar la caja'
      using errcode = '42501';
  end if;

  -- 3. El bloqueo: espera a las ventas y los movimientos en curso (que toman la sesión con
  --    FOR SHARE) y a otro cierre.
  select s.status into v_status
    from public.cash_sessions s
   where s.id = p_session_id
     for update;

  -- 4. Ya no está abierta (otro cierre ganó, o es un reintento).
  if v_status <> 'open' then
    raise exception 'La caja ya está cerrada'
      using errcode = '55000', hint = 'CJ-E04', detail = p_session_id::text;
  end if;

  -- 5 a 7. En OTRA sentencia (ver el comentario de arriba): la cuenta y el cierre. closed_at es
  --    la hora posterior al bloqueo, no now() (la hora en que empezó a esperar).
  return private.freeze_counted_close(
    p_session_id, p_counted_cash, p_count_detail, p_declared_by_method, v_note, v_uid, clock_timestamp()
  );
end;
$$;

revoke execute on function public.close_cash_session(uuid, numeric, jsonb, jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function public.close_cash_session(uuid, numeric, jsonb, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- D6. Movimientos: de mirar `session_is_open` a BLOQUEAR la sesión. Con los triggers de C-14, un
-- gasto que llegaba mientras otra persona cerraba la caja veía la caja abierta, esperaba al
-- cierre en la FK y después ENTRABA en la caja ya contada; y anular un movimiento ni siquiera
-- esperaba. Ahora el movimiento y su anulación toman la sesión con FOR SHARE, como la venta:
--   · si el cierre llegó primero, esperan, releen y se rechazan con CJ-E04;
--   · si llegaron primero, el cierre (FOR UPDATE) los espera y los cuenta.
-- Dos movimientos, o un movimiento y una venta, no se bloquean entre sí (FOR SHARE no choca con
-- FOR SHARE). Sin abrazo mortal: el cierre bloquea solo la sesión y lee pagos y movimientos sin
-- bloquearlos. Las políticas siguen con session_is_open: son la segunda barrera y no esperan.
--
-- `security definer`: FOR SHARE exige un privilegio de UPDATE que authenticated no tiene. Sin
-- EXECUTE para la API: la llaman los triggers (y C-18 la va a usar en void_sale, antes de
-- decidir si la anulación es con la caja abierta o posterior al cierre).
-- ---------------------------------------------------------------------------
create function private.lock_open_session(p_session_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select s.status into v_status
    from public.cash_sessions s
   where s.id = p_session_id
     for share;
  return v_status is not distinct from 'open';
end;
$$;

revoke execute on function private.lock_open_session(uuid)
  from public, anon, authenticated, service_role;

create or replace function private.guard_cash_movement_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.lock_open_session(new.cash_session_id) then
    raise exception 'La caja no está abierta: no se pueden registrar movimientos'
      using errcode = '55000', hint = 'CJ-E04';
  end if;
  return new;
end;
$$;

create or replace function private.guard_cash_movement_update()
returns trigger
language plpgsql
security definer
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

  if not private.lock_open_session(old.cash_session_id) then
    raise exception 'La caja no está abierta: no se pueden anular movimientos'
      using errcode = '55000', hint = 'CJ-E04';
  end if;

  new.void_reason := v_reason;
  new.voided_at := now();
  new.voided_by := (select auth.uid());
  return new;
end;
$$;

-- `create or replace` conserva los privilegios, pero se repite el revoke por claridad.
revoke execute on function private.guard_cash_movement_insert(), private.guard_cash_movement_update()
  from public, anon, authenticated, service_role;
