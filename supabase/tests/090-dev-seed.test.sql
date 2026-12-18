-- Seed de desarrollo local (supabase/seed.sql): contenido y datos de login.
-- ESTE es el único test que depende de los datos demo; todos los demás arman sus
-- propias fixtures con los helpers de `tests`. Corre en una transacción que se
-- revierte.
begin;

select plan(100);

-- ---------------------------------------------------------------------------
-- Organizaciones y locales
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select slug, name from public.organizations
      where slug in ('kiosco-demo-norte', 'almacen-demo-sur') order by slug $$,
  $$ values ('almacen-demo-sur'::text, 'Almacén Demo Sur'::text),
            ('kiosco-demo-norte', 'Kiosco Demo Norte') $$,
  'hay exactamente las dos organizaciones demo, con su nombre y slug'
);

select results_eq(
  $$ select count(*)::int from public.organizations
      where status = 'active' and slug in ('kiosco-demo-norte', 'almacen-demo-sur') $$,
  $$ values (2) $$,
  'las dos organizaciones demo están activas'
);

select results_eq(
  $$ select o.slug, count(l.id)::int
       from public.organizations o
       join public.locations l on l.organization_id = o.id
      where o.slug in ('kiosco-demo-norte', 'almacen-demo-sur')
      group by o.slug order by o.slug $$,
  $$ values ('almacen-demo-sur'::text, 2), ('kiosco-demo-norte', 1) $$,
  'Kiosco Demo Norte tiene 1 local y Almacén Demo Sur tiene 2'
);

select results_eq(
  $$ select count(*)::int
       from public.locations l
       join public.organizations o on o.id = l.organization_id
      where o.slug in ('kiosco-demo-norte', 'almacen-demo-sur') $$,
  $$ values (3) $$,
  'hay tres locales demo en total'
);

-- ---------------------------------------------------------------------------
-- Usuarios, perfiles y membresías
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select email::text from auth.users where email like '%@demo.test' order by email $$,
  $$ values ('admin@demo.test'::text),
            ('employee.norte@demo.test'),
            ('employee.sur@demo.test'),
            ('manager.norte@demo.test'),
            ('manager.sur@demo.test'),
            ('owner.norte@demo.test'),
            ('owner.sur@demo.test') $$,
  'hay exactamente los siete usuarios @demo.test'
);

select results_eq(
  $$ select count(*)::int
       from public.profiles p
       join auth.users u on u.id = p.id
      where u.email like '%@demo.test'
        and length(trim(coalesce(p.full_name, ''))) > 0 $$,
  $$ values (7) $$,
  'cada usuario demo tiene su perfil con nombre (lo creó el trigger de alta)'
);

select results_eq(
  $$ select u.email::text, m.role, o.slug
       from public.memberships m
       join auth.users u on u.id = m.user_id
       join public.organizations o on o.id = m.organization_id
      where u.email like '%@demo.test' and m.status = 'active'
      order by u.email $$,
  $$ values ('employee.norte@demo.test'::text, 'employee'::text, 'kiosco-demo-norte'::text),
            ('employee.sur@demo.test', 'employee', 'almacen-demo-sur'),
            ('manager.norte@demo.test', 'manager', 'kiosco-demo-norte'),
            ('manager.sur@demo.test', 'manager', 'almacen-demo-sur'),
            ('owner.norte@demo.test', 'owner', 'kiosco-demo-norte'),
            ('owner.sur@demo.test', 'owner', 'almacen-demo-sur') $$,
  'seis membresías activas: owner, manager y employee en cada organización'
);

select results_eq(
  $$ select count(*)::int
       from public.memberships m
       join auth.users u on u.id = m.user_id
      where u.email like '%@demo.test' $$,
  $$ values (6) $$,
  'no hay otras membresías demo (el admin no tiene ninguna)'
);

select results_eq(
  $$ select u.email::text
       from public.platform_admins pa
       join auth.users u on u.id = pa.user_id
      where u.email like '%@demo.test' $$,
  $$ values ('admin@demo.test'::text) $$,
  'admin@demo.test es el único super-admin demo'
);

select results_eq(
  $$ select u.email::text, l.name
       from public.membership_locations ml
       join public.memberships m on m.id = ml.membership_id
       join auth.users u on u.id = m.user_id
       join public.locations l on l.id = ml.location_id
      where u.email like '%@demo.test'
      order by u.email $$,
  $$ values ('employee.norte@demo.test'::text, 'Local Centro'::text),
            ('employee.sur@demo.test', 'Local Centro'),
            ('manager.norte@demo.test', 'Local Centro'),
            ('manager.sur@demo.test', 'Local Centro') $$,
  'manager y employee de cada organización están asignados a un solo local (en Sur, el primero)'
);

select results_eq(
  $$ select count(*)::int
       from public.membership_locations ml
       join public.memberships m on m.id = ml.membership_id
       join auth.users u on u.id = m.user_id
      where u.email like '%@demo.test' and m.role = 'owner' $$,
  $$ values (0) $$,
  'el owner no necesita asignaciones: ve todos los locales de su organización'
);

-- ---------------------------------------------------------------------------
-- Datos de login (GoTrue local)
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select count(*)::int from auth.users
      where email like '%@demo.test'
        and encrypted_password = extensions.crypt('Demo-Local-2026!', encrypted_password) $$,
  $$ values (7) $$,
  'la contraseña de prueba coincide (crypt) para los siete usuarios demo'
);

select ok(
  (select encrypted_password = extensions.crypt('Demo-Local-2026!', encrypted_password)
     from auth.users where email = 'owner.norte@demo.test'),
  'owner.norte@demo.test: la contraseña de prueba coincide con encrypted_password'
);

select ok(
  not (select encrypted_password = extensions.crypt('otra-clave', encrypted_password)
         from auth.users where email = 'owner.norte@demo.test'),
  'owner.norte@demo.test: una contraseña distinta no coincide'
);

