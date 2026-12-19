-- Ventas (`sales`, `sale_items`, `fiscal_documents`, C-15): número correlativo que pone la base,
-- venta solo con la caja abierta, líneas congeladas, venta sellada e inmutable, transición a
-- anulada y aislamiento entre comercios y entre locales. Las sumas que se verifican al confirmar
-- están en 072. Las fixtures se arman con los helpers de `tests` y NUNCA con los datos demo del
-- seed. Corre en una transacción que se revierte.
--
-- Varias ventas de este archivo no tienen líneas ni pagos: las restricciones diferidas no llegan
-- a correr porque el archivo nunca confirma la transacción.
--
-- Fixtures:
--   A (L1, L2)   ana owner · carla manager asignada a L1 · beto employee asignado solo a L1
--   B (LB)       dora owner
--   S (LS)       sol owner · seba employee asignado a LS (la organización se suspende dentro del test)
--   root         super-admin sin membresías
--   Sesiones     sl1 abierta en L1 · sc1 CERRADA en L1 (otra caja) · sl2 en L2 · sb en LB · ss en LS
begin;

select plan(150);

select set_config('tests.org_a', tests.create_org('sa-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('sa-org-b')::text, true);
select set_config('tests.org_s', tests.create_org('sa-org-s')::text, true);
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

select set_config('tests.sl1', tests.open_cash_session(current_setting('tests.l1')::uuid, 1000)::text, true);
select set_config('tests.sl2', tests.open_cash_session(current_setting('tests.l2')::uuid, 1000)::text, true);
select set_config('tests.sb', tests.open_cash_session(current_setting('tests.lb')::uuid, 1000)::text, true);
select set_config('tests.ss', tests.open_cash_session(current_setting('tests.ls')::uuid, 1000)::text, true);
do $$
declare
  v_register uuid;
  v_session uuid;
begin
  insert into public.cash_registers (organization_id, location_id, name)
  values (current_setting('tests.org_a')::uuid, current_setting('tests.l1')::uuid, 'Caja 2')
  returning id into v_register;
  insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by)
  values (current_setting('tests.org_a')::uuid, current_setting('tests.l1')::uuid, v_register, 0,
          current_setting('tests.ana')::uuid)
  returning id into v_session;
  perform set_config('tests.sc1', v_session::text, true);
  perform tests.close_cash_session_for_tests(v_session, 0);
end;
$$;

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

-- "sqlstate|hint" del error de una sentencia, o NULL si no falló.
create function pg_temp.err(p_sql text)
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
    return sqlstate || '|' || v_hint;
end;
$$;

-- INSERT de una venta con las columnas que puede escribir un usuario. p_org, p_loc y p_session
-- son los nombres cortos de las fixtures (`org_a`, `l1`, `sl1`).
create function pg_temp.sale_sql(p_org text, p_loc text, p_session text, p_id uuid default gen_random_uuid(), p_total numeric default 1000)
returns text
language sql
as $$
  select format(
    'insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total) values (%L, %L, %L, %L, now(), %L)',
    p_id, current_setting('tests.' || p_org), current_setting('tests.' || p_loc),
    current_setting('tests.' || p_session), p_total);
$$;

-- Venta suelta (sin líneas ni pagos) hecha como postgres, a nombre del beto; devuelve su id.
create function pg_temp.sale(p_org text, p_loc text, p_session text, p_created_at timestamptz default now(), p_sold_at timestamptz default now())
returns uuid
language sql
as $$
  insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_at, created_by)
  values (gen_random_uuid(), current_setting('tests.' || p_org)::uuid, current_setting('tests.' || p_loc)::uuid,
          current_setting('tests.' || p_session)::uuid, p_sold_at, 1000, p_created_at, current_setting('tests.beto')::uuid)
  returning id;
$$;

create function pg_temp.last_number(p_loc text)
returns int
language sql
as $$
  select last_sale_number from public.locations where id = current_setting('tests.' || p_loc)::uuid;
$$;

-- ---------------------------------------------------------------------------
-- Modelo de `sales`
-- ---------------------------------------------------------------------------

select col_type_is('public', 'sales', 'total', 'numeric(14,2)', 'sales.total es numeric(14,2)');
select col_type_is('public', 'sales', c, 'timestamp with time zone', 'sales.' || c || ' es timestamptz')
  from unnest(array['sold_at', 'created_at', 'voided_at']) c;
