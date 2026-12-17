-- Efectivo esperado (C-17, D1 y D2): una sola fórmula en `private.cash_session_breakdown` y la
-- vista `cash_session_balances`, que la muestra en vivo solo a owner/manager del local y al
-- super-admin (el employee cuenta a ciegas: DD-15, DD-38, DD-40).
-- Las fixtures se arman con los helpers de `tests` y NUNCA con los datos demo del seed.
-- Corre en una transacción que se revierte.
--
-- Fixtures:
--   A (L1, L2)   ana owner · carla manager asignada solo a L1 · beto employee asignado a L1
--   B (LB)       dora owner
--   pat          super-admin, sin membresía
--   Sesiones     sL1 abierta en L1 con el turno de KB 13 §6.2 (esperado $13.000)
--                sL2 abierta en L2 con el mismo turno (para anular y devolver)
--                sB abierta en LB ($1.000, sin actividad)
begin;

select plan(32);

select set_config('tests.org_a', tests.create_org('cb-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('cb-org-b')::text, true);
select set_config('tests.l1', tests.create_location(current_setting('tests.org_a')::uuid, 'L1')::text, true);
select set_config('tests.l2', tests.create_location(current_setting('tests.org_a')::uuid, 'L2')::text, true);
select set_config('tests.lb', tests.create_location(current_setting('tests.org_b')::uuid, 'LB')::text, true);

select set_config('tests.ana', tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner')::text, true);
select set_config('tests.carla', tests.create_user('carla', current_setting('tests.org_a')::uuid, 'manager')::text, true);
select set_config('tests.beto', tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee')::text, true);
select set_config('tests.dora', tests.create_user('dora', current_setting('tests.org_b')::uuid, 'owner')::text, true);
select tests.create_user('pat');
select tests.make_platform_admin('pat');

select tests.assign_location('carla', current_setting('tests.l1')::uuid);
select tests.assign_location('beto', current_setting('tests.l1')::uuid);

select set_config('tests.sl1', tests.open_cash_session(current_setting('tests.l1')::uuid, 20000, current_setting('tests.beto')::uuid)::text, true);
select set_config('tests.sl2', tests.open_cash_session(current_setting('tests.l2')::uuid, 20000)::text, true);
select set_config('tests.sb', tests.open_cash_session(current_setting('tests.lb')::uuid, 1000)::text, true);
select set_config('tests.shift1', tests.load_example_shift(current_setting('tests.sl1')::uuid)::text, true);
select set_config('tests.shift2', tests.load_example_shift(current_setting('tests.sl2')::uuid)::text, true);

create function pg_temp.breakdown(p_session uuid)
returns numeric[]
language sql
as $$
  select array[b.cash_sales, b.deposits, b.expenses, b.supplier_payments, b.withdrawals, b.refunds, b.expected_cash]
    from private.cash_session_breakdown(p_session) b;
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

-- ---------------------------------------------------------------------------
-- private.cash_session_breakdown (D1)
-- ---------------------------------------------------------------------------
select has_function('private', 'cash_session_breakdown', array['uuid'],
  'existe private.cash_session_breakdown(uuid)');

select is(
  (select p.prosecdef from pg_catalog.pg_proc p where p.oid = 'private.cash_session_breakdown(uuid)'::regprocedure),
  false,
  'cash_session_breakdown es security invoker: ve lo que ve quien la llama'
);

select is(
  (select p.provolatile from pg_catalog.pg_proc p where p.oid = 'private.cash_session_breakdown(uuid)'::regprocedure),
  's',
  'cash_session_breakdown es stable'
);

-- [cash_sales, deposits, expenses, supplier_payments, withdrawals, refunds, expected_cash]
-- El turno tiene dos pagos en efectivo y cuatro movimientos a la vez: un join entre pagos y
-- movimientos multiplicaría filas y daría otro número.
select is(
  pg_temp.breakdown(current_setting('tests.sl1')::uuid),
  array[7500, 2000, 1500, 10000, 5000, 0, 13000]::numeric[],
  'turno de KB 13 §6.2: ventas en efectivo $7.500 (lo aplicado, sin la anulada) y esperado $13.000'
);

select is(
  pg_temp.breakdown(current_setting('tests.sb')::uuid),
  array[0, 0, 0, 0, 0, 0, 1000]::numeric[],
  'sesión sin actividad: todo en 0 y el esperado es el monto inicial'
);

select is(
  pg_temp.breakdown(gen_random_uuid()),
  null::numeric[],
  'sesión inexistente: sin filas'
);

-- Anular el gasto de sL2: deja de restar.
update public.cash_movements set status = 'voided', void_reason = 'Cargado dos veces'
 where id = (current_setting('tests.shift2')::jsonb ->> 'expense')::uuid;

select is(
  pg_temp.breakdown(current_setting('tests.sl2')::uuid),
  array[7500, 2000, 0, 10000, 5000, 0, 14500]::numeric[],
  'un movimiento anulado no cuenta: sin el gasto, el esperado es $14.500'
);

-- Una devolución de $800 (de la venta anulada) baja el esperado.
insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, sale_id)
values (current_setting('tests.org_a')::uuid, current_setting('tests.l2')::uuid, current_setting('tests.sl2')::uuid,
        'refund', 800, (current_setting('tests.shift2')::jsonb ->> 'voided_sale')::uuid);

select is(
  pg_temp.breakdown(current_setting('tests.sl2')::uuid),
  array[7500, 2000, 0, 10000, 5000, 800, 13700]::numeric[],
  'una devolución de $800 baja el esperado $800'
);

-- Esperado negativo: abrir con $1.000 y retirar $1.500.
-- (LB ya tiene su caja abierta: se arma en otra caja del local.)
do $$
declare
  v_register uuid;
  v_session uuid;
begin
  insert into public.cash_registers (organization_id, location_id, name)
  values (current_setting('tests.org_b')::uuid, current_setting('tests.lb')::uuid, 'Caja 2')
  returning id into v_register;
  insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by)
  values (current_setting('tests.org_b')::uuid, current_setting('tests.lb')::uuid, v_register, 1000,
          current_setting('tests.dora')::uuid)
  returning id into v_session;
  insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount)
  values (current_setting('tests.org_b')::uuid, current_setting('tests.lb')::uuid, v_session, 'withdrawal', 1500);
  perform set_config('tests.sneg', v_session::text, true);
end;
$$;

select is(
  (select b.expected_cash from private.cash_session_breakdown(current_setting('tests.sneg')::uuid) b),
  -500::numeric,
  'el esperado puede ser negativo: abrir con $1.000 y retirar $1.500 da −$500'
);

select is(
  has_function_privilege('anon', 'private.cash_session_breakdown(uuid)', 'execute'),
  false,
  'anon no ejecuta cash_session_breakdown'
);

select is(
  has_function_privilege('authenticated', 'private.cash_session_breakdown(uuid)', 'execute'),
  true,
  'authenticated ejecuta cash_session_breakdown (la vista es security_invoker)'
);

-- ---------------------------------------------------------------------------
-- public.cash_session_balances (D2)
-- ---------------------------------------------------------------------------
select has_view('public', 'cash_session_balances', 'existe la vista public.cash_session_balances');

select columns_are('public', 'cash_session_balances', array[
  'cash_session_id', 'organization_id', 'location_id', 'opening_float', 'cash_sales', 'deposits',
  'expenses', 'supplier_payments', 'withdrawals', 'refunds', 'expected_cash'
], 'cash_session_balances: columnas de la sesión y del desglose');

select is(
  (select c.reloptions @> array['security_invoker=true']
     from pg_catalog.pg_class c where c.oid = 'public.cash_session_balances'::regclass),
  true,
  'cash_session_balances es security_invoker'
);

select is(pg_temp.table_privs('authenticated', 'public.cash_session_balances'), array['SELECT'],
  'authenticated solo tiene SELECT sobre la vista');
select is(pg_temp.table_privs('anon', 'public.cash_session_balances'), '{}'::text[],
  'anon no tiene ningún privilegio sobre la vista');

-- El dueño ve las abiertas de sus locales con su esperado.
select tests.as_user('ana');
select is(
  (select array_agg(b.cash_session_id order by b.cash_session_id) from public.cash_session_balances b),
  (select array_agg(x order by x) from unnest(array[current_setting('tests.sl1')::uuid, current_setting('tests.sl2')::uuid]) x),
  'owner: ve una fila por cada sesión abierta de sus locales'
);
select is(
  (select b.expected_cash from public.cash_session_balances b where b.cash_session_id = current_setting('tests.sl1')::uuid),
  13000::numeric,
  'owner: el esperado de L1 es $13.000'
);
select is(
  (select array[b.cash_sales, b.opening_float] from public.cash_session_balances b
    where b.cash_session_id = current_setting('tests.sl1')::uuid),
  array[7500, 20000]::numeric[],
  'owner: la vista trae el desglose y el monto inicial'
);

-- El encargado asignado solo a L1 no ve L2.
select tests.as_user('carla');
select is(
  (select array_agg(b.cash_session_id) from public.cash_session_balances b),
  array[current_setting('tests.sl1')::uuid],
  'manager de L1: ve solo la caja de L1'
);

-- El empleado no ve el esperado en vivo, aunque ve la sesión.
select tests.as_user('beto');
select is((select count(*) from public.cash_session_balances), 0::bigint,
  'employee: 0 filas en cash_session_balances (arqueo ciego)');
select is(
  (select count(*) from public.cash_sessions s where s.id = current_setting('tests.sl1')::uuid),
  1::bigint,
  'employee: sigue viendo su sesión abierta en cash_sessions'
);

-- El super-admin ve todas.
select tests.as_user('pat');
select is(
  (select count(*) from public.cash_session_balances b
    where b.organization_id in (current_setting('tests.org_a')::uuid, current_setting('tests.org_b')::uuid)),
  4::bigint,
  'super-admin: ve las sesiones abiertas de todos los comercios'
);

-- Aislamiento entre comercios.
select tests.as_user('dora');
select is(
  (select count(*) from public.cash_session_balances b where b.organization_id = current_setting('tests.org_a')::uuid),
  0::bigint,
  'owner de B: no ve ninguna fila de A'
);
select is(
  (select count(*) from public.cash_session_balances b where b.organization_id = current_setting('tests.org_b')::uuid),
  2::bigint,
  'owner de B: ve sus dos sesiones abiertas'
);
select is(
  (select b.expected_cash from public.cash_session_balances b where b.cash_session_id = current_setting('tests.sneg')::uuid),
  -500::numeric,
  'owner de B: el esperado negativo también se ve'
);

-- La vista no se escribe: no es actualizable (55000) y authenticated tampoco tiene el privilegio.
select throws_ok(
  $$insert into public.cash_session_balances (cash_session_id) values (gen_random_uuid())$$,
  '55000',
  null,
  'owner: no puede insertar en la vista'
);
select throws_ok(
  $$update public.cash_session_balances set expected_cash = 0$$,
  '55000',
  null,
  'owner: no puede actualizar la vista'
);

select tests.as_anon();
select throws_ok(
  $$select count(*) from public.cash_session_balances$$,
  '42501',
  null,
  'anon: no puede leer la vista'
);

-- Una caja cerrada deja de aparecer para todos.
select tests.as_postgres();
select tests.close_cash_session_for_tests(current_setting('tests.sl2')::uuid, 13700);

select tests.as_user('ana');
select is(
  (select array_agg(b.cash_session_id) from public.cash_session_balances b),
  array[current_setting('tests.sl1')::uuid],
  'owner: la sesión cerrada ya no aparece en la vista'
);
select tests.as_user('pat');
select is(
  (select count(*) from public.cash_session_balances b where b.cash_session_id = current_setting('tests.sl2')::uuid),
  0::bigint,
  'super-admin: la sesión cerrada tampoco aparece'
);

-- Sin sesión de usuario (postgres, sin claims) no hay rol en el local: 0 filas.
select tests.as_postgres();
select is((select count(*) from public.cash_session_balances), 0::bigint,
  'sin usuario: la vista no devuelve filas');

select * from finish();
rollback;