select results_eq(
  $$ select count(*)::int from auth.users
      where email like '%@demo.test'
        and email_confirmed_at is not null
        and aud = 'authenticated' and role = 'authenticated'
        and instance_id = '00000000-0000-0000-0000-000000000000' $$,
  $$ values (7) $$,
  'los siete usuarios tienen el email confirmado, aud y role authenticated'
);

select results_eq(
  $$ select count(*)::int from auth.users
      where email like '%@demo.test'
        and confirmation_token = '' and recovery_token = ''
        and email_change_token_new = '' and email_change = '' $$,
  $$ values (7) $$,
  'los campos de tokens son cadenas vacías (NULL rompe el login de GoTrue)'
);

select results_eq(
  $$ select count(*)::int from auth.users
      where email like '%@demo.test'
        and raw_app_meta_data @> '{"provider": "email", "providers": ["email"]}'::jsonb $$,
  $$ values (7) $$,
  'raw_app_meta_data declara el proveedor email'
);

select results_eq(
  $$ select i.provider, i.provider_id = u.id::text, i.email = u.email::text
       from auth.identities i
       join auth.users u on u.id = i.user_id
      where u.email = 'owner.norte@demo.test' $$,
  $$ values ('email'::text, true, true) $$,
  'owner.norte@demo.test: tiene su identidad con proveedor email'
);

select results_eq(
  $$ select count(*)::int
       from auth.identities i
       join auth.users u on u.id = i.user_id
      where u.email like '%@demo.test'
        and i.provider = 'email'
        and i.provider_id = u.id::text
        and i.identity_data ->> 'sub' = u.id::text
        and (i.identity_data ->> 'email_verified')::boolean $$,
  $$ values (7) $$,
  'los siete usuarios tienen identidad email verificada'
);

-- ---------------------------------------------------------------------------
-- Auditoría generada por el seed (INSERT comunes, sin usuario: actor NULL)
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select count(*)::int
       from public.audit_events e
       join public.organizations o on o.id = e.organization_id
      where e.action = 'organizations.insert'
        and e.actor_id is null
        and o.slug in ('kiosco-demo-norte', 'almacen-demo-sur') $$,
  $$ values (2) $$,
  'el alta de las dos organizaciones demo quedó auditada sin actor'
);

select results_eq(
  $$ select count(*)::int
       from public.audit_events e
       join public.organizations o on o.id = e.organization_id
      where e.action = 'memberships.insert'
        and e.actor_id is null
        and o.slug in ('kiosco-demo-norte', 'almacen-demo-sur') $$,
  $$ values (6) $$,
  'las seis membresías demo quedaron auditadas sin actor'
);

select results_eq(
  $$ select count(*)::int
       from public.audit_events e
       join public.platform_admins pa on pa.user_id = e.entity_id
       join auth.users u on u.id = pa.user_id
      where e.action = 'platform_admins.insert'
        and e.actor_id is null and e.organization_id is null
        and u.email = 'admin@demo.test' $$,
  $$ values (1) $$,
  'el alta del super-admin demo quedó auditada como evento de plataforma sin actor'
);

-- ---------------------------------------------------------------------------
-- Restricción por local, vista desde cada usuario demo
-- ---------------------------------------------------------------------------

-- Fija los claims de un usuario demo (por email). Se llama como `postgres`, antes
-- de `set local role authenticated`.
create function pg_temp.act_as_demo(p_email text) returns void
language plpgsql as $$
declare
  v_id uuid;
begin
  select id into v_id from auth.users where email = p_email;
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_id, 'role', 'authenticated')::text,
    true
  );
end;
$$;

select pg_temp.act_as_demo('employee.sur@demo.test');
set local role authenticated;

select results_eq(
  $$ select name from public.locations $$,
  $$ values ('Local Centro'::text) $$,
  'el employee de Almacén Demo Sur ve un solo local de los dos'
);

select results_eq(
  $$ select slug from public.organizations $$,
  $$ values ('almacen-demo-sur'::text) $$,
  'el employee de Almacén Demo Sur ve solo su organización'
);

reset role;
select pg_temp.act_as_demo('manager.sur@demo.test');
set local role authenticated;

select results_eq(
  $$ select name from public.locations $$,
  $$ values ('Local Centro'::text) $$,
  'el manager de Almacén Demo Sur ve un solo local'
);

reset role;
select pg_temp.act_as_demo('owner.sur@demo.test');
set local role authenticated;

select results_eq(
  $$ select name from public.locations order by name $$,
  $$ values ('Local Centro'::text), ('Local Este') $$,
  'el owner de Almacén Demo Sur ve sus dos locales'
);

reset role;
select pg_temp.act_as_demo('owner.norte@demo.test');
set local role authenticated;

select results_eq(
  $$ select o.slug, l.name
       from public.locations l
       join public.organizations o on o.id = l.organization_id $$,
  $$ values ('kiosco-demo-norte'::text, 'Local Centro'::text) $$,
  'el owner de Kiosco Demo Norte ve solo su local y ninguno de Almacén Demo Sur'
);

reset role;
select pg_temp.act_as_demo('admin@demo.test');
set local role authenticated;

select results_eq(
  $$ select count(*)::int
       from public.locations l
       join public.organizations o on o.id = l.organization_id
      where o.slug in ('kiosco-demo-norte', 'almacen-demo-sur') $$,
  $$ values (3) $$,
  'el super-admin demo ve los tres locales de las dos organizaciones'
);

reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- Ids fijos (links y pruebas manuales reproducibles)
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select id::text from public.organizations where slug = 'kiosco-demo-norte' $$,
  $$ values ('00000000-0000-4000-a000-000000000001') $$,
  'el id de Kiosco Demo Norte es fijo'
);

select results_eq(
  $$ select id::text from public.organizations where slug = 'almacen-demo-sur' $$,
  $$ values ('00000000-0000-4000-a000-000000000002') $$,
  'el id de Almacén Demo Sur es fijo'
);