select col_not_null('public', 'sales', c, 'sales.' || c || ' es NOT NULL')
  from unnest(array['organization_id', 'location_id', 'cash_session_id', 'sale_number', 'sold_at', 'total',
                    'status', 'origin', 'late_sync', 'created_at', 'created_by']) c;
select col_hasnt_default('public', 'sales', 'id', 'sales.id no tiene DEFAULT: lo genera el cliente');

select throws_ok(
  pg_temp.sale_sql('org_a', 'l1', 'sl1'), '23502', null,
  'una venta sin autor falla (postgres, sin sesión ni created_by)');
select is(pg_temp.last_number('l1'), 0, 'la venta fallida no avanzó el contador');

-- ---------------------------------------------------------------------------
-- Número correlativo por local
-- ---------------------------------------------------------------------------

select tests.as_user('beto');
select lives_ok(pg_temp.sale_sql('org_a', 'l1', 'sl1', '00000000-0000-4000-8000-000000000001'),
  'el employee vende en su local');
select results_eq(
  $$select sale_number, status, origin, late_sync, created_by, total, voided_at is null
      from public.sales where id = '00000000-0000-4000-8000-000000000001'$$,
  format($$values (1, 'completed'::text, 'online'::text, false, %L::uuid, 1000.00::numeric(14,2), true)$$, current_setting('tests.beto')),
  'la venta nace completed con el número 1, a nombre de quien vendió');
select throws_ok(
  format('update public.locations set last_sale_number = 50 where id = %L', current_setting('tests.l1')),
  '42501', null, 'el employee no puede tocar el contador');
select throws_ok(pg_temp.sale_sql('org_a', 'l1', 'sl1', '00000000-0000-4000-8000-000000000001'), '23505', null,
  'un id repetido falla con 23505');
select throws_ok(pg_temp.sale_sql('org_a', 'l1', 'sl1', gen_random_uuid(), 0), '23514',
  'new row for relation "sales" violates check constraint "sales_total_check"', 'un total de $ 0 falla por el CHECK');
select tests.as_postgres();
select is(pg_temp.last_number('l1'), 1, 'el id repetido no avanzó el contador');

insert into public.sales (id, organization_id, location_id, cash_session_id, sale_number, sold_at, total, created_by)
values ('00000000-0000-4000-8000-000000000002', current_setting('tests.org_a')::uuid, current_setting('tests.l1')::uuid,
        current_setting('tests.sl1')::uuid, 77, now(), 500, current_setting('tests.ana')::uuid);
select is((select sale_number from public.sales where id = '00000000-0000-4000-8000-000000000002'), 2,
  'sin saltos después de las fallidas, e ignora el número recibido (77)');
select pg_temp.sale('org_a', 'l2', 'sl2');
select results_eq(
  format('select sale_number from public.sales where location_id = %L', current_setting('tests.l2')),
  'values (1)', 'cada local tiene su propia numeración');
select is(pg_temp.last_number('l1'), 2, 'el contador del local queda en el último número');
select is_empty(
  format($$select 1 from public.audit_events where action = 'locations.update' and entity_id in (%L, %L)$$,
         current_setting('tests.l1'), current_setting('tests.l2')),
  'vender no llena la auditoría de locales');

-- ---------------------------------------------------------------------------
-- Vender exige la caja abierta y del mismo local
-- ---------------------------------------------------------------------------

