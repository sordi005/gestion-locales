-- Datos de desarrollo LOCAL (Vendí). Se carga con `supabase start` /
-- `supabase db reset` y con el job `db` del CI. NUNCA va a staging ni a producción
-- (`deploy-staging` no usa `--include-seed` ni `db reset`), y no debe copiarse a una
-- migración.
--
-- Usuarios demo (dominio reservado .test), TODOS con la misma contraseña de prueba:
--
--     Demo-Local-2026!
--
-- (El repo es público: es un valor de prueba que solo existe en bases locales y de CI.)
--
--   admin@demo.test            super-admin de la plataforma (sin membresías)
--   owner.norte@demo.test      dueño de "Kiosco Demo Norte"
--   manager.norte@demo.test    encargado de Kiosco Demo Norte (Local Centro)
--   employee.norte@demo.test   empleado de Kiosco Demo Norte (Local Centro)
--   owner.sur@demo.test        dueño de "Almacén Demo Sur"
--   manager.sur@demo.test      encargado de Almacén Demo Sur (solo Local Centro)
--   employee.sur@demo.test     empleado de Almacén Demo Sur (solo Local Centro)
--
-- Ids fijos para que los links y las pruebas manuales sean reproducibles:
--   organizaciones  00000000-0000-4000-a000-00000000000N
--   locales         00000000-0000-4000-b000-00000000000N
--   usuarios        00000000-0000-4000-c000-00000000000N
--
-- Todo con INSERT comunes (los triggers corren): se crean los perfiles y los eventos
-- de auditoría, con actor_id NULL porque no hay sesión.

-- ---------------------------------------------------------------------------
-- Guardia: este seed crea un super-admin con una contraseña pública, así que solo puede
-- correr sobre una base LOCAL (o de CI) limpia. Corta antes de tocar nada en dos casos:
--
--  1. La base no es la local de Supabase. Señal elegida: el ajuste de base de datos
--     `app.settings.jwt_secret`. La CLI (`supabase start` / `db reset`, local y en el CI)
--     lo fija al JWT secret de desarrollo, que es público y siempre el mismo; una base
--     remota (staging, producción) lo tiene con el secret propio del proyecto, que es
--     aleatorio, y nunca con este valor. Se prefirió a otras señales porque no depende de
--     la red ni de permisos: `inet_server_addr()` es NULL en el socket local pero puede
--     ser una IP privada en una base remota; `ssl`, el nombre de la base (`postgres`) y los
--     roles (`supabase_admin`) también existen en las remotas. Cubre el caso que la
--     comprobación de usuarios no ve: `supabase db reset --linked`, o un `psql -f` contra
--     una base remota VACÍA (sin usuarios ajenos, la segunda comprobación pasaría).
--     Si algún día la CLI cambia ese secret por defecto, el seed falla acá con un mensaje
--     claro (y el job `db` del CI lo muestra enseguida).
--  2. En auth.users hay algún usuario que NO sea @demo.test (alguien se registró de verdad).
--
-- supabase/tests/090-dev-seed.test.sql ejecuta una copia idéntica de este bloque (entre
-- las etiquetas de cita `guard`) en los dos caminos de error; tests/tooling/seed-guard.test.ts exige que la
-- copia no se desvíe de este texto.
-- ---------------------------------------------------------------------------
do $$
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
$$;

-- ---------------------------------------------------------------------------
-- Usuarios (auth.users + auth.identities), como los crea GoTrue
-- ---------------------------------------------------------------------------
-- Los campos de tokens van en '' y no NULL: GoTrue falla al leer NULL en el login.
-- crypt() y gen_salt() viven en el esquema `extensions`.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  '00000000-0000-0000-0000-000000000000',
  u.id::uuid,
  'authenticated',
  'authenticated',
  u.email,
  extensions.crypt('Demo-Local-2026!', extensions.gen_salt('bf')),
  now(),
  '', '', '', '',
  '{"provider": "email", "providers": ["email"]}'::jsonb,
  jsonb_build_object('full_name', u.full_name),
  now(),
  now()
from (
  values
    ('00000000-0000-4000-c000-000000000001', 'admin@demo.test',         'Admin Demo'),
    ('00000000-0000-4000-c000-000000000002', 'owner.norte@demo.test',    'Dueño Demo Norte'),
    ('00000000-0000-4000-c000-000000000003', 'manager.norte@demo.test',  'Encargado Demo Norte'),
    ('00000000-0000-4000-c000-000000000004', 'employee.norte@demo.test', 'Empleado Demo Norte'),
    ('00000000-0000-4000-c000-000000000005', 'owner.sur@demo.test',      'Dueño Demo Sur'),
    ('00000000-0000-4000-c000-000000000006', 'manager.sur@demo.test',    'Encargado Demo Sur'),
    ('00000000-0000-4000-c000-000000000007', 'employee.sur@demo.test',   'Empleado Demo Sur')
) as u (id, email, full_name);

-- Identidad de email de cada usuario. confirmed_at y email de identities son
-- columnas generadas: no se insertan.
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select
  u.id::text,
  u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  'email',
  now(),
  now(),
  now()
