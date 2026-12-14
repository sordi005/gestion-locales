-- Cajas y sesiones de caja (C-14, D3, D4, D5): tablas `cash_registers` y `cash_sessions`, la
-- "Caja 1" automática, los datos de apertura que pone la base, la sesión cerrada inmutable,
-- la RPC `open_cash_session` y sus políticas RLS. Las fixtures se arman con los helpers de
-- `tests` y NUNCA con los datos demo del seed. Corre en una transacción que se revierte.
--
-- Con RLS y SIN políticas todo se deniega, así que cada bloque arranca con los casos
-- POSITIVOS y los de aislamiento van junto con ellos.
--
-- Fixtures:
--   A (L1, L2)   ana owner · carla manager asignada a L1 · beto employee asignado solo a L1
--   B (LB)       dora owner
--   S (LS)       sol owner · seba employee asignado a LS (la organización se suspende dentro del test)
--   root         super-admin sin membresías
begin;

select plan(114);

select set_config('tests.org_a', tests.create_org('cs-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('cs-org-b')::text, true);
select set_config('tests.org_s', tests.create_org('cs-org-s')::text, true);
select set_config('tests.l1', tests.create_location(current_setting('tests.org_a')::uuid, 'L1')::text, true);
select set_config('tests.l2', tests.create_location(current_setting('tests.org_a')::uuid, 'L2')::text, true);
select set_config('tests.lb', tests.create_location(current_setting('tests.org_b')::uuid, 'LB')::text, true);
select set_config('tests.ls', tests.create_location(current_setting('tests.org_s')::uuid, 'LS')::text, true);

select set_config('tests.ana', tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner')::text, true);
select set_config('tests.carla', tests.create_user('carla', current_setting('tests.org_a')::uuid, 'manager')::text, true);
select set_config('tests.beto', tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee')::text, true);
select set_config('tests.dora', tests.create_user('dora', current_setting('tests.org_b')::uuid, 'owner')::text, true);
select set_config('tests.sol', tests.create_user('sol', current_setting('tests.org_s')::uuid, 'owner')::text, true);
select set_config('tests.seba', tests.create_user('seba', current_setting('tests.org_s')::uuid, 'employee')::text, true);
select tests.create_user('root');
select tests.make_platform_admin('root');

select tests.assign_location('carla', current_setting('tests.l1')::uuid);
select tests.assign_location('beto', current_setting('tests.l1')::uuid);
select tests.assign_location('seba', current_setting('tests.ls')::uuid);

-- Las cajas las crea el trigger del alta del local.
select set_config('tests.r1', tests.cash_register_of(current_setting('tests.l1')::uuid)::text, true);
select set_config('tests.r2', tests.cash_register_of(current_setting('tests.l2')::uuid)::text, true);
select set_config('tests.rb', tests.cash_register_of(current_setting('tests.lb')::uuid)::text, true);
select set_config('tests.rs', tests.cash_register_of(current_setting('tests.ls')::uuid)::text, true);

-- ---------------------------------------------------------------------------
-- Ayudas del archivo
-- ---------------------------------------------------------------------------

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

-- Ejecuta una sentencia y devuelve cuántas filas afectó (con RLS, tocar filas que no se
-- ven no da error: afecta 0). Corre con los permisos de quien llama.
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

-- ---------------------------------------------------------------------------
-- Cajas (`cash_registers`): "Caja 1" automática
-- ---------------------------------------------------------------------------

-- Alta de un local por el super-admin (RPC create_location).
select tests.as_user('root');
select set_config(
  'tests.l_new',
  (select id::text from public.create_location(current_setting('tests.org_a')::uuid, 'Sucursal Norte')),
  true
);
select tests.as_postgres();

select results_eq(
  format($$select r.name, r.status, r.organization_id = %L::uuid
             from public.cash_registers r where r.location_id = %L$$,
         current_setting('tests.org_a'), current_setting('tests.l_new')),
  $$values ('Caja 1'::text, 'active'::text, true)$$,
  'create_location: el local nuevo tiene exactamente una caja, "Caja 1", activa y de la organización'
);

select results_eq(
  format($$select count(*)::int from public.cash_registers r
            where r.location_id in (%L, %L, %L, %L)$$,
         current_setting('tests.l1'), current_setting('tests.l2'),
         current_setting('tests.lb'), current_setting('tests.ls')),
  $$values (4)$$,
  'INSERT directo de un local (tests.create_location): cada local tiene su caja'
);

-- Backfill: el helper que usa la migración para los locales que ya existían es idempotente.
delete from public.cash_registers where location_id = current_setting('tests.l2')::uuid;
select is(
  (select count(*)::int from public.cash_registers where location_id = current_setting('tests.l2')::uuid),
  0,
  'backfill (preparación): el local L2 quedó sin caja'
);
select private.ensure_default_cash_register(l.id) from public.locations l;
select private.ensure_default_cash_register(l.id) from public.locations l;
select results_eq(
  format($$select r.name, r.status, count(*) over ()::int
             from public.cash_registers r where r.location_id = %L$$, current_setting('tests.l2')),
  $$values ('Caja 1'::text, 'active'::text, 1)$$,
  'backfill: el local sin caja recibe su "Caja 1" y correrlo dos veces no duplica nada'
);
select set_config('tests.r2', tests.cash_register_of(current_setting('tests.l2')::uuid)::text, true);

select is_empty(
  $$select l.id from public.locations l
     where not exists (select 1 from public.cash_registers r where r.location_id = l.id)$$,
  'backfill: ningún local de la base queda sin caja'
);

-- Varias cajas por local (DD-16): Caja 2 sí, "caja 2" repetida no (sin distinguir mayúsculas).
select tests.as_user('ana');
select lives_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name)
           values (%L, %L, 'Caja 2')$$, current_setting('tests.org_a'), current_setting('tests.l1')),
  'el owner de A crea una segunda caja "Caja 2" en L1'
);
select throws_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name)
           values (%L, %L, 'caja 2')$$, current_setting('tests.org_a'), current_setting('tests.l1')),
  '23505', null,
  'el nombre repetido en el mismo local (sin distinguir mayúsculas) falla con 23505'
);
select lives_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name)
           values (%L, %L, '  Caja   2 ')$$, current_setting('tests.org_a'), current_setting('tests.l2')),
  'el mismo nombre en otro local se permite (y se normaliza el texto)'
);
select is(
  (select r.name from public.cash_registers r
    where r.location_id = current_setting('tests.l2')::uuid and r.name <> 'Caja 1'),
  'Caja 2',
  'el nombre se guarda normalizado (sin espacios de más)'
);
select tests.as_postgres();

