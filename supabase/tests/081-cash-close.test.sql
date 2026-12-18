-- Cierre de caja con arqueo (C-17, D3 a D9): `close_cash_session`, los CHECKs nuevos de
-- `cash_sessions`, los totales por medio (`cash_session_method_totals`), el resumen congelado,
-- la auditoría y la nota obligatoria sin revelar la diferencia (DD-40).
-- Las esperas entre dos conexiones no se prueban acá (pgTAP usa una sola): están en tests/db/.
-- Las fixtures se arman con los helpers de `tests` y NUNCA con los datos demo del seed.
-- Corre en una transacción que se revierte.
--
-- Fixtures:
--   A (L1, L2)   ana owner · carla manager asignada solo a L1 · beto employee asignado solo a L1
--   B (LB)       dora owner (tolerancia $500 más abajo)
--   S (LS)       sol owner (la organización se suspende dentro del test)
--   pat          super-admin, sin membresía
--   Sesiones     s1 L1 "Caja 1", turno de KB 13 §6.2, abierta por beto (esperado $13.000)
--                s2 L1 "Caja 2", mismo turno · sv L1 "Caja 3", mismo turno (validaciones)
--                sf L1 "Caja 4", abierta hace 20 horas · s4 L2 "Caja 1" · sl2 L2 "Caja 2" abierta
--                sneg L2 "Caja 3" · sb1, sb2, sb3 en LB · ss1, ss2 en LS
begin;

select plan(103);

select set_config('tests.org_a', tests.create_org('cc-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('cc-org-b')::text, true);
select set_config('tests.org_s', tests.create_org('cc-org-s')::text, true);
select set_config('tests.l1', tests.create_location(current_setting('tests.org_a')::uuid, 'L1')::text, true);
select set_config('tests.l2', tests.create_location(current_setting('tests.org_a')::uuid, 'L2')::text, true);
select set_config('tests.lb', tests.create_location(current_setting('tests.org_b')::uuid, 'LB')::text, true);
select set_config('tests.ls', tests.create_location(current_setting('tests.org_s')::uuid, 'LS')::text, true);

select set_config('tests.ana', tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner')::text, true);
select set_config('tests.carla', tests.create_user('carla', current_setting('tests.org_a')::uuid, 'manager')::text, true);
select set_config('tests.beto', tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee')::text, true);
select set_config('tests.dora', tests.create_user('dora', current_setting('tests.org_b')::uuid, 'owner')::text, true);
select set_config('tests.sol', tests.create_user('sol', current_setting('tests.org_s')::uuid, 'owner')::text, true);
select tests.create_user('pat');
select tests.make_platform_admin('pat');

select tests.assign_location('carla', current_setting('tests.l1')::uuid);
select tests.assign_location('beto', current_setting('tests.l1')::uuid);

-- Ayudas del archivo ---------------------------------------------------------

-- Abre una sesión en una caja nueva del local, con un INSERT común (corren los triggers).
create function pg_temp.open_new(
  p_location uuid, p_register_name text, p_opening numeric, p_opened_by uuid,
  p_opened_at timestamptz default now()
)
returns uuid
language plpgsql
as $$
declare
  v_org uuid;
  v_register uuid;
  v_id uuid;
begin
  select l.organization_id into v_org from public.locations l where l.id = p_location;
  insert into public.cash_registers (organization_id, location_id, name)
  values (v_org, p_location, p_register_name)
  returning id into v_register;
  insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by, opened_at)
  values (v_org, p_location, v_register, p_opening, p_opened_by, p_opened_at)
  returning id into v_id;
  return v_id;
end;
$$;

create function pg_temp.cols(p_role text, p_table regclass, p_verb text)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(a.attname::text order by a.attname), '{}'::text[])
    from pg_catalog.pg_attribute a
   where a.attrelid = p_table
     and a.attnum > 0
     and not a.attisdropped
     and has_column_privilege(p_role, p_table, a.attnum, p_verb);
$$;

create function pg_temp.table_privs(p_role text, p_table regclass)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(p order by p), '{}'::text[])
    from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) p
   where has_table_privilege(p_role, p_table, p);
$$;

create function pg_temp.affected(p_sql text)
returns bigint
language plpgsql
as $$
declare
  v_rows bigint;
begin
  execute p_sql;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- Ejecuta una sentencia y devuelve [sqlstate, mensaje, hint, detail] del error, o NULL si no falló.
create function pg_temp.try(p_sql text)
returns text[]
language plpgsql
as $$
declare
  v_message text;
  v_hint text;
  v_detail text;
begin
  execute p_sql;
  return null;
exception
  when others then
    get stacked diagnostics v_message = message_text, v_hint = pg_exception_hint, v_detail = pg_exception_detail;
    return array[sqlstate, v_message, v_hint, v_detail];
end;
$$;