select results_eq(
  $$ select id::text from auth.users where email = 'owner.norte@demo.test' $$,
  $$ values ('00000000-0000-4000-c000-000000000002') $$,
  'el id de owner.norte@demo.test es fijo'
);

select results_eq(
  $$ select count(*)::int from public.locations
      where id in ('00000000-0000-4000-b000-000000000001',
                   '00000000-0000-4000-b000-000000000002',
                   '00000000-0000-4000-b000-000000000003') $$,
  $$ values (3) $$,
  'los tres locales demo tienen ids fijos'
);

-- ---------------------------------------------------------------------------
-- Catálogo demo (C-08): categorías, proveedores, productos, códigos, stock mínimo e
-- historial de precios. Todo se consulta como `postgres` (sin RLS) salvo el último grupo.
-- ---------------------------------------------------------------------------

-- Validador de GTIN INDEPENDIENTE del seed: lo vuelve a calcular con otra formulación
-- (suma ponderada 1,3,1,3... de los 13 dígitos, verificador incluido, múltiplo de 10).
-- Acepta 12 dígitos (UPC-A) rellenando con un `0` a la izquierda.
create function pg_temp.gtin_valid(p_code text) returns boolean
language sql immutable as $$
  select p_code ~ '^[0-9]{12,13}$'
     and (select sum(substr(lpad(p_code, 13, '0'), i, 1)::int * case when i % 2 = 0 then 3 else 1 end)
            from generate_series(1, 13) i) % 10 = 0
$$;

select results_eq(
  $$ select (count(*) filter (where organization_id = '00000000-0000-4000-a000-000000000001') between 35 and 45),
            (count(*) filter (where organization_id = '00000000-0000-4000-a000-000000000002') between 5 and 12)
       from public.products $$,
  $$ values (true, true) $$,
  'catálogo demo: Kiosco Demo Norte tiene entre 35 y 45 productos y Almacén Demo Sur entre 5 y 12'
);

select results_eq(
  $$ select (select count(*)::int from public.categories where organization_id = '00000000-0000-4000-a000-000000000001'),
            (select count(*)::int from public.categories where organization_id = '00000000-0000-4000-a000-000000000002'),
            (select count(*)::int from public.suppliers  where organization_id = '00000000-0000-4000-a000-000000000001'),
            (select count(*)::int from public.suppliers  where organization_id = '00000000-0000-4000-a000-000000000002') $$,
  $$ values (7, 2, 4, 0) $$,
  'catálogo demo: 7 categorías y 4 proveedores en Norte, 2 categorías y ningún proveedor en Sur'
);

select results_eq(
  $$ select (select count(*)::int from public.categories where id::text like '00000000-0000-4000-e000-%'),
            (select count(*)::int from public.suppliers  where id::text like '00000000-0000-4000-e100-%'),
            (select count(*)::int from public.products   where id::text like '00000000-0000-4000-f000-%') $$,
  $$ values (9, 4, 48) $$,
  'catálogo demo: categorías (e000), proveedores (e100) y productos (f000) tienen ids fijos'
);

select results_eq(
  $$ select count(*)::int from public.product_barcodes
      where organization_id in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002')
        and not pg_temp.gtin_valid(barcode_norm) $$,
  $$ values (0) $$,
  'códigos demo: el dígito verificador de todos (12 y 13 dígitos) recalculado en SQL es válido'
);

select results_eq(
  $$ select count(*) filter (where length(barcode_norm) = 13)::int >= 30,
            count(*) filter (where length(barcode_norm) not in (12, 13))::int
       from public.product_barcodes
      where organization_id = '00000000-0000-4000-a000-000000000001' $$,
  $$ values (true, 0) $$,
  'códigos demo de Norte: la mayoría son EAN-13 (al menos 30) y no hay otros largos que 12 o 13'
);

select results_eq(
  $$ select count(*)::int from public.product_barcodes
      where organization_id = '00000000-0000-4000-a000-000000000001' and length(barcode_norm) = 12 $$,
  $$ values (1) $$,
  'códigos demo de Norte: exactamente uno está guardado como UPC-A de 12 dígitos'
);

select results_eq(
  $$ select count(distinct b.product_id)::int
       from public.product_barcodes b
      where b.organization_id = '00000000-0000-4000-a000-000000000001'
        and b.barcode_key = ltrim('0' || (select barcode_norm from public.product_barcodes
                                           where organization_id = '00000000-0000-4000-a000-000000000001'
                                             and length(barcode_norm) = 12), '0') $$,
  $$ values (1) $$,
  'códigos demo: la variante EAN-13 con 0 inicial del UPC-A encuentra un único producto por barcode_key'
);

select results_eq(
  $$ select count(*)::int from public.product_barcodes
      where organization_id = '00000000-0000-4000-a000-000000000001'
        and length(barcode_norm) = 13 and left(barcode_norm, 1) = '0' $$,
  $$ values (1) $$,
  'códigos demo de Norte: exactamente un EAN-13 empieza con 0'
);

select results_eq(
  $$ select count(*)::int from (
       select product_id from public.product_barcodes
        where organization_id = '00000000-0000-4000-a000-000000000001'
        group by product_id having count(*) = 2
     ) t $$,
  $$ values (1) $$,
  'productos demo de Norte: exactamente uno tiene dos códigos'
);

select results_eq(
  $$ select count(*)::int from public.products p
      where p.organization_id = '00000000-0000-4000-a000-000000000001'
        and p.status = 'active' and p.quick_sale_position is not null
        and not exists (select 1 from public.product_barcodes b where b.product_id = p.id) $$,
  $$ values (6) $$,
  'productos demo de Norte: seis sin código y con botón de venta rápida'
);

select results_eq(
  $$ select count(*)::int, min(quick_sale_label)
       from public.products
      where organization_id = '00000000-0000-4000-a000-000000000001'
        and tracks_stock = false and quick_sale_position is not null $$,
  $$ values (1, 'Carga') $$,
  'productos demo de Norte: un servicio sin control de stock, con botón'
);