-- CHECKs del nombre y del estado
select throws_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name)
           values (%L, %L, '   ')$$, current_setting('tests.org_a'), current_setting('tests.l1')),
  '23514', null,
  'una caja con nombre en blanco falla por el CHECK'
);
select throws_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name)
           values (%L, %L, %L)$$, current_setting('tests.org_a'), current_setting('tests.l1'), repeat('x', 61)),
  '23514', null,
  'una caja con nombre de más de 60 caracteres falla por el CHECK'
);
select throws_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name, status)
           values (%L, %L, 'Caja 9', 'rota')$$, current_setting('tests.org_a'), current_setting('tests.l1')),
  '23514', null,
  'un estado de caja que no es active ni inactive falla por el CHECK'
);
select throws_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name)
           values (%L, %L, 'Cruzada')$$, current_setting('tests.org_a'), current_setting('tests.lb')),
  '23503', null,
  'una caja de A en el local de B falla por la FK compuesta (location_id, organization_id)'
);

-- Privilegios
select is(
  pg_temp.cols('authenticated', 'public.cash_registers'::regclass, 'insert'),
  array['location_id', 'name', 'organization_id', 'status'],
  'authenticated inserta una caja solo con organization_id, location_id, name y status'
);
select is(
  pg_temp.cols('authenticated', 'public.cash_registers'::regclass, 'update'),
  array['name', 'status'],
  'authenticated actualiza una caja solo en name y status'
);
select is(
  pg_temp.table_privs('authenticated', 'public.cash_registers'::regclass),
  array['SELECT'],
  'authenticated tiene SELECT (los demás verbos van por columna) y nada de DELETE ni TRUNCATE'
);
select is(
  pg_temp.table_privs('service_role', 'public.cash_registers'::regclass),
  array['INSERT', 'SELECT', 'UPDATE'],
  'service_role tiene SELECT, INSERT y UPDATE explícitos y nada de DELETE'
);
select is(
  pg_temp.table_privs('anon', 'public.cash_registers'::regclass),
  '{}'::text[],
  'anon no tiene ningún privilegio sobre cash_registers'
);

-- Funciones de private: sin EXECUTE para la API
select is(
  array(select r from unnest(array['anon', 'authenticated', 'service_role']) r
         where has_function_privilege(r, 'private.create_default_cash_register()', 'execute')
            or has_function_privilege(r, 'private.ensure_default_cash_register(uuid)', 'execute')),
  '{}'::text[],
  'las funciones que crean la "Caja 1" no tienen EXECUTE para anon, authenticated ni service_role'
);
select is(
  (select p.prosecdef and p.proconfig = array['search_path=""']
     from pg_catalog.pg_proc p where p.oid = 'private.create_default_cash_register()'::regprocedure),
  true,
  'private.create_default_cash_register es security definer con search_path vacío'
);