-- [sqlstate, hint] de un cierre que se espera que falle.
create function pg_temp.close_error(p_sql text)
returns text[]
language sql
as $$
  select array[e[1], e[3]] from (select pg_temp.try(p_sql) as e) t;
$$;

-- Totales por medio de una sesión: "nombre|sistema|cantidad", en el orden de los medios.
create function pg_temp.totals(p_session uuid)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(format('%s|%s|%s', t.method_name, t.system_amount, t.payments_count)
                            order by m.sort_order, m.name), '{}'::text[])
    from public.cash_session_method_totals t
    join public.payment_methods m on m.id = t.payment_method_id
   where t.cash_session_id = p_session;
$$;

-- Lo congelado de una sesión, para comparar antes y después.
create function pg_temp.frozen(p_session uuid)
returns text
language sql
stable
as $$
  select concat_ws('|', s.status, s.expected_cash, s.counted_cash, s.cash_difference, s.difference_note,
                   s.closing_snapshot::text, s.closed_at, s.closed_by,
                   (select string_agg(format('%s:%s:%s:%s', t.payment_method_id, t.system_amount, t.payments_count,
                                             t.declared_amount), ',' order by t.payment_method_id)
                      from public.cash_session_method_totals t where t.cash_session_id = s.id))
    from public.cash_sessions s
   where s.id = p_session;
$$;

-- Sesiones --------------------------------------------------------------------
select set_config('tests.s1', tests.open_cash_session(current_setting('tests.l1')::uuid, 20000, current_setting('tests.beto')::uuid)::text, true);
select set_config('tests.shift1', tests.load_example_shift(current_setting('tests.s1')::uuid)::text, true);
select set_config('tests.s2', pg_temp.open_new(current_setting('tests.l1')::uuid, 'Caja 2', 20000, current_setting('tests.carla')::uuid)::text, true);
select tests.load_example_shift(current_setting('tests.s2')::uuid);
select set_config('tests.sv', pg_temp.open_new(current_setting('tests.l1')::uuid, 'Caja 3', 20000, current_setting('tests.ana')::uuid)::text, true);
select tests.load_example_shift(current_setting('tests.sv')::uuid);
select set_config('tests.sf', pg_temp.open_new(current_setting('tests.l1')::uuid, 'Caja 4', 0, current_setting('tests.beto')::uuid, now() - interval '20 hours')::text, true);
select set_config('tests.s4', tests.open_cash_session(current_setting('tests.l2')::uuid, 0, current_setting('tests.ana')::uuid)::text, true);
select set_config('tests.sl2', pg_temp.open_new(current_setting('tests.l2')::uuid, 'Caja 2', 0, current_setting('tests.ana')::uuid)::text, true);
select set_config('tests.sneg', pg_temp.open_new(current_setting('tests.l2')::uuid, 'Caja 3', 1000, current_setting('tests.ana')::uuid)::text, true);
insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount)
values (current_setting('tests.org_a')::uuid, current_setting('tests.l2')::uuid, current_setting('tests.sneg')::uuid, 'withdrawal', 1500);
select set_config('tests.sb1', tests.open_cash_session(current_setting('tests.lb')::uuid, 1000, current_setting('tests.dora')::uuid)::text, true);
select set_config('tests.sb2', pg_temp.open_new(current_setting('tests.lb')::uuid, 'Caja 2', 1000, current_setting('tests.dora')::uuid)::text, true);
select set_config('tests.ss1', tests.open_cash_session(current_setting('tests.ls')::uuid, 1000, current_setting('tests.sol')::uuid)::text, true);
select set_config('tests.ss2', pg_temp.open_new(current_setting('tests.ls')::uuid, 'Caja 2', 1000, current_setting('tests.sol')::uuid)::text, true);
select set_config('tests.sm_transfer', tests.payment_method_of(current_setting('tests.org_a')::uuid, 'Transferencia/Alias')::text, true);
select set_config('tests.sm_cash', tests.payment_method_of(current_setting('tests.org_a')::uuid, 'Efectivo')::text, true);
select set_config('tests.sm_b_transfer', tests.payment_method_of(current_setting('tests.org_b')::uuid, 'Transferencia/Alias')::text, true);

-- ---------------------------------------------------------------------------
-- 3. cash_session_method_totals: modelo y privilegios (D7)
-- ---------------------------------------------------------------------------
select has_table('public', 'cash_session_method_totals', 'existe public.cash_session_method_totals');
select col_type_is('public', 'cash_session_method_totals', 'system_amount', 'numeric(14,2)', 'system_amount es numeric(14,2)');
select col_type_is('public', 'cash_session_method_totals', 'declared_amount', 'numeric(14,2)', 'declared_amount es numeric(14,2)');
select col_type_is('public', 'cash_session_method_totals', 'difference', 'numeric(14,2)', 'difference es numeric(14,2)');
select col_type_is('public', 'cash_session_method_totals', 'declared_at', 'timestamp with time zone', 'declared_at es timestamptz');
select col_type_is('public', 'cash_session_method_totals', 'payments_count', 'integer', 'payments_count es integer');
select is(
  (select a.attgenerated::text from pg_catalog.pg_attribute a
    where a.attrelid = 'public.cash_session_method_totals'::regclass and a.attname = 'difference'),
  's',
  'difference es una columna generada (declarado − sistema)'
);
select col_is_pk('public', 'cash_session_method_totals', array['cash_session_id', 'payment_method_id'],
  'PK (cash_session_id, payment_method_id)');