from auth.users u
where u.email like '%@demo.test';

-- ---------------------------------------------------------------------------
-- Organizaciones y locales
-- ---------------------------------------------------------------------------
insert into public.organizations (id, name, slug) values
  ('00000000-0000-4000-a000-000000000001', 'Kiosco Demo Norte', 'kiosco-demo-norte'),
  ('00000000-0000-4000-a000-000000000002', 'Almacén Demo Sur',  'almacen-demo-sur');

insert into public.locations (id, organization_id, name) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001', 'Local Centro'),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-000000000002', 'Local Centro'),
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-000000000002', 'Local Este');

-- ---------------------------------------------------------------------------
-- Super-admin, membresías y asignaciones a locales
-- ---------------------------------------------------------------------------
insert into public.platform_admins (user_id) values
  ('00000000-0000-4000-c000-000000000001');

insert into public.memberships (id, organization_id, user_id, role) values
  ('00000000-0000-4000-d000-000000000001', '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-c000-000000000002', 'owner'),
  ('00000000-0000-4000-d000-000000000002', '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-c000-000000000003', 'manager'),
  ('00000000-0000-4000-d000-000000000003', '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-c000-000000000004', 'employee'),
  ('00000000-0000-4000-d000-000000000004', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000005', 'owner'),
  ('00000000-0000-4000-d000-000000000005', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000006', 'manager'),
  ('00000000-0000-4000-d000-000000000006', '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-c000-000000000007', 'employee');

-- El owner ve todos los locales de su organización; manager y employee, solo los asignados
-- (en Almacén Demo Sur, el primero: para que se note la restricción por local).
insert into public.membership_locations (membership_id, location_id, organization_id) values
  ('00000000-0000-4000-d000-000000000002', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-d000-000000000003', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-d000-000000000005', '00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-000000000002'),
  ('00000000-0000-4000-d000-000000000006', '00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-000000000002');

-- ---------------------------------------------------------------------------
-- Catálogo demo (C-08)
-- ---------------------------------------------------------------------------
-- Todo con INSERT/UPDATE comunes: corren la normalización, la guardia del employee (sin
-- usuario no restringe) y el trigger de historial de precios. Como el seed no tiene
-- sesión, el historial demo queda con source = 'manual' y changed_by NULL.
-- Nombres genéricos y marcas INVENTADAS (nunca marcas ni comercios reales). Los códigos de
-- barras son inventados y su dígito verificador lo calcula pg_temp.gtin13 (no están
-- escritos a mano); supabase/tests/090-dev-seed.test.sql los vuelve a verificar con otra
-- fórmula.
--
-- Ids fijos (mismo patrón que los de arriba):
--   categorías   00000000-0000-4000-e000-0000000000NN
--   proveedores  00000000-0000-4000-e100-0000000000NN
--   productos    00000000-0000-4000-f000-0000000NNNNN  (Norte 1..40, Sur 101..108)

-- Funciones temporales (viven solo en esta sesión del seed).
create function pg_temp.demo_id(p_prefix text, p_n int) returns uuid
language sql immutable as $$
  select ('00000000-0000-4000-' || p_prefix || '-' || lpad(p_n::text, 12, '0'))::uuid
$$;

-- Completa un cuerpo de 12 dígitos con el dígito verificador EAN-13 (pesos 1,3,1,3...).
create function pg_temp.gtin13(p_body text) returns text
language sql immutable as $$
  select p_body || ((10 - sum(substr(p_body, i, 1)::int * case when i % 2 = 0 then 3 else 1 end) % 10) % 10)::text
    from generate_series(1, 12) i
$$;

-- Categorías: 1..7 de Kiosco Demo Norte, 8..9 de Almacén Demo Sur.
insert into public.categories (id, organization_id, name, expiry_warning_days)
select pg_temp.demo_id('e000', c.n), ('00000000-0000-4000-a000-00000000000' || c.org)::uuid, c.name, c.warn
from (
  values
    (1, 1, 'Bebidas',               null::int),
    (2, 1, 'Golosinas',             30),
    (3, 1, 'Almacén',               45),
    (4, 1, 'Limpieza',              null),
    (5, 1, 'Cigarrillos y varios',  null),
    (6, 1, 'Fiambrería',            3),
    (7, 1, 'Servicios',             null),
    (8, 2, 'Almacén',               45),
    (9, 2, 'Bebidas',               null)
) as c (n, org, name, warn);

-- Proveedores de Kiosco Demo Norte (teléfonos de ficción, con el 555 de los ejemplos).
insert into public.suppliers (id, organization_id, name, phone, notes)
select pg_temp.demo_id('e100', s.n), '00000000-0000-4000-a000-000000000001', s.name, s.phone, s.notes
from (
  values
    (1, 'Distribuidora Demo Cuyo',  '261 555-0101', 'Reparto martes y viernes'),
    (2, 'Mayorista Demo Andes',     '261 555-0102', null),
    (3, 'Lácteos Demo del Valle',   '261 555-0103', 'Pedido mínimo: 3 cajones'),
    (4, 'Limpieza Demo Sol',        null,           null)
) as s (n, name, phone, notes);

-- Productos. Columnas: n (id fijo), org, nombre, marca, categoría, unidad, controla stock,
-- controla vencimiento, precio de venta, costo de referencia, proveedor habitual, posición
-- y etiqueta del botón de venta rápida, estado.
-- Casos especiales de Norte: 6 = UPC-A de 12 dígitos; 7 = dos códigos; 12 = EAN-13 que
-- empieza con 0; 16, 17, 18 = sin código con botón; 36 y 37 = por peso con botón; 38 =
-- servicio (sin stock) con botón; 39 = sin precio; 40 = inactivo; 28..35 y 38 = sin
-- vencimiento. Costo en la mayoría y proveedor habitual en varios.
insert into public.products (
  id, organization_id, name, brand, category_id, unit, tracks_stock, tracks_expiry,
  sale_price, reference_cost, reference_cost_source, preferred_supplier_id,
  quick_sale_position, quick_sale_label, status
)
select
  pg_temp.demo_id('f000', p.n),
  ('00000000-0000-4000-a000-00000000000' || p.org)::uuid,
  p.name,
  p.brand,
  pg_temp.demo_id('e000', p.cat),
  p.unit,
  p.tracks_stock,
  p.tracks_expiry,
  p.price,
  p.cost,
  case when p.cost is null then null else 'manual' end,
  case when p.sup is null then null else pg_temp.demo_id('e100', p.sup) end,
  p.pos,
  p.label,
  p.status
from (
  values
    -- Norte: Bebidas
    (1,   1, 'Agua mineral 500 ml',          'Río Azul',     1, 'unit', true,  true,   900.00,   520.00, 1,    null::int, null::text, 'active'),
    (2,   1, 'Agua mineral 1,5 L',           'Río Azul',     1, 'unit', true,  true,  1500.00,   880.00, 1,    null, null, 'active'),
    (3,   1, 'Gaseosa cola 500 ml',          'Sierra Clara', 1, 'unit', true,  true,  1800.00,  1100.00, 1,    null, null, 'active'),
    (4,   1, 'Gaseosa cola 1,5 L',           'Sierra Clara', 1, 'unit', true,  true,  3200.00,  2100.00, 1,    null, null, 'active'),
    (5,   1, 'Gaseosa lima limón 1,5 L',     'Sierra Clara', 1, 'unit', true,  true,  3100.00,  2050.00, 1,    null, null, 'active'),
    (6,   1, 'Jugo en polvo naranja',        'Campo Verde',  1, 'unit', true,  true,   400.00,   220.00, null, null, null, 'active'),
    (7,   1, 'Cerveza rubia lata 473 ml',    'Tierra Linda', 1, 'unit', true,  true,  2400.00,  1600.00, 2,    null, null, 'active'),
    (8,   1, 'Bebida energizante 250 ml',    'Luz Viva',     1, 'unit', true,  true,  2900.00,  1900.00, 2,    null, null, 'active'),
    -- Norte: Golosinas
    (9,   1, 'Alfajor de chocolate',         'Dulce Nube',   2, 'unit', true,  true,  1200.00,   700.00, 2,    null, null, 'active'),
    (10,  1, 'Alfajor triple',               'Dulce Nube',   2, 'unit', true,  true,  1500.00,   900.00, 2,    null, null, 'active'),
    (11,  1, 'Barra de cereal',              'Campo Verde',  2, 'unit', true,  true,   800.00,   450.00, 2,    null, null, 'active'),
    (12,  1, 'Chicles de menta',             'Dulce Nube',   2, 'unit', true,  true,   600.00,   350.00, 2,    null, null, 'active'),
    (13,  1, 'Caramelos masticables',        'Dulce Nube',   2, 'unit', true,  true,   500.00,   280.00, 2,    null, null, 'active'),
    (14,  1, 'Chocolate con leche 100 g',    'Dulce Nube',   2, 'unit', true,  true,  2200.00,  1400.00, 2,    null, null, 'active'),
    (15,  1, 'Papas fritas 80 g',            'Tierra Linda', 2, 'unit', true,  true,  1700.00,  1000.00, null, null, null, 'active'),
    (16,  1, 'Caramelo suelto',              null,           2, 'unit', true,  false,  100.00,     null, null, 1,    'Caramelo', 'active'),
    (17,  1, 'Bolsa',                        null,           5, 'unit', true,  false,  150.00,     null, null, 2,    'Bolsa',    'active'),
    (18,  1, 'Chicle suelto',                null,           2, 'unit', true,  false,  200.00,     null, null, 3,    'Chicle',   'active'),
    -- Norte: Almacén
    (19,  1, 'Yerba mate 1 kg',              'Campo Verde',  3, 'unit', true,  true,  5200.00,  3600.00, 2,    null, null, 'active'),
    (20,  1, 'Azúcar 1 kg',                  'Campo Verde',  3, 'unit', true,  true,  1700.00,  1100.00, 2,    null, null, 'active'),
    (21,  1, 'Harina 000 1 kg',              'Pan Dorado',   3, 'unit', true,  true,  1200.00,   780.00, 2,    null, null, 'active'),
    (22,  1, 'Fideos tirabuzón 500 g',       'Pan Dorado',   3, 'unit', true,  true,  1300.00,   850.00, 2,    null, null, 'active'),
    (23,  1, 'Arroz largo fino 1 kg',        'Campo Verde',  3, 'unit', true,  true,  1900.00,  1250.00, 2,    null, null, 'active'),
    (24,  1, 'Aceite de girasol 900 ml',     'Tierra Linda', 3, 'unit', true,  true,  3800.00,  2700.00, null, null, null, 'active'),
    (25,  1, 'Galletitas de agua',           'Pan Dorado',   3, 'unit', true,  true,  1100.00,   700.00, null, null, null, 'active'),
    (26,  1, 'Leche entera 1 L',             'Vaca Feliz',   3, 'unit', true,  true,  1600.00,  1150.00, 3,    null, null, 'active'),
    (27,  1, 'Yogur bebible 1 L',            'Vaca Feliz',   3, 'unit', true,  true,  2100.00,  1500.00, 3,    null, null, 'active'),
    -- Norte: Limpieza
    (28,  1, 'Lavandina 1 L',                'Brillo Sol',   4, 'unit', true,  false, 1500.00,   950.00, 4,    null, null, 'active'),
    (29,  1, 'Detergente 500 ml',            'Brillo Sol',   4, 'unit', true,  false, 2300.00,  1500.00, 4,    null, null, 'active'),
    (30,  1, 'Esponja multiuso',             'Brillo Sol',   4, 'unit', true,  false,  700.00,   400.00, 4,    null, null, 'active'),
    (31,  1, 'Papel higiénico x4',           'Brillo Sol',   4, 'unit', true,  false, 2800.00,  1900.00, 4,    null, null, 'active'),
    -- Norte: Cigarrillos y varios
    (32,  1, 'Pilas AA x2',                  'Luz Viva',     5, 'unit', true,  false, 2600.00,  1700.00, null, null, null, 'active'),
    (33,  1, 'Encendedor',                   'Luz Viva',     5, 'unit', true,  false, 1200.00,   700.00, null, null, null, 'active'),
    (34,  1, 'Cigarrillos caja 20',          'Vela Roja',    5, 'unit', true,  false, 4500.00,  3900.00, null, null, null, 'active'),
    (35,  1, 'Papel de armar',               'Vela Roja',    5, 'unit', true,  false,  900.00,   550.00, null, null, null, 'active'),
    -- Norte: Fiambrería (por peso, con botón)
    (36,  1, 'Queso de máquina',             'Vaca Feliz',   6, 'kg',   true,  true, 11000.00,  7500.00, 3,    4,    'Queso',    'active'),
    (37,  1, 'Jamón cocido',                 'Vaca Feliz',   6, 'kg',   true,  true,  9500.00,  6800.00, 3,    5,    'Jamón',    'active'),
    -- Norte: Servicios (sin stock, con botón)
    (38,  1, 'Carga de celular',             null,           7, 'unit', false, false, 1000.00,     null, null, 6,    'Carga',    'active'),
    -- Norte: sin precio (camino del precio inicial) e inactivo
    (39,  1, 'Mini turrón',                  'Dulce Nube',   2, 'unit', true,  true,     null,     null, null, null, null, 'active'),
    (40,  1, 'Gaseosa naranja 2,25 L',       'Sierra Clara', 1, 'unit', true,  true,  3600.00,  2400.00, 1,    null, null, 'inactive'),
    -- Sur
    (101, 2, 'Agua mineral 500 ml',          'Río Azul',     9, 'unit', true,  true,   950.00,   560.00, null, null, null, 'active'),
    (102, 2, 'Fideos tirabuzón 500 g',       'Pan Dorado',   8, 'unit', true,  true,  1350.00,   880.00, null, null, null, 'active'),
    (103, 2, 'Arroz largo fino 1 kg',        'Campo Verde',  8, 'unit', true,  true,  2000.00,  1300.00, null, null, null, 'active'),
    (104, 2, 'Aceite de girasol 900 ml',     'Tierra Linda', 8, 'unit', true,  true,  3900.00,  2800.00, null, null, null, 'active'),
    (105, 2, 'Galletitas de agua',           'Pan Dorado',   8, 'unit', true,  true,  1150.00,   720.00, null, null, null, 'active'),
    (106, 2, 'Gaseosa cola 1,5 L',           'Sierra Clara', 9, 'unit', true,  true,  3300.00,  2150.00, null, null, null, 'active'),
    (107, 2, 'Yerba mate 1 kg',              'Campo Verde',  8, 'unit', true,  true,  5400.00,  3700.00, null, null, null, 'active'),
    (108, 2, 'Lavandina 1 L',                'Brillo Sol',   8, 'unit', true,  false, 1550.00,   980.00, null, null, null, 'active')
) as p (n, org, name, brand, cat, unit, tracks_stock, tracks_expiry, price, cost, sup, pos, label, status);

-- Códigos de barras. Norte usa el prefijo inventado 779900 + número de producto; Sur, 779910.
-- Casos especiales: 6 = UPC-A de 12 dígitos (su variante EAN-13 con 0 inicial es la misma
-- clave de búsqueda); 12 = EAN-13 que empieza con 0; 7 = segundo código (no principal);
-- el producto 101 de Sur repite el código del 1 de Norte (la unicidad es por organización).
insert into public.product_barcodes (product_id, organization_id, barcode_norm, barcode_raw, is_primary)
select p.id, p.organization_id, b.code, b.code, b.is_primary
from (
  select n, pg_temp.gtin13('779900' || lpad(n::text, 6, '0')) as code, true as is_primary
    from generate_series(1, 40) n
   where n not in (6, 12, 16, 17, 18, 36, 37, 38)
  union all
  select 6, substr(pg_temp.gtin13('040000123456'), 2), true
  union all
  select 12, pg_temp.gtin13('012345678901'), true
  union all
  select 7, pg_temp.gtin13('779800000007'), false
  union all
  select 101, pg_temp.gtin13('779900000001'), true
  union all
  select n, pg_temp.gtin13('779910' || lpad((n - 100)::text, 6, '0')), true
    from generate_series(102, 108) n
) as b
join public.products p on p.id = pg_temp.demo_id('f000', b.n);

-- Stock mínimo por local. Norte: Local Centro. Sur: Local Centro y Local Este, con valores
-- distintos entre sí en algunos productos.
insert into public.product_location_settings (product_id, location_id, organization_id, min_stock)
select p.id, s.location_id::uuid, p.organization_id, s.min_stock
from (
  values
    (1,   '00000000-0000-4000-b000-000000000001', 24.000),
    (3,   '00000000-0000-4000-b000-000000000001', 12.000),
    (4,   '00000000-0000-4000-b000-000000000001', 12.000),
    (9,   '00000000-0000-4000-b000-000000000001', 20.000),
    (19,  '00000000-0000-4000-b000-000000000001',  6.000),
    (20,  '00000000-0000-4000-b000-000000000001',  6.000),
    (26,  '00000000-0000-4000-b000-000000000001', 10.000),
    (27,  '00000000-0000-4000-b000-000000000001',  8.000),
    (36,  '00000000-0000-4000-b000-000000000001',  2.500),
    (101, '00000000-0000-4000-b000-000000000002', 12.000),
    (101, '00000000-0000-4000-b000-000000000003',  6.000),
    (102, '00000000-0000-4000-b000-000000000002', 10.000),
    (102, '00000000-0000-4000-b000-000000000003', 10.000),
    (103, '00000000-0000-4000-b000-000000000002',  8.000),
    (103, '00000000-0000-4000-b000-000000000003',  4.000),
    (106, '00000000-0000-4000-b000-000000000002',  6.000),
    (106, '00000000-0000-4000-b000-000000000003', 12.000)
) as s (n, location_id, min_stock)
join public.products p on p.id = pg_temp.demo_id('f000', s.n);

-- Historial con precio anterior: a dos productos se les cambia el precio después del alta
-- (el trigger de historial deja la fila con old_price y source = 'manual').
update public.products set sale_price = 1950.00 where id = pg_temp.demo_id('f000', 3);
update public.products set sale_price = 5600.00 where id = pg_temp.demo_id('f000', 19);

-- ---------------------------------------------------------------------------
-- Base de productos compartida demo (C-64)
-- ---------------------------------------------------------------------------
-- `public.shared_products` no tiene privilegios para la API: el seed la carga como superusuario.
-- Diez entradas con ids fijos 00000000-0000-4000-e200-0000000000NN, nombres genéricos y marcas
-- INVENTADAS, con las cuatro fuentes y una retirada. Los códigos (7797000000NN9) son EAN-13
-- elegibles y NO están en el catálogo demo de Norte (779900...) ni de Sur (779910...), así que no
-- los pisa ningún voto. Los datos demo de esta tabla nunca van en `supabase/migrations/`.
insert into public.shared_products (id, barcode_norm, name, brand, presentation, source, source_ref, status)
select pg_temp.demo_id('e200', s.n), pg_temp.gtin13('779700000' || lpad(s.n::text, 3, '0')),
       s.name, s.brand, s.presentation, s.source, s.source_ref, s.status
from (
  values
    (1,  'Galletitas de limón',    'Campo Verde',  '120 g',  'sepa',             'demo-sepa', 'active'),
    (2,  'Mermelada de durazno',   'Dulce Nube',   '454 g',  'sepa',             'demo-sepa', 'active'),
    (3,  'Fideos moñitos',         'Pan Dorado',   '500 g',  'sepa',             'demo-sepa', 'active'),
    (4,  'Cereal de maíz',         'Campo Verde',  '300 g',  'off',              'demo-off',  'active'),
    (5,  'Té en saquitos',         'Río Azul',     '25 u',   'off',              'demo-off',  'active'),
    (6,  'Aceitunas verdes',       'Tierra Linda', '200 g',  'off',              'demo-off',  'active'),
    (7,  'Jugo de manzana',        'Sierra Clara', '1 L',    'tenant_consensus', null,        'active'),
    (8,  'Pan lactal',             'Pan Dorado',   '350 g',  'tenant_consensus', null,        'active'),
    (9,  'Limpiador de vidrios',   'Brillo Sol',   '500 ml', 'platform_admin',   null,        'active'),
    (10, 'Gaseosa pomelo',         'Sierra Clara', '2 L',    'sepa',             'demo-sepa', 'retired')
) as s (n, name, brand, presentation, source, source_ref, status);

-- Cola "en revisión" demo. El catálogo demo ya dejó (por el trigger de alta) un voto pendiente
-- por producto; entre ellos, el código del producto 1 de Norte y el 101 de Sur es el mismo con el
-- mismo nombre ("Agua mineral 500 ml"): candidato a consenso. Falta un código con nombres
-- DISTINTOS pero parecidos (candidato a "parecidos" del admin): se cargan los dos votos directo
-- en la cola, sin productos de catálogo de por medio (así no cambian los conteos del catálogo demo).
insert into private.shared_product_submissions (id, barcode_norm, proposed_name, proposed_brand, organization_id)
select pg_temp.demo_id('e300', v.n), pg_temp.gtin13('779700000101'), v.name, 'Dulce Nube', v.org::uuid
from (
  values
    (1, 'Mermelada de frutilla', '00000000-0000-4000-a000-000000000001'),
    (2, 'Mermelada frutilla',    '00000000-0000-4000-a000-000000000002')
) as v (n, name, org);

-- ---------------------------------------------------------------------------
-- Caja demo (C-14)
-- ---------------------------------------------------------------------------
-- Cada local demo ya tiene su "Caja 1": la creó el trigger del alta del local, no este seed.
-- Acá se carga solo la actividad, con INSERT comunes (corren los triggers de apertura y de
-- movimientos; como no hay sesión, quién abrió y quién anotó se indican a mano):
--   · Kiosco Demo Norte (Local Centro): una sesión ABIERTA en la "Caja 1", abierta por su
--     employee hace 3 horas con $20.000, con un gasto, un pago a un proveedor demo, un retiro y un aporte.
--   · Almacén Demo Sur: ninguna sesión abierta (para ver el estado "abrir caja").
-- La devolución necesita una venta anulada después del cierre: la siembra C-18.
-- Ids fijos con prefijo e300 (la sesión y los movimientos; las tablas son distintas de la cola
-- de votos de arriba, que usa el mismo prefijo con otros números):
--   sesión  00000000-0000-4000-e300-000000000101
--   movimientos  00000000-0000-4000-e300-00000000011N  (N = 1..4)
insert into public.cash_sessions (id, organization_id, location_id, register_id, opening_float, opened_by, opened_at)
select pg_temp.demo_id('e300', 101), r.organization_id, r.location_id, r.id, 20000,
       '00000000-0000-4000-c000-000000000004', now() - interval '3 hours'
  from public.cash_registers r
 where r.location_id = '00000000-0000-4000-b000-000000000001';

insert into public.cash_movements
  (id, organization_id, location_id, cash_session_id, type, amount, description, expense_category, supplier_id, created_by)
select pg_temp.demo_id('e300', m.n), s.organization_id, s.location_id, s.id, m.type, m.amount,
       m.description, m.category, m.supplier_id, '00000000-0000-4000-c000-000000000004'
  from public.cash_sessions s
 cross join (
   values
     (111, 'expense',          1500.00, 'Artículos de limpieza', 'Limpieza', null::uuid),
     (112, 'supplier_payment', 8000.00, 'Pago de reparto',       null,       pg_temp.demo_id('e100', 1)),
     (113, 'withdrawal',       5000.00, 'Retiro del dueño',      null,       null),
     (114, 'deposit',          3000.00, 'Aporte para cambio',    null,       null)
 ) as m (n, type, amount, description, category, supplier_id)
 where s.id = pg_temp.demo_id('e300', 101);

-- ---------------------------------------------------------------------------
-- Ventas demo (C-15)
-- ---------------------------------------------------------------------------
-- Cuatro ventas en la caja abierta de Norte, a nombre de su employee; Sur queda sin ventas. Los
-- medios de pago ya existen: los creó el trigger del alta de la organización, no este seed.
--   1 · efectivo con vuelto                    2 · Mercado Pago + efectivo, con un ítem manual y un
--   3 · fiada ("Fiado (libreta)", a Marta)         precio puesto en el mostrador
--   4 · anulada, con motivo
-- Cada venta va entera en UN bloque DO: la base verifica las sumas al confirmar, así que en
-- sentencias sueltas fallaría. El número, el total de cada línea y el vuelto los pone la base.
-- Ids fijos con prefijo a400: venta N = ...0000N, líneas = ...0N0L, pagos = ...0N9P.

-- Venta, línea de producto (precio y costo del catálogo, salvo que se pase otro precio) y pago.
create function pg_temp.demo_sale(p_n int, p_ago interval, p_total numeric)
returns void
language sql
as $$
  insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by)
  select pg_temp.demo_id('a400', p_n), s.organization_id, s.location_id, s.id, now() - p_ago, p_total,
         '00000000-0000-4000-c000-000000000004'
    from public.cash_sessions s
   where s.id = pg_temp.demo_id('e300', 101);
$$;

create function pg_temp.demo_sale_product(p_n int, p_line int, p_product int, p_quantity numeric, p_price numeric default null)
returns void
language sql
as $$
  insert into public.sale_items
    (id, organization_id, location_id, sale_id, line_no, item_type, product_id, description, category_id,
     quantity, unit_price, price_source, list_price, unit_cost, cost_basis)
  select pg_temp.demo_id('a400', p_n * 100 + p_line), v.organization_id, v.location_id, v.id, p_line, 'product',
         p.id, p.name, p.category_id, p_quantity, coalesce(p_price, c.sale_price),
         case when p_price is null then 'catalog' else 'set_at_sale' end, c.sale_price, c.unit_cost, c.cost_basis
    from public.sales v
    join public.products p on p.id = pg_temp.demo_id('f000', p_product)
    join public.product_costs c on c.product_id = p.id
   where v.id = pg_temp.demo_id('a400', p_n);
$$;

create function pg_temp.demo_payment(p_n int, p_pay int, p_method text, p_amount numeric, p_received numeric default null, p_reference text default null)
returns void
language sql
as $$
  insert into public.payments
    (id, organization_id, location_id, sale_id, cash_session_id, payment_method_id, method_kind, amount,
     cash_received, reference, created_by)
  select pg_temp.demo_id('a400', p_n * 100 + 90 + p_pay), v.organization_id, v.location_id, v.id, v.cash_session_id,
         m.id, m.kind, p_amount, p_received, p_reference, v.created_by
    from public.sales v
    join public.payment_methods m on m.organization_id = v.organization_id and m.name = p_method
   where v.id = pg_temp.demo_id('a400', p_n);
$$;

do $$
begin
  perform pg_temp.demo_sale(1, interval '150 minutes', 3900);
  perform pg_temp.demo_sale_product(1, 1, 10, 2);
  perform pg_temp.demo_sale_product(1, 2, 1, 1);
  perform pg_temp.demo_payment(1, 1, 'Efectivo', 3900, 5000);
end;
$$;

do $$
begin
  perform pg_temp.demo_sale(2, interval '95 minutes', 2950);
  perform pg_temp.demo_sale_product(2, 1, 3, 1);
  perform pg_temp.demo_sale_product(2, 2, 39, 1, 700);
  insert into public.sale_items
    (id, organization_id, location_id, sale_id, line_no, item_type, description, quantity, unit_price, cost_basis)
  select pg_temp.demo_id('a400', 203), v.organization_id, v.location_id, v.id, 3, 'manual', 'Fotocopias', 3, 100, 'none'
    from public.sales v
   where v.id = pg_temp.demo_id('a400', 2);
  perform pg_temp.demo_payment(2, 1, 'Mercado Pago (QR)', 2000, null, '123456789');
  perform pg_temp.demo_payment(2, 2, 'Efectivo', 950, 1000);
end;
$$;

do $$
begin
  perform pg_temp.demo_sale(3, interval '40 minutes', 7300);
  perform pg_temp.demo_sale_product(3, 1, 19, 1);
  perform pg_temp.demo_sale_product(3, 2, 20, 1);
  perform pg_temp.demo_payment(3, 1, 'Fiado (libreta)', 7300, null, 'Marta');
end;
$$;

-- Quién anula lo completa la base con auth.uid(): se simula la sesión del employee solo acá.
do $$
begin
  perform pg_temp.demo_sale(4, interval '20 minutes', 2750);
  perform pg_temp.demo_sale_product(4, 1, 36, 0.250);
  perform pg_temp.demo_payment(4, 1, 'Débito', 2750);

  perform set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-c000-000000000004"}', true);
  update public.sales
     set status = 'voided', void_reason = 'Se cobró dos veces', voided_in_session_id = cash_session_id
   where id = pg_temp.demo_id('a400', 4);
  update public.payments set status = 'voided' where sale_id = pg_temp.demo_id('a400', 4);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Cajas cerradas demo (C-17)
-- ---------------------------------------------------------------------------
-- Tres sesiones CERRADAS en la "Caja 1" de Almacén Demo Sur (Local Centro), de días anteriores,
-- abiertas y cerradas por su employee. Sur sigue sin caja abierta: al abrirla se ve la propuesta
-- de lo contado en el último cierre ($12.700). Se cargan en orden (abrir, vender, cerrar) porque
-- hay una sola abierta por caja. Sur no tiene proveedores demo: los movimientos son un retiro y
-- un gasto. El cierre usa private.freeze_counted_close, la misma cuenta que close_cash_session:
-- ningún esperado se escribe a mano.
--   201  hace 3 días  abre $10.000 · efectivo $2.500 + transferencia $1.500 · retiro $2.000
--                     esperado $10.500 · contado $10.500 · sin diferencia
--   202  hace 2 días  abre $10.500 · efectivo $4.200 (recibe $5.000) + Mercado Pago $3.000 · gasto $700
--                     esperado $14.000 · contado $14.100 · sobrante $100, con nota
--   203  ayer         abre $14.100 · efectivo $3.900 + débito $2.200 · retiro $5.000
--                     esperado $13.000 · contado $12.700 · faltante $300, con nota (KB 13 §6.2)
-- Ids fijos: sesiones e300-...20N; movimientos e300-...21N; ventas a400 11..16 (líneas y pagos
-- con el mismo esquema que las de Norte).

-- Venta de un ítem manual con un solo pago, a nombre del employee de Sur.
create function pg_temp.demo_sur_sale(
  p_n int, p_session int, p_sold_at timestamptz, p_amount numeric, p_method text, p_received numeric default null
)
returns void
language plpgsql
as $$
begin
  insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by)
  select pg_temp.demo_id('a400', p_n), s.organization_id, s.location_id, s.id, p_sold_at, p_amount,
         '00000000-0000-4000-c000-000000000007'
    from public.cash_sessions s
   where s.id = pg_temp.demo_id('e300', p_session);

  insert into public.sale_items
    (id, organization_id, location_id, sale_id, line_no, item_type, description, quantity, unit_price, cost_basis)
  select pg_temp.demo_id('a400', p_n * 100 + 1), v.organization_id, v.location_id, v.id, 1, 'manual',
         'Varios almacén', 1, p_amount, 'none'
    from public.sales v
   where v.id = pg_temp.demo_id('a400', p_n);

  insert into public.payments
    (id, organization_id, location_id, sale_id, cash_session_id, payment_method_id, method_kind, amount,
     cash_received, created_by)
  select pg_temp.demo_id('a400', p_n * 100 + 91), v.organization_id, v.location_id, v.id, v.cash_session_id,
         m.id, m.kind, p_amount,
         case when m.kind = 'cash' then coalesce(p_received, p_amount) end, v.created_by
    from public.sales v
    join public.payment_methods m on m.organization_id = v.organization_id and m.name = p_method
   where v.id = pg_temp.demo_id('a400', p_n);