select is(pg_temp.err(format(
  $$insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by)
    values (gen_random_uuid(), %L, %L, %L, now(), 100, %L)$$,
  current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sc1'), current_setting('tests.ana'))),
  '55000|VT-E06', 'postgres no vende en una caja cerrada (VT-E06)');
select is(pg_temp.err(format(
  $$insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by)
    values (gen_random_uuid(), %L, %L, gen_random_uuid(), now(), 100, %L)$$,
  current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.ana'))),
  '55000|VT-E06', 'una sesión inexistente también da VT-E06');
select throws_ok(format(
  $$insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by)
    values (gen_random_uuid(), %L, %L, %L, now(), 100, %L)$$,
  current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl2'), current_setting('tests.ana')),
  '23503', null, 'una venta de L1 con la caja de L2 falla por la FK compuesta');
select tests.as_user('beto');
select is(pg_temp.err(pg_temp.sale_sql('org_a', 'l1', 'sc1')), '55000|VT-E06',
  'el employee no vende en una caja cerrada (VT-E06)');
select throws_ok(pg_temp.sale_sql('org_a', 'l1', 'sc1'), '55000',
  'La caja no está abierta: no se pueden registrar ventas', 'el mensaje está en español');
select tests.as_postgres();
select is(pg_temp.last_number('l1'), 2, 'las ventas rechazadas no consumen números');

-- ---------------------------------------------------------------------------
-- Privilegios y acceso a `sales`
-- ---------------------------------------------------------------------------

select is(pg_temp.cols('authenticated', 'public.sales', 'insert'),
  array['cash_session_id', 'device_sold_at', 'id', 'location_id', 'organization_id', 'sold_at', 'total'],
  'authenticated inserta solo las siete columnas de la venta');
select is(pg_temp.cols('authenticated', 'public.sales', 'update'),
  array['status', 'void_reason', 'voided_in_session_id'],
  'authenticated solo tiene UPDATE de las columnas de la anulación');
select is(pg_temp.table_privs('authenticated', 'public.sales'), array['SELECT'], 'authenticated: SELECT, sin DELETE ni TRUNCATE');
select is(pg_temp.table_privs('service_role', 'public.sales'), array['INSERT', 'SELECT', 'UPDATE'], 'service_role: sin DELETE');
select is(pg_temp.table_privs('anon', 'public.sales'), '{}'::text[], 'anon no tiene privilegios sobre sales');
select is(
  array(select r || ' ' || p.proname
          from unnest(array['anon', 'authenticated', 'service_role']) r, pg_catalog.pg_proc p
         where p.pronamespace = 'private'::regnamespace
           and p.proname ~ '(sale|payment)'
           and has_function_privilege(r, p.oid, 'execute')
         order by 1),
  array['authenticated check_sale_payload_shape', 'authenticated find_registered_sale'],
  'de las funciones internas de ventas o pagos, la API solo ejecuta las dos de apoyo de register_sale (C-16)');

select tests.as_user('beto');
select throws_ok(
  format($$insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by)
           values (gen_random_uuid(), %L, %L, %L, now(), 100, %L)$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1'), current_setting('tests.ana')),
  '42501', null, 'el employee no vende a nombre de otro');
select is((select count(*)::int from public.sales), 2, 'el employee de L1 ve las ventas de L1 y ninguna de L2');
select throws_ok(pg_temp.sale_sql('org_a', 'l2', 'sl2'), '42501', null, 'el employee de L1 no vende en L2');
select throws_ok('delete from public.sales', '42501', null, 'authenticated no borra ventas');
select tests.as_user('carla');
select is((select count(*)::int from public.sales), 2, 'el manager de L1 ve solo las de L1');
select lives_ok(pg_temp.sale_sql('org_a', 'l1', 'sl1'), 'el manager vende');
select tests.as_user('ana');
select is((select count(*)::int from public.sales), 4, 'el owner ve las ventas de todos sus locales');
select is(
  pg_temp.affected($$update public.sales set status = 'voided', void_reason = 'Prueba' where id = '00000000-0000-4000-8000-000000000001'$$),
  0::bigint, 'todavía nadie anula por la API: el owner no cambia ninguna fila');
select tests.as_user('root');
select is((select count(*)::int from public.sales where organization_id = current_setting('tests.org_a')::uuid), 4,
  'el super-admin lee las ventas');
select throws_ok(pg_temp.sale_sql('org_a', 'l1', 'sl1'), '42501', null, 'el super-admin no vende');
select tests.as_anon();
select throws_ok('select * from public.sales', '42501', null, 'anon no lee ventas');

select tests.as_user('seba');
select lives_ok(pg_temp.sale_sql('org_s', 'ls', 'ss'), 'con el comercio activo, seba vende');
select tests.as_postgres();
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('seba');
select throws_ok(pg_temp.sale_sql('org_s', 'ls', 'ss'), '42501', null, 'con el comercio suspendido no se vende');
select is((select count(*)::int from public.sales), 1, 'y las ventas se siguen leyendo');
select tests.as_postgres();

-- ---------------------------------------------------------------------------
-- fiscal_documents: lugar reservado
-- ---------------------------------------------------------------------------

insert into public.fiscal_documents (organization_id, location_id, sale_id, doc_type, status)
values (current_setting('tests.org_a')::uuid, current_setting('tests.l1')::uuid, '00000000-0000-4000-8000-000000000001', 'B', 'pending');
insert into public.fiscal_documents (organization_id, location_id)
values (current_setting('tests.org_b')::uuid, current_setting('tests.lb')::uuid);
select throws_ok(
  format($$insert into public.fiscal_documents (organization_id, location_id, status) values (%L, %L, 'otro')$$,
         current_setting('tests.org_a'), current_setting('tests.l1')),
  '23514', null, 'un estado fiscal desconocido falla por el CHECK');
select throws_ok(
  format($$insert into public.fiscal_documents (organization_id, location_id, sale_id) values (%L, %L, '00000000-0000-4000-8000-000000000001')$$,
         current_setting('tests.org_b'), current_setting('tests.lb')),
  '23503', null, 'un documento no apunta a la venta de otro comercio');
select throws_ok(
  format($$insert into public.fiscal_documents (organization_id, location_id, related_document_id)
           select %L, %L, id from public.fiscal_documents where organization_id = %L$$,
         current_setting('tests.org_b'), current_setting('tests.lb'), current_setting('tests.org_a')),
  '23503', null, 'un documento no se relaciona con el de otro comercio');
select is(pg_temp.table_privs(r, 'public.fiscal_documents'), array['SELECT'], r || ' solo lee fiscal_documents')
  from unnest(array['authenticated', 'service_role']) r;
select is(pg_temp.cols(r, 'public.fiscal_documents', v), '{}'::text[], r || ' no tiene ' || v || ' en fiscal_documents')
  from unnest(array['authenticated', 'service_role']) r, unnest(array['insert', 'update']) v;
select tests.as_user('ana');
select throws_ok(
  format($$insert into public.fiscal_documents (organization_id, location_id) values (%L, %L)$$,
         current_setting('tests.org_a'), current_setting('tests.l1')),
  '42501', null, 'ni el owner escribe documentos fiscales');
select is((select count(*)::int from public.fiscal_documents), 1, 'el owner lee los de su comercio');
select tests.as_user('carla');
select is((select count(*)::int from public.fiscal_documents), 1, 'el manager del local los lee');
select tests.as_user('beto');
select is((select count(*)::int from public.fiscal_documents), 0, 'el employee no los ve');
select tests.as_postgres();

-- Aislamiento A <-> B. La sesión de B está abierta: el rechazo lo da RLS, no el trigger.
select pg_temp.sale('org_b', 'lb', 'sb');
select tests.assert_cross_tenant_denied(
  'public.sales', 'ana', current_setting('tests.org_b')::uuid,
  p_insert_sql => pg_temp.sale_sql('org_b', 'lb', 'sb'),
  p_own_org => current_setting('tests.org_a')::uuid
);
select tests.assert_cross_tenant_denied(
  'public.fiscal_documents', 'ana', current_setting('tests.org_b')::uuid,
  p_insert_sql => format('insert into public.fiscal_documents (organization_id, location_id) values (%L, %L)',
                         current_setting('tests.org_b'), current_setting('tests.lb')),
  p_own_org => current_setting('tests.org_a')::uuid
);

-- ---------------------------------------------------------------------------
-- Líneas (`sale_items`): modelo
-- ---------------------------------------------------------------------------

select set_config('tests.cat_a', tests.create_category(current_setting('tests.org_a')::uuid, 'Golosinas')::text, true);
select set_config('tests.cat_b', tests.create_category(current_setting('tests.org_b')::uuid, 'Golosinas')::text, true);
select set_config('tests.prod_a', tests.create_product(current_setting('tests.org_a')::uuid, 'Alfajor', 1500)::text, true);
select set_config('tests.prod_b', tests.create_product(current_setting('tests.org_b')::uuid, 'Alfajor', 1500)::text, true);
select set_config('tests.sale', pg_temp.sale('org_a', 'l1', 'sl1', now(), '2026-12-01 10:00:00-03')::text, true);
select set_config('tests.sale_b', pg_temp.sale('org_b', 'lb', 'sb')::text, true);
-- Venta registrada en otra transacción: created_at anterior a now().
select set_config('tests.old_sale', pg_temp.sale('org_a', 'l1', 'sl1', now() - interval '1 minute')::text, true);

-- INSERT de una línea de producto válida de la venta `tests.sale`, con los cambios que se pasen.
create function pg_temp.item_sql(p_changes jsonb default '{}')
returns text
language sql
as $$
  select format('insert into public.sale_items (%s) values (%s)',
                string_agg(quote_ident(key), ', '), string_agg(quote_nullable(value), ', '))
    from jsonb_each_text(jsonb_build_object(
      'organization_id', current_setting('tests.org_a'),
      'location_id', current_setting('tests.l1'),
      'sale_id', current_setting('tests.sale'),
      'line_no', 1,
      'item_type', 'product',
      'product_id', current_setting('tests.prod_a'),
      'description', 'Alfajor',
      'category_id', current_setting('tests.cat_a'),
      'quantity', 1,
      'unit_price', 1500,
      'price_source', 'catalog',
      'list_price', 1500,
      'unit_cost', 900,
      'cost_basis', 'reference_cost'
    ) || p_changes);
$$;

-- Lo que cambia de una línea de producto a una manual.
create function pg_temp.manual_sql(p_changes jsonb default '{}')
returns text
language sql
as $$
  select pg_temp.item_sql('{"item_type": "manual", "product_id": null, "category_id": null, "price_source": null,
                            "list_price": null, "unit_cost": null, "cost_basis": "none", "description": "Fotocopias"}'::jsonb || p_changes);
$$;

select col_type_is('public', 'sale_items', c, 'numeric(14,2)', 'sale_items.' || c || ' es numeric(14,2)')
  from unnest(array['unit_price', 'list_price', 'line_total', 'unit_cost']) c;
select col_type_is('public', 'sale_items', 'quantity', 'numeric(12,3)', 'sale_items.quantity es numeric(12,3)');
select col_type_is('public', 'sale_items', 'sold_at', 'timestamp with time zone', 'sale_items.sold_at es timestamptz');
select col_hasnt_default('public', 'sale_items', 'price_source', 'price_source no tiene DEFAULT: un olvido no queda tapado');
select col_hasnt_default('public', 'sale_items', 'cost_basis', 'cost_basis no tiene DEFAULT');

select lives_ok(pg_temp.item_sql('{"quantity": 2, "sold_at": "2020-01-01T00:00:00Z", "description": "  Alfajor   triple "}'),
  'una línea de producto completa se guarda');
select results_eq(
  format('select line_total, sold_at, description from public.sale_items where sale_id = %L and line_no = 1', current_setting('tests.sale')),
  $$values (3000.00::numeric(14,2), '2026-12-01 10:00:00-03'::timestamptz, 'Alfajor triple'::text)$$,
  'la base calcula el total de la línea, copia la hora de la venta (pisa la recibida) y normaliza el nombre');
select lives_ok(pg_temp.item_sql('{"line_no": 2, "quantity": 0.333, "unit_price": 1000.50}'), 'una línea por peso se guarda');
select is((select line_total from public.sale_items where sale_id = current_setting('tests.sale')::uuid and line_no = 2), 333.17,
  '0,333 kg a $ 1.000,50 son $ 333,17');
select lives_ok(pg_temp.manual_sql('{"line_no": 3, "quantity": 3, "unit_price": 100}'), 'una línea manual se guarda');
select lives_ok(pg_temp.item_sql('{"line_no": 4, "price_source": "set_at_sale", "list_price": null}'),
  'un precio puesto en el mostrador, sin precio de catálogo, se guarda');
select lives_ok(pg_temp.item_sql('{"line_no": 5, "unit_cost": null, "cost_basis": "none", "category_id": null}'),
  'un producto sin costo ni categoría se guarda');
select lives_ok(pg_temp.item_sql(jsonb_build_object('line_no', 6, 'description', repeat('x', 200))), 'un nombre de 200 caracteres entra');
select lives_ok(pg_temp.item_sql('{"line_no": 7, "unit_price": 0}'), 'un precio de $ 0 no lo rechaza la base (D10)');

select throws_ok(pg_temp.item_sql('{"line_no": 1}'), '23505', null, 'un line_no repetido en la venta falla con 23505');
select throws_ok(pg_temp.item_sql('{"line_no": 90}'::jsonb || c.changes::jsonb), '23514',
    format('new row for relation "sale_items" violates check constraint "%s"', c.con), c.descr)
  from (values
    ('{"line_no": 0}',                  'sale_items_line_no_check',           'line_no 0 falla'),
    ('{"quantity": 0}',                 'sale_items_quantity_check',          'cantidad 0 falla'),
    ('{"unit_price": -1}',              'sale_items_unit_price_check',        'precio negativo falla'),
    ('{"list_price": -1}',              'sale_items_list_price_check',        'precio de lista negativo falla'),
    ('{"unit_cost": -1}',               'sale_items_unit_cost_check',         'costo negativo falla'),
    ('{"item_type": "combo"}',          'sale_items_item_type_check',         'un tipo de línea desconocido falla'),
    ('{"description": "  "}',           'sale_items_description_not_blank',   'un nombre en blanco falla'),
    ('{"product_id": null}',            'sale_items_product_check',           'product sin product_id falla'),
    ('{"price_source": null}',          'sale_items_product_check',           'product sin price_source falla'),
    ('{"price_source": "otro"}',        'sale_items_price_source_check',      'un origen de precio desconocido falla'),
    ('{"cost_basis": "otro"}',          'sale_items_cost_basis_check',        'un origen de costo desconocido falla'),
    ('{"cost_basis": "none"}',          'sale_items_cost_coherence_check',    'costo con cost_basis none falla'),
    ('{"unit_cost": null}',             'sale_items_cost_coherence_check',    'cost_basis reference_cost sin costo falla')
  ) as c (changes, con, descr);
select throws_ok(pg_temp.item_sql(jsonb_build_object('line_no', 90, 'description', repeat('x', 201))), '23514',
  'new row for relation "sale_items" violates check constraint "sale_items_description_length_check"', 'un nombre de 201 caracteres falla');
select throws_ok(pg_temp.manual_sql('{"line_no": 90}'::jsonb || c.changes), '23514',
    'new row for relation "sale_items" violates check constraint "sale_items_manual_check"', c.descr)
  from (values
    (jsonb_build_object('product_id', current_setting('tests.prod_a')),  'manual con producto falla'),
    (jsonb_build_object('category_id', current_setting('tests.cat_a')),  'manual con categoría falla'),
    ('{"price_source": "catalog"}',                                      'manual con price_source falla'),
    ('{"list_price": 100}',                                              'manual con precio de lista falla'),
    ('{"unit_cost": 50, "cost_basis": "reference_cost"}',                'manual con costo falla'),
    ('{"quantity": 1.5}',                                                'manual con cantidad fraccionada falla')
  ) as c (changes, descr);
select throws_ok(pg_temp.item_sql('{"line_no": 90, "cost_basis": null}'), '23502', null, 'cost_basis es obligatorio');

-- FKs compuestas
select throws_ok(pg_temp.item_sql(jsonb_build_object('line_no', 90, 'product_id', current_setting('tests.prod_b'))), '23503', null,
  'un producto de otro comercio falla por la FK compuesta');
select throws_ok(pg_temp.item_sql(jsonb_build_object('line_no', 90, 'category_id', current_setting('tests.cat_b'))), '23503', null,
  'una categoría de otro comercio falla por la FK compuesta');
select throws_ok(pg_temp.item_sql(jsonb_build_object('line_no', 90, 'location_id', current_setting('tests.l2'))), '23503', null,
  'una línea con otro local que el de su venta falla por la FK compuesta');

-- ---------------------------------------------------------------------------
-- Venta sellada: ni líneas nuevas ni cambios
-- ---------------------------------------------------------------------------

select is(pg_temp.err(pg_temp.item_sql(jsonb_build_object('sale_id', current_setting('tests.old_sale'), 'unit_price', 0))),
  '55000|', 'postgres no agrega una línea de $ 0 a una venta registrada antes');
select is(pg_temp.err(pg_temp.item_sql(jsonb_build_object('sale_id', gen_random_uuid()))), '55000|', 'una venta inexistente también se rechaza');
select is(pg_temp.err(format('update public.sale_items set unit_price = 1 where sale_id = %L and line_no = 1', current_setting('tests.sale'))),
  '55000|', 'postgres no cambia el precio de una línea');
select is(pg_temp.err(format('update public.sale_items set unit_price = unit_price where sale_id = %L and line_no = 1', current_setting('tests.sale'))),
  '55000|', 'sale_items rechaza todo UPDATE, aunque no cambie nada');

-- ---------------------------------------------------------------------------
-- Privilegios y acceso a `sale_items`
-- ---------------------------------------------------------------------------

select is(pg_temp.cols('authenticated', 'public.sale_items', 'insert'),
  array['category_id', 'cost_basis', 'description', 'item_type', 'line_no', 'list_price', 'location_id', 'organization_id',
        'price_source', 'product_id', 'quantity', 'sale_id', 'unit_cost', 'unit_price'],
  'authenticated inserta las columnas de la línea, sin id, line_total ni sold_at');
select is(pg_temp.cols('authenticated', 'public.sale_items', 'update'), '{}'::text[], 'authenticated no tiene UPDATE de líneas');
select is(pg_temp.table_privs('authenticated', 'public.sale_items'), array['SELECT'], 'authenticated: SELECT, sin DELETE');
select is(pg_temp.table_privs('service_role', 'public.sale_items'), array['INSERT', 'SELECT'], 'service_role: SELECT e INSERT, nada más');
select is(pg_temp.table_privs('anon', 'public.sale_items'), '{}'::text[], 'anon no tiene privilegios sobre sale_items');

select tests.as_user('beto');
select lives_ok(pg_temp.item_sql('{"line_no": 8}'), 'el employee inserta una línea en la misma transacción que la venta');
select is(pg_temp.err(pg_temp.item_sql(jsonb_build_object('sale_id', current_setting('tests.old_sale')))), '55000|',
  'el employee no agrega líneas a una venta ya registrada');
select is((select count(*)::int from public.sale_items), 8, 'el employee de L1 lee las líneas de L1');
select throws_ok('delete from public.sale_items', '42501', null, 'nadie borra líneas');
select tests.as_user('root');
select cmp_ok((select count(*)::int from public.sale_items where organization_id = current_setting('tests.org_a')::uuid), '=', 8, 'el super-admin las lee');
select tests.as_postgres();
select tests.assign_location('carla', current_setting('tests.l2')::uuid);
delete from public.membership_locations where location_id = current_setting('tests.l1')::uuid
   and membership_id in (select id from public.memberships where user_id = current_setting('tests.carla')::uuid);
select tests.as_user('carla');
select is((select count(*)::int from public.sale_items), 0, 'el manager asignado solo a L2 no ve líneas de L1');
select throws_ok(pg_temp.item_sql('{"line_no": 9}'), '42501', null, 'ni inserta líneas en L1');
select tests.as_postgres();

-- Aislamiento A <-> B: la venta de B es de esta misma transacción, así que el rechazo lo da RLS.
insert into public.sale_items (organization_id, location_id, sale_id, line_no, item_type, description, quantity, unit_price, cost_basis)
values (current_setting('tests.org_b')::uuid, current_setting('tests.lb')::uuid, current_setting('tests.sale_b')::uuid, 1, 'manual', 'De B', 1, 1000, 'none');
select tests.assert_cross_tenant_denied(
  'public.sale_items', 'ana', current_setting('tests.org_b')::uuid,
  p_insert_sql => pg_temp.manual_sql(jsonb_build_object(
    'organization_id', current_setting('tests.org_b'), 'location_id', current_setting('tests.lb'),
    'sale_id', current_setting('tests.sale_b'), 'line_no', 2)),
  p_own_org => current_setting('tests.org_a')::uuid
);

-- ---------------------------------------------------------------------------
-- Venta inmutable y transición a anulada (D8). Que venta y pagos se anulen juntos está en 072.
-- ---------------------------------------------------------------------------

create function pg_temp.upd_err(p_set text, p_sale text default 'sale')
returns text
language sql
as $$
  select pg_temp.err(format('update public.sales set %s where id = %L', p_set, current_setting('tests.' || p_sale)));
$$;

select is(pg_temp.upd_err(c.change), '55000|', c.descr)
  from (values
    ('total = 1',                                                    'postgres no cambia el total'),
    ('sold_at = now() - interval ''1 day''',                         'postgres no cambia la hora de la venta'),
    (format('cash_session_id = %L', current_setting('tests.sc1')),   'postgres no cambia la caja'),
    ('sale_number = 900',                                            'postgres no cambia el número'),
    (format('created_by = %L', current_setting('tests.ana')),        'postgres no cambia quién vendió'),
    ('status = ''voided'', void_reason = ''Error'', total = 1',      'anular y cambiar el total a la vez se rechaza'),
    ('void_reason = ''Error''',                                      'un motivo sin anular se rechaza'),
    ('status = ''completed''',                                       'un UPDATE que no anula se rechaza')
  ) as c (change, descr);
select is(pg_temp.upd_err('status = ''voided'''), '55000|VT-E10', 'anular sin motivo falla con VT-E10');
select is(pg_temp.upd_err('status = ''voided'', void_reason = ''   '''), '55000|VT-E10', 'un motivo en blanco es lo mismo que sin motivo');
select is(pg_temp.upd_err(format('status = ''voided'', void_reason = %L', repeat('x', 201))), '23514|', 'un motivo de 201 caracteres falla');
select is(
  pg_temp.upd_err(format('status = ''voided'', void_reason = ''Error'', voided_in_session_id = %L', current_setting('tests.sl2'))),
  '23503|', 'la caja de la anulación no puede ser de otro local');

select set_config('request.jwt.claims', json_build_object('sub', current_setting('tests.ana'))::text, true);
select is(
  pg_temp.upd_err(format(
    'status = ''voided'', void_reason = ''  Se   equivocó '', voided_in_session_id = %L, voided_at = ''2020-01-01'', voided_by = %L',
    current_setting('tests.sl1'), current_setting('tests.beto'))),
  null, 'una anulación con motivo y caja del local funciona');
select set_config('request.jwt.claims', '', true);
select results_eq(
  format('select status, void_reason, voided_at = now(), voided_by, voided_in_session_id, total from public.sales where id = %L',
         current_setting('tests.sale')),
  format($$values ('voided'::text, 'Se equivocó'::text, true, %L::uuid, %L::uuid, 1000.00::numeric(14,2))$$,
         current_setting('tests.ana'), current_setting('tests.sl1')),
  'la base completa cuándo y quién (pisa lo recibido), normaliza el motivo y no toca el resto');
select is(
  (select count(*)::int from public.sale_items where sale_id = current_setting('tests.sale')::uuid), 8,
  'las líneas de la venta anulada quedan intactas');
select is(pg_temp.upd_err('status = ''voided'', void_reason = ''Otra vez'''), '55000|VT-E09', 'anular dos veces falla con VT-E09');
select is(pg_temp.upd_err('status = ''completed'', void_reason = null, voided_at = null, voided_by = null, voided_in_session_id = null'),
  '55000|VT-E09', 'ni se puede desanular');

-- Respaldo de los CHECK: una fila incoherente tampoco entra por INSERT.
create function pg_temp.insert_with(p_column text, p_value text)
returns text
language sql
as $$
  select format(
    'insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by, %s) values (gen_random_uuid(), %L, %L, %L, now(), 1, %L, %s)',
    p_column, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1'), current_setting('tests.ana'), p_value);
$$;
select throws_ok(pg_temp.insert_with(c.col, c.val), '23514',
    format('new row for relation "sales" violates check constraint "%s"', c.con), c.descr)
  from (values
    ('status',      '''voided''',  'sales_voided_has_reason_check',     'una venta voided sin motivo ni fecha no entra'),
    ('void_reason', '''Error''',   'sales_completed_has_no_void_check', 'una venta completed con motivo no entra'),
    ('voided_in_session_id', quote_literal(current_setting('tests.sl1')),
                                   'sales_completed_has_no_void_check', 'una venta completed con caja de anulación no entra'),
    ('status',      '''pending''', 'sales_status_check',                'un estado desconocido no entra'),
    ('origin',      '''fax''',     'sales_origin_check',                'un origen desconocido no entra')
  ) as c (col, val, con, descr);

select * from finish();

rollback;