select is(
  (select array_agg(c.conname::text order by c.conname) from pg_catalog.pg_constraint c
    where c.conrelid = 'public.cash_session_method_totals'::regclass and c.contype = 'f'),
  array['cash_session_method_totals_payment_method_fkey', 'cash_session_method_totals_session_fkey'],
  'FKs compuestas a la sesión y al medio (con su tipo)'
);
select is(pg_temp.table_privs('authenticated', 'public.cash_session_method_totals'), array['SELECT'],
  'authenticated: solo SELECT de tabla (sin INSERT ni DELETE)');
select is(pg_temp.cols('authenticated', 'public.cash_session_method_totals', 'UPDATE'), array['declared_amount'],
  'authenticated: UPDATE solo de declared_amount');
select is(pg_temp.table_privs('anon', 'public.cash_session_method_totals'), '{}'::text[],
  'anon: ningún privilegio');

-- ---------------------------------------------------------------------------
-- 4.1 CHECKs nuevos de cash_sessions (D9), como postgres
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$update public.cash_sessions set status = 'closed', closed_at = now(), closed_by = %L,
           close_kind = 'counted', expected_cash = 13000, counted_cash = 12700, cash_difference = 0
         where id = %L$$, current_setting('tests.ana'), current_setting('tests.sl2')),
  '23514', null,
  'CHECK: una diferencia inventada (esperado 13.000, contado 12.700, diferencia 0) falla'
);
select throws_ok(
  format($$update public.cash_sessions set status = 'closed', closed_at = now(), closed_by = %L,
           close_kind = 'counted', expected_cash = 0, counted_cash = -1, cash_difference = -1
         where id = %L$$, current_setting('tests.ana'), current_setting('tests.sl2')),
  '23514', null,
  'CHECK: un contado negativo falla'
);
select throws_ok(
  format($$update public.cash_sessions set status = 'closed', closed_at = now(), closed_by = %L,
           close_kind = 'counted', expected_cash = 0, counted_cash = 1, cash_difference = 1, difference_note = ''
         where id = %L$$, current_setting('tests.ana'), current_setting('tests.sl2')),
  '23514', null,
  'CHECK: una nota vacía falla'
);
select throws_ok(
  format($$update public.cash_sessions set status = 'closed', closed_at = now(), closed_by = %L,
           close_kind = 'counted', expected_cash = 0, counted_cash = 1, cash_difference = 1, difference_note = '  sin normalizar '
         where id = %L$$, current_setting('tests.ana'), current_setting('tests.sl2')),
  '23514', null,
  'CHECK: una nota sin normalizar falla'
);
select throws_ok(
  format($$update public.cash_sessions set status = 'closed', closed_at = now(), closed_by = %L,
           close_kind = 'counted', expected_cash = 0, counted_cash = 1, cash_difference = 1, difference_note = %L
         where id = %L$$, current_setting('tests.ana'), repeat('a', 201), current_setting('tests.sl2')),
  '23514', null,
  'CHECK: una nota de más de 200 caracteres falla'
);

