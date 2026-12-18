-- Registro de una venta (C-16): `public.register_sale` guarda venta, líneas y pagos todo junto o
-- nada, una sola vez por `id`, con los datos congelados y los mismos códigos que `checkSalePayload`.
-- Lo que necesita dos conexiones (reintentos a la vez, carrera con el cierre) está en tests/db/ y en
-- tests/e2e/register-sale.api.spec.ts: pgTAP usa una sola. Las fixtures se arman con los helpers de
-- `tests` y NUNCA con los datos demo del seed. Corre en una transacción que se revierte.
--
-- Fixtures:
--   A (L1, L2)   ana owner · carla manager asignada a L1 · beto employee asignado solo a L1
--                leo employee asignado solo a L2
--   B (LB)       dora owner
--   S (LS)       sol owner (la organización se suspende dentro del test)
--   Sesiones     sl1 abierta en L1 · sc1 CERRADA en L1 (otra caja) · sl2 en L2 · sb en LB · ss en LS
--   Productos A  unit $1.500 (costo $900, categoría Golosinas) · kg $19,99 · noprice sin precio
--                off inactivo · productos B: foreign
--   Medios A     cash, qr (exige referencia), debit, other = "Fiado (libreta)", off inactivo
begin;

select plan(175);

select set_config('tests.org_a', tests.create_org('rs-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('rs-org-b')::text, true);
select set_config('tests.org_s', tests.create_org('rs-org-s')::text, true);
select set_config('tests.l1', tests.create_location(current_setting('tests.org_a')::uuid, 'L1')::text, true);
select set_config('tests.l2', tests.create_location(current_setting('tests.org_a')::uuid, 'L2')::text, true);
select set_config('tests.lb', tests.create_location(current_setting('tests.org_b')::uuid, 'LB')::text, true);
select set_config('tests.ls', tests.create_location(current_setting('tests.org_s')::uuid, 'LS')::text, true);

select set_config('tests.ana', tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner')::text, true);
select set_config('tests.carla', tests.create_user('carla', current_setting('tests.org_a')::uuid, 'manager')::text, true);
select set_config('tests.beto', tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee')::text, true);
select set_config('tests.leo', tests.create_user('leo', current_setting('tests.org_a')::uuid, 'employee')::text, true);
select set_config('tests.dora', tests.create_user('dora', current_setting('tests.org_b')::uuid, 'owner')::text, true);
select set_config('tests.sol', tests.create_user('sol', current_setting('tests.org_s')::uuid, 'owner')::text, true);
select tests.assign_location('carla', current_setting('tests.l1')::uuid);
select tests.assign_location('beto', current_setting('tests.l1')::uuid);
select tests.assign_location('leo', current_setting('tests.l2')::uuid);

select set_config('tests.sl1', tests.open_cash_session(current_setting('tests.l1')::uuid, 1000)::text, true);
select set_config('tests.sl2', tests.open_cash_session(current_setting('tests.l2')::uuid, 1000)::text, true);
select set_config('tests.sb', tests.open_cash_session(current_setting('tests.lb')::uuid, 1000)::text, true);
select set_config('tests.ss', tests.open_cash_session(current_setting('tests.ls')::uuid, 1000)::text, true);

-- Ayudas del archivo ---------------------------------------------------------

-- Abre una sesión en una caja nueva del local.
create function pg_temp.open_new(p_loc text, p_register_name text)
returns uuid
language plpgsql
as $$
declare
  v_location uuid := current_setting('tests.' || p_loc)::uuid;
  v_org uuid;
  v_register uuid;
  v_id uuid;
begin
  select l.organization_id into v_org from public.locations l where l.id = v_location;
  insert into public.cash_registers (organization_id, location_id, name)
  values (v_org, v_location, p_register_name) returning id into v_register;
  insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by)
  values (v_org, v_location, v_register, 0, current_setting('tests.ana')::uuid) returning id into v_id;
  return v_id;
end;
$$;

select set_config('tests.sc1', pg_temp.open_new('l1', 'Caja 2')::text, true);
select tests.close_cash_session_for_tests(current_setting('tests.sc1')::uuid, 0);

select set_config('tests.p_unit', tests.create_product(current_setting('tests.org_a')::uuid, 'Alfajor triple', 1500)::text, true);
select set_config('tests.p_kg', tests.create_product(current_setting('tests.org_a')::uuid, 'Pan', 19.99)::text, true);
select set_config('tests.p_noprice', tests.create_product(current_setting('tests.org_a')::uuid, 'Sin precio')::text, true);
select set_config('tests.p_off', tests.create_product(current_setting('tests.org_a')::uuid, 'Discontinuado', 1500)::text, true);
select set_config('tests.p_foreign', tests.create_product(current_setting('tests.org_b')::uuid, 'De otro comercio', 1500)::text, true);
select set_config('tests.p_missing', gen_random_uuid()::text, true);
select set_config('tests.cat', tests.create_category(current_setting('tests.org_a')::uuid, 'Golosinas')::text, true);
update public.products set category_id = current_setting('tests.cat')::uuid, reference_cost = 900, reference_cost_source = 'manual'
 where id = current_setting('tests.p_unit')::uuid;
update public.products set unit = 'kg' where id = current_setting('tests.p_kg')::uuid;
update public.products set status = 'inactive' where id = current_setting('tests.p_off')::uuid;

insert into public.payment_methods (organization_id, name, kind, is_active, sort_order)
values (current_setting('tests.org_a')::uuid, 'Medio inactivo', 'other', false, 8);
update public.payment_methods set requires_reference = true
 where organization_id = current_setting('tests.org_a')::uuid and kind = 'qr_wallet';
select set_config('tests.m_' || m.ref, tests.payment_method_of(current_setting('tests.' || m.org)::uuid, m.name)::text, true)
  from (values ('cash', 'org_a', 'Efectivo'), ('qr', 'org_a', 'Mercado Pago (QR)'), ('debit', 'org_a', 'Débito'),
               ('other', 'org_a', 'Fiado (libreta)'), ('off', 'org_a', 'Medio inactivo'),
               ('foreign', 'org_b', 'Débito'), ('cash_b', 'org_b', 'Efectivo'), ('cash_s', 'org_s', 'Efectivo')) as m (ref, org, name);

-- UUID v7 (la forma que exige el contrato), distinto en cada llamada.
create function pg_temp.v7()
returns text
language sql
volatile
as $$
  select overlay(overlay(gen_random_uuid()::text placing '7' from 15 for 1) placing '8' from 20 for 1);
$$;

-- Líneas en texto corto: '<producto> <milésimas> <centavos>[ set]', separadas por ';'. Producto:
-- unit | kg | noprice | off | foreign | missing | manual | blank (manual con descripción en blanco).
create function pg_temp.items(p_text text)
returns jsonb
language sql
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object('line_no', t.n, 'quantity_milli', w[2]::numeric, 'unit_price_cents', w[3]::numeric)
           || case when w[1] in ('manual', 'blank')
                then jsonb_build_object('item_type', 'manual',
                                        'description', case w[1] when 'manual' then 'Fotocopias' else '   ' end)
                else jsonb_build_object('item_type', 'product', 'product_id', current_setting('tests.p_' || w[1]),
                                        'price_source', case when w[4] = 'set' then 'set_at_sale' else 'catalog' end)
              end order by t.n), '[]')
    from regexp_split_to_table(p_text, '\s*;\s*') with ordinality as t (item, n)
   cross join lateral regexp_split_to_array(btrim(t.item), '\s+') as w
   where p_text <> '';
$$;

-- Pagos en texto corto: '<medio> <centavos> <extra>', separados por ';'. Medio: cash | qr | debit |
-- other | off | foreign | badkind (el medio débito declarado como qr_wallet). Extra: lo recibido en
-- efectivo; en los demás, la referencia ('-' = sin referencia).
create function pg_temp.payments(p_text text)
returns jsonb
language sql
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object('amount_cents', w[2]::numeric)
           || case
                when w[1] like 'cash%' then jsonb_build_object(
                  'payment_method_id', current_setting('tests.m_' || w[1]),
                  'method_kind', 'cash', 'cash_received_cents', w[3]::numeric)
                else jsonb_build_object(
                  'payment_method_id', current_setting('tests.m_' || case w[1] when 'badkind' then 'debit' else w[1] end),
                  'method_kind', case w[1] when 'qr' then 'qr_wallet' when 'badkind' then 'qr_wallet'
                                           when 'other' then 'other' when 'off' then 'other' else 'debit_card' end,
                  'reference', nullif(w[3], '-'))
              end order by t.n), '[]')
    from regexp_split_to_table(p_text, '\s*;\s*') with ordinality as t (payment, n)
   cross join lateral regexp_split_to_array(btrim(t.payment), '\s+') as w
   where p_text <> '';