-- Políticas
select tests.as_user('beto');
select results_eq(
  $$select l.name from public.cash_registers r join public.locations l on l.id = r.location_id order by 1$$,
  $$values ('L1'::text), ('L1')$$,
  'el employee asignado solo a L1 ve las cajas de L1 (Caja 1 y Caja 2) y ninguna de L2'
);
select is(
  pg_temp.affected(format($$update public.cash_registers set name = 'Renombrada' where id = %L$$, current_setting('tests.r1'))),
  0::bigint,
  'el employee de L1 actualiza el nombre de la caja de L1: afecta 0 filas'
);
select throws_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name)
           values (%L, %L, 'Caja 7')$$, current_setting('tests.org_a'), current_setting('tests.l1')),
  '42501', null,
  'el employee no crea cajas'
);
select tests.as_user('carla');
select is(
  pg_temp.affected(format($$update public.cash_registers set name = 'Renombrada' where id = %L$$, current_setting('tests.r1'))),
  0::bigint,
  'el manager tampoco renombra cajas: solo el owner'
);
select tests.as_user('ana');
select is(
  pg_temp.affected(format($$update public.cash_registers set name = 'Caja Principal' where id = %L$$, current_setting('tests.r1'))),
  1::bigint,
  'el owner renombra la caja de L1'
);
select is(
  pg_temp.affected(format($$update public.cash_registers set name = 'Caja 1' where id = %L$$, current_setting('tests.r1'))),
  1::bigint,
  'el owner le vuelve a poner "Caja 1" (las pruebas siguientes la usan por ese nombre)'
);
select is(
  pg_temp.affected(format($$update public.cash_registers set status = 'inactive' where id = %L$$, current_setting('tests.r2'))),
  1::bigint,
  'el owner desactiva una caja'
);
select is(
  (select count(*)::int from public.cash_registers where organization_id = current_setting('tests.org_a')::uuid),
  (select count(*)::int from public.cash_registers where organization_id = current_setting('tests.org_a')::uuid and location_id is not null),
  'el owner ve todas las cajas de su organización'
);
select throws_ok(
  format($$delete from public.cash_registers where id = %L$$, current_setting('tests.r1')),
  '42501', null,
  'ni el owner puede borrar una caja (sin privilegio de DELETE)'
);
select tests.as_user('root');
select is(
  pg_temp.affected(format($$update public.cash_registers set name = 'Caja Root' where id = %L$$, current_setting('tests.rb'))),
  1::bigint,
  'el super-admin renombra la caja de cualquier comercio'
);
select cmp_ok(
  (select count(*)::int from public.cash_registers), '>=', 6,
  'el super-admin ve las cajas de todos los comercios'
);
select tests.as_user('dora');
select is(
  (select count(*)::int from public.cash_registers where organization_id = current_setting('tests.org_a')::uuid),
  0,
  'el owner de B no ve ninguna caja de A'
);
select tests.as_postgres();

-- Organización suspendida (RN-TE-06): se lee pero no se escribe
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('sol');
select is(
  (select count(*)::int from public.cash_registers where location_id = current_setting('tests.ls')::uuid),
  1,
  'una organización suspendida sigue leyendo sus cajas'
);
select throws_ok(
  format($$insert into public.cash_registers (organization_id, location_id, name)
           values (%L, %L, 'Caja 2')$$, current_setting('tests.org_s'), current_setting('tests.ls')),
  '42501', null,
  'el owner de una organización suspendida no crea cajas'
);
select is(
  pg_temp.affected(format($$update public.cash_registers set name = 'X' where id = %L$$, current_setting('tests.rs'))),
  0::bigint,
  'el owner de una organización suspendida no renombra cajas'
);
select tests.as_postgres();
update public.organizations set status = 'active' where id = current_setting('tests.org_s')::uuid;

-- Aislamiento A <-> B (B necesita una sesión abierta no: alcanza con su caja)
select tests.assert_cross_tenant_denied(
  'public.cash_registers', 'ana', current_setting('tests.org_b')::uuid,
  p_insert_sql => format(
    'insert into public.cash_registers (organization_id, location_id, name) values (%L, %L, ''Cruce'')',
    current_setting('tests.org_b'), current_setting('tests.lb')),
  p_own_org => current_setting('tests.org_a')::uuid
);

-- ---------------------------------------------------------------------------
-- Sesiones (`cash_sessions`)
-- ---------------------------------------------------------------------------

-- Cajas extra para no chocar con el índice de "una abierta por caja" entre bloques.
create function pg_temp.new_register(p_location uuid, p_name text)
returns uuid
language sql
as $$
  insert into public.cash_registers (organization_id, location_id, name)
  select l.organization_id, l.id, p_name from public.locations l where l.id = p_location
  returning id;
$$;

-- Abre una sesión con un INSERT común (corren los triggers reales).
create function pg_temp.open_on(p_register uuid, p_opening numeric, p_opener uuid)
returns uuid
language sql
as $$
  insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by)
  select r.organization_id, r.location_id, r.id, p_opening, p_opener
    from public.cash_registers r where r.id = p_register
  returning id;
$$;

select set_config('tests.r1b', (select id::text from public.cash_registers
                                 where location_id = current_setting('tests.l1')::uuid and name = 'Caja 2'), true);

-- Una sola abierta por caja
select set_config('tests.s1', tests.open_cash_session(current_setting('tests.l1')::uuid, 1000, current_setting('tests.ana')::uuid)::text, true);

select results_eq(
  format($$select status, opened_by = %L::uuid, opening_float, opened_at is not null,
                  previous_session_id is null, opening_expected is null, opening_difference is null
             from public.cash_sessions where id = %L$$, current_setting('tests.ana'), current_setting('tests.s1')),
  $$values ('open'::text, true, 1000.00::numeric, true, true, true, true)$$,
  'la primera sesión de la caja queda abierta y sin previous_session_id, opening_expected ni opening_difference'
);
select throws_ok(
  format($$select pg_temp.open_on(%L::uuid, 5, %L::uuid)$$, current_setting('tests.r1'), current_setting('tests.ana')),
  '23505', null,
  'dos sesiones open para la misma caja: la segunda falla con 23505'
);
select lives_ok(
  format($$select pg_temp.open_on(%L::uuid, 5000, %L::uuid)$$, current_setting('tests.r1b'), current_setting('tests.ana')),
  'otra caja del mismo local puede tener su propia sesión abierta'
);
select results_eq(
  format($$select previous_session_id is null, opening_expected is null, opening_difference is null
             from public.cash_sessions where register_id = %L$$, current_setting('tests.r1b')),
  $$values (true, true, true)$$,
  'primera sesión de la caja con $5.000: previous_session_id, opening_expected y opening_difference son NULL'
);