-- ---------------------------------------------------------------------------
-- 4.2 Cierre con faltante y nota, por el employee (cualquier rol con acceso cierra, RN-CJ-13)
-- ---------------------------------------------------------------------------
select tests.as_user('beto');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 12700,
           '{"denominations": [{"value": 1000, "quantity": 12}], "loose": 700}'::jsonb,
           jsonb_build_object(%L, 5000), '  Vuelto   mal dado ')$$,
         current_setting('tests.s1'), current_setting('tests.sm_transfer')),
  'employee de L1: cierra con $12.700, detalle de billetes, declarado y nota'
);
select is(
  (select array[s.status, s.close_kind, s.expected_cash::text, s.counted_cash::text, s.cash_difference::text,
                s.difference_note, (s.closed_by = current_setting('tests.beto')::uuid)::text]
     from public.cash_sessions s where s.id = current_setting('tests.s1')::uuid),
  array['closed', 'counted', '13000.00', '12700.00', '-300.00', 'Vuelto mal dado', 'true'],
  'cierre: closed/counted, esperado 13.000, contado 12.700, diferencia −300, nota normalizada y closed_by'
);
select is(
  (select s.closed_at >= s.opened_at and s.closed_at <= clock_timestamp()
     from public.cash_sessions s where s.id = current_setting('tests.s1')::uuid),
  true,
  'cierre: closed_at tiene la hora del cierre'
);
select is(
  (select s.count_detail from public.cash_sessions s where s.id = current_setting('tests.s1')::uuid),
  '{"denominations": [{"value": 1000, "quantity": 12}], "loose": 700}'::jsonb,
  'cierre: guarda el detalle de billetes'
);
select is(
  pg_temp.totals(current_setting('tests.s1')::uuid),
  array['Efectivo|7500.00|2', 'Transferencia/Alias|6000.00|1', 'Mercado Pago (QR)|4000.00|1',
        'Débito|2200.00|1', 'Crédito|0.00|0', 'Otro|0.00|0', 'Fiado (libreta)|0.00|0'],
  'totales por medio: efectivo $7.500 en 2 pagos, cada medio con su monto y los demás activos en $0'
);
select is(
  (select array[t.declared_amount::text, t.difference::text, (t.declared_by = current_setting('tests.beto')::uuid)::text,
                (t.declared_at is not null)::text]
     from public.cash_session_method_totals t
    where t.cash_session_id = current_setting('tests.s1')::uuid
      and t.payment_method_id = current_setting('tests.sm_transfer')::uuid),
  array['5000.00', '-1000.00', 'true', 'true'],
  'declarado al cerrar: Transferencia $5.000, diferencia −$1.000, declared_by y declared_at'
);
select is(
  (select count(*) from public.cash_session_method_totals t
    where t.cash_session_id = current_setting('tests.s1')::uuid and t.declared_amount is null
      and t.declared_at is null and t.declared_by is null),
  6::bigint,
  'los medios sin declarar quedan sin declared_*'
);
select is(
  (select array[
     s.closing_snapshot #>> '{breakdown,cash_sales}', s.closing_snapshot #>> '{breakdown,expected_cash}',
     s.closing_snapshot #>> '{sales,completed_count}', s.closing_snapshot #>> '{sales,completed_total}',
     s.closing_snapshot #>> '{sales,voided_count}', s.closing_snapshot #>> '{sales,voided_total}',
     s.closing_snapshot #>> '{movements,deposit}', s.closing_snapshot #>> '{movements,expense}',
     s.closing_snapshot #>> '{movements,supplier_payment}', s.closing_snapshot #>> '{movements,withdrawal}',
     s.closing_snapshot #>> '{movements,refund}', s.closing_snapshot #>> '{tolerance}']::numeric[]
     from public.cash_sessions s where s.id = current_setting('tests.s1')::uuid),
  array[7500, 13000, 4, 19700, 1, 1800, 1, 1, 1, 1, 0, 0]::numeric[],
  'closing_snapshot: desglose, ventas completas y anuladas, movimientos por tipo y tolerancia'
);
select is(
  (select s.closing_snapshot ? 'method_totals' from public.cash_sessions s where s.id = current_setting('tests.s1')::uuid),
  false,
  'closing_snapshot no repite los totales por medio'
);
select is(
  (select s.expected_cash::text || '|' || s.counted_cash::text || '|' || s.cash_difference::text
     from public.cash_sessions s where s.id = current_setting('tests.s1')::uuid),
  '13000.00|12700.00|-300.00',
  'el employee que cerró ve esperado, contado y diferencia'
);

select tests.as_postgres();
select is(
  (select array[count(*)::text, min(e.actor_id::text), min(e.organization_id::text),
                min(e.payload ->> 'expected_cash'), min(e.payload ->> 'counted_cash'),
                min(e.payload ->> 'cash_difference'), min(e.payload ->> 'has_note')]
     from public.audit_events e
    where e.action = 'cash_sessions.closed' and e.entity_id = current_setting('tests.s1')::uuid),
  array['1', current_setting('tests.beto'), current_setting('tests.org_a'), '13000.00', '12700.00', '-300.00', 'true'],
  'auditoría: un evento cash_sessions.closed con quién cerró, los números y si hubo nota'
);
select is(
  (select count(*) from public.audit_events e
    where e.entity_id = current_setting('tests.s1')::uuid and e.payload::text ilike '%vuelto%'),
  0::bigint,
  'auditoría: el texto de la nota no se copia'
);

-- Cerrar dos veces (CJ-E04): reintento con los mismos datos y con otros.
select set_config('tests.frozen_s1', pg_temp.frozen(current_setting('tests.s1')::uuid), true);
select tests.as_user('beto');
select is(
  pg_temp.try(format($$select public.close_cash_session(%L::uuid, 12700, null, null, 'Vuelto mal dado')$$,
                     current_setting('tests.s1'))),
  array['55000', 'La caja ya está cerrada', 'CJ-E04', current_setting('tests.s1')],
  'caja ya cerrada: 55000, CJ-E04 y el id en el detail'
);
select is(
  pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 13000)$$, current_setting('tests.s1'))),
  array['55000', 'CJ-E04'],
  'caja ya cerrada con otros datos: también CJ-E04'
);
select tests.as_postgres();
select is(pg_temp.frozen(current_setting('tests.s1')::uuid), current_setting('tests.frozen_s1'),
  'los números guardados no cambian tras los reintentos');