$$;

create function pg_temp.payload(p_total numeric, p_items text, p_payments text, p_over jsonb default '{}')
returns jsonb
language sql
volatile
as $$
  select jsonb_build_object('version', 1, 'id', pg_temp.v7(), 'cash_session_id', current_setting('tests.sl1'),
                            'sold_at', now(), 'total_cents', p_total, 'items', pg_temp.items(p_items),
                            'payments', pg_temp.payments(p_payments)) || p_over;
$$;

-- Guarda un payload para reusarlo: set_config como función que no devuelve el texto largo.
create function pg_temp.keep(p_name text, p_payload jsonb)
returns void
language sql
as $$
  select set_config('tests.' || p_name, p_payload::text, true);
$$;

create function pg_temp.kept(p_name text)
returns jsonb
language sql
as $$
  select current_setting('tests.' || p_name)::jsonb;
$$;

-- Registra la venta y devuelve la respuesta, o {"error": sqlstate, "hint", "detail"} si falla.
create function pg_temp.register(p_payload jsonb, p_loc text default 'l1')
returns jsonb
language plpgsql
as $$
declare
  v_hint text;
  v_detail text;
  v_message text;
begin
  return public.register_sale(current_setting('tests.' || p_loc)::uuid, p_payload);
exception
  when others then
    get stacked diagnostics v_hint = pg_exception_hint, v_detail = pg_exception_detail, v_message = message_text;
    return jsonb_build_object('error', sqlstate, 'hint', v_hint, 'detail', v_detail, 'message', v_message);
end;
$$;

-- Código de un registro: 'ok', el hint o, sin hint, el sqlstate.
create function pg_temp.code(p_payload jsonb, p_loc text default 'l1')
returns text
language sql
as $$
  select case when r ? 'error' then coalesce(nullif(r ->> 'hint', ''), r ->> 'error') else 'ok' end
    from (select pg_temp.register(p_payload, p_loc) as r) t;
$$;

-- El detalle de un error como JSON; si la base contestó con un texto propio, {"raw": texto}.
create function pg_temp.detail(p_result jsonb)
returns jsonb
language plpgsql
as $$
begin
  return coalesce(nullif(p_result ->> 'detail', ''), '{}')::jsonb;
exception
  when invalid_text_representation then
    return jsonb_build_object('raw', p_result ->> 'detail');
end;
$$;

-- Todo lo guardado de una venta, para comparar antes y después.
create function pg_temp.stored(p_id uuid)
returns text
language sql
as $$
  select (select to_jsonb(s)::text from public.sales s where s.id = p_id)
      || (select jsonb_agg(to_jsonb(i) order by i.line_no)::text from public.sale_items i where i.sale_id = p_id)
      || (select jsonb_agg(to_jsonb(p) order by p.id)::text from public.payments p where p.sale_id = p_id);
$$;

create function pg_temp.last_number(p_loc text)
returns int
language sql
as $$
  select last_sale_number from public.locations where id = current_setting('tests.' || p_loc)::uuid;
$$;

-- Cantidad de filas de ventas, líneas y pagos (como postgres: sin RLS).
create function pg_temp.rows()
returns bigint
language sql
security definer
as $$
  select (select count(*) from public.sales) + (select count(*) from public.sale_items) + (select count(*) from public.payments);
$$;

-- ---------------------------------------------------------------------------
-- 1. Firma y privilegios
-- ---------------------------------------------------------------------------
select has_function('public', 'register_sale', array['uuid', 'jsonb'], 'existe public.register_sale(uuid, jsonb)');
select function_returns('public', 'register_sale', array['uuid', 'jsonb'], 'jsonb', 'devuelve jsonb');
select is(
  (select array_agg(format('%s.%s definer=%s volatile=%s config=%s', n.nspname, p.proname, p.prosecdef, p.provolatile = 'v', p.proconfig::text)
                    order by p.proname)
     from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (('public', 'register_sale'), ('private', 'find_registered_sale'), ('private', 'check_sale_payload_shape'), ('private', 'is_json_integer'))),
  array['private.check_sale_payload_shape definer=f volatile=f config={"search_path=\"\""}',
        'private.find_registered_sale definer=f volatile=t config={"search_path=\"\""}',
        'private.is_json_integer definer=f volatile=f config={"search_path=\"\""}',
        'public.register_sale definer=f volatile=t config={"search_path=\"\""}'],
  'security invoker y search_path vacío; las que releen la venta son volatile (ven lo último confirmado)');
