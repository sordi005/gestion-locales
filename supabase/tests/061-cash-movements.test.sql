-- Movimientos de efectivo (`cash_movements`, C-14, D6): gastos, pagos a proveedores, retiros,
-- aportes y devoluciones del cajón. Datos obligatorios por tipo, solo en una sesión abierta, solo
-- se anulan (nunca se editan ni se borran) y aislamiento entre comercios y entre locales.
-- Las fixtures se arman con los helpers de `tests` y NUNCA con los datos demo del seed.
-- Corre en una transacción que se revierte.
--
-- Fixtures:
--   A (L1, L2)   ana owner · carla manager asignada a L1 · beto employee asignado solo a L1
--   B (LB)       dora owner
--   S (LS)       sol owner · seba employee asignado a LS (la organización se suspende dentro del test)
--   Sesiones     sL1 abierta en L1 · sL2 abierta en L2 · sC1 CERRADA en L1 (otra caja) · sB abierta en LB · sS abierta en LS
--   Proveedores  supA (de A) · supB (de B)
begin;

select plan(76);

select set_config('tests.org_a', tests.create_org('cm-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('cm-org-b')::text, true);
select set_config('tests.org_s', tests.create_org('cm-org-s')::text, true);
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

select tests.assign_location('carla', current_setting('tests.l1')::uuid);
select tests.assign_location('beto', current_setting('tests.l1')::uuid);
select tests.assign_location('seba', current_setting('tests.ls')::uuid);

select set_config('tests.sup_a', tests.create_supplier(current_setting('tests.org_a')::uuid, 'Reparto A')::text, true);
select set_config('tests.sup_b', tests.create_supplier(current_setting('tests.org_b')::uuid, 'Reparto B')::text, true);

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

-- Movimiento con un INSERT común (corren los triggers reales); devuelve su id.
create function pg_temp.mov(
  p_session uuid, p_type text, p_amount numeric,
  p_description text default null, p_supplier uuid default null, p_sale uuid default null
)
returns uuid
language sql
as $$
  insert into public.cash_movements
    (organization_id, location_id, cash_session_id, type, amount, description, supplier_id, sale_id)
  select s.organization_id, s.location_id, s.id, p_type, p_amount, p_description, p_supplier, p_sale
    from public.cash_sessions s where s.id = p_session
  returning id;
$$;

-- Sesiones: sL1 y sL2 abiertas; sC1 en otra caja de L1, abierta y después cerrada; sB y sS abiertas.
select set_config('tests.sl1', tests.open_cash_session(current_setting('tests.l1')::uuid, 1000, current_setting('tests.ana')::uuid)::text, true);
select set_config('tests.sl2', tests.open_cash_session(current_setting('tests.l2')::uuid, 1000, current_setting('tests.ana')::uuid)::text, true);
select set_config('tests.sb', tests.open_cash_session(current_setting('tests.lb')::uuid, 1000, current_setting('tests.dora')::uuid)::text, true);
select set_config('tests.ss', tests.open_cash_session(current_setting('tests.ls')::uuid, 1000, current_setting('tests.sol')::uuid)::text, true);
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

  -- Un movimiento hecho mientras la sesión estaba abierta (se usa para probar la anulación
  -- después del cierre).
  insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, description)
  values (current_setting('tests.org_a')::uuid, current_setting('tests.l1')::uuid, v_session, 'expense', 77, 'Hecho antes del cierre')
  returning id into v_session;
  perform set_config('tests.m_c1', v_session::text, true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Modelo: datos obligatorios y prohibidos por tipo (como postgres, con INSERT comunes)
-- ---------------------------------------------------------------------------

select lives_ok(
  format($$select pg_temp.mov(%L, 'expense', 1400, 'Artículos de limpieza')$$, current_setting('tests.sl1')),
  'un gasto con descripción se crea'
);
select results_eq(
  format($$select status, occurred_at is not null, voided_at is null, voided_by is null, void_reason is null,
                  organization_id = %L::uuid, location_id = %L::uuid
             from public.cash_movements where cash_session_id = %L$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  $$values ('registered'::text, true, true, true, true, true, true)$$,
  'el movimiento nace registered, con occurred_at y sin datos de anulación'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'expense', 100)$$, current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_expense_description_check"',
  'un gasto sin descripción falla por el CHECK del gasto'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'expense', 100, '   ')$$, current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_expense_description_check"',
  'un gasto con descripción en blanco falla por el CHECK del gasto'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'supplier_payment', 100)$$, current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_supplier_payment_supplier_check"',
  'un pago a proveedor sin proveedor falla por el CHECK del pago a proveedor'
);
select lives_ok(
  format($$select pg_temp.mov(%L, 'supplier_payment', 8000, null, %L)$$, current_setting('tests.sl1'), current_setting('tests.sup_a')),
  'un pago a un proveedor de la organización se crea (sin descripción)'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'supplier_payment', 8000, null, %L)$$, current_setting('tests.sl1'), current_setting('tests.sup_b')),
  '23503', null,
  'un pago a un proveedor de otro comercio falla por la FK compuesta'
);
select lives_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, supplier_id, purchase_id)
           values (%L, %L, %L, 'supplier_payment', 50, %L, gen_random_uuid())$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1'), current_setting('tests.sup_a')),
  'un pago a proveedor puede traer purchase_id (sin FK hasta C-31)'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'refund', 100)$$, current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_refund_sale_check"',
  'una devolución sin venta falla por el CHECK de la devolución'
);
select lives_ok(
  format($$select pg_temp.mov(%L, 'refund', 100, null, null, %L)$$,
         current_setting('tests.sl1'), tests.create_sale(current_setting('tests.sl1')::uuid)),
  'una devolución de una venta del local se crea'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'refund', 100, null, null, gen_random_uuid())$$, current_setting('tests.sl1')),
  '23503', null,
  'una devolución de una venta inexistente falla por la FK compuesta'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'refund', 100, null, null, %L)$$,
         current_setting('tests.sl1'), tests.create_sale(current_setting('tests.sl2')::uuid)),
  '23503', null,
  'una devolución de una venta de otro local falla por la FK compuesta'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'refund', 100, null, null, %L)$$,
         current_setting('tests.sl1'), tests.create_sale(current_setting('tests.sb')::uuid)),
  '23503', null,
  'una devolución de una venta de otro comercio falla por la FK compuesta'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'withdrawal', 100, null, %L)$$, current_setting('tests.sl1'), current_setting('tests.sup_a')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_supplier_only_in_payment_check"',
  'un retiro con supplier_id falla por el CHECK'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, purchase_id)
           values (%L, %L, %L, 'deposit', 100, gen_random_uuid())$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_supplier_only_in_payment_check"',
  'un aporte con purchase_id falla por el CHECK'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'deposit', 100, null, null, gen_random_uuid())$$, current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_sale_only_in_refund_check"',
  'un aporte con sale_id falla por el CHECK'
);
select lives_ok(
  format($$select pg_temp.mov(%L, 'withdrawal', 20000), pg_temp.mov(%L, 'deposit', 3000)$$, current_setting('tests.sl1'), current_setting('tests.sl1')),
  'un retiro y un aporte sin descripción se crean'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'expense', 0, 'Nada')$$, current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_amount_check"',
  'un monto 0 falla por el CHECK'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'expense', -5, 'Negativo')$$, current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_amount_check"',
  'un monto negativo falla por el CHECK'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'prestamo', 5)$$, current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_type_check"',
  'un tipo que no existe falla por el CHECK'
);
select throws_ok(
  format($$select pg_temp.mov(%L, 'expense', 5, %L)$$, current_setting('tests.sl1'), repeat('x', 201)),
  '23514', null,
  'una descripción de más de 200 caracteres falla por el CHECK'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, description, expense_category)
           values (%L, %L, %L, 'expense', 5, 'x', %L)$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1'), repeat('x', 61)),
  '23514', null,
  'una categoría de más de 60 caracteres falla por el CHECK'
);