-- Sin diferencia y sin nota, por el manager.
select tests.as_user('carla');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 13000)$$, current_setting('tests.s2')),
  'manager de L1: cierra sin diferencia y sin nota'
);
select is(
  (select array[s.status, s.cash_difference::text, coalesce(s.difference_note, '<null>'), coalesce(s.count_detail::text, '<null>')]
     from public.cash_sessions s where s.id = current_setting('tests.s2')::uuid),
  array['closed', '0.00', '<null>', '<null>'],
  'cierre sin diferencia: 0, sin nota y sin detalle'
);

-- Caja olvidada (20 horas): se cierra igual y después se abre una nueva.
select tests.as_user('beto');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 0)$$, current_setting('tests.sf')),
  'caja olvidada: se cierra con arqueo como cualquier otra'
);
select lives_ok(
  format($$select public.open_cash_session((select register_id from public.cash_sessions where id = %L), 0)$$,
         current_setting('tests.sf')),
  'caja olvidada: después del cierre se puede abrir una nueva en esa caja'
);

-- Medio inactivo con pagos, inactivo sin pagos, y cambios del medio después del cierre.
select tests.as_postgres();
select tests.create_mixed_sale(current_setting('tests.s4')::uuid, '[{"method": "Otro", "amount": 500}]');
update public.payment_methods set is_active = false
 where organization_id = current_setting('tests.org_a')::uuid and name in ('Otro', 'Crédito');
select tests.as_user('ana');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 0)$$, current_setting('tests.s4')),
  'owner: cierra la caja de L2'
);
select is(
  pg_temp.totals(current_setting('tests.s4')::uuid),
  array['Efectivo|0.00|0', 'Transferencia/Alias|0.00|0', 'Mercado Pago (QR)|0.00|0', 'Débito|0.00|0',
        'Otro|500.00|1', 'Fiado (libreta)|0.00|0'],
  'totales: el medio inactivo con pagos aparece; el inactivo sin pagos (Crédito), no'
);
select tests.as_postgres();
update public.payment_methods set name = 'Débito Visa', is_active = false
 where organization_id = current_setting('tests.org_a')::uuid and name = 'Débito';
select is(
  (select t.method_name || '|' || t.system_amount from public.cash_session_method_totals t
    join public.payment_methods m on m.id = t.payment_method_id
   where t.cash_session_id = current_setting('tests.s1')::uuid and m.name = 'Débito Visa'),
  'Débito|2200.00',
  'medio renombrado y desactivado después del cierre: la fila conserva el nombre y el monto'
);

-- Esperado negativo: abrió con $1.000, retiró $1.500 y cuenta $0 con nota.
select tests.as_user('ana');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 0, null, null, 'Retiro para el banco')$$, current_setting('tests.sneg')),
  'esperado negativo: se cierra contando $0 con nota'
);
select is(
  (select s.expected_cash::text || '|' || s.cash_difference::text from public.cash_sessions s
    where s.id = current_setting('tests.sneg')::uuid),
  '-500.00|500.00',
  'esperado negativo: expected_cash −500 y diferencia 500'
);

-- ---------------------------------------------------------------------------
-- 4.4 Matriz de acceso
-- ---------------------------------------------------------------------------
select tests.as_user('beto');
select is(
  pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 0)$$, current_setting('tests.sl2'))),
  array['P0002', ''],
  'employee asignado solo a L1: no cierra la caja de L2 (P0002, como si no existiera)'
);
select tests.as_user('dora');
select is(
  pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 0)$$, current_setting('tests.sl2'))),
  array['P0002', ''],
  'owner de B: no cierra la caja de A (P0002)'
);
select is(
  pg_temp.close_error($$select public.close_cash_session(gen_random_uuid(), 0)$$),
  array['P0002', ''],
  'sesión inexistente: P0002'
);
select tests.as_user('pat');
select is(
  pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 0)$$, current_setting('tests.sl2'))),
  array['42501', ''],
  'super-admin sin membresía: 42501'
);

-- Organización suspendida: sol cierra una caja antes de la suspensión y otra después.
select tests.as_user('sol');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 1000)$$, current_setting('tests.ss1')),
  'owner de S: cierra con la organización activa'
);
select tests.as_postgres();
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('sol');
select is(
  pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 1000)$$, current_setting('tests.ss2'))),
  array['42501', ''],
  'owner de una organización suspendida: 42501'
);