-- FKs compuestas: ni la caja de otro local ni la de otro comercio
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
           values (%L, %L, %L, 0)$$, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.r2')),
  '23503', null,
  'una sesión con location_id L1 y la caja de L2 falla por la FK compuesta'
);
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
           values (%L, %L, %L, 0)$$, current_setting('tests.org_b'), current_setting('tests.l2'), current_setting('tests.r2')),
  '23503', null,
  'una sesión de B con el local y la caja de A falla por la FK compuesta'
);

-- CHECKs
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
           values (%L, %L, %L, -1)$$, current_setting('tests.org_a'), current_setting('tests.l2'), current_setting('tests.r2')),
  '23514', null,
  'opening_float negativo falla por el CHECK'
);
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, status)
           values (%L, %L, %L, 0, 'closed')$$, current_setting('tests.org_a'), current_setting('tests.l2'), current_setting('tests.r2')),
  '23514', null,
  'insertar una sesión closed sin closed_at falla por el CHECK'
);
select throws_ok(
  format($$update public.cash_sessions set status = 'closed' where id = %L$$, current_setting('tests.s1')),
  '23514', null,
  'pasar a closed una sesión sin closed_at ni closed_by falla por el CHECK'
);
select throws_ok(
  format($$update public.cash_sessions set closed_at = now() where id = %L$$, current_setting('tests.s1')),
  '23514', null,
  'una sesión open con columnas de cierre llenas falla por el CHECK'
);
select throws_ok(
  format($$update public.cash_sessions
              set status = 'closed', closed_at = now(), closed_by = opened_by, close_kind = 'counted'
            where id = %L$$, current_setting('tests.s1')),
  '23514', null,
  'un cierre counted sin expected_cash, counted_cash ni cash_difference falla por el CHECK'
);
select throws_ok(
  format($$update public.cash_sessions
              set status = 'closed', closed_at = now(), closed_by = opened_by
            where id = %L$$, current_setting('tests.s1')),
  '23514', null,
  'un cierre sin close_kind falla por el CHECK'
);
select throws_ok(
  format($$update public.cash_sessions set close_kind = 'otro' where id = %L$$, current_setting('tests.s1')),
  '23514', null,
  'un close_kind que no es counted ni forced falla por el CHECK'
);

-- Diferencia entre turnos (RN-CJ-03): con valor, cero, negativa, NULL sin cierre anterior y tras un forzado
select tests.close_cash_session_for_tests(current_setting('tests.s1')::uuid, 18000);
select set_config('tests.s2', pg_temp.open_on(current_setting('tests.r1')::uuid, 20000, current_setting('tests.ana')::uuid)::text, true);
select results_eq(
  format($$select previous_session_id = %L::uuid, opening_expected, opening_difference
             from public.cash_sessions where id = %L$$, current_setting('tests.s1'), current_setting('tests.s2')),
  $$values (true, 18000.00::numeric, 2000.00::numeric)$$,
  'la última sesión cerrada contó $18.000 y se abre con $20.000: esperado 18000 y diferencia 2000'
);
select tests.close_cash_session_for_tests(current_setting('tests.s2')::uuid, 20000);
select set_config('tests.s3', pg_temp.open_on(current_setting('tests.r1')::uuid, 20000, current_setting('tests.ana')::uuid)::text, true);
select results_eq(
  format($$select previous_session_id = %L::uuid, opening_expected, opening_difference
             from public.cash_sessions where id = %L$$, current_setting('tests.s2'), current_setting('tests.s3')),
  $$values (true, 20000.00::numeric, 0.00::numeric)$$,
  'se abre con el mismo monto que contó el cierre anterior: diferencia 0'
);
select tests.close_cash_session_for_tests(current_setting('tests.s3')::uuid, 20000);
select set_config('tests.s4', pg_temp.open_on(current_setting('tests.r1')::uuid, 0, current_setting('tests.ana')::uuid)::text, true);
select results_eq(
  format($$select previous_session_id = %L::uuid, opening_expected, opening_difference
             from public.cash_sessions where id = %L$$, current_setting('tests.s3'), current_setting('tests.s4')),
  $$values (true, 20000.00::numeric, -20000.00::numeric)$$,
  'abrir con $0 después de un cierre de $20.000: diferencia -20000'
);
-- Cierre forzado (lo escribe C-54): la sesión siguiente no tiene esperado
update public.cash_sessions
   set status = 'closed', closed_at = clock_timestamp(), closed_by = opened_by, close_kind = 'forced'
 where id = current_setting('tests.s4')::uuid;
select set_config('tests.s5', pg_temp.open_on(current_setting('tests.r1')::uuid, 700, current_setting('tests.ana')::uuid)::text, true);
select results_eq(
  format($$select previous_session_id = %L::uuid, opening_expected is null, opening_difference is null
             from public.cash_sessions where id = %L$$, current_setting('tests.s4'), current_setting('tests.s5')),
  $$values (true, true, true)$$,
  'tras un cierre forzado la sesión nueva tiene previous_session_id pero opening_expected y opening_difference NULL'
);
-- Aunque el INSERT traiga valores inventados, la base los pisa; y solo mira la misma caja
do $$
declare
  v_id uuid;
begin
  insert into public.cash_sessions
    (organization_id, location_id, register_id, opening_float,
     previous_session_id, opening_expected, opening_difference)
  select r.organization_id, r.location_id, r.id, 100,
         current_setting('tests.s1')::uuid, 999, 999
    from public.cash_registers r where r.id = current_setting('tests.r2')::uuid
  returning id into v_id;
  perform set_config('tests.s_x', v_id::text, true);