-- Normalización de textos
select pg_temp.mov(current_setting('tests.sl1')::uuid, 'expense', 10, E'  Artículos \t de   limpieza  ');
select is(
  (select description from public.cash_movements
    where cash_session_id = current_setting('tests.sl1')::uuid and amount = 10),
  'Artículos de limpieza',
  'la descripción se guarda normalizada'
);
insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, description, expense_category)
values (current_setting('tests.org_a')::uuid, current_setting('tests.l1')::uuid, current_setting('tests.sl1')::uuid,
        'expense', 11, 'Con categoría en blanco', '   ');
select is(
  (select expense_category from public.cash_movements
    where cash_session_id = current_setting('tests.sl1')::uuid and amount = 11),
  null,
  'una categoría en blanco queda NULL'
);

-- FK compuesta con la sesión: ni de otro local ni de otro comercio
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount)
           values (%L, %L, %L, 'deposit', 5)$$, current_setting('tests.org_a'), current_setting('tests.l2'), current_setting('tests.sl1')),
  '23503', null,
  'un movimiento con la sesión de otro local falla por la FK compuesta'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount)
           values (%L, %L, %L, 'deposit', 5)$$, current_setting('tests.org_b'), current_setting('tests.lb'), current_setting('tests.sl1')),
  '23503', null,
  'un movimiento con la sesión de otro comercio falla por la FK compuesta'
);

