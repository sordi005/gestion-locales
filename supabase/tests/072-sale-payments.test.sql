-- Pagos (`payments`, C-15) e invariantes que la base verifica al confirmar una venta: al menos una
-- línea (VT-E02), líneas = total (VT-E07) y pagos = total (PA-E01). Las fixtures se arman con los
-- helpers de `tests` y NUNCA con los datos demo del seed. Corre en una transacción que se revierte.
--
-- El archivo nunca hace COMMIT, así que las restricciones diferidas se fuerzan con SET CONSTRAINTS
-- ALL IMMEDIATE dentro de la sentencia que tiene que fallar. Por eso las invariantes van PRIMERO:
-- los pagos sueltos de la segunda parte dejan ventas incompletas pendientes, y después de ellos ya
-- no se puede forzar nada.
--
-- Fixtures:
--   A (L1, L2)   ana owner · beto employee asignado solo a L1
--   B (LB)       dora owner
--   S (LS)       seba employee asignado a LS (la organización se suspende dentro del test)
--   root         super-admin sin membresías
--   Sesiones     sl1 y sx1 abiertas en L1 (dos cajas) · sl2 en L2 · sb en LB · ss en LS
begin;

select plan(83);

select set_config('tests.org_a', tests.create_org('pa-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('pa-org-b')::text, true);
select set_config('tests.org_s', tests.create_org('pa-org-s')::text, true);
select set_config('tests.l1', tests.create_location(current_setting('tests.org_a')::uuid, 'L1')::text, true);
select set_config('tests.l2', tests.create_location(current_setting('tests.org_a')::uuid, 'L2')::text, true);
select set_config('tests.lb', tests.create_location(current_setting('tests.org_b')::uuid, 'LB')::text, true);
select set_config('tests.ls', tests.create_location(current_setting('tests.org_s')::uuid, 'LS')::text, true);
select set_config('tests.ana', tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner')::text, true);
select set_config('tests.beto', tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee')::text, true);
select set_config('tests.dora', tests.create_user('dora', current_setting('tests.org_b')::uuid, 'owner')::text, true);
select set_config('tests.seba', tests.create_user('seba', current_setting('tests.org_s')::uuid, 'employee')::text, true);
select tests.create_user('root');
select tests.make_platform_admin('root');
select tests.assign_location('beto', current_setting('tests.l1')::uuid);
select tests.assign_location('seba', current_setting('tests.ls')::uuid);
select set_config('tests.sl1', tests.open_cash_session(current_setting('tests.l1')::uuid)::text, true);
select set_config('tests.sl2', tests.open_cash_session(current_setting('tests.l2')::uuid)::text, true);
select set_config('tests.sb', tests.open_cash_session(current_setting('tests.lb')::uuid)::text, true);
select set_config('tests.ss', tests.open_cash_session(current_setting('tests.ls')::uuid, 0, current_setting('tests.seba')::uuid)::text, true);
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
  perform set_config('tests.sx1', v_session::text, true);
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

-- Ejecuta las sentencias y corre las verificaciones que en producción corren al confirmar.
create function pg_temp.commit_sql(variadic p_sql text[])
returns void
language plpgsql
as $$
declare
  v_sql text;
begin
  foreach v_sql in array p_sql loop
    execute v_sql;
  end loop;
  set constraints all immediate;
  set constraints all deferred;
end;
$$;

-- Registra una venta entera en sl1 (venta, líneas manuales de una unidad y pagos) y fuerza las
-- verificaciones. `p_pays`: [["Efectivo", monto, recibido], ["Débito", monto], ...].
create function pg_temp.register(p_id uuid, p_total numeric, p_items numeric[], p_pays jsonb)
returns void
language plpgsql
as $$
declare
  v_org uuid := current_setting('tests.org_a')::uuid;
  v_loc uuid := current_setting('tests.l1')::uuid;
  v_session uuid := current_setting('tests.sl1')::uuid;
begin
  if auth.uid() is null then
    insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by)
    values (p_id, v_org, v_loc, v_session, now(), p_total, current_setting('tests.beto')::uuid);
  else
    insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total)
    values (p_id, v_org, v_loc, v_session, now(), p_total);
  end if;

  insert into public.sale_items
    (organization_id, location_id, sale_id, line_no, item_type, description, quantity, unit_price, cost_basis)
  select v_org, v_loc, p_id, i.n, 'manual', 'Ítem ' || i.n, 1, i.price, 'none'
    from unnest(p_items) with ordinality as i (price, n);

  insert into public.payments
    (organization_id, location_id, sale_id, cash_session_id, payment_method_id, method_kind, amount, cash_received)
  select v_org, v_loc, p_id, v_session, m.id, m.kind, (p.pay ->> 1)::numeric, (p.pay ->> 2)::numeric
    from jsonb_array_elements(p_pays) as p (pay)
    join public.payment_methods m on m.organization_id = v_org and m.name = p.pay ->> 0;

  perform pg_temp.commit_sql(variadic '{}'::text[]);
end;
$$;

create function pg_temp.reg_err(p_total numeric, p_items numeric[], p_pays jsonb)
returns text
language sql
as $$
  select pg_temp.err(format('select pg_temp.register(gen_random_uuid(), %L, %L, %L)', p_total, p_items, p_pays));
$$;

-- ---------------------------------------------------------------------------
-- Invariantes al confirmar
-- ---------------------------------------------------------------------------

-- Ventas válidas (KB 13 §3.3 y §2.3)
select lives_ok(
  $$select pg_temp.register('00000000-0000-4000-8000-000000000011', 3500, '{3500}', '[["Efectivo", 3500, 5000]]')$$,
  'todo en efectivo: $ 3.500, recibe $ 5.000');
select lives_ok(
  $$select pg_temp.register('00000000-0000-4000-8000-000000000012', 8000, '{8000}',
                            '[["Mercado Pago (QR)", 4000], ["Efectivo", 4000, 5000]]')$$,
  'mitad Mercado Pago y mitad efectivo: $ 8.000');
select lives_ok(
  $$select pg_temp.register('00000000-0000-4000-8000-000000000013', 12000, '{12000}',
                            '[["Débito", 5000], ["Transferencia/Alias", 5000], ["Efectivo", 2000, 2000]]')$$,
  'tres medios: $ 12.000');
select lives_ok(
  $$select pg_temp.register('00000000-0000-4000-8000-000000000014', 3300, '{1500, 1500, 300}',
                            '[["Mercado Pago (QR)", 1650], ["Efectivo", 1650, 2000]]')$$,
  'varias líneas y dos medios: $ 3.300');
select results_eq(
  $$select s.total, s.status, count(p.id)::int, sum(p.amount), sum(p.change_given)
      from public.sales s
      join public.payments p on p.sale_id = s.id
     where s.organization_id = current_setting('tests.org_a')::uuid
     group by s.id
     order by s.sale_number$$,
  $$values (3500.00::numeric(14,2), 'completed'::text, 1, 3500.00::numeric, 1500.00::numeric),
           (8000.00, 'completed', 2, 8000.00, 1000.00),
           (12000.00, 'completed', 3, 12000.00, 0.00),
           (3300.00, 'completed', 2, 3300.00, 350.00)$$,
  'las ventas válidas quedan con sus pagos y su vuelto');

-- Ventas que no cierran
select is(pg_temp.reg_err(3000, '{}', '[["Efectivo", 3000, 3000]]'), '23514|VT-E02', 'una venta sin líneas falla con VT-E02');
select is(pg_temp.reg_err(3000, '{3300}', '[["Efectivo", 3000, 3000]]'), '23514|VT-E07', 'líneas por más que el total: VT-E07');
select is(pg_temp.reg_err(3000, '{2999.99}', '[["Efectivo", 3000, 3000]]'), '23514|VT-E07', 'líneas por un centavo menos: VT-E07');
select is(pg_temp.reg_err(8000, '{8000}', '[["Débito", 7999.99]]'), '23514|PA-E01', 'falta un centavo en los pagos: PA-E01');
select is(pg_temp.reg_err(2000, '{2000}', '[["Transferencia/Alias", 2500]]'), '23514|PA-E01', 'pagos de más: PA-E01');
select is(pg_temp.reg_err(2000, '{2000}', '[]'), '23514|PA-E01', 'una venta sin pagos falla con PA-E01');
select is((select last_sale_number from public.locations where id = current_setting('tests.l1')::uuid), 4,
  'las ventas que no cierran no consumen números');

-- Lo mismo con un usuario real
select tests.as_user('beto');
select lives_ok(
  $$select pg_temp.register('00000000-0000-4000-8000-000000000015', 1000, '{1000}', '[["Fiado (libreta)", 1000]]')$$,
  'el employee registra una venta entera');
select is(pg_temp.reg_err(1000, '{1000}', '[["Débito", 900]]'), '23514|PA-E01', 'al employee también le falla si no cierra');
select throws_ok($$select pg_temp.register(gen_random_uuid(), 1000, '{}', '[]')$$, '23514',
  'La venta no tiene ninguna línea', 'mensaje en español: sin líneas');
select throws_ok($$select pg_temp.register(gen_random_uuid(), 1000, '{900}', '[]')$$, '23514',
  'Las líneas no suman el total de la venta', 'mensaje en español: líneas');
select throws_ok($$select pg_temp.register(gen_random_uuid(), 1000, '{1000}', '[]')$$, '23514',
  'Los pagos no suman el total de la venta', 'mensaje en español: pagos');
select tests.as_postgres();

-- Borrar (solo lo puede hacer postgres) tampoco puede dejar una venta que no cierra.
select is(pg_temp.err($$select pg_temp.commit_sql(
    'delete from public.payments where sale_id = ''00000000-0000-4000-8000-000000000012'' and method_kind = ''cash''')$$),
  '23514|PA-E01', 'postgres borra un pago: la venta ya no cierra');
select is(pg_temp.err($$select pg_temp.commit_sql(
    'delete from public.sale_items where sale_id = ''00000000-0000-4000-8000-000000000011''')$$),
  '23514|VT-E02', 'postgres borra las líneas: la venta ya no cierra');

-- ---------------------------------------------------------------------------
-- Anulación: venta y pagos juntos
-- ---------------------------------------------------------------------------

select is(pg_temp.err($$select pg_temp.commit_sql(
    'update public.sales set status = ''voided'', void_reason = ''Error'' where id = ''00000000-0000-4000-8000-000000000012''')$$),
  '23514|PA-E01', 'anular la venta y no sus pagos falla');
select is(pg_temp.err($$select pg_temp.commit_sql(
    'update public.payments set status = ''voided'' where sale_id = ''00000000-0000-4000-8000-000000000012'' and method_kind = ''cash''')$$),
  '23514|PA-E01', 'anular un pago de una venta completed falla');
select lives_ok($$select pg_temp.commit_sql(
    'update public.sales set status = ''voided'', void_reason = ''Error'' where id = ''00000000-0000-4000-8000-000000000012''',
    'update public.payments set status = ''voided'' where sale_id = ''00000000-0000-4000-8000-000000000012''')$$,
  'anular la venta con todos sus pagos funciona');
select results_eq(
  $$select s.status, s.voided_at is not null,
           (select count(*)::int from public.sale_items i where i.sale_id = s.id),
           (select array_agg(distinct p.status) from public.payments p where p.sale_id = s.id)
      from public.sales s where s.id = '00000000-0000-4000-8000-000000000012'$$,
  $$values ('voided'::text, true, 1, array['voided'])$$,
  'queda anulada, con sus líneas intactas y sus pagos anulados');

-- ---------------------------------------------------------------------------
-- Pagos: modelo (desde acá quedan ventas incompletas: no se fuerza nada más)
-- ---------------------------------------------------------------------------

-- Venta sin líneas ni pagos, para probar pagos sueltos; devuelve su id.
create function pg_temp.open_sale(p_org text, p_loc text, p_session text, p_created_at timestamptz default now())
returns uuid
language sql
as $$
  insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_at, created_by)
  values (gen_random_uuid(), current_setting('tests.' || p_org)::uuid, current_setting('tests.' || p_loc)::uuid,
          current_setting('tests.' || p_session)::uuid, now(), 100000, p_created_at, current_setting('tests.beto')::uuid)
  returning id;
$$;

create function pg_temp.method(p_org text, p_name text)
returns text
language sql
as $$
  select id::text from public.payment_methods
   where organization_id = current_setting('tests.' || p_org)::uuid and name = p_name;
$$;

select set_config('tests.sale', pg_temp.open_sale('org_a', 'l1', 'sl1')::text, true);
select set_config('tests.sale2', pg_temp.open_sale('org_a', 'l1', 'sl1')::text, true);
select set_config('tests.sale_l2', pg_temp.open_sale('org_a', 'l2', 'sl2')::text, true);
select set_config('tests.old_sale', pg_temp.open_sale('org_a', 'l1', 'sl1', now() - interval '1 minute')::text, true);
select set_config('tests.sale_b', pg_temp.open_sale('org_b', 'lb', 'sb')::text, true);
select set_config('tests.sale_s', pg_temp.open_sale('org_s', 'ls', 'ss')::text, true);
select set_config('tests.debit', pg_temp.method('org_a', 'Débito'), true);
select set_config('tests.cash', pg_temp.method('org_a', 'Efectivo'), true);
select set_config('tests.qr', pg_temp.method('org_a', 'Mercado Pago (QR)'), true);
select set_config('tests.fiado', pg_temp.method('org_a', 'Fiado (libreta)'), true);
select set_config('tests.debit_b', pg_temp.method('org_b', 'Débito'), true);
select set_config('tests.debit_s', pg_temp.method('org_s', 'Débito'), true);

-- INSERT de un pago con débito de $ 1.000 para `tests.sale`, con los cambios que se pasen.
create function pg_temp.pay_sql(p_changes jsonb default '{}')
returns text
language sql
as $$
  select format('insert into public.payments (%s) values (%s)',
                string_agg(quote_ident(key), ', '), string_agg(quote_nullable(value), ', '))
    from jsonb_each_text(jsonb_build_object(
      'organization_id', current_setting('tests.org_a'),
      'location_id', current_setting('tests.l1'),
      'sale_id', current_setting('tests.sale'),
      'cash_session_id', current_setting('tests.sl1'),
      'payment_method_id', current_setting('tests.debit'),
      'method_kind', 'debit_card',
      'amount', 1000
    ) || p_changes);
$$;

-- Lo mismo en efectivo: $ 3.500, recibe $ 5.000.
create function pg_temp.cash_sql(p_changes jsonb default '{}')
returns text
language sql
as $$
  select pg_temp.pay_sql(jsonb_build_object(
    'payment_method_id', current_setting('tests.cash'), 'method_kind', 'cash',
    'amount', 3500, 'cash_received', 5000) || p_changes);
$$;

-- Lo mismo en otro comercio o local.
create function pg_temp.pay_at(p_org text, p_loc text, p_sale text, p_session text, p_method text)
returns text
language sql
as $$
  select pg_temp.pay_sql(jsonb_build_object(
    'organization_id', current_setting('tests.' || p_org), 'location_id', current_setting('tests.' || p_loc),
    'sale_id', current_setting('tests.' || p_sale), 'cash_session_id', current_setting('tests.' || p_session),
    'payment_method_id', current_setting('tests.' || p_method)));
$$;

select col_type_is('public', 'payments', c, 'numeric(14,2)', 'payments.' || c || ' es numeric(14,2)')
  from unnest(array['amount', 'cash_received', 'change_given']) c;
select col_type_is('public', 'payments', 'created_at', 'timestamp with time zone', 'payments.created_at es timestamptz');

select lives_ok(pg_temp.cash_sql(), 'un pago en efectivo se guarda');
select is(
  (select change_given from public.payments where sale_id = current_setting('tests.sale')::uuid and method_kind = 'cash'),
  1500.00, 'la base calcula el vuelto: recibe $ 5.000 por $ 3.500, vuelto $ 1.500');
select throws_ok(pg_temp.cash_sql(), '23505', null, 'un segundo pago en efectivo en la misma venta falla con 23505');
select lives_ok(pg_temp.pay_sql('{"reference": "  op   123 "}'), 'un pago con débito y referencia se guarda');
select results_eq(
  $$select reference, cash_received, change_given, status from public.payments
     where sale_id = current_setting('tests.sale')::uuid and method_kind = 'debit_card'$$,
  $$values ('op 123'::text, null::numeric(14,2), null::numeric(14,2), 'confirmed'::text)$$,
  'la referencia se normaliza y no hay recibido ni vuelto');
select lives_ok(pg_temp.pay_sql(), 'dos pagos con el mismo medio electrónico se permiten');
select lives_ok(
  pg_temp.pay_sql(jsonb_build_object('sale_id', current_setting('tests.sale2'), 'payment_method_id', current_setting('tests.fiado'),
                                     'method_kind', 'other', 'amount', 2000, 'reference', 'Marta')),
  'una venta fiada guarda el nombre en la referencia');
select lives_ok(
  pg_temp.pay_sql(jsonb_build_object('sale_id', current_setting('tests.sale2'), 'amount', 77, 'reference', '   ')),
  'una referencia en blanco no falla');
select is(
  (select reference from public.payments where sale_id = current_setting('tests.sale2')::uuid and amount = 77),
  null, 'y queda NULL');
select lives_ok(pg_temp.pay_sql(jsonb_build_object('reference', repeat('x', 100))), 'una referencia de 100 caracteres entra');

select throws_ok(c.stmt, '23514',
    format('new row for relation "payments" violates check constraint "%s"', c.con), c.descr)
  from (values
    (pg_temp.cash_sql('{"cash_received": null}'),    'payments_cash_received_check',     'efectivo sin recibido falla'),
    (pg_temp.cash_sql('{"cash_received": 3499.99}'), 'payments_cash_received_check',     'recibir menos que el monto falla'),
    (pg_temp.pay_sql('{"cash_received": 1000}'),     'payments_cash_received_check',     'un medio electrónico con recibido falla'),
    (pg_temp.cash_sql('{"reference": "algo"}'),      'payments_cash_no_reference_check', 'el efectivo con referencia falla'),
    (pg_temp.pay_sql('{"amount": 0}'),               'payments_amount_check',            'un monto de $ 0 falla'),
    (pg_temp.pay_sql('{"amount": -5}'),              'payments_amount_check',            'un monto negativo falla'),
    (pg_temp.pay_sql(jsonb_build_object('reference', repeat('x', 101))),
                                                     'payments_reference_length_check',  'una referencia de 101 caracteres falla'),
    (pg_temp.pay_sql('{"external_provider": "mp"}'), 'payments_external_pair_check',     'proveedor externo sin id falla'),
    (pg_temp.pay_sql('{"external_id": "1"}'),        'payments_external_pair_check',     'id externo sin proveedor falla'),
    (pg_temp.pay_sql('{"status": "pending"}'),       'payments_status_check',            'un estado desconocido falla')
  ) as c (stmt, con, descr);

-- Cobro externo repetido
select lives_ok(pg_temp.pay_sql('{"external_provider": "mp", "external_id": "A1"}'), 'un pago con id externo se guarda');
select throws_ok(pg_temp.pay_sql('{"external_provider": "mp", "external_id": "A1"}'), '23505', null,
  'el mismo id externo dos veces falla con 23505');
select lives_ok(pg_temp.pay_sql('{"external_provider": "posnet", "external_id": "A1"}'), 'el mismo id de otro proveedor se permite');

-- FKs compuestas
select throws_ok(
  pg_temp.pay_sql(jsonb_build_object('sale_id', current_setting('tests.sale2'), 'method_kind', 'cash', 'cash_received', 1000)),
  '23503', null, 'decir que el débito es efectivo falla por la FK compuesta');
select throws_ok(pg_temp.pay_sql(jsonb_build_object('cash_session_id', current_setting('tests.sx1'))), '23503', null,
  'un pago con otra caja del mismo local que la de su venta falla por la FK compuesta');
select throws_ok(pg_temp.pay_sql(jsonb_build_object('payment_method_id', current_setting('tests.debit_b'))), '23503', null,
  'un medio de otro comercio falla por la FK compuesta');

-- ---------------------------------------------------------------------------
-- Pagos inmutables y sellados
-- ---------------------------------------------------------------------------

select is(pg_temp.err(pg_temp.pay_sql(jsonb_build_object('sale_id', current_setting('tests.old_sale')))), '55000|',
  'postgres no agrega un pago a una venta registrada antes');
select set_config('tests.pay', (select id from public.payments where external_provider = 'mp')::text, true);
select set_config('tests.pay_cash',
  (select id from public.payments where sale_id = current_setting('tests.sale')::uuid and method_kind = 'cash')::text, true);
select is(pg_temp.err(format('update public.payments set %s where id = %L', c.change, current_setting('tests.pay'))), '55000|', c.descr)
  from (values
    ('amount = 1',                        'postgres no cambia el monto'),
    (format('payment_method_id = %L, method_kind = ''qr_wallet''', current_setting('tests.qr')),
                                          'postgres no cambia el medio'),
    ('reference = ''otra''',              'postgres no cambia la referencia'),
    ('status = ''confirmed''',            'un UPDATE que no anula se rechaza'),
    ('status = ''voided'', amount = 1',   'anular y cambiar el monto a la vez se rechaza')
  ) as c (change, descr);
select is(
  pg_temp.err(format('update public.payments set cash_received = 9000 where id = %L', current_setting('tests.pay_cash'))),
  '55000|', 'postgres no cambia el recibido');
select lives_ok(
  format('update public.payments set status = ''voided'' where id in (%L, %L)', current_setting('tests.pay'), current_setting('tests.pay_cash')),
  'un pago confirmado pasa a anulado, también el de efectivo con su vuelto');
select is((select change_given from public.payments where id = current_setting('tests.pay_cash')::uuid), 1500.00,
  'el vuelto del pago anulado se conserva');
select is(pg_temp.err(format('update public.payments set status = ''confirmed'' where id = %L', current_setting('tests.pay'))),
  '55000|', 'un pago anulado no se vuelve a confirmar');
select is(pg_temp.err(format('update public.payments set status = ''voided'' where id = %L', current_setting('tests.pay'))),
  '55000|', 'ni se anula dos veces');

-- ---------------------------------------------------------------------------
-- Privilegios y acceso
-- ---------------------------------------------------------------------------

select is(pg_temp.cols('authenticated', 'public.payments', 'insert'),
  array['amount', 'cash_received', 'cash_session_id', 'location_id', 'method_kind', 'organization_id',
        'payment_method_id', 'reference', 'sale_id'],
  'authenticated inserta las columnas del cobro, sin vuelto, estado ni datos externos');
select is(pg_temp.cols('authenticated', 'public.payments', 'update'), array['status'], 'authenticated solo tiene UPDATE de status');
select is(pg_temp.table_privs('authenticated', 'public.payments'), array['SELECT'], 'authenticated: SELECT, sin DELETE');
select is(pg_temp.table_privs('service_role', 'public.payments'), array['INSERT', 'SELECT', 'UPDATE'], 'service_role: sin DELETE');
select is(pg_temp.table_privs('anon', 'public.payments'), '{}'::text[], 'anon no tiene privilegios sobre payments');

select lives_ok(pg_temp.pay_at('org_a', 'l2', 'sale_l2', 'sl2', 'debit'), 'preparación: un pago en L2');
select lives_ok(pg_temp.pay_at('org_b', 'lb', 'sale_b', 'sb', 'debit_b'), 'preparación: un pago de B');

select tests.as_user('beto');
select lives_ok(pg_temp.pay_sql('{"amount": 12}'), 'el employee cobra en la misma transacción que la venta');
select is((select created_by from public.payments where amount = 12), current_setting('tests.beto')::uuid, 'created_by es quien cobró');
select is(pg_temp.err(pg_temp.pay_sql(jsonb_build_object('sale_id', current_setting('tests.old_sale')))), '55000|',
  'el employee no agrega un pago suelto a una venta ya registrada');
select results_eq('select distinct location_id from public.payments',
  format('values (%L::uuid)', current_setting('tests.l1')), 'el employee de L1 lee los pagos de L1 y ninguno más');
select throws_ok(pg_temp.pay_at('org_a', 'l2', 'sale_l2', 'sl2', 'debit'), '42501', null, 'ni cobra en L2');
select is(pg_temp.affected('update public.payments set status = ''voided'''), 0::bigint, 'todavía nadie anula pagos por la API (0 filas)');
select throws_ok('delete from public.payments', '42501', null, 'nadie borra pagos');
select tests.as_user('ana');
select is(pg_temp.affected('update public.payments set status = ''voided'''), 0::bigint, 'tampoco el owner');
select tests.as_user('root');
select is(
  (select count(distinct organization_id)::int from public.payments
    where organization_id in (current_setting('tests.org_a')::uuid, current_setting('tests.org_b')::uuid)),
  2, 'el super-admin lee los pagos de todos los comercios');

select tests.as_user('seba');
select lives_ok(pg_temp.pay_at('org_s', 'ls', 'sale_s', 'ss', 'debit_s'), 'con el comercio activo se cobra');
select tests.as_postgres();
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('seba');
select throws_ok(pg_temp.pay_at('org_s', 'ls', 'sale_s', 'ss', 'debit_s'), '42501', null, 'con el comercio suspendido no se cobra');
select tests.as_postgres();

-- Aislamiento A <-> B: la venta de B es de esta misma transacción, así que el rechazo lo da RLS.
select tests.assert_cross_tenant_denied(
  'public.payments', 'ana', current_setting('tests.org_b')::uuid,
  p_insert_sql => pg_temp.pay_at('org_b', 'lb', 'sale_b', 'sb', 'debit_b'),
  p_own_org => current_setting('tests.org_a')::uuid
);

select * from finish();

rollback;