select results_eq(
  $$ select count(*)::int from public.products
      where organization_id = '00000000-0000-4000-a000-000000000001'
        and unit = 'kg' and quick_sale_position is not null and tracks_stock $$,
  $$ values (2) $$,
  'productos demo de Norte: dos productos por peso (kg) con botón'
);

select results_eq(
  $$ select count(*)::int >= 8
       from public.products
      where organization_id = '00000000-0000-4000-a000-000000000001' and not tracks_expiry $$,
  $$ values (true) $$,
  'productos demo de Norte: varios sin control de vencimiento'
);

select results_eq(
  $$ select count(*)::int, count(*) filter (where status = 'inactive')::int
       from public.products
      where organization_id = '00000000-0000-4000-a000-000000000001' and sale_price is null $$,
  $$ values (1, 0) $$,
  'productos demo de Norte: uno solo sin precio, y está activo (camino del precio inicial)'
);

select results_eq(
  $$ select count(*) filter (where status = 'inactive')::int,
            count(*) filter (where status = 'inactive' and quick_sale_position is not null)::int
       from public.products
      where organization_id = '00000000-0000-4000-a000-000000000001' $$,
  $$ values (1, 0) $$,
  'productos demo de Norte: uno inactivo, y ningún inactivo tiene botón'
);

select results_eq(
  $$ select (count(*) filter (where reference_cost is not null)) * 2 > count(*),
            count(*) filter (where preferred_supplier_id is not null)::int >= 8
       from public.products
      where organization_id = '00000000-0000-4000-a000-000000000001' $$,
  $$ values (true, true) $$,
  'productos demo de Norte: costo de referencia en la mayoría y proveedor habitual en varios'
);

select results_eq(
  $$ select count(*)::int >= 6
       from public.product_location_settings
      where organization_id = '00000000-0000-4000-a000-000000000001'
        and location_id = '00000000-0000-4000-b000-000000000001' and min_stock is not null $$,
  $$ values (true) $$,
  'stock mínimo demo: algunos productos de Norte tienen mínimo en Local Centro'
);

select results_eq(
  $$ select count(*)::int >= 1
       from public.product_location_settings c
       join public.product_location_settings e on e.product_id = c.product_id
      where c.location_id = '00000000-0000-4000-b000-000000000002'
        and e.location_id = '00000000-0000-4000-b000-000000000003'
        and c.min_stock is distinct from e.min_stock $$,
  $$ values (true) $$,
  'stock mínimo demo: en Almacén Demo Sur hay productos con mínimo distinto en Local Centro y Local Este'
);

select results_eq(
  $$ select count(*)::int >= 1
       from public.product_barcodes n
       join public.product_barcodes s on s.barcode_norm = n.barcode_norm
      where n.organization_id = '00000000-0000-4000-a000-000000000001'
        and s.organization_id = '00000000-0000-4000-a000-000000000002'
        and n.product_id <> s.product_id $$,
  $$ values (true) $$,
  'códigos demo: un mismo código está en un producto de Norte y en otro distinto de Sur'
);

select results_eq(
  $$ select count(*)::int from public.products p
      where p.organization_id in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002')
        and p.sale_price is not null
        and not exists (select 1 from public.price_changes h where h.product_id = p.id) $$,
  $$ values (0) $$,
  'historial demo: todo producto con precio tiene al menos una fila de historial'
);

select results_eq(
  $$ select count(distinct product_id)::int from public.price_changes
      where organization_id in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002')
        and old_price is not null $$,
  $$ values (2) $$,
  'historial demo: dos productos tienen un cambio de precio con precio anterior'
);

select results_eq(
  $$ select count(*)::int from public.price_changes
      where organization_id in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002')
        and not (source = 'manual' and changed_by is null) $$,
  $$ values (0) $$,
  'historial demo: sin sesión, todas las filas son source = manual y sin actor'
);

select results_eq(
  $$ select count(*)::int from public.price_changes h
       join public.products p on p.id = h.product_id
      where p.sale_price is null $$,
  $$ values (0) $$,
  'historial demo: el producto sin precio no tiene filas de historial'
);

select results_eq(
  $$ select count(*)::int from public.products
      where organization_id in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002')
        and (name || ' ' || coalesce(brand, '') || ' ' || coalesce(quick_sale_label, '')) ~* '\myes\M' $$,
  $$ values (0) $$,
  'catálogo demo: ningún nombre ni marca usa "YES" (el nombre del producto está pendiente)'
);

-- Vista del employee y del owner de Norte con RLS puesta.
select pg_temp.act_as_demo('employee.norte@demo.test');
set local role authenticated;

select results_eq(
  $$ select count(*) filter (where organization_id = '00000000-0000-4000-a000-000000000002')::int,
            count(*) filter (where organization_id = '00000000-0000-4000-a000-000000000001')::int >= 35
       from public.products $$,
  $$ values (0, true) $$,
  'employee.norte@demo.test ve los productos de Norte y ninguno de Sur'
);

select results_eq(
  $$ select (select count(*)::int from public.price_changes),
            (select count(*)::int from public.product_barcodes where organization_id = '00000000-0000-4000-a000-000000000002') $$,
  $$ values (0, 0) $$,
  'employee.norte@demo.test no ve el historial de precios ni los códigos de Sur'
);

reset role;
select pg_temp.act_as_demo('owner.norte@demo.test');
set local role authenticated;

select results_eq(
  $$ select (select count(*)::int > 0 from public.categories),
            (select count(*)::int > 0 from public.suppliers),
            (select count(*)::int > 0 from public.products),
            (select count(*)::int > 0 from public.product_barcodes),
            (select count(*)::int > 0 from public.product_location_settings),
            (select count(*)::int > 0 from public.price_changes),
            (select count(*)::int from public.products where organization_id <> '00000000-0000-4000-a000-000000000001') $$,
  $$ values (true, true, true, true, true, true, 0) $$,
  'owner.norte@demo.test ve filas en las seis tablas del catálogo y ninguna de otra organización'
);

reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- Base compartida demo (C-64): entradas en shared_products y votos pendientes en la cola
-- ---------------------------------------------------------------------------

select ok(
  (select count(*) between 8 and 12 from public.shared_products),
  'base compartida demo: entre 8 y 12 entradas'
);

select results_eq(
  $$ select count(*)::int from public.shared_products where id::text not like '00000000-0000-4000-e200-%' $$,
  $$ values (0) $$,
  'base compartida demo: todas con id fijo con prefijo e200'
);

select results_eq(
  $$ select array_agg(distinct source order by source) from public.shared_products $$,
  $$ values (array['off', 'platform_admin', 'sepa', 'tenant_consensus']::text[]) $$,
  'base compartida demo: están las cuatro fuentes'
);

select results_eq(
  $$ select count(*) filter (where status = 'retired')::int, count(*) filter (where status = 'active')::int > 0
       from public.shared_products $$,
  $$ values (1, true) $$,
  'base compartida demo: hay exactamente una entrada retirada y el resto activas'
);

select results_eq(
  $$ select count(*)::int from public.shared_products
      where private.shared_barcode_eligibility(barcode_norm) <> 'eligible' $$,
  $$ values (0) $$,
  'base compartida demo: todos los códigos son elegibles'
);

select results_eq(
  $$ select count(*)::int
       from public.shared_products sp
       join public.product_barcodes b on b.barcode_key = sp.barcode_key
       join public.organizations o on o.id = b.organization_id
      where o.slug in ('kiosco-demo-norte', 'almacen-demo-sur') $$,
  $$ values (0) $$,
  'base compartida demo: ningún código está en el catálogo demo de Norte ni de Sur'
);

select results_eq(
  $$ select count(*)::int from public.shared_products
      where length(trim(name)) = 0 or name ~* '\myes\M' or coalesce(brand, '') ~* '\myes\M' $$,
  $$ values (0) $$,
  'base compartida demo: nombres y marcas inventados, sin "YES"'
);

-- Votos pendientes: los que dejó el trigger con el catálogo demo y los que carga el seed.
select results_eq(
  $$ select count(*)::int from (
       select s.barcode_key
         from private.shared_product_submissions s
        where s.status = 'pending'
        group by s.barcode_key
       having count(distinct s.organization_id) >= 2 and count(distinct s.name_key) = 1
     ) g $$,
  $$ values (1) $$,
  'cola demo: hay un código con votos de Norte y Sur con el mismo nombre plegado (candidato a consenso)'
);

select results_eq(
  $$ select count(*)::int from (
       select s.barcode_key
         from private.shared_product_submissions s
        where s.status = 'pending'
        group by s.barcode_key
       having count(distinct s.organization_id) >= 2 and count(distinct s.name_key) >= 2
     ) g $$,
  $$ values (1) $$,
  'cola demo: hay un código con votos de Norte y Sur con nombres distintos (candidato a "parecidos")'
);

select results_eq(
  $$ select count(*)::int from (
       select s.barcode_key
         from private.shared_product_submissions s
        where s.status = 'pending'
        group by s.barcode_key
       having count(distinct s.name_key) >= 2
          and (select max(extensions.similarity(a.name_key, b.name_key))
                 from private.shared_product_submissions a
                 join private.shared_product_submissions b
                   on b.barcode_key = a.barcode_key and b.status = 'pending' and a.name_key < b.name_key
                where a.status = 'pending' and a.barcode_key = s.barcode_key) >= 0.6
     ) g $$,
  $$ values (1) $$,
  'cola demo: el código de nombres distintos tiene nombres parecidos (similitud de 0,6 o más)'
);

select results_eq(
  $$ select count(*)::int from private.shared_product_submissions s
      where s.status = 'pending'
        and s.organization_id not in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002') $$,
  $$ values (0) $$,
  'cola demo: todos los votos pendientes son de Norte o de Sur'
);

select results_eq(
  $$ select count(*)::int from private.shared_product_submissions s
      where s.status = 'pending'
        and exists (select 1 from public.shared_products sp where sp.barcode_key = s.barcode_key and sp.status = 'active') $$,
  $$ values (0) $$,
  'cola demo: ningún voto pendiente es de un código que ya está activo en la base'
);

-- Un empleado demo consulta la base por la RPC: ve una entrada activa y no la retirada.
select pg_temp.act_as_demo('employee.norte@demo.test');
set local role authenticated;

select results_eq(
  $$ select barcode_norm, name, brand, presentation from public.lookup_shared_product('7797000000019') $$,
  $$ values ('7797000000019'::text, 'Galletitas de limón'::text, 'Campo Verde'::text, '120 g'::text) $$,
  'base compartida demo: employee.norte@demo.test consulta una entrada activa por la RPC'
);

select is_empty(
  $$ select * from public.lookup_shared_product('7797000000101') $$,
  'base compartida demo: la entrada retirada no se devuelve'
);

reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- Caja demo (C-14, C-17): "Caja 1" de cada local, una sesión abierta en Norte y, en Sur,
-- ninguna abierta y tres cerradas
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select l.id::text, r.name, r.status, count(*) over (partition by l.id)::int
       from public.locations l
       join public.cash_registers r on r.location_id = l.id
      where l.organization_id in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002')
      order by l.id $$,
  $$ values ('00000000-0000-4000-b000-000000000001'::text, 'Caja 1'::text, 'active'::text, 1),
            ('00000000-0000-4000-b000-000000000002', 'Caja 1', 'active', 1),
            ('00000000-0000-4000-b000-000000000003', 'Caja 1', 'active', 1) $$,
  'caja demo: cada uno de los tres locales demo tiene una "Caja 1" activa (la creó el trigger del alta)'
);