-- Coherencia de la anulación (CHECK): voided exige motivo; registered no trae datos de anulación
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, status)
           values (%L, %L, %L, 'deposit', 5, 'voided')$$, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_voided_has_reason_check"',
  'un movimiento voided sin motivo ni fecha falla por el CHECK'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, void_reason)
           values (%L, %L, %L, 'deposit', 5, 'motivo')$$, current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  '23514',
  'new row for relation "cash_movements" violates check constraint "cash_movements_registered_has_no_void_check"',
  'un movimiento registered con motivo de anulación falla por el CHECK'
);

-- ---------------------------------------------------------------------------
-- Solo en una sesión abierta (CJ-E04): también para quien no pasa por RLS
-- ---------------------------------------------------------------------------

select tests.close_cash_session_for_tests(current_setting('tests.sc1')::uuid, 0);

select set_config('tests.err', array_to_string(pg_temp.try(format($$select pg_temp.mov(%L, 'deposit', 100)$$, current_setting('tests.sc1'))), '|'), true);
select is(
  split_part(current_setting('tests.err'), '|', 1) || '|' || split_part(current_setting('tests.err'), '|', 3),
  '55000|CJ-E04',
  'como postgres, un aporte en una sesión cerrada falla con 55000 y hint CJ-E04'
);
select ok(
  split_part(current_setting('tests.err'), '|', 2) like 'La caja no está abierta%',
  'CJ-E04: el mensaje está en español'
);
select is(
  (pg_temp.try($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount)
                 values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'deposit', 5)$$))[3],
  'CJ-E04',
  'una sesión inexistente también es "no abierta" (CJ-E04, antes de que falle la FK)'
);

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------

select is(
  pg_temp.cols('authenticated', 'public.cash_movements'::regclass, 'insert'),
  array['amount', 'cash_session_id', 'description', 'expense_category', 'id', 'location_id', 'organization_id',
        'purchase_id', 'sale_id', 'supplier_id', 'type'],
  'authenticated inserta un movimiento solo con las diez columnas del alta y el id (C-22)'
);
select is(
  pg_temp.cols('authenticated', 'public.cash_movements'::regclass, 'update'),
  array['status', 'void_reason'],
  'authenticated actualiza un movimiento solo en status y void_reason'
);
select is(
  pg_temp.table_privs('authenticated', 'public.cash_movements'::regclass),
  array['SELECT'],
  'authenticated solo tiene SELECT a nivel de tabla (sin DELETE ni TRUNCATE)'
);
select is(
  pg_temp.table_privs('service_role', 'public.cash_movements'::regclass),
  array['INSERT', 'SELECT', 'UPDATE'],
  'service_role tiene SELECT, INSERT y UPDATE explícitos y nada de DELETE'
);
select is(
  pg_temp.table_privs('anon', 'public.cash_movements'::regclass),
  '{}'::text[],
  'anon no tiene ningún privilegio sobre cash_movements'
);
select is(
  array(select r from unnest(array['anon', 'authenticated', 'service_role']) r
         where has_function_privilege(r, 'private.guard_cash_movement_insert()', 'execute')
            or has_function_privilege(r, 'private.guard_cash_movement_update()', 'execute')
            or has_function_privilege(r, 'private.normalize_cash_movement_text()', 'execute')),
  '{}'::text[],
  'los triggers de movimientos no tienen EXECUTE para la API'
);