select tests.as_anon();
select throws_ok(
  format($$select public.close_cash_session(%L::uuid, 0)$$, current_setting('tests.sl2')),
  '42501', null,
  'anon: sin privilegio para ejecutar close_cash_session'
);
select tests.as_postgres();
select is(
  array[has_function_privilege('authenticated', 'public.close_cash_session(uuid, numeric, jsonb, jsonb, text)', 'execute'),
        has_function_privilege('anon', 'public.close_cash_session(uuid, numeric, jsonb, jsonb, text)', 'execute'),
        has_function_privilege('service_role', 'public.close_cash_session(uuid, numeric, jsonb, jsonb, text)', 'execute')],
  array[true, false, false],
  'EXECUTE de close_cash_session solo para authenticated (service_role tampoco)'
);
select is(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
     from pg_catalog.pg_proc p where p.oid = 'public.close_cash_session(uuid, numeric, jsonb, jsonb, text)'::regprocedure),
  true,
  'close_cash_session es security definer con search_path vacío'
);
select is(
  array[has_function_privilege('authenticated', 'private.freeze_counted_close(uuid, numeric, jsonb, jsonb, text, uuid, timestamptz)', 'execute'),
        has_function_privilege('anon', 'private.freeze_counted_close(uuid, numeric, jsonb, jsonb, text, uuid, timestamptz)', 'execute'),
        has_function_privilege('service_role', 'private.freeze_counted_close(uuid, numeric, jsonb, jsonb, text, uuid, timestamptz)', 'execute')],
  array[false, false, false],
  'freeze_counted_close no se ejecuta desde la API'
);
select is(
  array[has_table_privilege('authenticated', 'public.cash_sessions', 'UPDATE'),
        has_any_column_privilege('authenticated', 'public.cash_sessions', 'UPDATE'),
        has_table_privilege('authenticated', 'public.cash_sessions', 'DELETE')],
  array[false, false, false],
  'authenticated sigue sin UPDATE ni DELETE sobre cash_sessions: la única puerta es la RPC'
);

-- ---------------------------------------------------------------------------
-- 4.5 Validaciones (CJ-E09), sobre sv (esperado $13.000), como owner
-- ---------------------------------------------------------------------------
select tests.as_user('ana');
select is(pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, null)$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'contado NULL: CJ-E09');
select is(pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, -1)$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'contado negativo: CJ-E09');
select is(pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 100.005)$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'contado con 3 decimales: CJ-E09');
select is(pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 'NaN')$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'contado NaN: CJ-E09');
select is(pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 1000000000000)$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'contado fuera de numeric(14,2): CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 12700, '{"denominations": [{"value": 1000, "quantity": 12}], "loose": 600}')$$,
    current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'detalle que suma $12.600 para un contado de $12.700: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 0, '{"denominations": [{"value": 1000, "quantity": -1}], "loose": 1000}')$$,
    current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'detalle con cantidad negativa: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 1500, '{"denominations": [{"value": 1000, "quantity": 1.5}]}')$$,
    current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'detalle con cantidad fraccionaria: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 0, '[]')$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'detalle que no es un objeto: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 0, '{"denominations": [], "coins": 0}')$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'detalle con una clave de más: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 13000, null, jsonb_build_object(%L, 100))$$,
    current_setting('tests.sv'), current_setting('tests.sm_cash'))),
  array['22023', 'CJ-E09'], 'declarado para el efectivo: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 13000, null, jsonb_build_object(%L, 100))$$,
    current_setting('tests.sv'), current_setting('tests.sm_b_transfer'))),
  array['22023', 'CJ-E09'], 'declarado para un medio de otra organización: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 13000, null, jsonb_build_object(%L, -1))$$,
    current_setting('tests.sv'), current_setting('tests.sm_transfer'))),
  array['22023', 'CJ-E09'], 'declarado negativo: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 13000, null, '{"no-es-un-id": 100}')$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'declarado con una clave que no es un id: CJ-E09');
-- Valores que no son números: tienen que dar CJ-E09 y nunca 22P02 ni el 22023 sin
-- hint de jsonb_object_keys. Postgres no garantiza el orden de un OR, por eso
-- la función mira primero los tipos y recién después convierte.
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 1000, '{"denominations": [{"value": "mil", "quantity": 1}]}')$$,
    current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'detalle con un valor de texto: CJ-E09, no 22P02');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 1000, '{"denominations": [{"value": 1000, "quantity": "uno"}]}')$$,
    current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'detalle con una cantidad de texto: CJ-E09, no 22P02');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 1000, '{"denominations": [[1000, 1]]}')$$,
    current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'billete que es un array: CJ-E09, no el error de jsonb_object_keys');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 1000, '{"denominations": [], "loose": "mil"}')$$,
    current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'suelto de texto: CJ-E09, no 22P02');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 13000, null, jsonb_build_object(%L, 'cien'))$$,
    current_setting('tests.sv'), current_setting('tests.sm_transfer'))),
  array['22023', 'CJ-E09'], 'declarado de texto: CJ-E09, no 22P02');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 13000, null, '[100]')$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'declarado que es un array: CJ-E09');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 13000, '"mil"')$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E09'], 'detalle que es un texto: CJ-E09, no el error de jsonb_object_keys');
