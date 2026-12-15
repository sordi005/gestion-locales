-- Precio y costo vigentes por producto (vista `product_costs`, C-15, D11). Hasta que existan
-- compras (C-31), el costo es el de referencia. Las fixtures se arman con los helpers de `tests` y
-- NUNCA con los datos demo del seed. Corre en una transacción que se revierte.
begin;

select plan(13);

select set_config('tests.org_a', tests.create_org('pc-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('pc-org-b')::text, true);
select tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner');
select tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee');
select tests.create_user('dora', current_setting('tests.org_b')::uuid, 'owner');
select set_config('tests.con_costo', tests.create_product(current_setting('tests.org_a')::uuid, 'Con costo', 1500)::text, true);
select set_config('tests.sin_costo', tests.create_product(current_setting('tests.org_a')::uuid, 'Sin costo')::text, true);
select tests.create_product(current_setting('tests.org_b')::uuid, 'De B', 100);
update public.products set reference_cost = 900, reference_cost_source = 'manual'
 where id = current_setting('tests.con_costo')::uuid;

select columns_are('public', 'product_costs',
  array['product_id', 'organization_id', 'sale_price', 'reference_cost', 'unit_cost', 'cost_basis'],
  'product_costs tiene las seis columnas del contrato');
select col_type_is('public', 'product_costs', c, 'numeric(14,2)', 'product_costs.' || c || ' es numeric(14,2)')
  from unnest(array['sale_price', 'reference_cost', 'unit_cost']) c;
select col_type_is('public', 'product_costs', 'cost_basis', 'text', 'product_costs.cost_basis es text');

select tests.as_user('beto');
select results_eq(
  format('select sale_price, reference_cost, unit_cost, cost_basis from public.product_costs where product_id = %L',
         current_setting('tests.con_costo')),
  $$values (1500.00::numeric(14,2), 900.00::numeric(14,2), 900.00::numeric(14,2), 'reference_cost'::text)$$,
  'con costo de referencia: unit_cost es $ 900 y lo dice cost_basis');
select results_eq(
  format('select sale_price, reference_cost, unit_cost, cost_basis from public.product_costs where product_id = %L',
         current_setting('tests.sin_costo')),
  $$values (null::numeric(14,2), null::numeric(14,2), null::numeric(14,2), 'none'::text)$$,
  'sin costo ni precio: unit_cost es NULL y cost_basis es none');
select results_eq(
  'select distinct organization_id from public.product_costs',
  format('values (%L::uuid)', current_setting('tests.org_a')),
  'un usuario de A ve solo los productos de A');
select is((select count(*)::int from public.product_costs), 2, 'una fila por producto');
select throws_ok('update public.product_costs set sale_price = 1', '42501', null, 'la vista es de solo lectura');

select tests.as_anon();
select throws_ok('select * from public.product_costs', '42501', null, 'anon recibe 42501');
select tests.as_postgres();

select is(
  array(select p from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
         where has_table_privilege('service_role', 'public.product_costs', p)),
  array['SELECT'], 'service_role solo lee la vista');
select is(
  (select 'security_invoker=true' = any (c.reloptions) from pg_catalog.pg_class c where c.oid = 'public.product_costs'::regclass),
  true, 'la vista respeta la RLS de quien consulta (security_invoker)');

select * from finish();

rollback;