-- ---------------------------------------------------------------------------
-- Políticas: quién registra
-- ---------------------------------------------------------------------------

select tests.as_user('beto');
select lives_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, description)
           values (%L, %L, %L, 'expense', 1500, 'Artículos de limpieza')$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  'el employee de L1 registra un gasto de $1.500 en la sesión abierta de L1'
);
select results_eq(
  format($$select status, created_by = %L::uuid, occurred_at is not null
             from public.cash_movements where cash_session_id = %L and amount = 1500$$,
         current_setting('tests.beto'), current_setting('tests.sl1')),
  $$values ('registered'::text, true, true)$$,
  'el gasto queda registered con created_by igual al id del employee'
);
select lives_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount)
           values (%L, %L, %L, 'withdrawal', 20000)$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  'el employee anota un retiro de $20.000 del dueño (cualquier rol registra retiros)'
);
select lives_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, supplier_id)
           values (%L, %L, %L, 'supplier_payment', 3000, %L)$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1'), current_setting('tests.sup_a')),
  'el employee registra un pago a un proveedor'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, description)
           values (%L, %L, %L, 'expense', 100, 'En otro local')$$,
         current_setting('tests.org_a'), current_setting('tests.l2'), current_setting('tests.sl2')),
  '42501', null,
  'el employee asignado solo a L1 no registra un gasto en la sesión abierta de L2'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, description)
           values (%L, %L, %L, 'expense', 100, 'En sesión cerrada')$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sc1')),
  '55000', null,
  'un usuario de L1 no registra un movimiento en una sesión cerrada de L1 (la rechaza el trigger CJ-E04 antes que la política)'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, status)
           values (%L, %L, %L, 'deposit', 5, 'registered')$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  '42501', null,
  'el cliente no puede indicar status (sin privilegio sobre la columna)'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, occurred_at)
           values (%L, %L, %L, 'deposit', 5, now() - interval '1 day')$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  '42501', null,
  'el cliente no puede indicar occurred_at'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, created_by)
           values (%L, %L, %L, 'deposit', 5, %L)$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1'), current_setting('tests.ana')),
  '42501', null,
  'el cliente no puede indicar created_by'
);

-- Lectura por local
select cmp_ok(
  (select count(*)::int from public.cash_movements where location_id = current_setting('tests.l1')::uuid),
  '>=', 3,
  'el employee de L1 ve los movimientos de L1'
);
select is(
  (select count(*)::int from public.cash_movements where location_id = current_setting('tests.l2')::uuid),
  0,
  'el employee asignado solo a L1 no ve los movimientos de L2'
);
select throws_ok(
  format($$delete from public.cash_movements where cash_session_id = %L$$, current_setting('tests.sl1')),
  '42501', null,
  'authenticated no borra movimientos (sin privilegio de DELETE)'
);