end;
$$;
select results_eq(
  format($$select previous_session_id is null, opening_expected is null, opening_difference is null
             from public.cash_sessions where id = %L$$, current_setting('tests.s_x')),
  $$values (true, true, true)$$,
  'la base pisa previous_session_id, opening_expected y opening_difference que vengan en el INSERT (y no mira otras cajas)'
);

-- Sesión cerrada inmutable (RN-CJ-11)
select throws_ok(
  format($$update public.cash_sessions set counted_cash = 1 where id = %L$$, current_setting('tests.s1')),
  '55000', null,
  'una sesión cerrada no cambia su counted_cash'
);
select throws_ok(
  format($$update public.cash_sessions
              set status = 'open', closed_at = null, closed_by = null, close_kind = null,
                  expected_cash = null, counted_cash = null, cash_difference = null
            where id = %L$$, current_setting('tests.s1')),
  '55000', null,
  'una sesión cerrada no se reabre'
);
select throws_ok(
  format($$update public.cash_sessions set opening_float = 5 where id = %L$$, current_setting('tests.s5')),
  '55000', null,
  'el monto inicial de una sesión abierta no se cambia'
);
select throws_ok(
  format($$update public.cash_sessions set opened_by = %L where id = %L$$, current_setting('tests.beto'), current_setting('tests.s5')),
  '55000', null,
  'quién abrió la sesión no se cambia'
);
select throws_ok(
  format($$update public.cash_sessions set opened_at = now() - interval '1 hour' where id = %L$$, current_setting('tests.s5')),
  '55000', null,
  'cuándo se abrió la sesión no se cambia'
);
select throws_ok(
  format($$update public.cash_sessions set register_id = %L where id = %L$$, current_setting('tests.r1b'), current_setting('tests.s5')),
  '55000', null,
  'la caja de la sesión no se cambia'
);
select throws_ok(
  format($$update public.cash_sessions set opening_expected = 1, opening_difference = 1 where id = %L$$, current_setting('tests.s5')),
  '55000', null,
  'los datos de apertura calculados no se cambian'
);
select throws_ok(
  format($$update public.cash_sessions set previous_session_id = %L where id = %L$$, current_setting('tests.s1'), current_setting('tests.s5')),
  '55000', null,
  'la sesión anterior no se cambia'
);
-- Privilegios por columna
select is(
  pg_temp.cols('authenticated', 'public.cash_sessions'::regclass, 'insert'),
  array['location_id', 'opening_float', 'organization_id', 'register_id'],
  'authenticated inserta una sesión solo con organization_id, location_id, register_id y opening_float'
);
select is(
  pg_temp.cols('authenticated', 'public.cash_sessions'::regclass, 'update'),
  '{}'::text[],
  'authenticated no actualiza ninguna columna de cash_sessions en este change'
);
select is(
  pg_temp.table_privs('authenticated', 'public.cash_sessions'::regclass),
  array['SELECT'],
  'authenticated solo tiene SELECT sobre cash_sessions (sin UPDATE, DELETE ni TRUNCATE)'
);
select is(
  pg_temp.table_privs('service_role', 'public.cash_sessions'::regclass),
  array['INSERT', 'SELECT', 'UPDATE'],
  'service_role tiene SELECT, INSERT y UPDATE explícitos y nada de DELETE'
);
select is(
  pg_temp.table_privs('anon', 'public.cash_sessions'::regclass),
  '{}'::text[],
  'anon no tiene ningún privilegio sobre cash_sessions'
);

-- Funciones de private
select is(
  array(select r from unnest(array['anon', 'authenticated', 'service_role']) r
         where has_function_privilege(r, 'private.prepare_cash_session_opening()', 'execute')
            or has_function_privilege(r, 'private.guard_cash_session_update()', 'execute')),
  '{}'::text[],
  'los triggers de apertura e inmutabilidad no tienen EXECUTE para la API'
);
select is(
  (select p.prosecdef and p.proconfig = array['search_path=""']
     from pg_catalog.pg_proc p where p.oid = 'private.prepare_cash_session_opening()'::regprocedure),
  true,
  'private.prepare_cash_session_opening es security definer con search_path vacío'
);
select is(
  (select p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""']
     from pg_catalog.pg_proc p where p.oid = 'private.session_is_open(uuid)'::regprocedure),
  true,
  'private.session_is_open es security definer, stable y con search_path vacío'
);
select is(
  array(select r from unnest(array['anon', 'authenticated', 'service_role']) r
         where has_function_privilege(r, 'private.session_is_open(uuid)', 'execute')),
  array['authenticated', 'service_role'],
  'private.session_is_open: EXECUTE solo para authenticated y service_role'
);
select results_eq(
  format($$select private.session_is_open(%L::uuid), private.session_is_open(%L::uuid),
                  private.session_is_open('00000000-0000-0000-0000-0000000000ff'::uuid)$$,
         current_setting('tests.s5'), current_setting('tests.s1')),
  $$values (true, false, false)$$,
  'session_is_open: true para una sesión open, false para una closed y false para un uuid inexistente'
);

