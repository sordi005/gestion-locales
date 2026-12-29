-- Lo que la pantalla de caja (C-22, D2) lee y la API no ofrecía: los totales en vivo por medio
-- de pago (`cash_session_live_method_totals`, sin la fila del efectivo para el employee) y si una
-- sesión está olvidada (`cash_session_is_forgotten`), con el mismo límite que open_cash_session.
-- Las fixtures se arman con los helpers de `tests` y NUNCA con los datos demo del seed.
-- Corre en una transacción que se revierte.
--
-- Fixtures:
--   A (L1 a L4)  ana owner · carla manager solo de L1 · mario manager solo de L2 ·
--                beto employee de L1, L3 y L4
--   B (LB)       dora owner
--   pat          super-admin, sin membresía
--   Sesiones     sL1 abierta con el turno de KB 13 §6.2 · sL2 abierta con 1.001 pagos ·
--                sL3 abierta hace 15 h 59 min · sL4 abierta hace 16 h 1 min · sB abierta en LB
begin;

select plan(38);

select set_config('tests.org_a', tests.create_org('cv-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('cv-org-b')::text, true);
select set_config('tests.l1', tests.create_location(current_setting('tests.org_a')::uuid, 'L1')::text, true);
select set_config('tests.l2', tests.create_location(current_setting('tests.org_a')::uuid, 'L2')::text, true);
select set_config('tests.l3', tests.create_location(current_setting('tests.org_a')::uuid, 'L3')::text, true);
select set_config('tests.l4', tests.create_location(current_setting('tests.org_a')::uuid, 'L4')::text, true);
select set_config('tests.lb', tests.create_location(current_setting('tests.org_b')::uuid, 'LB')::text, true);

select set_config('tests.ana', tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner')::text, true);
select set_config('tests.carla', tests.create_user('carla', current_setting('tests.org_a')::uuid, 'manager')::text, true);
select set_config('tests.mario', tests.create_user('mario', current_setting('tests.org_a')::uuid, 'manager')::text, true);
select set_config('tests.beto', tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee')::text, true);
select set_config('tests.dora', tests.create_user('dora', current_setting('tests.org_b')::uuid, 'owner')::text, true);
select tests.create_user('pat');
select tests.make_platform_admin('pat');

select tests.assign_location('carla', current_setting('tests.l1')::uuid);
select tests.assign_location('mario', current_setting('tests.l2')::uuid);
select tests.assign_location('beto', current_setting('tests.l1')::uuid);
select tests.assign_location('beto', current_setting('tests.l3')::uuid);
select tests.assign_location('beto', current_setting('tests.l4')::uuid);

select set_config('tests.sl1', tests.open_cash_session(current_setting('tests.l1')::uuid, 20000, current_setting('tests.beto')::uuid)::text, true);
select set_config('tests.sl2', tests.open_cash_session(current_setting('tests.l2')::uuid, 0)::text, true);
select set_config('tests.sl3', tests.open_cash_session(current_setting('tests.l3')::uuid, 0, null, now() - interval '15 hours 59 minutes')::text, true);
select set_config('tests.sl4', tests.open_cash_session(current_setting('tests.l4')::uuid, 0, null, now() - interval '16 hours 1 minute')::text, true);
select set_config('tests.sb', tests.open_cash_session(current_setting('tests.lb')::uuid, 1000)::text, true);

select tests.load_example_shift(current_setting('tests.sl1')::uuid);

-- 1.001 pagos de $10: uno más que el tope de filas de la API (max_rows).
select tests.create_mixed_sale(
  current_setting('tests.sl2')::uuid,
  (select jsonb_agg('{"method": "Mercado Pago (QR)", "amount": 10}'::jsonb) from generate_series(1, 1001))
);

create function pg_temp.table_privs(p_role text, p_table regclass)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(p order by p), '{}'::text[])
    from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) p
   where has_table_privilege(p_role, p_table, p);
$$;

-- Los totales de una sesión como `nombre:monto:pagos`, por nombre.
create function pg_temp.totals(p_session uuid)
returns text[]
language sql
as $$
  select coalesce(
           array_agg(t.method_name || ':' || trunc(t.amount)::text || ':' || t.payments_count::text
                     order by t.method_name),
           '{}'::text[])
    from public.cash_session_live_method_totals t
   where t.cash_session_id = p_session;
$$;

-- El hint (código de dominio) con que falla una sentencia; NULL si no falla.
create function pg_temp.hint_of(p_sql text)
returns text
language plpgsql
as $$
declare
  v_hint text;
begin
  execute p_sql;
  return null;
exception
  when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    return v_hint;
end;
$$;

-- ---------------------------------------------------------------------------
-- public.cash_session_live_method_totals: forma y permisos
-- ---------------------------------------------------------------------------
select has_view('public', 'cash_session_live_method_totals', 'existe la vista cash_session_live_method_totals');

select columns_are('public', 'cash_session_live_method_totals', array[
  'cash_session_id', 'organization_id', 'location_id', 'payment_method_id', 'method_kind',
  'method_name', 'amount', 'payments_count'
], 'cash_session_live_method_totals: columnas');

select is(
  (select c.reloptions @> array['security_invoker=true']
     from pg_catalog.pg_class c where c.oid = 'public.cash_session_live_method_totals'::regclass),
  true,
  'cash_session_live_method_totals es security_invoker'
);
select is(pg_temp.table_privs('authenticated', 'public.cash_session_live_method_totals'), array['SELECT'],
  'authenticated solo tiene SELECT sobre los totales en vivo');
select is(pg_temp.table_privs('anon', 'public.cash_session_live_method_totals'), '{}'::text[],
  'anon no tiene ningún privilegio sobre los totales en vivo');

-- ---------------------------------------------------------------------------
-- Quién ve qué
-- ---------------------------------------------------------------------------
-- El turno de KB 13 §6.2 tiene además $1.800 en efectivo de una venta anulada: no suman.
select tests.as_user('ana');
select is(
  pg_temp.totals(current_setting('tests.sl1')::uuid),
  array['Débito:2200:1', 'Efectivo:7500:2', 'Mercado Pago (QR):4000:1', 'Transferencia/Alias:6000:1'],
  'owner: una fila por medio, con el efectivo ($7.500 en 2 pagos) y sin el pago anulado'
);
select is(
  (select t.amount from public.cash_session_live_method_totals t
    where t.cash_session_id = current_setting('tests.sl1')::uuid and t.method_kind = 'cash'),
  (select b.cash_sales from public.cash_session_balances b
    where b.cash_session_id = current_setting('tests.sl1')::uuid),
  'la fila del efectivo coincide con cash_sales del esperado'
);
select is(
  pg_temp.totals(current_setting('tests.sl2')::uuid),
  array['Mercado Pago (QR):10010:1001'],
  '1.001 pagos de $10 (más que el tope de la API) son una sola fila de $10.010'
);
select is(
  (select count(*) from public.cash_session_live_method_totals t
    where t.organization_id <> current_setting('tests.org_a')::uuid),
  0::bigint,
  'owner de A: ninguna fila de otro comercio'
);

select tests.as_user('carla');
select is(
  pg_temp.totals(current_setting('tests.sl1')::uuid),
  array['Débito:2200:1', 'Efectivo:7500:2', 'Mercado Pago (QR):4000:1', 'Transferencia/Alias:6000:1'],
  'manager del local: ve también el efectivo'
);
select is(pg_temp.totals(current_setting('tests.sl2')::uuid), '{}'::text[],
  'manager de L1: no ve los totales de L2');

select tests.as_user('mario');
select is(pg_temp.totals(current_setting('tests.sl1')::uuid), '{}'::text[],
  'manager de otro local: no ve los totales de L1');

select tests.as_user('beto');
select is(
  pg_temp.totals(current_setting('tests.sl1')::uuid),
  array['Débito:2200:1', 'Mercado Pago (QR):4000:1', 'Transferencia/Alias:6000:1'],
  'employee: ve los otros medios y NO recibe la fila del efectivo'
);
select is(
  (select count(*) from public.cash_session_live_method_totals t where t.method_kind = 'cash'),
  0::bigint,
  'employee: ninguna fila de efectivo de ninguna sesión'
);

select tests.as_user('pat');
select is(
  pg_temp.totals(current_setting('tests.sl1')::uuid),
  array['Débito:2200:1', 'Efectivo:7500:2', 'Mercado Pago (QR):4000:1', 'Transferencia/Alias:6000:1'],
  'super-admin: ve todos los medios'
);

select tests.as_user('dora');
select is(pg_temp.totals(current_setting('tests.sl1')::uuid), '{}'::text[],
  'owner de otro comercio: no ve nada de A');

select tests.as_anon();
select throws_ok(
  'select * from public.cash_session_live_method_totals', '42501', null,
  'anon no puede leer los totales en vivo'
);

-- ---------------------------------------------------------------------------
-- public.cash_session_is_forgotten
-- ---------------------------------------------------------------------------
select tests.as_postgres();
select has_function('public', 'cash_session_is_forgotten', array['uuid'],
  'existe public.cash_session_is_forgotten(uuid)');
select is(
  (select p.prosecdef from pg_catalog.pg_proc p where p.oid = 'public.cash_session_is_forgotten(uuid)'::regprocedure),
  false,
  'cash_session_is_forgotten es security invoker'
);
select is(
  (select p.provolatile::text from pg_catalog.pg_proc p where p.oid = 'public.cash_session_is_forgotten(uuid)'::regprocedure),
  's',
  'cash_session_is_forgotten es stable'
);
select is(
  (select p.proconfig from pg_catalog.pg_proc p where p.oid = 'public.cash_session_is_forgotten(uuid)'::regprocedure),
  array['search_path=""'],
  'cash_session_is_forgotten tiene search_path vacío'
);
select is(
  array(select r from unnest(array['anon', 'authenticated', 'service_role']) r
         where has_function_privilege(r, 'public.cash_session_is_forgotten(uuid)', 'execute')),
  array['authenticated', 'service_role'],
  'la ejecutan authenticated y service_role, no anon'
);

select tests.as_user('beto');
select is(public.cash_session_is_forgotten(current_setting('tests.sl3')::uuid), false,
  'abierta hace 15 h 59 min: no está olvidada');
select is(
  pg_temp.hint_of(format('select public.open_cash_session(%L, 0)',
    (select s.register_id from public.cash_sessions s where s.id = current_setting('tests.sl3')::uuid))),
  'CJ-E01',
  'y open_cash_session la trata igual: CJ-E01'
);
select is(public.cash_session_is_forgotten(current_setting('tests.sl4')::uuid), true,
  'abierta hace 16 h 1 min: está olvidada');
select is(
  pg_temp.hint_of(format('select public.open_cash_session(%L, 0)',
    (select s.register_id from public.cash_sessions s where s.id = current_setting('tests.sl4')::uuid))),
  'CJ-E02',
  'y open_cash_session la trata igual: CJ-E02'
);
select is(public.cash_session_is_forgotten(current_setting('tests.sl2')::uuid), null,
  'una sesión de un local sin acceso da NULL');
select is(public.cash_session_is_forgotten(gen_random_uuid()), null,
  'una sesión inexistente da NULL');

select tests.as_user('dora');
select is(public.cash_session_is_forgotten(current_setting('tests.sl4')::uuid), null,
  'una sesión de otro comercio da NULL');

select tests.as_anon();
select throws_ok(
  format('select public.cash_session_is_forgotten(%L)', current_setting('tests.sl4')), '42501', null,
  'anon no puede consultar si una sesión está olvidada'
);

-- ---------------------------------------------------------------------------
-- Al cerrar
-- ---------------------------------------------------------------------------
select tests.as_postgres();
select tests.close_cash_session_for_tests(current_setting('tests.sl1')::uuid, 13000);
select tests.close_cash_session_for_tests(current_setting('tests.sl4')::uuid, 0);

select tests.as_user('ana');
select is(pg_temp.totals(current_setting('tests.sl1')::uuid), '{}'::text[],
  'owner: una sesión cerrada deja de aparecer en los totales en vivo');
select is(public.cash_session_is_forgotten(current_setting('tests.sl4')::uuid), false,
  'una sesión cerrada no está olvidada, por vieja que sea');
select tests.as_user('carla');
select is(pg_temp.totals(current_setting('tests.sl1')::uuid), '{}'::text[], 'manager: tampoco la ve');
select tests.as_user('beto');
select is(pg_temp.totals(current_setting('tests.sl1')::uuid), '{}'::text[], 'employee: tampoco la ve');
select tests.as_user('pat');
select is(pg_temp.totals(current_setting('tests.sl1')::uuid), '{}'::text[], 'super-admin: tampoco la ve');

-- ---------------------------------------------------------------------------
-- Escribir por la vista es imposible (sin privilegios), también para el owner
-- ---------------------------------------------------------------------------
select tests.as_user('ana');
select throws_ok(
  'delete from public.cash_session_live_method_totals', null, null,
  'no se borra nada a través de la vista'
);
select tests.as_postgres();
select is(
  (select count(*) from public.payments p where p.cash_session_id = current_setting('tests.sl2')::uuid),
  1001::bigint,
  'los pagos siguen intactos'
);
select is(private.cash_session_forgotten_after(), interval '16 hours',
  'el límite sigue viviendo en un solo lugar: 16 horas');

select * from finish();
rollback;