-- Id generado por el cliente (C-22, D7): sirve para reintentar sin duplicar, y no abre una
-- puerta a pisar un movimiento, propio o de otro comercio.
select tests.as_user('beto');
select lives_ok(
  format($$insert into public.cash_movements (id, organization_id, location_id, cash_session_id, type, amount, description)
           values ('01900000-0000-7000-8000-0000000000c2', %L, %L, %L, 'expense', 1500, 'Con id del celular')$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  'el employee registra un movimiento con el id que generó su celular'
);
select throws_ok(
  format($$insert into public.cash_movements (id, organization_id, location_id, cash_session_id, type, amount, description)
           values ('01900000-0000-7000-8000-0000000000c2', %L, %L, %L, 'expense', 9999, 'Otro')$$,
         current_setting('tests.org_a'), current_setting('tests.l1'), current_setting('tests.sl1')),
  '23505', 'duplicate key value violates unique constraint "cash_movements_pkey"',
  'repetir el id falla con 23505 sobre la clave primaria'
);
select tests.as_user('dora');
select throws_ok(
  format($$insert into public.cash_movements (id, organization_id, location_id, cash_session_id, type, amount)
           values ('01900000-0000-7000-8000-0000000000c2', %L, %L, %L, 'deposit', 7777)$$,
         current_setting('tests.org_b'), current_setting('tests.lb'), current_setting('tests.sb')),
  '23505', null,
  'usar el id de un movimiento de otro comercio falla con 23505'
);
select is(
  (select count(*) from public.cash_movements m where m.id = '01900000-0000-7000-8000-0000000000c2'),
  0::bigint,
  'y no se lo muestra'
);
select tests.as_postgres();
select is(
  (select array[m.amount::text, m.description, m.organization_id::text] from public.cash_movements m
    where m.id = '01900000-0000-7000-8000-0000000000c2'),
  array['1500.00', 'Con id del celular', current_setting('tests.org_a')],
  'el movimiento original no cambió'
);
select is(
  (select count(*) from public.cash_movements m where m.amount in (9999, 7777)),
  0::bigint,
  'ninguno de los dos intentos creó otro movimiento'
);
delete from public.cash_movements where id = '01900000-0000-7000-8000-0000000000c2';

-- Organización suspendida
select tests.as_postgres();
select pg_temp.mov(current_setting('tests.ss')::uuid, 'deposit', 50);
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('seba');
select is(
  (select count(*)::int from public.cash_movements where location_id = current_setting('tests.ls')::uuid),
  1,
  'una organización suspendida sigue leyendo sus movimientos'
);
select throws_ok(
  format($$insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount)
           values (%L, %L, %L, 'deposit', 5)$$, current_setting('tests.org_s'), current_setting('tests.ls'), current_setting('tests.ss')),
  '42501', null,
  'con la organización suspendida no se registran movimientos'
);
select tests.as_postgres();
update public.organizations set status = 'active' where id = current_setting('tests.org_s')::uuid;

-- ---------------------------------------------------------------------------
-- Anulación: solo owner/manager, con motivo, una vez, en sesión abierta
-- ---------------------------------------------------------------------------

select set_config('tests.m_exp', pg_temp.mov(current_setting('tests.sl1')::uuid, 'expense', 1234, 'Cargado dos veces')::text, true);
select set_config('tests.m_emp', pg_temp.mov(current_setting('tests.sl1')::uuid, 'deposit', 321)::text, true);
select set_config('tests.m_own', pg_temp.mov(current_setting('tests.sl1')::uuid, 'deposit', 322)::text, true);

select tests.as_user('beto');
select is(
  pg_temp.affected(format($$update public.cash_movements set status = 'voided', void_reason = 'Me equivoqué' where id = %L$$, current_setting('tests.m_emp'))),
  0::bigint,
  'el employee de L1 intenta anular un movimiento de la sesión abierta: afecta 0 filas'
);
select tests.as_user('carla');
select is(
  pg_temp.affected(format($$update public.cash_movements set status = 'voided', void_reason = '  Cargado dos veces ' where id = %L$$, current_setting('tests.m_exp'))),
  1::bigint,
  'el manager de L1 anula un gasto de la sesión abierta con motivo'
);
select tests.as_postgres();
select results_eq(
  format($$select status, void_reason, voided_by = %L::uuid, voided_at is not null
             from public.cash_movements where id = %L$$, current_setting('tests.carla'), current_setting('tests.m_exp')),
  $$values ('voided'::text, 'Cargado dos veces'::text, true, true)$$,
  'el gasto queda voided con el motivo normalizado, voided_by = el manager y voided_at con valor'
);
select tests.as_user('ana');
select throws_ok(
  format($$update public.cash_movements set status = 'voided', void_reason = 'otra vez' where id = %L$$, current_setting('tests.m_exp')),
  '55000', null,
  'anular un movimiento ya voided falla con 55000'
);
select throws_ok(
  format($$update public.cash_movements set status = 'voided' where id = %L$$, current_setting('tests.m_own')),
  '55000', null,
  'el owner anula sin void_reason: el trigger lo rechaza con 55000'
);
select throws_ok(
  format($$update public.cash_movements set status = 'voided', void_reason = '   ' where id = %L$$, current_setting('tests.m_own')),
  '55000', null,
  'el owner anula con un motivo en blanco: el trigger lo rechaza con 55000'
);
select throws_ok(
  format($$update public.cash_movements set amount = 1 where id = %L$$, current_setting('tests.m_own')),
  '42501', null,
  'el owner no cambia el monto (sin privilegio de columna)'
);
select throws_ok(
  format($$update public.cash_movements set type = 'expense' where id = %L$$, current_setting('tests.m_own')),
  '42501', null,
  'el owner no cambia el tipo (sin privilegio de columna)'
);
select throws_ok(
  format($$delete from public.cash_movements where id = %L$$, current_setting('tests.m_own')),
  '42501', null,
  'ni el owner borra un movimiento'
);
select is(
  pg_temp.affected(format($$update public.cash_movements set status = 'voided', void_reason = 'Mal anotado' where id = %L$$, current_setting('tests.m_own'))),
  1::bigint,
  'el owner anula con motivo'
);
select is(
  pg_temp.affected(format($$update public.cash_movements set status = 'voided', void_reason = 'Tarde' where id = %L$$, current_setting('tests.m_c1'))),
  0::bigint,
  'ni el owner anula un movimiento de una sesión cerrada (la política lo filtra: afecta 0 filas)'
);
select tests.as_postgres();