select is(
  (select array_agg(f || ' ' || r order by f, r)
     from unnest(array['public.register_sale(uuid, jsonb)', 'private.find_registered_sale(uuid, jsonb)',
                       'private.check_sale_payload_shape(jsonb)', 'private.is_json_integer(jsonb, numeric)']) f
    cross join unnest(array['anon', 'authenticated', 'service_role']) r
    where has_function_privilege(r, f, 'execute')),
  array['private.check_sale_payload_shape(jsonb) authenticated', 'private.find_registered_sale(uuid, jsonb) authenticated',
        'private.is_json_integer(jsonb, numeric) authenticated',
        'public.register_sale(uuid, jsonb) authenticated'],
  'EXECUTE solo para authenticated');

-- ---------------------------------------------------------------------------
-- 2. Venta combinada de KB 13 §2.3
-- ---------------------------------------------------------------------------
select tests.as_user('beto');
select pg_temp.keep('kb', pg_temp.payload(330000, 'unit 2000 150000; manual 1000 30000', 'qr 165000 123456789; cash 165000 200000'));
select is(
  pg_temp.register(pg_temp.kept('kb')),
  jsonb_build_object('id', pg_temp.kept('kb') ->> 'id', 'sale_number', 1, 'status', 'completed', 'sold_at', now(),
                     'cash_session_id', current_setting('tests.sl1'), 'total_cents', 330000, 'change_cents', 35000,
                     'already_registered', false),
  'el employee registra la venta combinada y recibe número, total y vuelto en centavos');
select results_eq(
  format($$select organization_id, location_id, cash_session_id, total, status, origin, late_sync, created_by, sold_at, device_sold_at
             from public.sales where id = %L$$, pg_temp.kept('kb') ->> 'id'),
  $$select current_setting('tests.org_a')::uuid, current_setting('tests.l1')::uuid, current_setting('tests.sl1')::uuid,
           3300.00::numeric(14,2), 'completed', 'online', false, current_setting('tests.beto')::uuid, now(), null::timestamptz$$,
  'la venta queda en su local y su caja, a nombre de quien la cobró');
select results_eq(
  format($$select line_no, item_type, product_id, description, category_id, quantity, unit_price, price_source, list_price,
                  line_total, unit_cost, cost_basis, sold_at
             from public.sale_items where sale_id = %L order by line_no$$, pg_temp.kept('kb') ->> 'id'),
  $$values (1, 'product', current_setting('tests.p_unit')::uuid, 'Alfajor triple', current_setting('tests.cat')::uuid, 2.000::numeric(12,3),
            1500.00::numeric(14,2), 'catalog', 1500.00::numeric(14,2), 3000.00::numeric(14,2), 900.00::numeric(14,2), 'reference_cost', now()),
           (2, 'manual', null::uuid, 'Fotocopias', null::uuid, 1.000::numeric(12,3), 300.00::numeric(14,2), null, null::numeric(14,2),
            300.00::numeric(14,2), null::numeric(14,2), 'none', now())$$,
  'las líneas guardan nombre, categoría, precio de lista, costo y su base');
select results_eq(
  format($$select method_kind, cash_session_id, amount, cash_received, change_given, reference, status, created_by
             from public.payments where sale_id = %L order by method_kind$$, pg_temp.kept('kb') ->> 'id'),
  $$values ('cash', current_setting('tests.sl1')::uuid, 1650.00::numeric(14,2), 2000.00::numeric(14,2), 350.00::numeric(14,2), null, 'confirmed',
            current_setting('tests.beto')::uuid),
           ('qr_wallet', current_setting('tests.sl1')::uuid, 1650.00::numeric(14,2), null, null, '123456789', 'confirmed',
            current_setting('tests.beto')::uuid)$$,
  'los pagos guardan el monto aplicado, lo recibido, el vuelto y la referencia');

-- Los tres ejemplos de KB 13 §3.3.
select is(
  array(select (r ->> 'total_cents') || '/' || (r ->> 'change_cents')
          from (values (1, 'manual 1000 350000', 'cash 350000 500000'),
                       (2, 'manual 1000 800000', 'debit 500000 -; cash 300000 300000'),
                       (3, 'manual 1000 1200000', 'debit 700000 -; qr 500000 77')) e (n, items, pays)
         cross join lateral (select regexp_replace(items, '^manual 1000 ', '')::numeric as total) t
         cross join lateral pg_temp.register(pg_temp.payload(t.total, items, pays)) r
         order by n),
  array['350000/150000', '800000/0', '1200000/0'],
  'todo en efectivo con vuelto, mixto sin vuelto y sin efectivo');

-- Cualquier rol del local vende, a su nombre.
select tests.as_user('ana');
select is(pg_temp.code(pg_temp.payload(150000, 'unit 1000 150000', 'cash 150000 150000')), 'ok', 'el owner vende');
select tests.as_user('carla');
select is(pg_temp.code(pg_temp.payload(150000, 'unit 1000 150000', 'cash 150000 150000')), 'ok', 'el manager vende');
select tests.as_postgres();
select is(
  array(select s.created_by from public.sales s where s.location_id = current_setting('tests.l1')::uuid order by s.sale_number),
  array[current_setting('tests.beto')::uuid, current_setting('tests.beto')::uuid, current_setting('tests.beto')::uuid,
        current_setting('tests.beto')::uuid, current_setting('tests.ana')::uuid, current_setting('tests.carla')::uuid],
  'cada venta a nombre de quien la registró; todas las ventas de esta transacción entraron, con números seguidos');


-- ---------------------------------------------------------------------------
-- 3. Conversión exacta, precios y datos congelados
-- ---------------------------------------------------------------------------
select tests.as_user('beto');
select pg_temp.keep('min', pg_temp.payload(1, 'manual 1000 1', 'cash 1 1'));
select pg_temp.keep('max', pg_temp.payload(99999999999999, 'unit 1000 99999999999999', 'debit 99999999999999 -'));
select pg_temp.keep('milli', pg_temp.payload(100, 'kg 1 100000', 'cash 100 100'));
select pg_temp.keep('round', pg_temp.payload(2999, 'kg 1500 1999', 'cash 2999 3000'));
select is(
  array(select pg_temp.register(pg_temp.kept(k)) ->> 'total_cents' from unnest(array['min', 'max', 'milli', 'round']) with ordinality u (k, n) order by n),
  array['1', '99999999999999', '100', '2999'],
  'extremos: 1 centavo, el máximo, 1 milésima de kilo y 1,5 kg a $ 19,99');
