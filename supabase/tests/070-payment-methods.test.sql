-- Medios de pago (`payment_methods`, C-15, D1): los 7 medios de cada comercio, un solo efectivo
-- siempre activo, quién los configura y aislamiento entre comercios. Las fixtures se arman con
-- los helpers de `tests` y NUNCA con los datos demo del seed. Corre en una transacción que se
-- revierte.
--
-- Fixtures:
--   A   ana owner · carla manager · beto employee
--   B   dora owner
--   S   sol owner (la organización se suspende dentro del test)
--   root  super-admin sin membresías
begin;

select plan(49);

select set_config('tests.org_a', tests.create_org('pm-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('pm-org-b')::text, true);
select set_config('tests.org_s', tests.create_org('pm-org-s')::text, true);
select tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner');
select tests.create_user('carla', current_setting('tests.org_a')::uuid, 'manager');
select tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee');
select tests.create_user('dora', current_setting('tests.org_b')::uuid, 'owner');
select tests.create_user('sol', current_setting('tests.org_s')::uuid, 'owner');
select tests.create_user('root');
select tests.make_platform_admin('root');

-- Ayudas del archivo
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

-- INSERT de un medio (columnas que puede escribir el owner).
create function pg_temp.new_method(p_org text, p_name text, p_kind text, p_active boolean default true, p_requires boolean default false, p_sort int default 8)
returns text
language sql
as $$
  select format(
    'insert into public.payment_methods (organization_id, name, kind, is_active, requires_reference, sort_order) values (%L, %L, %L, %L, %L, %L)',
    current_setting('tests.' || p_org), p_name, p_kind, p_active, p_requires, p_sort);
$$;

-- ---------------------------------------------------------------------------
-- Alta automática: los mismos 7 medios por cualquier camino
-- ---------------------------------------------------------------------------

select tests.as_user('root');
select set_config('tests.org_new', (public.create_organization('Kiosco Nuevo', 'pm-org-new')).id::text, true);
select tests.as_postgres();

select results_eq(
  format($$select sort_order, name, kind, is_active, requires_reference
             from public.payment_methods where organization_id = %L order by sort_order$$,
         current_setting('tests.org_new')),
  $$values (1, 'Efectivo'::text,        'cash'::text,    true, false),
           (2, 'Transferencia/Alias',   'bank_transfer', true, false),
           (3, 'Mercado Pago (QR)',     'qr_wallet',     true, false),
           (4, 'Débito',                'debit_card',    true, false),
           (5, 'Crédito',               'credit_card',   true, false),
           (6, 'Otro',                  'other',         true, false),
           (7, 'Fiado (libreta)',       'other',         true, false)$$,
  'create_organization: el comercio nace con sus 7 medios, activos, sin referencia obligatoria y en orden'
);
select results_eq(
  format($$select name, kind, sort_order from public.payment_methods where organization_id = %L order by sort_order$$,
         current_setting('tests.org_a')),
  format($$select name, kind, sort_order from public.payment_methods where organization_id = %L order by sort_order$$,
         current_setting('tests.org_new')),
  'INSERT directo de una organización: los mismos 7 medios'
);
select private.ensure_default_payment_methods(current_setting('tests.org_a')::uuid);
select is(
  (select count(*)::int from public.payment_methods where organization_id = current_setting('tests.org_a')::uuid),
  7,
  'repetir el alta de medios no crea ninguno'
);
delete from public.payment_methods where organization_id = current_setting('tests.org_new')::uuid;
select private.ensure_default_payment_methods(o.id) from public.organizations o;
select is(
  (select count(*)::int from public.payment_methods where organization_id = current_setting('tests.org_new')::uuid),
  7,
  'backfill: un comercio sin medios recibe los 7'
);
select is_empty(
  $$select o.id from public.organizations o
     where not exists (select 1 from public.payment_methods m where m.organization_id = o.id and m.kind = 'cash')$$,
  'ningún comercio de la base queda sin efectivo'
);
select is(
  array(select r || ' ' || f
          from unnest(array['anon', 'authenticated', 'service_role']) r,
               unnest(array['private.ensure_default_payment_methods(uuid)',
                            'private.create_default_payment_methods()',
                            'private.normalize_payment_method_text()']) f
         where has_function_privilege(r, f, 'execute')),
  '{}'::text[],
  'las funciones del alta de medios no tienen EXECUTE para la API'
);
select tests.as_user('ana');
select throws_ok(
  format('select private.ensure_default_payment_methods(%L)', current_setting('tests.org_a')),
  '42501', null,
  'authenticated recibe 42501 si llama a la función del alta'
);
select tests.as_postgres();

-- ---------------------------------------------------------------------------
-- Modelo
-- ---------------------------------------------------------------------------

select throws_ok(pg_temp.new_method('org_a', 'mercado pago (qr)', 'qr_wallet'), '23505', null,
  'un nombre repetido sin distinguir mayúsculas falla con 23505');
select lives_ok(pg_temp.new_method('org_a', '  Cuenta   DNI ', 'qr_wallet', true, true, 3),
  'se crea un medio con referencia obligatoria y un sort_order repetido');
select is(
  (select count(*)::int from public.payment_methods
    where organization_id = current_setting('tests.org_a')::uuid and name = 'Cuenta DNI' and requires_reference),
  1, 'el nombre se guarda normalizado');
select throws_ok(pg_temp.new_method('org_a', 'Cripto', 'crypto'), '23514',
  'new row for relation "payment_methods" violates check constraint "payment_methods_kind_check"',
  'un tipo desconocido falla por el CHECK');
select throws_ok(pg_temp.new_method('org_a', '   ', 'other'), '23514', null, 'un nombre en blanco falla');
select throws_ok(pg_temp.new_method('org_a', repeat('x', 61), 'other'), '23514', null, 'un nombre de 61 caracteres falla');
select lives_ok(pg_temp.new_method('org_a', repeat('x', 60), 'other'), 'un nombre de 60 caracteres entra');
select throws_ok(pg_temp.new_method('org_a', 'Orden cero', 'other', true, false, 0), '23514',
  'new row for relation "payment_methods" violates check constraint "payment_methods_sort_order_check"',
  'sort_order 0 falla por el CHECK');

-- Un solo efectivo, siempre activo
select throws_ok(pg_temp.new_method('org_a', 'Efectivo 2', 'cash'), '23505', null,
  'un segundo efectivo activo falla por el índice único');
select throws_ok(pg_temp.new_method('org_a', 'Efectivo 2', 'cash', false), '23514',
  'new row for relation "payment_methods" violates check constraint "payment_methods_cash_is_active_check"',
  'un segundo efectivo inactivo falla por el CHECK');

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------

select is(pg_temp.cols('authenticated', 'public.payment_methods', 'insert'),
  array['is_active', 'kind', 'name', 'organization_id', 'requires_reference', 'sort_order'],
  'authenticated inserta solo las columnas del alta');
select is(pg_temp.cols('authenticated', 'public.payment_methods', 'update'),
  array['is_active', 'name', 'requires_reference', 'sort_order'],
  'authenticated actualiza nombre, activo, orden y referencia, nunca kind');
select is(pg_temp.table_privs('authenticated', 'public.payment_methods'), array['SELECT'],
  'authenticated solo tiene SELECT a nivel de tabla');
select is(pg_temp.table_privs('service_role', 'public.payment_methods'), array['INSERT', 'SELECT', 'UPDATE'],
  'service_role tiene SELECT, INSERT y UPDATE, sin DELETE');
select is(pg_temp.table_privs('anon', 'public.payment_methods'), '{}'::text[], 'anon no tiene privilegios');

-- ---------------------------------------------------------------------------
-- El owner configura
-- ---------------------------------------------------------------------------

select tests.as_user('ana');
select lives_ok(pg_temp.new_method('org_a', 'MODO', 'qr_wallet'), 'el owner crea un medio');
select is(
  (select created_by from public.payment_methods where name = 'MODO'),
  tests.get_user_id('ana'), 'created_by es el owner');
select is(
  pg_temp.affected($$update public.payment_methods set is_active = false, sort_order = 20, requires_reference = true where name = 'Fiado (libreta)' and organization_id = current_setting('tests.org_a')::uuid$$),
  1::bigint, 'el owner que no fía desactiva "Fiado (libreta)"');
select is(
  pg_temp.affected($$update public.payment_methods set name = 'Contado', sort_order = 2 where kind = 'cash'$$),
  1::bigint, 'el owner renombra y reordena el efectivo');
select is((select name from public.payment_methods where kind = 'cash'), 'Contado', 'el efectivo queda con el nombre nuevo');
select throws_ok($$update public.payment_methods set is_active = false where kind = 'cash'$$, '23514',
  'new row for relation "payment_methods" violates check constraint "payment_methods_cash_is_active_check"',
  'el owner no puede desactivar el efectivo');
select throws_ok($$update public.payment_methods set requires_reference = true where kind = 'cash'$$, '23514',
  'new row for relation "payment_methods" violates check constraint "payment_methods_cash_no_reference_check"',
  'el efectivo no puede exigir referencia');
select throws_ok(pg_temp.new_method('org_a', 'Efectivo 2', 'cash'), '23505', null, 'el owner no crea otro efectivo');
select throws_ok($$update public.payment_methods set kind = 'other' where name = 'MODO'$$, '42501', null,
  'el owner no puede cambiar el tipo');
select throws_ok($$delete from public.payment_methods where name = 'MODO'$$, '42501', null, 'el owner no puede borrar');

-- ---------------------------------------------------------------------------
-- manager y employee leen, no configuran
-- ---------------------------------------------------------------------------

select tests.as_user('carla');
select cmp_ok((select count(*)::int from public.payment_methods), '>=', 7, 'el manager lee los medios');
select throws_ok(pg_temp.new_method('org_a', 'Del manager', 'other'), '42501', null, 'el manager no crea medios');
select is(pg_temp.affected($$update public.payment_methods set name = 'X' where name = 'MODO'$$), 0::bigint,
  'el manager no renombra medios (0 filas)');
select tests.as_user('beto');
select cmp_ok((select count(*)::int from public.payment_methods), '>=', 7, 'el employee lee los medios');
select throws_ok(pg_temp.new_method('org_a', 'Del employee', 'other'), '42501', null, 'el employee no crea medios');
select is(pg_temp.affected($$update public.payment_methods set name = 'X' where name = 'MODO'$$), 0::bigint,
  'el employee no renombra medios (0 filas)');

-- El super-admin lee y no configura
select tests.as_user('root');
select cmp_ok(
  (select count(distinct organization_id)::int from public.payment_methods
    where organization_id in (current_setting('tests.org_a')::uuid, current_setting('tests.org_b')::uuid)),
  '=', 2, 'el super-admin lee los medios de todos los comercios');
select throws_ok(pg_temp.new_method('org_a', 'Del admin', 'other'), '42501', null, 'el super-admin no crea medios');

-- anon
select tests.as_anon();
select throws_ok('select * from public.payment_methods', '42501', null, 'anon no lee los medios');

-- Organización suspendida: lee y no escribe
select tests.as_postgres();
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('sol');
select is((select count(*)::int from public.payment_methods), 7, 'un comercio suspendido sigue leyendo sus medios');
select throws_ok(pg_temp.new_method('org_s', 'Nuevo', 'other'), '42501', null, 'un comercio suspendido no crea medios');
select is(pg_temp.affected($$update public.payment_methods set sort_order = 9$$), 0::bigint,
  'un comercio suspendido no cambia medios (0 filas)');

-- Miembro deshabilitado
select tests.as_postgres();
update public.memberships set status = 'disabled' where user_id = tests.get_user_id('beto');
select tests.as_user('beto');
select is((select count(*)::int from public.payment_methods), 0, 'un miembro deshabilitado no ve los medios');

-- ---------------------------------------------------------------------------
-- Índices y aislamiento A <-> B
-- ---------------------------------------------------------------------------

select tests.as_postgres();
select has_index('public', 'payment_methods', 'payment_methods_one_active_cash_key', array['organization_id'],
  'índice único parcial de un solo efectivo activo');
select col_not_null('public', 'payment_methods', 'organization_id', 'organization_id es NOT NULL');
select col_type_is('public', 'payment_methods', 'created_at', 'timestamp with time zone', 'created_at es timestamptz');
select tests.assert_cross_tenant_denied(
  'public.payment_methods', 'ana', current_setting('tests.org_b')::uuid,
  p_insert_sql => pg_temp.new_method('org_b', 'Cruce', 'other'),
  p_own_org => current_setting('tests.org_a')::uuid
);

select * from finish();

rollback;