select is(pg_temp.close_error(format(
    $$select public.close_cash_session(%L::uuid, 13000, null, null, %L)$$, current_setting('tests.sv'), repeat('a', 201))),
  array['22023', 'CJ-E09'], 'nota de más de 200 caracteres: CJ-E09');

-- ---------------------------------------------------------------------------
-- 4.6 Nota obligatoria sin revelar la diferencia (CJ-E05, D5, DD-40)
-- ---------------------------------------------------------------------------
select set_config('tests.e05', array_to_string(
  pg_temp.try(format($$select public.close_cash_session(%L::uuid, 12700)$$, current_setting('tests.sv'))), '¦'), true);
select is(
  (string_to_array(current_setting('tests.e05'), '¦'))[1] || '|' || (string_to_array(current_setting('tests.e05'), '¦'))[3],
  '22023|CJ-E05',
  'diferencia sin nota: 22023 y CJ-E05'
);
select is(
  (select t ~ '[0-9]|\$' or t ~* 'falta|sobra|faltante|sobrante|esperad'
     from (select coalesce(a[2], '') || ' ' || coalesce(a[4], '') as t
             from (select string_to_array(current_setting('tests.e05'), '¦') as a) x) y),
  false,
  'CJ-E05: ni el mensaje ni el detail traen montos ni si falta o sobra'
);
select is(pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 12700, null, null, '   ')$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E05'], 'nota en blanco: CJ-E05');
select is(pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 13000.01)$$, current_setting('tests.sv'))),
  array['22023', 'CJ-E05'], 'el sobrante también pide nota (13.000,01)');

select tests.as_postgres();
select is(
  (select array[s.status,
                (select count(*) from public.cash_session_method_totals t where t.cash_session_id = s.id)::text,
                (select count(*) from public.audit_events e where e.entity_id = s.id)::text]
     from public.cash_sessions s where s.id = current_setting('tests.sv')::uuid),
  array['open', '0', '0'],
  'tras los rechazos: la sesión sigue abierta, sin totales por medio ni auditoría'
);

select tests.as_user('ana');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 13000)$$, current_setting('tests.sv')),
  'recontar después del aviso: cierra con $13.000'
);
select is(
  (select s.cash_difference from public.cash_sessions s where s.id = current_setting('tests.sv')::uuid),
  0::numeric,
  'recontar: diferencia 0'
);

-- Tolerancia de $500 en B (esperado $1.000 en sb1 y sb2).
select tests.as_postgres();
update public.organizations set cash_difference_tolerance = 500 where id = current_setting('tests.org_b')::uuid;
select tests.as_user('dora');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 500)$$, current_setting('tests.sb1')),
  'tolerancia $500: una diferencia de −$500 cierra sin nota'
);
select is(
  (select s.cash_difference from public.cash_sessions s where s.id = current_setting('tests.sb1')::uuid),
  -500::numeric,
  'tolerancia $500: queda la diferencia −500'
);
select is(pg_temp.close_error(format($$select public.close_cash_session(%L::uuid, 499.99)$$, current_setting('tests.sb2'))),
  array['22023', 'CJ-E05'], 'tolerancia $500: −$500,01 pide nota');
select lives_ok(
  format($$select public.close_cash_session(%L::uuid, 1000, null, null, 'Todo en orden')$$, current_setting('tests.sb2')),
  'una nota que no hace falta se acepta'
);
select is(
  (select s.difference_note from public.cash_sessions s where s.id = current_setting('tests.sb2')::uuid),
  'Todo en orden',
  'la nota que no hacía falta se guarda'
);
select tests.as_postgres();
select is(
  (select (s.closing_snapshot ->> 'tolerance')::numeric from public.cash_sessions s where s.id = current_setting('tests.sb1')::uuid),
  500::numeric,
  'closing_snapshot guarda la tolerancia aplicada'
);

-- ---------------------------------------------------------------------------
-- 4.7 Después del cierre
-- ---------------------------------------------------------------------------
select set_config('tests.frozen_s1', pg_temp.frozen(current_setting('tests.s1')::uuid), true);
select is(
  pg_temp.close_error(format($$select tests.create_sale(%L::uuid, 100)$$, current_setting('tests.s1'))),
  array['55000', 'VT-E06'],
  'venta en una caja cerrada: VT-E06'
);
select is(
  pg_temp.close_error(format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount)
                               values (%L, %L, %L, 'deposit', 100)$$,
                             current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.s1'))),
  array['55000', 'CJ-E04'],
  'movimiento en una caja cerrada: CJ-E04'
);
select tests.void_sale((select min(p.sale_id::text)::uuid from public.payments p
                         where p.cash_session_id = current_setting('tests.s1')::uuid
                           and p.method_kind = 'cash' and p.status = 'confirmed'));