select results_eq(
  format($$select s.total, i.quantity, i.unit_price, i.line_total from public.sales s join public.sale_items i on i.sale_id = s.id
            where s.id in (%L, %L, %L, %L) order by s.sale_number$$,
         pg_temp.kept('min') ->> 'id', pg_temp.kept('max') ->> 'id', pg_temp.kept('milli') ->> 'id', pg_temp.kept('round') ->> 'id'),
  $$values (0.01::numeric(14,2), 1.000::numeric(12,3), 0.01::numeric(14,2), 0.01::numeric(14,2)),
           (999999999999.99, 1.000, 999999999999.99, 999999999999.99), (1.00, 0.001, 1000.00, 1.00), (29.99, 1.500, 19.99, 29.99)$$,
  'quedan guardados exactos, sin coma flotante');

select pg_temp.keep('other_price', pg_temp.payload(170000, 'unit 1000 170000', 'cash 170000 170000'));
select pg_temp.keep('set_price', pg_temp.payload(50000, 'noprice 1000 50000 set', 'cash 50000 50000'));
select is(array[pg_temp.code(pg_temp.kept('other_price')), pg_temp.code(pg_temp.kept('set_price'))], array['ok', 'ok'],
  'se acepta un precio distinto al de lista y uno puesto en el mostrador');
select results_eq(
  format($$select unit_price, list_price, price_source from public.sale_items where sale_id in (%L, %L) order by unit_price desc$$,
         pg_temp.kept('other_price') ->> 'id', pg_temp.kept('set_price') ->> 'id'),
  $$values (1700.00::numeric(14,2), 1500.00::numeric(14,2), 'catalog'), (500.00, null, 'set_at_sale')$$,
  'la línea guarda lo cobrado y el precio de lista de ese momento');

select tests.as_postgres();
select pg_temp.keep('kb_before', to_jsonb(pg_temp.stored((pg_temp.kept('kb') ->> 'id')::uuid)));
update public.products set name = 'Alfajor nuevo', category_id = null, sale_price = 1700, reference_cost = 1000
 where id = current_setting('tests.p_unit')::uuid;
select is(to_jsonb(pg_temp.stored((pg_temp.kept('kb') ->> 'id')::uuid)), pg_temp.kept('kb_before'),
  'cambiar después nombre, categoría, precio y costo no toca la venta');

-- ---------------------------------------------------------------------------
-- 4. Hora de la venta (RN-OF-02)
-- ---------------------------------------------------------------------------
select tests.as_user('beto');
select pg_temp.keep('t' || n, pg_temp.payload(30000, 'manual 1000 30000', 'cash 30000 30000', jsonb_build_object('sold_at', now() + device::interval)))
  from (values (1, '-10 minutes'), (2, '-10 minutes -1 second'), (3, '10 minutes'), (4, '10 minutes 1 second'), (5, '-3 years')) e (n, device);
select is(pg_temp.code(pg_temp.kept('t' || n)), 'ok', 'registra la venta con hora corrida ' || n) from generate_series(1, 5) n;
select results_eq(
  $$select n, s.sold_at - now(), s.device_sold_at - now(), i.sold_at = s.sold_at
      from generate_series(1, 4) n
      join public.sales s on s.id = (pg_temp.kept('t' || n) ->> 'id')::uuid
      join public.sale_items i on i.sale_id = s.id
     order by n$$,
  $$values (1, interval '-10 minutes', null::interval, true), (2, interval '0', interval '-10 minutes -1 second', true),
           (3, interval '10 minutes', null, true), (4, interval '0', interval '10 minutes 1 second', true)$$,
  'hasta 10 minutos vale la hora del dispositivo; más allá, la del servidor, y la recibida queda en device_sold_at');