select results_eq(
  $$ select s.status, s.opening_float, s.opened_by::text, s.location_id::text,
            s.previous_session_id is null, s.opening_expected is null, s.opening_difference is null
       from public.cash_sessions s
      where s.organization_id = '00000000-0000-4000-a000-000000000001' $$,
  $$ values ('open'::text, 20000.00::numeric, '00000000-0000-4000-c000-000000000004'::text,
             '00000000-0000-4000-b000-000000000001'::text, true, true, true) $$,
  'caja demo: Norte tiene una única sesión, abierta por employee.norte con $20.000 y sin cierre anterior'
);

select results_eq(
  $$ select s.id::text like '00000000-0000-4000-e300-%'
       from public.cash_sessions s
      where s.organization_id = '00000000-0000-4000-a000-000000000001' $$,
  $$ values (true) $$,
  'caja demo: la sesión demo tiene id fijo con prefijo e300'
);

select results_eq(
  $$ select m.type, m.amount, m.status
       from public.cash_movements m
      where m.organization_id = '00000000-0000-4000-a000-000000000001'
      order by m.type $$,
  $$ values ('deposit'::text, 3000.00::numeric, 'registered'::text),
            ('expense', 1500.00, 'registered'),
            ('supplier_payment', 8000.00, 'registered'),
            ('withdrawal', 5000.00, 'registered') $$,
  'caja demo: la sesión de Norte tiene un aporte, un gasto, un pago a proveedor y un retiro'
);

select results_eq(
  $$ select count(*)::int,
            count(*) filter (where m.id::text like '00000000-0000-4000-e300-%')::int,
            count(*) filter (where m.cash_session_id in (select id from public.cash_sessions where status = 'open'))::int,
            count(*) filter (where m.type = 'expense' and m.description is not null)::int,
            count(*) filter (where m.type = 'supplier_payment' and m.supplier_id in (select id from public.suppliers where organization_id = m.organization_id))::int
       from public.cash_movements m
      where m.organization_id = '00000000-0000-4000-a000-000000000001' $$,
  $$ values (4, 4, 4, 1, 1) $$,
  'caja demo: Norte tiene 4 movimientos, todos con id e300, en la sesión abierta; el gasto tiene descripción y el pago a proveedor, un proveedor demo de Norte'
);

select results_eq(
  $$ select count(*) filter (where status = 'open')::int, count(*) filter (where status = 'closed')::int
       from public.cash_sessions
      where organization_id = '00000000-0000-4000-a000-000000000002' $$,
  $$ values (0, 3) $$,
  'caja demo: Almacén Demo Sur no tiene ninguna sesión abierta (se ve el estado "abrir caja") y tiene tres cerradas'
);

-- Las tres cerradas de Sur (C-17): días distintos, en la "Caja 1" de Local Centro, sin
-- diferencia, con sobrante y con el faltante de $300 de KB 13 §6.2 (esperado 13.000, contado 12.700).
select results_eq(
  $$ select s.id::text, s.close_kind, s.expected_cash, s.counted_cash, s.cash_difference,
            s.difference_note is not null, s.closed_by::text,
            s.closed_at::date < (now() at time zone 'utc')::date
       from public.cash_sessions s
      where s.organization_id = '00000000-0000-4000-a000-000000000002'
      order by s.closed_at $$,
  $$ values ('00000000-0000-4000-e300-000000000201'::text, 'counted'::text, 10500.00::numeric(14,2), 10500.00::numeric(14,2), 0.00::numeric(14,2), false, '00000000-0000-4000-c000-000000000007'::text, true),
            ('00000000-0000-4000-e300-000000000202', 'counted', 14000.00, 14100.00, 100.00, true, '00000000-0000-4000-c000-000000000007', true),
            ('00000000-0000-4000-e300-000000000203', 'counted', 13000.00, 12700.00, -300.00, true, '00000000-0000-4000-c000-000000000007', true) $$,
  'caja demo: Sur tiene tres cajas cerradas en días anteriores: sin diferencia, con sobrante y nota, y con faltante de $300 y nota'
);

select is(
  (select count(distinct s.closed_at::date)::int from public.cash_sessions s
    where s.organization_id = '00000000-0000-4000-a000-000000000002'),
  3,
  'caja demo: las tres cerradas de Sur son de días distintos'
);