-- Políticas de lectura e inserción
select tests.as_user('beto');
select results_eq(
  format($$select count(*)::int from public.cash_sessions where location_id = %L$$, current_setting('tests.l2')),
  $$values (0)$$,
  'el employee asignado solo a L1 no ve las sesiones de L2'
);
select cmp_ok(
  (select count(*)::int from public.cash_sessions where location_id = current_setting('tests.l1')::uuid),
  '>=', 5,
  'el employee de L1 ve las sesiones de L1'
);
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
           values (%L, %L, %L, 100)$$, current_setting('tests.org_a'), current_setting('tests.l2'), current_setting('tests.r2')),
  '42501', null,
  'el employee asignado solo a L1 no abre una sesión en la caja de L2'
);
select tests.as_postgres();
select tests.close_cash_session_for_tests(current_setting('tests.s5')::uuid, 650);
select tests.as_user('beto');
select lives_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
           values (%L, %L, %L, 600)$$, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.r1')),
  'el employee de L1 abre una sesión en la caja de L1'
);
select results_eq(
  format($$select opened_by = %L::uuid, status, previous_session_id = %L::uuid, opening_expected, opening_difference
             from public.cash_sessions where register_id = %L and status = 'open'$$,
         current_setting('tests.beto'), current_setting('tests.s5'), current_setting('tests.r1')),
  $$values (true, 'open'::text, true, 650.00::numeric, -50.00::numeric)$$,
  'la sesión del employee queda a su nombre y la base le completa el esperado del cierre anterior (aunque no sea suyo)'
);
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by)
           values (%L, %L, %L, 1, %L)$$, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.r1b'), current_setting('tests.ana')),
  '42501', null,
  'el cliente no puede indicar opened_by (sin privilegio sobre la columna)'
);
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_at)
           values (%L, %L, %L, 1, now() - interval '1 day')$$, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.r1b')),
  '42501', null,
  'el cliente no puede indicar opened_at'
);
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opening_expected)
           values (%L, %L, %L, 1, 1)$$, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.r1b')),
  '42501', null,
  'el cliente no puede indicar opening_expected'
);
select throws_ok(
  format($$update public.cash_sessions set opening_float = 1 where id = %L$$, current_setting('tests.s5')),
  '42501', null,
  'authenticated no hace UPDATE sobre cash_sessions (sin privilegio)'
);
select throws_ok(
  format($$delete from public.cash_sessions where id = %L$$, current_setting('tests.s5')),
  '42501', null,
  'authenticated no hace DELETE sobre cash_sessions (sin privilegio)'
);
select tests.as_user('ana');
select throws_ok(
  format($$update public.cash_sessions set opening_float = 1 where id = %L$$, current_setting('tests.s5')),
  '42501', null,
  'ni el owner de A modifica una sesión (sin privilegio de UPDATE)'
);
select throws_ok(
  format($$delete from public.cash_sessions where id = %L$$, current_setting('tests.s5')),
  '42501', null,
  'ni el owner de A borra una sesión (sin privilegio de DELETE)'
);
-- Caja inactiva: no se abre (la política mira private.cash_register_is_active)
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
           values (%L, %L, %L, 100)$$, current_setting('tests.org_a'), current_setting('tests.l2'), current_setting('tests.r2')),
  '42501', null,
  'el owner no abre una sesión en una caja inactiva'
);
select set_config('tests.r1c', pg_temp.new_register(current_setting('tests.l1')::uuid, 'Caja 3')::text, true);
select tests.as_user('carla');
select lives_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
           values (%L, %L, %L, 10)$$, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.r1c')),
  'el manager de L1 abre una sesión en otra caja de L1'
);
select tests.as_postgres();

-- Organización suspendida
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('seba');
select throws_ok(
  format($$insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
           values (%L, %L, %L, 100)$$, current_setting('tests.org_s'), current_setting('tests.ls'), current_setting('tests.rs')),
  '42501', null,
  'con la organización suspendida no se abre ninguna sesión'
);
select tests.as_postgres();
update public.organizations set status = 'active' where id = current_setting('tests.org_s')::uuid;

-- Aislamiento A <-> B
select tests.open_cash_session(current_setting('tests.lb')::uuid, 100, current_setting('tests.dora')::uuid);
select tests.assert_cross_tenant_denied(
  'public.cash_sessions', 'ana', current_setting('tests.org_b')::uuid,
  p_insert_sql => format(
    'insert into public.cash_sessions (organization_id, location_id, register_id, opening_float) values (%L, %L, %L, 1)',
    current_setting('tests.org_b'), current_setting('tests.lb'), current_setting('tests.rb')),
  p_own_org => current_setting('tests.org_a')::uuid
);

-- ---------------------------------------------------------------------------
-- RPC open_cash_session (D5)
-- ---------------------------------------------------------------------------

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

-- Sesión abierta con una hora vieja (INSERT común como postgres).
create function pg_temp.open_old(p_register uuid, p_opened_at timestamptz, p_opener uuid)
returns uuid
language sql
as $$
  insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by, opened_at)
  select r.organization_id, r.location_id, r.id, 100, p_opener, p_opened_at
    from public.cash_registers r where r.id = p_register
  returning id;
$$;

select set_config('tests.r4', pg_temp.new_register(current_setting('tests.l1')::uuid, 'Caja 4')::text, true);
select set_config('tests.r5', pg_temp.new_register(current_setting('tests.l1')::uuid, 'Caja 5')::text, true);
select set_config('tests.r6', pg_temp.new_register(current_setting('tests.l1')::uuid, 'Caja 6')::text, true);
select set_config('tests.r7', pg_temp.new_register(current_setting('tests.l1')::uuid, 'Caja 7')::text, true);
select set_config('tests.r8', pg_temp.new_register(current_setting('tests.l1')::uuid, 'Caja 8')::text, true);
select set_config('tests.r9', pg_temp.new_register(current_setting('tests.l1')::uuid, 'Caja 9')::text, true);
select set_config('tests.r10', pg_temp.new_register(current_setting('tests.l1')::uuid, 'Caja 10')::text, true);