select is(pg_temp.frozen(current_setting('tests.s1')::uuid), current_setting('tests.frozen_s1'),
  'anular después del cierre una venta en efectivo no cambia nada de lo congelado');

-- ---------------------------------------------------------------------------
-- 3. Lo declarado se edita después del cierre (solo owner/manager)
-- ---------------------------------------------------------------------------
select set_config('tests.frozen_session_s1', (select to_jsonb(s)::text from public.cash_sessions s where s.id = current_setting('tests.s1')::uuid), true);
select tests.as_user('ana');
select is(
  pg_temp.affected(format($$update public.cash_session_method_totals set declared_amount = 6000
                           where cash_session_id = %L and payment_method_id = %L$$,
                          current_setting('tests.s1'), current_setting('tests.sm_transfer'))),
  1::bigint,
  'owner: carga lo que dice el banco en una sesión cerrada'
);
select is(
  (select array[t.difference::text, (t.declared_by = current_setting('tests.ana')::uuid)::text, (t.declared_at is not null)::text]
     from public.cash_session_method_totals t
    where t.cash_session_id = current_setting('tests.s1')::uuid and t.payment_method_id = current_setting('tests.sm_transfer')::uuid),
  array['0.00', 'true', 'true'],
  'owner: la diferencia queda en 0, con declared_by y declared_at completados por la base'
);
select tests.as_postgres();
select is(
  (select to_jsonb(s)::text from public.cash_sessions s where s.id = current_setting('tests.s1')::uuid),
  current_setting('tests.frozen_session_s1'),
  'declarar después del cierre no cambia la sesión'
);
select tests.as_user('carla');
select is(
  pg_temp.affected(format($$update public.cash_session_method_totals set declared_amount = 4000
                           where cash_session_id = %L and method_kind = 'qr_wallet'$$, current_setting('tests.s1'))),
  1::bigint,
  'manager de L1: también puede declarar'
);
select tests.as_user('beto');
select is(
  pg_temp.affected(format($$update public.cash_session_method_totals set declared_amount = 1
                           where cash_session_id = %L and method_kind = 'qr_wallet'$$, current_setting('tests.s1'))),
  0::bigint,
  'employee: la actualización afecta 0 filas'
);
select is(
  (select count(*) from public.cash_session_method_totals t where t.cash_session_id = current_setting('tests.s1')::uuid),
  7::bigint,
  'employee: ve los totales por medio de su local'
);
select tests.as_user('ana');
select throws_ok(
  format($$update public.cash_session_method_totals set system_amount = 0 where cash_session_id = %L$$, current_setting('tests.s1')),
  '42501', null,
  'owner: no puede cambiar system_amount'
);
select throws_ok(
  format($$delete from public.cash_session_method_totals where cash_session_id = %L$$, current_setting('tests.s1')),
  '42501', null,
  'owner: no puede borrar totales por medio'
);
select throws_ok(
  format($$insert into public.cash_session_method_totals (cash_session_id, organization_id, location_id, payment_method_id,
           method_kind, method_name, system_amount, payments_count) values (%L, %L, %L, %L, 'bank_transfer', 'X', 0, 0)$$,
         current_setting('tests.s2'), current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sm_transfer')),
  '42501', null,
  'owner: no puede insertar totales por medio'
);
select tests.as_postgres();
select throws_ok(
  format($$update public.cash_session_method_totals set system_amount = 0 where cash_session_id = %L$$, current_setting('tests.s1')),
  '55000', null,
  'postgres: el trigger rechaza cambiar system_amount'
);
select throws_ok(
  format($$update public.cash_session_method_totals set declared_amount = 1
           where cash_session_id = %L and method_kind = 'cash'$$, current_setting('tests.s1')),
  '23514', null,
  'el efectivo no se declara (CHECK)'
);
select tests.as_user('sol');
select is(
  pg_temp.affected(format($$update public.cash_session_method_totals set declared_amount = 1
                           where cash_session_id = %L and method_kind = 'bank_transfer'$$, current_setting('tests.ss1'))),
  0::bigint,
  'owner de una organización suspendida: no puede declarar'
);
select tests.as_postgres();
select tests.assert_cross_tenant_denied(
  'public.cash_session_method_totals', 'dora', current_setting('tests.org_a')::uuid,
  format($$insert into public.cash_session_method_totals (cash_session_id, organization_id, location_id, payment_method_id,
           method_kind, method_name, system_amount, payments_count) values (%L, %L, %L, %L, 'bank_transfer', 'X', 0, 0)$$,
         current_setting('tests.sl2'), current_setting('tests.org_a'), current_setting('tests.l2'), current_setting('tests.sm_transfer')),
  current_setting('tests.org_b')::uuid
);

select * from finish();
rollback;