select is(
  (select pg_temp.register(pg_temp.payload(30000, 'manual 1000 30000', 'cash 30000 30000',
     jsonb_build_object('sold_at', to_char(now() at time zone 'America/Argentina/Mendoza', 'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00'))) ->> 'sold_at')::timestamptz,
  date_trunc('second', now()), 'entiende la hora con la zona del local');

-- ---------------------------------------------------------------------------
-- 5. Caja y acceso
-- ---------------------------------------------------------------------------
create function pg_temp.simple(p_session text, p_over jsonb default '{}', p_cash text default 'cash')
returns jsonb
language sql
volatile
as $$
  select pg_temp.payload(30000, 'manual 1000 30000', p_cash || ' 30000 30000',
                         jsonb_build_object('cash_session_id', current_setting('tests.' || p_session)) || p_over);
$$;

select pg_temp.keep('before_rows', to_jsonb(pg_temp.rows()));
select is(pg_temp.code(pg_temp.simple('sc1')), 'VT-E06', 'con la caja cerrada: VT-E06');
select tests.as_user('ana');
select is(pg_temp.code(pg_temp.simple('sl2')), 'VT-E01', 'caja de otro local: VT-E01 (aunque el owner la vea)');
select is(pg_temp.code(pg_temp.simple('sb')), 'VT-E01', 'caja de otro comercio: VT-E01');
select is(pg_temp.code(pg_temp.simple('sl1', jsonb_build_object('cash_session_id', gen_random_uuid()))), 'VT-E01', 'caja inexistente: VT-E01');
select is(pg_temp.code(pg_temp.simple('sl1'), 'lb'), 'VT-E01', 'el local de otro comercio: VT-E01');
select tests.as_user('leo');
select is(pg_temp.code(pg_temp.simple('sl1')), 'VT-E01', 'un employee de otro local no registra: VT-E01');
select tests.as_user('dora');
select is(pg_temp.code(pg_temp.simple('sl1')), 'VT-E01', 'alguien de otro comercio no registra: VT-E01');

select tests.as_user('sol');
select pg_temp.keep('susp', pg_temp.simple('ss', p_cash => 'cash_s'));
select is(pg_temp.code(pg_temp.kept('susp'), 'ls'), 'ok', 'con el comercio activo, vende');
select tests.as_postgres();
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('sol');
select is(pg_temp.code(pg_temp.simple('ss', p_cash => 'cash_s'), 'ls'), '42501', 'comercio suspendido: una venta nueva falla con 42501');
select is(pg_temp.register(pg_temp.kept('susp'), 'ls') ->> 'already_registered', 'true',
  'comercio suspendido: el reintento de una venta ya registrada la devuelve');

select tests.as_anon();
select throws_ok($$select public.register_sale('00000000-0000-4000-8000-000000000001', '{}')$$, '42501', null, 'anon no puede llamarla');
select tests.as_postgres();
set local role service_role;
select throws_ok($$select public.register_sale('00000000-0000-4000-8000-000000000001', '{}')$$, '42501', null,
  'service_role tampoco: una venta sin autor no existe');
reset role;
select is(pg_temp.rows(), (pg_temp.kept('before_rows') #>> '{}')::bigint + 3,
  'de todos esos rechazos no quedó ninguna fila (solo la venta válida de sol: 3 filas)');

-- ---------------------------------------------------------------------------
-- 6. Rechazos con código. La tabla está copiada en
-- src/features/pos/domain/__tests__/register-sale-cases.test.ts, y tests/tooling/register-sale-cases
-- verifica que sean iguales. Formato de líneas y pagos: pg_temp.items y pg_temp.payments.
-- Columnas: caso, total, líneas, pagos, código ('ok' = se registra), detalle (line_no o index).
-- ---------------------------------------------------------------------------
create temp table cases (n int generated always as identity, label text, total numeric, items text, payments text, code text, detail text);
insert into cases (label, total, items, payments, code, detail) values
-- register-sale-cases:start
  ('venta combinada', 330000, 'unit 2000 150000; manual 1000 30000', 'qr 165000 123456789; cash 165000 200000', 'ok', ''),
  ('kilo y medio con redondeo', 2999, 'kg 1500 1999', 'cash 2999 3000', 'ok', ''),
  ('fiado sin referencia', 150000, 'unit 1000 150000', 'other 150000 -', 'ok', ''),
  ('sin líneas', 0, '', 'cash 100 100', 'VT-E02', ''),
  ('cantidad cero', 0, 'unit 0 150000', 'cash 100 100', 'VT-E03', 'line_no=1'),
  ('cantidad negativa en la segunda línea', 120000, 'unit 1000 150000; manual -1000 30000', 'cash 120000 120000', 'VT-E03', 'line_no=2'),
  ('ítem manual fraccionado', 45000, 'manual 1500 30000', 'cash 45000 45000', 'VT-E03', 'line_no=1'),
  ('producto a precio cero', 30000, 'unit 1000 0; manual 1000 30000', 'cash 30000 30000', 'VT-E04', 'line_no=1'),
  ('ítem manual a precio cero', 150000, 'unit 1000 150000; manual 1000 0', 'cash 150000 150000', 'VT-E04', 'line_no=2'),
  ('ítem manual sin descripción', 30000, 'blank 1000 30000', 'cash 30000 30000', 'VT-E04', 'line_no=1'),
  ('línea fuera de rango', 100, 'manual 1000 30000; kg 999999999999 99999999999999', 'cash 100 100', 'VT-E03', 'line_no=2'),
  ('suma fuera de rango', 100, 'unit 1000 99999999999999; manual 1000 1', 'cash 100 100', 'VT-E03', ''),
  ('total que redondea a cero', 0, 'kg 4 100', 'cash 100 100', 'VT-E03', ''),
  ('total manipulado con sus pagos', 300000, 'unit 2000 150000; manual 1000 30000', 'cash 300000 300000', 'VT-E07', ''),
  ('total con un centavo de más', 150001, 'unit 1000 150000', 'cash 150001 150001', 'VT-E07', ''),
  ('sin pagos', 150000, 'unit 1000 150000', '', 'PA-E01', ''),
  ('pagos que no alcanzan', 150000, 'unit 1000 150000', 'debit 100000 -; cash 40000 40000', 'PA-E01', ''),
  ('efectivo aplicado de más', 150000, 'unit 1000 150000', 'cash 200000 200000', 'PA-E01', ''),
  ('débito mayor que el total', 150000, 'unit 1000 150000', 'debit 200000 -', 'PA-E02', ''),
  ('recibido menor que el efectivo', 150000, 'unit 1000 150000', 'debit 50000 -; cash 100000 90000', 'PA-E03', 'index=1'),
  ('dos pagos en efectivo', 150000, 'unit 1000 150000', 'cash 100000 100000; cash 50000 50000', 'PA-E04', ''),
  ('medio inactivo', 150000, 'unit 1000 150000', 'off 150000 -', 'PA-E05', 'index=0'),
  ('medio de otro comercio', 150000, 'unit 1000 150000', 'cash 100000 100000; foreign 50000 -', 'PA-E05', 'index=1'),
  ('medio declarado con otro tipo', 150000, 'unit 1000 150000', 'badkind 150000 1', 'PA-E05', 'index=0'),
  ('falta la referencia', 150000, 'unit 1000 150000', 'cash 100000 100000; qr 50000 -', 'PA-E06', 'index=1'),
  ('pago en cero', 150000, 'unit 1000 150000', 'debit 0 -; cash 150000 150000', 'PA-E07', 'index=0'),
  ('pago negativo', 150000, 'unit 1000 150000', 'cash 200000 200000; debit -50000 -', 'PA-E07', 'index=1'),
  ('dos problemas: total y medio', 100, 'unit 1000 150000', 'off 100 -', 'VT-E07', ''),
  ('dos problemas: precio en la 1 y cantidad en la 2', 100, 'unit 1000 0; manual 0 30000', 'cash 100 100', 'VT-E03', 'line_no=2'),
  ('dos problemas: monto en el 0 y medio en el 1', 150000, 'unit 1000 150000', 'debit 0 -; off 150000 -', 'PA-E05', 'index=1'),
  ('dos problemas: dos efectivos y débito de más', 150000, 'unit 1000 150000', 'cash 100 100; cash 100 100; debit 200000 -', 'PA-E04', ''),
  ('dos problemas: referencia y suma', 150000, 'unit 1000 150000', 'qr 100000 -', 'PA-E01', ''),
  ('dos problemas: recibido y referencia', 150000, 'unit 1000 150000', 'cash 50000 100; qr 100000 -', 'PA-E06', 'index=1');
-- register-sale-cases:end
grant select on cases to authenticated;

-- 'código|detalle|filas nuevas|números gastados' de registrar ese payload.
create function pg_temp.probe(p_payload jsonb)
returns text
language plpgsql
volatile
as $$
declare
  v_rows bigint := pg_temp.rows();
  v_number int := pg_temp.last_number('l1');
  v_result jsonb := pg_temp.register(p_payload);
  v_detail jsonb := pg_temp.detail(v_result);
begin
  return concat_ws('|',
    case when v_result ? 'error' then coalesce(nullif(v_result ->> 'hint', ''), v_result ->> 'error') else 'ok' end,
    coalesce('line_no=' || (v_detail ->> 'line_no'), 'index=' || (v_detail ->> 'index'), ''),
    pg_temp.rows() - v_rows, pg_temp.last_number('l1') - v_number);
end;
$$;

select tests.as_user('beto');
select is(
  case when c.code = 'ok' then split_part(pg_temp.probe(p), '|', 1) else pg_temp.probe(p) end,
  case when c.code = 'ok' then 'ok' else c.code || '|' || c.detail || '|0|0' end,
  'caso: ' || c.label)
  from (select * from cases order by n) c cross join lateral pg_temp.payload(c.total, c.items, c.payments) p;

-- ---------------------------------------------------------------------------
-- 7. Lo que solo sabe la base
-- ---------------------------------------------------------------------------
select is(pg_temp.probe(pg_temp.payload(180000, 'manual 1000 30000; ' || p || ' 1000 150000', 'cash 180000 180000')), 'VT-E05|line_no=2|0|0',
  'producto no disponible (' || p || '): VT-E05 con su línea')
  from unnest(array['off', 'missing', 'foreign']) p;
select is(pg_temp.probe(pg_temp.payload(225000, 'unit 1500 150000', 'cash 225000 225000')), 'VT-E03|line_no=1|0|0',
  'una fracción de un producto por unidad: VT-E03');
select is(pg_temp.probe(pg_temp.payload(50000, 'noprice 1000 50000', 'cash 50000 50000')), 'VT-E04|line_no=1|0|0',
  'precio "de catálogo" en un producto sin precio: VT-E04');
select is(pg_temp.probe(jsonb_set(pg_temp.simple('sl1'), '{items,0,description}', to_jsonb(U&'\200B\00A0\FEFF'::text))),
  'VT-E04|line_no=1|0|0', 'una descripción con solo caracteres invisibles: VT-E04');
select is(pg_temp.probe(jsonb_set(pg_temp.payload(30000, 'manual 1000 30000', 'qr 30000 x'), '{payments,0,reference}', to_jsonb(U&'\200B'::text))),
  'PA-E06|index=0|0|0', 'una referencia obligatoria con solo caracteres invisibles: PA-E06');
select is(pg_temp.probe(pg_temp.payload(100, 'off 1000 150000', 'cash 100 100')), 'VT-E07||0|0',
  'dos problemas: el total (que también controla la app) se informa antes que el producto');
select pg_temp.keep('fiado', jsonb_set(pg_temp.payload(30000, 'manual 1000 30000', 'other 30000 x'), '{payments,0,reference}', '"  Marta "'));
select is(pg_temp.register(pg_temp.kept('fiado')) ->> 'change_cents', '0', 'un fiado se registra, sin vuelto');
select is((select reference from public.payments where sale_id = (pg_temp.kept('fiado') ->> 'id')::uuid), 'Marta', 'la referencia queda normalizada');

-- El tope del contrato: 500 líneas y 10 pagos.
select is(
  pg_temp.code(pg_temp.payload(500 * 100, (select string_agg('manual 1000 100', '; ') from generate_series(1, 500)),
    (select string_agg('debit 100 -', '; ') from generate_series(1, 9)) || '; cash 49100 49100')),
  'ok', '500 líneas y 10 pagos se registran');

-- ---------------------------------------------------------------------------
-- 8. Forma del payload: quien llama por la API no pasó por Zod. El error dice el campo, nunca el valor.
-- ---------------------------------------------------------------------------
-- Payload con una línea de producto, una manual, un pago no efectivo y uno en efectivo; lo que hay en
-- `p_path` se reemplaza por `p_value` (NULL de SQL = se borra la clave).
create function pg_temp.mutated(p_path text, p_value jsonb)
returns jsonb
language sql
volatile
as $$
  select case when p_value is null then b #- p_path::text[] else jsonb_set(b, p_path::text[], p_value) end
    from pg_temp.payload(180000, 'unit 1000 150000; manual 1000 30000', 'debit 80000 1; cash 100000 100000') b;
$$;

select is(pg_temp.code(pg_temp.mutated('{items,0,price_source}', '"catalog"')), 'ok', 'el payload base de esta sección es válido');
select is(
  (select concat_ws('|', r ->> 'error', r ->> 'hint', d ->> 'reason', d ->> 'field')
     from pg_temp.register(pg_temp.mutated(c.path, c.value)) r
    cross join lateral (select pg_temp.detail(r) as d) x),
  '22023|' || c.code || '|invalid_shape|' || c.field,
  'forma inválida: ' || c.path || ' = ' || coalesce(left(c.value::text, 40), '(falta)'))
  from (values
    ('{version}', '2'::jsonb, 'VT-E03', 'version'), ('{version}', null, 'VT-E03', 'version'), ('{version}', '"1"', 'VT-E03', 'version'),
    ('{id}', '"0190a000-0000-4000-8000-000000000001"', 'VT-E03', 'id'), ('{id}', '"01A1660E-AC00-7000-8000-000000000000"', 'VT-E03', 'id'),
    ('{id}', null, 'VT-E03', 'id'),
    ('{cash_session_id}', '"caja-1"', 'VT-E03', 'cash_session_id'), ('{cash_session_id}', '7', 'VT-E03', 'cash_session_id'),
    ('{sold_at}', '"2026-10-15T17:32:05"', 'VT-E03', 'sold_at'), ('{sold_at}', '"2026-13-45T17:32:05Z"', 'VT-E03', 'sold_at'),
    ('{sold_at}', '"infinity"', 'VT-E03', 'sold_at'), ('{sold_at}', null, 'VT-E03', 'sold_at'),
    ('{total_cents}', '180000.0', 'VT-E03', 'total_cents'), ('{items,0,line_no}', '1.0', 'VT-E03', 'line_no'),
    ('{total_cents}', '12.5', 'VT-E03', 'total_cents'), ('{total_cents}', '"180000"', 'VT-E03', 'total_cents'),
    ('{total_cents}', '100000000000000', 'VT-E03', 'total_cents'), ('{total_cents}', '1e400', 'VT-E03', 'total_cents'),
    ('{total_cents}', 'null', 'VT-E03', 'total_cents'),
    ('{items}', '{}', 'VT-E03', 'items'), ('{items}', null, 'VT-E03', 'items'), ('{items,0}', '"x"', 'VT-E03', 'items'),
    ('{items,1,line_no}', '3', 'VT-E03', 'line_no'), ('{items,1,line_no}', '"2"', 'VT-E03', 'line_no'),
    ('{items,0,item_type}', '"service"', 'VT-E03', 'item_type'), ('{items,0,product_id}', '"P1"', 'VT-E03', 'product_id'),
    ('{items,0,product_id}', null, 'VT-E03', 'product_id'), ('{items,0,price_source}', null, 'VT-E03', 'price_source'),
    ('{items,0,price_source}', '"manual"', 'VT-E03', 'price_source'),
    ('{items,0,quantity_milli}', '1000.5', 'VT-E03', 'quantity_milli'), ('{items,0,quantity_milli}', '1000000000000', 'VT-E03', 'quantity_milli'),
    ('{items,0,quantity_milli}', '"1000"', 'VT-E03', 'quantity_milli'), ('{items,0,unit_price_cents}', '0.5', 'VT-E03', 'unit_price_cents'),
    ('{items,0,unit_price_cents}', null, 'VT-E03', 'unit_price_cents'),
    ('{items,1,description}', to_jsonb(repeat('a', 121)), 'VT-E03', 'description'), ('{items,1,description}', '7', 'VT-E03', 'description'),
    ('{items,1,description}', null, 'VT-E03', 'description'),
    ('{items,0,description}', '"x"', 'VT-E03', 'description'), ('{items,1,price_source}', '"catalog"', 'VT-E03', 'price_source'),
    ('{items,1,product_id}', '"00000000-0000-4000-8000-000000000001"', 'VT-E03', 'product_id'),
    ('{payments}', '"x"', 'PA-E07', 'payments'), ('{payments}', null, 'PA-E07', 'payments'), ('{payments,0}', '1', 'PA-E07', 'payments'),
    ('{payments,0,payment_method_id}', '"efectivo"', 'PA-E07', 'payment_method_id'), ('{payments,0,method_kind}', '"crypto"', 'PA-E07', 'method_kind'),
    ('{payments,0,method_kind}', null, 'PA-E07', 'method_kind'),
    ('{payments,0,amount_cents}', '1.5', 'PA-E07', 'amount_cents'), ('{payments,0,amount_cents}', 'true', 'PA-E07', 'amount_cents'),
    ('{payments,0,reference}', '7', 'PA-E07', 'reference'), ('{payments,0,reference}', to_jsonb(repeat('9', 101)), 'PA-E07', 'reference'),
    ('{payments,0,cash_received_cents}', '100', 'PA-E07', 'cash_received_cents'),
    ('{payments,1,cash_received_cents}', null, 'PA-E07', 'cash_received_cents'), ('{payments,1,cash_received_cents}', '0.5', 'PA-E07', 'cash_received_cents'),
    ('{payments,1,reference}', '"x"', 'PA-E07', 'reference')
  ) as c (path, value, code, field);
select is(pg_temp.code(p.payload), p.code, 'forma inválida: ' || p.label)
  from (values
    (null::jsonb, 'VT-E03', 'payload NULL'), ('[]', 'VT-E03', 'un arreglo'), ('"x"', 'VT-E03', 'un texto'), ('{}', 'VT-E03', 'un objeto vacío'),
    (pg_temp.payload(501 * 100, (select string_agg('manual 1000 100', '; ') from generate_series(1, 501)), 'cash 50100 50100'), 'VT-E03', '501 líneas'),
    (pg_temp.payload(1100, 'manual 1000 1100', (select string_agg('debit 100 -', '; ') from generate_series(1, 11))), 'PA-E07', '11 pagos')
  ) as p (payload, code, label);

-- ---------------------------------------------------------------------------
-- 9. Reintento con el mismo contenido
-- ---------------------------------------------------------------------------
select tests.as_postgres();
select set_config('tests.sr1', pg_temp.open_new('l1', 'Caja R1')::text, true), set_config('tests.sr2', pg_temp.open_new('l1', 'Caja R2')::text, true);
select set_config('tests.p_retry', tests.create_product(current_setting('tests.org_a')::uuid, 'Para reintentar', 1000)::text, true);
insert into public.payment_methods (organization_id, name, kind, sort_order) values (current_setting('tests.org_a')::uuid, 'Posnet viejo', 'debit_card', 9);
select set_config('tests.m_retry', tests.payment_method_of(current_setting('tests.org_a')::uuid, 'Posnet viejo')::text, true);

select tests.as_user('beto');
select pg_temp.keep('r', pg_temp.payload(130000, 'retry 1000 100000; manual 1000 30000', 'retry 30000 777; other 50000 Marta; cash 50000 60000',
  jsonb_build_object('cash_session_id', current_setting('tests.sr1'))));
select pg_temp.keep('r1', pg_temp.register(pg_temp.kept('r')));
select is(pg_temp.kept('r1') ->> 'already_registered', 'false', 'el primer envío registra');
select pg_temp.keep('again', pg_temp.kept('r1') || '{"already_registered": true}');
select pg_temp.keep('r_stored', to_jsonb(pg_temp.stored((pg_temp.kept('r') ->> 'id')::uuid)));
select is(pg_temp.register(pg_temp.kept('r')), pg_temp.kept('again'), 'el reintento devuelve la misma venta, con el mismo número');
select is(pg_temp.last_number('l1'), (pg_temp.kept('r1') ->> 'sale_number')::int, 'el contador avanzó uno solo');

select tests.as_postgres();
update public.products set status = 'inactive', name = 'Renombrado' where id = current_setting('tests.p_retry')::uuid;
update public.payment_methods set is_active = false where id = current_setting('tests.m_retry')::uuid;
select tests.close_cash_session_for_tests(current_setting('tests.sr1')::uuid, 0);
select tests.as_user('beto');
select is(pg_temp.register(pg_temp.kept('r')), pg_temp.kept('again'),
  'con la caja cerrada y el producto y el medio desactivados después, la devuelve igual');
select is(pg_temp.register(pg_temp.kept('r') || jsonb_build_object('cash_session_id', current_setting('tests.sr2'))), pg_temp.kept('again'),
  'con otra caja del local devuelve la venta, con la caja en la que entró');
select is(pg_temp.register(pg_temp.kept('r') || jsonb_build_object('sold_at', now() - interval '5 minutes')), pg_temp.kept('again'),
  'otra hora no la hace distinta');
select is(
  pg_temp.register(jsonb_set(jsonb_set(jsonb_set(pg_temp.kept('r'), '{payments}', jsonb_build_array(
      pg_temp.kept('r') #> '{payments,2}', pg_temp.kept('r') #> '{payments,1}', pg_temp.kept('r') #> '{payments,0}')),
    '{payments,1,reference}', '"  Marta  "'), '{items,1,description}', to_jsonb(U&'\00A0Fotocopias '::text))),
  pg_temp.kept('again'), 'el orden de los pagos y los espacios de más no cuentan');

-- La hora se corrigió al registrar: el reintento trae la original y coincide igual.
select pg_temp.keep('late', pg_temp.simple('sl1', jsonb_build_object('sold_at', now() - interval '1 hour')));
select is(array[pg_temp.register(pg_temp.kept('late')) ->> 'already_registered', pg_temp.register(pg_temp.kept('late')) ->> 'already_registered'],
  array['false', 'true'], 'una venta con la hora corregida también se reconoce');

-- ---------------------------------------------------------------------------
-- 10. Mismo id, otro contenido (VT-E12)
-- ---------------------------------------------------------------------------
select is(
  (select concat_ws('|', r ->> 'error', r ->> 'hint', nullif(r ->> 'detail', '')) from pg_temp.register(pg_temp.kept('r') || c.over) r),
  '55000|VT-E12|' || jsonb_build_object('sale_number', (pg_temp.kept('r1') ->> 'sale_number')::int)::text,
  'mismo id con ' || c.label || ': VT-E12 con el número de la registrada')
  from (
    select 'una línea más y el total nuevo' as label, jsonb_build_object('total_cents', 160000, 'items', pg_temp.items('retry 1000 100000; manual 1000 30000; manual 1000 30000')) as over
    union all select 'otro total', '{"total_cents": 130001}'
    union all select 'una línea menos', jsonb_build_object('items', pg_temp.items('retry 1000 100000'))
    union all select 'otro producto', jsonb_build_object('items', pg_temp.items('unit 1000 100000; manual 1000 30000'))
    union all select 'otro tipo de línea', jsonb_build_object('items', pg_temp.items('manual 1000 100000; manual 1000 30000'))
    union all select 'otra cantidad', jsonb_build_object('items', pg_temp.items('retry 2000 100000; manual 1000 30000'))
    union all select 'otro precio', jsonb_build_object('items', pg_temp.items('retry 1000 100001; manual 1000 30000'))
    union all select 'otro origen del precio', jsonb_build_object('items', pg_temp.items('retry 1000 100000 set; manual 1000 30000'))
    union all select 'otra descripción', jsonb_build_object('items', jsonb_set(pg_temp.kept('r') -> 'items', '{1,description}', '"Copias"'))
    union all select 'otro medio', jsonb_build_object('payments', pg_temp.payments('debit 30000 777; other 50000 Marta; cash 50000 60000'))
    union all select 'otro reparto de montos', jsonb_build_object('payments', pg_temp.payments('retry 40000 777; other 40000 Marta; cash 50000 60000'))
    union all select 'otro recibido', jsonb_build_object('payments', pg_temp.payments('retry 30000 777; other 50000 Marta; cash 50000 70000'))
    union all select 'otra referencia', jsonb_build_object('payments', pg_temp.payments('retry 30000 777; other 50000 Carlos; cash 50000 60000'))
    union all select 'un pago menos', jsonb_build_object('payments', pg_temp.payments('retry 30000 777; other 50000 Marta'))
    union all select 'un pago repetido', jsonb_build_object('payments', pg_temp.payments('retry 30000 777; retry 30000 777; other 50000 Marta; cash 50000 60000'))
  ) c;
select tests.as_user('ana');
select is(pg_temp.code(pg_temp.kept('r') || jsonb_build_object('cash_session_id', current_setting('tests.sl2')), 'l2'), 'VT-E12',
  'mismo id enviado desde otro local: VT-E12');
select tests.as_user('leo');
select is(
  (select concat_ws('|', r ->> 'error', r ->> 'hint', coalesce(nullif(r ->> 'detail', ''), '-'))
     from pg_temp.register(pg_temp.simple('sl2', jsonb_build_object('id', pg_temp.kept('r') ->> 'id')), 'l2') r),
  '55000|VT-E12|-', 'un id de una venta que no puede ver (otro local): VT-E12 sin detalle');
select tests.as_user('dora');
select is(
  (select concat_ws('|', r ->> 'error', r ->> 'hint', coalesce(nullif(r ->> 'detail', ''), '-'))
     from pg_temp.register(pg_temp.simple('sb', jsonb_build_object('id', pg_temp.kept('r') ->> 'id'), 'cash_b'), 'lb') r),
  '55000|VT-E12|-', 'un id de otro comercio: VT-E12 sin detalle');
select tests.as_postgres();
select is(array[pg_temp.last_number('l2'), pg_temp.last_number('lb')], array[0, 0], 'y no gastan números');
select is(to_jsonb(pg_temp.stored((pg_temp.kept('r') ->> 'id')::uuid)), pg_temp.kept('r_stored'), 'la venta registrada quedó intacta');

-- Venta anulada: se devuelve anulada, no se crea otra.
select tests.void_sale((pg_temp.kept('r') ->> 'id')::uuid);
select tests.as_user('beto');
select is(pg_temp.register(pg_temp.kept('r')), pg_temp.kept('again') || '{"status": "voided"}',
  'el reintento de una venta anulada la devuelve con status voided');

-- Después de register_sale los tres controles de C-15 quedan diferidos otra vez. En la misma transacción se
-- arma otra venta a mano, incompleta: ningún INSERT falla en el momento y sí al pasar a IMMEDIATE. Devuelve
-- 'paso|sqlstate|código' del primer error: con uno de los tres sin diferir, el paso es el de su tabla.
create function pg_temp.incomplete_sale(p_with_lines boolean)
returns text
language plpgsql
as $$
declare
  v_id uuid := pg_temp.v7()::uuid;
  v_org uuid := current_setting('tests.org_a')::uuid;
  v_location uuid := current_setting('tests.l1')::uuid;
  v_session uuid := current_setting('tests.sl1')::uuid;
  v_step text := 'venta';
  v_hint text;
begin
  insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total)
  values (v_id, v_org, v_location, v_session, now(), 300);
  if p_with_lines then
    v_step := 'línea';
    insert into public.sale_items (organization_id, location_id, sale_id, line_no, item_type, description, quantity, unit_price, cost_basis)
    values (v_org, v_location, v_id, 1, 'manual', 'Fotocopias', 1, 300, 'none');
    v_step := 'pago';
    insert into public.payments (organization_id, location_id, sale_id, cash_session_id, payment_method_id, method_kind, amount, cash_received)
    values (v_org, v_location, v_id, v_session, current_setting('tests.m_cash')::uuid, 'cash', 100, 100);
  end if;
  v_step := 'immediate';
  set constraints public.sales_check_integrity, public.sale_items_check_integrity,
    public.payments_check_integrity immediate;
  return 'sin error';
exception
  when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    return concat_ws('|', v_step, sqlstate, v_hint);
end;
$$;

select is(pg_temp.code(pg_temp.simple('sl1')), 'ok', 'una venta registrada antes, en esta misma transacción');
select is(pg_temp.incomplete_sale(false), 'immediate|23514|VT-E02',
  'después de register_sale, una venta sin líneas falla recién al pasar a IMMEDIATE');
select is(pg_temp.incomplete_sale(true), 'immediate|23514|PA-E01',
  'y una con línea y pago parcial también: los controles de líneas y pagos quedaron diferidos');

-- Ningún mensaje ni detalle lleva la referencia de un pago (dato personal).
select ok(
  (select bool_and(r ? 'error' and r::text not like '%Marta%')
     from unnest(array[
       pg_temp.kept('r') || '{"total_cents": 1}',
       pg_temp.payload(150000, 'unit 1000 150000', 'other 100 Marta'),
       pg_temp.payload(150000, 'unit 1000 150000', 'off 150000 Marta')]) p
    cross join lateral pg_temp.register(p) r),
  'la referencia del pago nunca vuelve en un error');

select tests.as_postgres();
select * from finish();
rollback;