end;
$$;

create function pg_temp.demo_sur_shift(
  p_session int, p_days_ago int, p_opening numeric,
  p_cash_sale int, p_cash numeric, p_cash_received numeric,
  p_other_sale int, p_other numeric, p_other_method text,
  p_movement_type text, p_movement numeric, p_movement_description text,
  p_counted numeric, p_note text
)
returns void
language plpgsql
as $$
declare
  v_opened_at timestamptz := date_trunc('day', now()) - make_interval(days => p_days_ago) + interval '11 hours';
begin
  insert into public.cash_sessions (id, organization_id, location_id, register_id, opening_float, opened_by, opened_at)
  select pg_temp.demo_id('e300', p_session), r.organization_id, r.location_id, r.id, p_opening,
         '00000000-0000-4000-c000-000000000007', v_opened_at
    from public.cash_registers r
   where r.location_id = '00000000-0000-4000-b000-000000000002';

  perform pg_temp.demo_sur_sale(p_cash_sale, p_session, v_opened_at + interval '1 hour', p_cash, 'Efectivo', p_cash_received);
  perform pg_temp.demo_sur_sale(p_other_sale, p_session, v_opened_at + interval '3 hours', p_other, p_other_method);

  insert into public.cash_movements
    (id, organization_id, location_id, cash_session_id, type, amount, description, created_by)
  select pg_temp.demo_id('e300', p_session + 10), s.organization_id, s.location_id, s.id, p_movement_type,
         p_movement, p_movement_description, '00000000-0000-4000-c000-000000000007'
    from public.cash_sessions s
   where s.id = pg_temp.demo_id('e300', p_session);

  perform private.freeze_counted_close(
    pg_temp.demo_id('e300', p_session), p_counted, null, null, p_note,
    '00000000-0000-4000-c000-000000000007', v_opened_at + interval '9 hours'
  );
end;
$$;

-- Cada turno en su propio bloque: la base verifica las sumas de cada venta al confirmar.
do $$
begin
  perform pg_temp.demo_sur_shift(201, 3, 10000, 11, 2500, null, 12, 1500, 'Transferencia/Alias',
                                 'withdrawal', 2000, 'Retiro del dueño', 10500, null);
end;
$$;

do $$
begin
  perform pg_temp.demo_sur_shift(202, 2, 10500, 13, 4200, 5000, 14, 3000, 'Mercado Pago (QR)',
                                 'expense', 700, 'Bolsas para la verdulería', 14100, 'Sobraron monedas de un vuelto');
end;
$$;

do $$
begin
  perform pg_temp.demo_sur_shift(203, 1, 14100, 15, 3900, null, 16, 2200, 'Débito',
                                 'withdrawal', 5000, 'Retiro del dueño', 12700, 'Vuelto mal dado');
end;
$$;