select is(
  (select count(*)::int from public.cash_sessions s
    cross join lateral private.cash_session_breakdown(s.id) b
    where s.organization_id = '00000000-0000-4000-a000-000000000002'
      and s.expected_cash = b.expected_cash
      and (s.closing_snapshot #>> '{breakdown,expected_cash}')::numeric = b.expected_cash),
  3,
  'caja demo: el esperado congelado de cada cerrada coincide con cash_session_breakdown (no se escribió a mano)'
);

select results_eq(
  $$ select s.id::text,
            count(*) filter (where p.status = 'confirmed' and p.method_kind = 'cash')::int > 0,
            count(*) filter (where p.status = 'confirmed' and p.method_kind <> 'cash')::int > 0,
            (select count(*)::int from public.cash_movements m where m.cash_session_id = s.id) > 0,
            (select count(*)::int from public.cash_session_method_totals t where t.cash_session_id = s.id) = 7
       from public.cash_sessions s
       join public.payments p on p.cash_session_id = s.id
      where s.organization_id = '00000000-0000-4000-a000-000000000002'
      group by s.id order by s.id $$,
  $$ values ('00000000-0000-4000-e300-000000000201'::text, true, true, true, true),
            ('00000000-0000-4000-e300-000000000202', true, true, true, true),
            ('00000000-0000-4000-e300-000000000203', true, true, true, true) $$,
  'caja demo: cada cerrada de Sur tiene ventas en efectivo y con otro medio, al menos un movimiento y sus 7 totales por medio'
);

-- La próxima apertura de Sur propone lo contado en el último cierre ($12.700).
savepoint next_opening;
insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by)
select r.organization_id, r.location_id, r.id, 12700, '00000000-0000-4000-c000-000000000007'
  from public.cash_registers r where r.location_id = '00000000-0000-4000-b000-000000000002';
select results_eq(
  $$ select s.previous_session_id::text, s.opening_expected, s.opening_difference
       from public.cash_sessions s
      where s.location_id = '00000000-0000-4000-b000-000000000002' and s.status = 'open' $$,
  $$ values ('00000000-0000-4000-e300-000000000203'::text, 12700.00::numeric(14,2), 0.00::numeric(14,2)) $$,
  'caja demo: al abrir la caja de Sur con $12.700, el esperado es $12.700 y la diferencia entre turnos 0'
);
rollback to savepoint next_opening;

-- El empleado demo de Norte ve su caja, con sus cuatro movimientos, y nada de Sur.
select pg_temp.act_as_demo('employee.norte@demo.test');
set local role authenticated;

select results_eq(
  $$ select (select count(*)::int from public.cash_sessions where status = 'open'),
            (select count(*)::int from public.cash_movements),
            (select count(*)::int from public.cash_registers),
            (select count(*)::int from public.cash_registers where organization_id = '00000000-0000-4000-a000-000000000002') $$,
  $$ values (1, 4, 1, 0) $$,
  'caja demo: employee.norte@demo.test ve la sesión abierta de Norte con sus 4 movimientos, su caja y nada de Sur'
);

reset role;
select pg_temp.act_as_demo('employee.sur@demo.test');
set local role authenticated;

select results_eq(
  $$ select (select count(*)::int from public.cash_sessions),
            (select count(*)::int from public.cash_movements),
            (select count(*)::int from public.cash_registers) $$,
  $$ values (3, 3, 1) $$,
  'caja demo: employee.sur@demo.test ve las 3 cajas cerradas de su local con sus 3 movimientos, su "Caja 1" y nada de Norte'
);

reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- Ventas demo (C-15, C-17): cuatro en la caja abierta de Norte; las de Sur, en sus cajas cerradas
-- ---------------------------------------------------------------------------

select results_eq(
  $$ select o.slug, count(m.id)::int
       from public.organizations o
       join public.payment_methods m on m.organization_id = o.id
      where o.slug in ('kiosco-demo-norte', 'almacen-demo-sur')
      group by o.slug order by o.slug $$,
  $$ values ('almacen-demo-sur'::text, 7), ('kiosco-demo-norte', 7) $$,
  'ventas demo: los dos comercios tienen sus 7 medios de pago (los creó el trigger del alta)'
);

select results_eq(
  $$ select s.id::text, s.sale_number, s.total, s.status, s.void_reason
       from public.sales s
      where s.organization_id = '00000000-0000-4000-a000-000000000001'
        and s.created_by = '00000000-0000-4000-c000-000000000004'
        and s.cash_session_id = '00000000-0000-4000-e300-000000000101'
      order by s.sale_number $$,
  $$ values ('00000000-0000-4000-a400-000000000001'::text, 1, 3900.00::numeric(14,2), 'completed'::text, null::text),
            ('00000000-0000-4000-a400-000000000002', 2, 2950.00, 'completed', null),
            ('00000000-0000-4000-a400-000000000003', 3, 7300.00, 'completed', null),
            ('00000000-0000-4000-a400-000000000004', 4, 2750.00, 'voided', 'Se cobró dos veces') $$,
  'ventas demo: Norte tiene 4 ventas de su employee, numeradas de 1 a 4, tres completed y una voided'
);

select results_eq(
  $$ select s.sale_number, m.name, p.amount, p.cash_received, p.change_given, p.reference, p.status
       from public.payments p
       join public.sales s on s.id = p.sale_id
       join public.payment_methods m on m.id = p.payment_method_id
      where s.organization_id = '00000000-0000-4000-a000-000000000001'
      order by s.sale_number, m.sort_order $$,
  $$ values (1, 'Efectivo'::text, 3900.00::numeric(14,2), 5000.00::numeric(14,2), 1100.00::numeric(14,2), null::text, 'confirmed'::text),
            (2, 'Efectivo', 950.00, 1000.00, 50.00, null, 'confirmed'),
            (2, 'Mercado Pago (QR)', 2000.00, null, null, '123456789', 'confirmed'),
            (3, 'Fiado (libreta)', 7300.00, null, null, 'Marta', 'confirmed'),
            (4, 'Débito', 2750.00, null, null, null, 'voided') $$,
  'ventas demo: efectivo con vuelto, Mercado Pago más efectivo, una fiada y una anulada'
);

select results_eq(
  $$ select i.item_type, i.description, i.quantity, i.unit_price, i.price_source, i.list_price
       from public.sale_items i
      where i.sale_id = '00000000-0000-4000-a400-000000000002' order by i.line_no $$,
  $$ values ('product'::text, 'Gaseosa cola 500 ml'::text, 1.000::numeric(12,3), 1950.00::numeric(14,2), 'catalog'::text, 1950.00::numeric(14,2)),
            ('product', 'Mini turrón', 1.000, 700.00, 'set_at_sale', null),
            ('manual', 'Fotocopias', 3.000, 100.00, null, null) $$,
  'ventas demo: la segunda tiene un ítem manual y un precio puesto en el mostrador'
);

select results_eq(
  $$ select count(*)::int,
            count(*) filter (where s.cash_session_id in (select id from public.cash_sessions where status = 'closed'))::int
       from public.sales s
      where s.organization_id = '00000000-0000-4000-a000-000000000002' $$,
  $$ values (6, 6) $$,
  'ventas demo: Almacén Demo Sur tiene 6 ventas, todas en sus cajas cerradas'
);

select results_eq(
  $$ select (select last_sale_number from public.locations where id = '00000000-0000-4000-b000-000000000001'),
            (select voided_by::text from public.sales where id = '00000000-0000-4000-a400-000000000004') $$,
  $$ values (4, '00000000-0000-4000-c000-000000000004'::text) $$,
  'ventas demo: el contador de Norte quedó en 4 y la anulada dice quién la anuló'
);

select pg_temp.act_as_demo('employee.norte@demo.test');
set local role authenticated;
select results_eq(
  $$ select (select count(*)::int from public.sales), (select count(*)::int from public.sale_items),
            (select count(*)::int from public.payments),
            (select count(*)::int from public.sales where organization_id <> '00000000-0000-4000-a000-000000000001') $$,
  $$ values (4, 8, 5, 0) $$,
  'ventas demo: employee.norte@demo.test ve las ventas, líneas y pagos de su local y nada de Sur'
);

reset role;
select pg_temp.act_as_demo('employee.sur@demo.test');
set local role authenticated;
select results_eq(
  $$ select (select count(*)::int from public.sales), (select count(*)::int from public.payments),
            (select count(*)::int from public.sales where organization_id <> '00000000-0000-4000-a000-000000000002') $$,
  $$ values (6, 6, 0) $$,
  'ventas demo: employee.sur@demo.test ve las 6 ventas de su local y ninguna de Norte'
);

reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- Guardia del seed (R3): se EJECUTA, en transacciones que se revierten, contra una
-- condición no local simulada. Esta es una copia del bloque DO del principio de
-- supabase/seed.sql (entre las etiquetas de cita `guard`); tests/tooling/seed-guard.test.ts falla si
-- difiere del original. Si se cambia una, se cambia la otra.
-- ---------------------------------------------------------------------------

select set_config('tests.seed_guard', $guard$do $$
begin
  if current_setting('app.settings.jwt_secret', true)
       is distinct from 'super-secret-jwt-token-with-at-least-32-characters-long' then
    raise exception
      'El seed solo corre sobre una base local de Supabase (el JWT secret no es el de desarrollo). No lo ejecutes contra staging ni producción.'
      using errcode = '55000';
  end if;

  if exists (
    select 1 from auth.users
     where email is null or lower(email) not like '%@demo.test'
  ) then
    raise exception
      'El seed solo corre sobre una base local limpia: hay usuarios que no son @demo.test. No lo ejecutes contra staging ni producción.'
      using errcode = '55000';
  end if;
end;
$$;$guard$, true);

-- Precondición de los casos de abajo: una base local con SOLO usuarios @demo.test.
-- Los E2E (tenant descartable) dejan en la base local usuarios `%@e2e.test`
-- bloqueados que no se pueden borrar desde afuera (tienen membresía y
-- `memberships.user_id` es `on delete restrict`), y la guardia los rechazaría. En
-- lugar de aflojar la guardia (protege a staging y producción), el test arma la
-- precondición acá adentro: como `postgres` borra esos restos, y la transacción se
-- revierte al terminar, así que la base no cambia. Las organizaciones y los locales
-- `e2e-*` se dejan: la auditoría los referencia y no admite cambios, y la guardia
-- solo mira `auth.users`. Con una base limpia (CI, `supabase db reset`) no borra nada.
delete from public.membership_locations
 where membership_id in (
   select m.id from public.memberships m
     join auth.users u on u.id = m.user_id
    where u.email like '%@e2e.test'
 );
delete from public.memberships
 where user_id in (select id from auth.users where email like '%@e2e.test');
delete from auth.users where email like '%@e2e.test';

-- JWT secret real de esta base (local o de CI), para restaurarlo entre casos.
select set_config('tests.local_jwt_secret', current_setting('app.settings.jwt_secret', true), true);

-- Camino feliz: esta base es la local y solo tiene usuarios @demo.test.
select lives_ok(
  current_setting('tests.seed_guard'),
  'guardia del seed: deja pasar la base local con solo usuarios @demo.test'
);

-- Una base que no es la local (JWT secret propio del proyecto), VACÍA de usuarios ajenos:
-- justo lo que la comprobación de usuarios sola no detecta.
select set_config('app.settings.jwt_secret', 'secret-aleatorio-de-un-proyecto-remoto', true);
select throws_ok(
  current_setting('tests.seed_guard'),
  '55000',
  'El seed solo corre sobre una base local de Supabase (el JWT secret no es el de desarrollo). No lo ejecutes contra staging ni producción.',
  'guardia del seed: con el JWT secret de un proyecto remoto corta aunque no haya usuarios ajenos'
);

-- Sin el ajuste (cadena vacía, como en una base que nunca lo tuvo).
select set_config('app.settings.jwt_secret', '', true);
select throws_ok(
  current_setting('tests.seed_guard'),
  '55000',
  'El seed solo corre sobre una base local de Supabase (el JWT secret no es el de desarrollo). No lo ejecutes contra staging ni producción.',
  'guardia del seed: sin JWT secret configurado también corta'
);

-- Base local, pero con una persona real registrada.
select set_config('app.settings.jwt_secret', current_setting('tests.local_jwt_secret'), true);
select tests._insert_user('persona-real', '{}'::jsonb, '{}'::jsonb);
select throws_ok(
  current_setting('tests.seed_guard'),
  '55000',
  'El seed solo corre sobre una base local limpia: hay usuarios que no son @demo.test. No lo ejecutes contra staging ni producción.',
  'guardia del seed: con un usuario que no es @demo.test corta'
);
delete from auth.users where email like 'persona-real@%';

-- Usuario sin email (por ejemplo, anónimo): tampoco es demo.
insert into auth.users (id) values ('00000000-0000-4000-c000-0000000000ff');
select throws_ok(
  current_setting('tests.seed_guard'),
  '55000',
  'El seed solo corre sobre una base local limpia: hay usuarios que no son @demo.test. No lo ejecutes contra staging ni producción.',
  'guardia del seed: con un usuario sin email corta'
);
delete from auth.users where id = '00000000-0000-4000-c000-0000000000ff';

-- Vuelve a pasar cuando todo está como debe (la guardia no deja estado pegado).
select lives_ok(
  current_setting('tests.seed_guard'),
  'guardia del seed: vuelve a dejar pasar la base local limpia'
);

select * from finish();
rollback;