-- Apertura normal
select tests.as_user('beto');
select results_eq(
  format($$select status, opening_float, opened_by = %L::uuid, register_id = %L::uuid, location_id = %L::uuid
             from public.open_cash_session(%L, 20000)$$,
         current_setting('tests.beto'), current_setting('tests.r4'), current_setting('tests.l1'), current_setting('tests.r4')),
  $$values ('open'::text, 20000.00::numeric, true, true, true)$$,
  'open_cash_session: el employee de L1 abre la caja con $20.000 y la sesión queda a su nombre'
);
select tests.as_postgres();
select is(
  (select count(*)::int from public.cash_sessions where register_id = current_setting('tests.r4')::uuid and status = 'open'),
  1,
  'open_cash_session: quedó una sesión abierta en la caja'
);

-- CJ-E01: ya hay una abierta (cambio de turno sin cerrar), también justo en el límite
select set_config('tests.s_e01', pg_temp.open_old(current_setting('tests.r5')::uuid, now() - interval '6 hours', current_setting('tests.ana')::uuid)::text, true);
select set_config('tests.s_edge', pg_temp.open_old(current_setting('tests.r6')::uuid, now() - interval '15 hours 59 minutes', current_setting('tests.ana')::uuid)::text, true);
select tests.as_user('beto');
select set_config('tests.err_e01', array_to_string(pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.r5'))), '|'), true);
select set_config('tests.err_edge', array_to_string(pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.r6'))), '|'), true);
select tests.as_postgres();
select is(
  split_part(current_setting('tests.err_e01'), '|', 1) || '|' || split_part(current_setting('tests.err_e01'), '|', 3) || '|' || split_part(current_setting('tests.err_e01'), '|', 4),
  '55000|CJ-E01|' || current_setting('tests.s_e01'),
  'CJ-E01: con una sesión abierta hace 6 horas falla con 55000, hint CJ-E01 y el id de esa sesión en el detail'
);
select ok(
  split_part(current_setting('tests.err_e01'), '|', 2) like 'Ya hay una caja abierta%',
  'CJ-E01: el mensaje está en español'
);
select is(
  split_part(current_setting('tests.err_edge'), '|', 3),
  'CJ-E01',
  'justo en el límite (15 h 59 min) sigue siendo CJ-E01, no CJ-E02'
);
select results_eq(
  format($$select status, count(*) over ()::int from public.cash_sessions where register_id = %L$$, current_setting('tests.r5')),
  $$values ('open'::text, 1)$$,
  'CJ-E01: la sesión abierta sigue open y no se creó otra'
);

-- CJ-E02: sesión olvidada (más de 16 horas)
select set_config('tests.s_e02', pg_temp.open_old(current_setting('tests.r7')::uuid, now() - interval '16 hours 1 minute', current_setting('tests.ana')::uuid)::text, true);
select tests.as_user('beto');
select set_config('tests.err_e02', array_to_string(pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.r7'))), '|'), true);
select tests.as_postgres();
select is(
  split_part(current_setting('tests.err_e02'), '|', 1) || '|' || split_part(current_setting('tests.err_e02'), '|', 3) || '|' || split_part(current_setting('tests.err_e02'), '|', 4),
  '55000|CJ-E02|' || current_setting('tests.s_e02'),
  'CJ-E02: con una sesión abierta hace 16 h 1 min falla con 55000, hint CJ-E02 y el id de la sesión olvidada'
);
select is(
  split_part(current_setting('tests.err_e02'), '|', 2),
  'Hay una caja abierta desde el '
    || (select to_char(opened_at at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI')
          from public.cash_sessions where id = current_setting('tests.s_e02')::uuid)
    || ' por ana: contala y cerrala antes de abrir otra',
  'CJ-E02: el mensaje nombra cuándo se abrió (hora del local) y quién la abrió'
);
update public.locations set timezone = 'UTC' where id = current_setting('tests.l1')::uuid;
select tests.as_user('beto');
select set_config('tests.err_e02', array_to_string(pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.r7'))), '|'), true);
select tests.as_postgres();
update public.locations set timezone = null where id = current_setting('tests.l1')::uuid;
select ok(
  split_part(current_setting('tests.err_e02'), '|', 2)
    like '%' || (select to_char(opened_at at time zone 'UTC', 'DD/MM/YYYY HH24:MI')
                   from public.cash_sessions where id = current_setting('tests.s_e02')::uuid) || '%',
  'CJ-E02: la fecha del mensaje usa la zona horaria del local cuando tiene una'
);

-- CJ-E03: monto inválido
select tests.as_user('beto');
select is(
  (select array_agg(
            coalesce((pg_temp.try(format($$select public.open_cash_session(%L, %s)$$, current_setting('tests.r8'), v)))[1], 'sin error')
            || '/' ||
            coalesce((pg_temp.try(format($$select public.open_cash_session(%L, %s)$$, current_setting('tests.r8'), v)))[3], '-')
            order by v)
     from unnest(array['null', '-1', '100.005', '1000000000000', '''NaN''']) v),
  array['22023/CJ-E03', '22023/CJ-E03', '22023/CJ-E03', '22023/CJ-E03', '22023/CJ-E03'],
  'CJ-E03: NULL, -1, 100.005, un monto que no entra en numeric(14,2) y NaN fallan con 22023 y hint CJ-E03'
);
select tests.as_postgres();
select is(
  (select count(*)::int from public.cash_sessions where register_id = current_setting('tests.r8')::uuid),
  0,
  'CJ-E03: no se creó ninguna sesión'
);
select tests.as_user('beto');
select lives_ok(
  format($$select public.open_cash_session(%L, 100.50)$$, current_setting('tests.r8')),
  'un monto con 2 decimales es válido'
);
select tests.as_postgres();

-- Caja desactivada, caja de otro comercio y caja inexistente
select tests.as_user('ana');
select is(
  (pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.r2'))))[1],
  '55000',
  'caja desactivada: falla con 55000'
);
select tests.as_postgres();
select is(
  (select count(*)::int from public.cash_sessions where register_id = current_setting('tests.r2')::uuid),
  1,
  'caja desactivada: no se creó una sesión nueva (solo está la que armó el test del trigger de apertura)'
);
select tests.as_user('dora');
select is(
  (pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.r1'))))[1],
  'P0002',
  'caja de otro comercio: falla con P0002, como si no existiera'
);
select is(
  (pg_temp.try($$select public.open_cash_session('00000000-0000-0000-0000-0000000000ff', 100)$$))[1],
  'P0002',
  'caja inexistente: falla con P0002'
);
select tests.as_user('beto');
select is(
  (pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.r2'))))[1],
  'P0002',
  'caja de un local al que el employee no tiene acceso: P0002'
);
select tests.as_postgres();

-- Organización suspendida
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('seba');
select is(
  (pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.rs'))))[1],
  '42501',
  'organización suspendida: la apertura falla con 42501'
);
select tests.as_postgres();
update public.organizations set status = 'active' where id = current_setting('tests.org_s')::uuid;

-- Apertura que trae la diferencia entre turnos
do $$
declare
  v_id uuid := pg_temp.open_on(current_setting('tests.r10')::uuid, 0, current_setting('tests.ana')::uuid);
begin
  update public.cash_sessions
     set status = 'closed', closed_at = now(), closed_by = opened_by, close_kind = 'counted',
         expected_cash = 18000, counted_cash = 18000, cash_difference = 0
   where id = v_id;
end;
$$;
select tests.as_user('beto');
select results_eq(
  format($$select opening_expected, opening_difference from public.open_cash_session(%L, 20000)$$, current_setting('tests.r10')),
  $$values (18000.00::numeric, 2000.00::numeric)$$,
  'open_cash_session devuelve la sesión con el esperado del cierre anterior y la diferencia entre turnos'
);
select tests.as_postgres();

-- Choque con el índice único (otra apertura ganó en el mismo instante) = CJ-E01
create function public._fixture_race() returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() = 1 then
    insert into public.cash_sessions (organization_id, location_id, register_id, opening_float)
    values (new.organization_id, new.location_id, new.register_id, 1);
  end if;
  return new;
end;
$$;
create trigger aaa_fixture_race before insert on public.cash_sessions
  for each row execute function public._fixture_race();
select tests.as_user('beto');
select set_config('tests.err_race', array_to_string(pg_temp.try(format($$select public.open_cash_session(%L, 100)$$, current_setting('tests.r9'))), '|'), true);
select tests.as_postgres();
drop trigger aaa_fixture_race on public.cash_sessions;
-- (en la prueba la sesión "ganadora" se deshace junto con el bloque, así que el detail va vacío;
-- con una apertura real de otra transacción trae su id)
select is(
  split_part(current_setting('tests.err_race'), '|', 1) || '|' || split_part(current_setting('tests.err_race'), '|', 3),
  '55000|CJ-E01',
  'choque con el índice único: se traduce al mismo error CJ-E01 (55000)'
);
select is(
  (select count(*)::int from public.cash_sessions where register_id = current_setting('tests.r9')::uuid),
  0,
  'choque con el índice único: no queda ninguna sesión a medias'
);

-- Privilegios y definición de la RPC
select is(
  array(select r from unnest(array['anon', 'authenticated', 'service_role']) r
         where has_function_privilege(r, 'public.open_cash_session(uuid, numeric)', 'execute')),
  array['authenticated', 'service_role'],
  'open_cash_session: EXECUTE para authenticated y service_role, no para anon'
);
select is(
  (select not p.prosecdef and p.proconfig = array['search_path=""']
     from pg_catalog.pg_proc p where p.oid = 'public.open_cash_session(uuid, numeric)'::regprocedure),
  true,
  'open_cash_session es security invoker con search_path vacío'
);
select is(
  private.cash_session_forgotten_after(),
  interval '16 hours',
  'private.cash_session_forgotten_after() devuelve 16 horas'
);
select is(
  (select p.provolatile = 'i' from pg_catalog.pg_proc p where p.oid = 'private.cash_session_forgotten_after()'::regprocedure),
  true,
  'private.cash_session_forgotten_after() es immutable'
);
select is(
  array(select r from unnest(array['anon', 'authenticated', 'service_role']) r
         where has_function_privilege(r, 'private.cash_session_forgotten_after()', 'execute')),
  array['authenticated', 'service_role'],
  'private.cash_session_forgotten_after: EXECUTE solo para authenticated y service_role'
);

select * from finish();

rollback;