-- Como postgres (sin RLS) el trigger sigue protegiendo
select is(
  (pg_temp.try(format($$update public.cash_movements set amount = 1 where id = %L$$, current_setting('tests.m_emp'))))[1],
  '55000',
  'como postgres, cambiar el monto lo rechaza el trigger con 55000'
);
select is(
  (pg_temp.try(format($$update public.cash_movements set type = 'withdrawal' where id = %L$$, current_setting('tests.m_emp'))))[1],
  '55000',
  'como postgres, cambiar el tipo lo rechaza el trigger con 55000'
);
select is(
  (pg_temp.try(format($$update public.cash_movements set description = 'otra' where id = %L$$, current_setting('tests.m_emp'))))[1],
  '55000',
  'como postgres, cambiar la descripción lo rechaza el trigger con 55000'
);
select is(
  (pg_temp.try(format($$update public.cash_movements set status = 'registered', void_reason = null, voided_at = null, voided_by = null where id = %L$$, current_setting('tests.m_own'))))[1],
  '55000',
  'como postgres, des-anular un movimiento lo rechaza el trigger con 55000'
);
select is(
  (pg_temp.try(format($$update public.cash_movements set status = 'voided', void_reason = 'Tarde' where id = %L$$, current_setting('tests.m_c1'))))[1]
    || '|' ||
  (pg_temp.try(format($$update public.cash_movements set status = 'voided', void_reason = 'Tarde' where id = %L$$, current_setting('tests.m_c1'))))[3],
  '55000|CJ-E04',
  'como postgres, anular un movimiento cuya sesión está closed lo rechaza el trigger con 55000 y hint CJ-E04'
);
select is(
  (pg_temp.try(format($$update public.cash_movements set status = 'voided' where id = %L$$, current_setting('tests.m_emp'))))[1],
  '55000',
  'como postgres, anular sin motivo lo rechaza el trigger con 55000'
);
select is(
  (select status from public.cash_movements where id = current_setting('tests.m_c1')::uuid),
  'registered',
  'el movimiento de la sesión cerrada sigue registered'
);

-- ---------------------------------------------------------------------------
-- Aislamiento A <-> B
-- ---------------------------------------------------------------------------

select pg_temp.mov(current_setting('tests.sb')::uuid, 'expense', 10, 'Gasto de B');
select tests.assert_cross_tenant_denied(
  'public.cash_movements', 'ana', current_setting('tests.org_b')::uuid,
  p_insert_sql => format(
    'insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, description) values (%L, %L, %L, ''expense'', 1, ''Cruce'')',
    current_setting('tests.org_b'), current_setting('tests.lb'), current_setting('tests.sb')),
  p_own_org => current_setting('tests.org_a')::uuid
);

select * from finish();

rollback;
