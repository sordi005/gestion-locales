-- RPCs del super-admin para dar de alta equipos (C-07, D6): `admin_find_user_by_email`,
-- `admin_add_membership`, `admin_list_members` y `admin_record_invitation`, más deshabilitar y
-- reactivar una membresía con un UPDATE común de la sesión del super-admin. Las fixtures se
-- arman con los helpers de `tests`. Corre en una transacción que se revierte.
--
-- Fixtures: A (L1, L2, LI inactivo) con `ana` owner, `mara` manager de L1 y `beto` employee de L1;
-- B (LB) con `bia` owner; `root` super-admin sin membresías; cuentas sueltas sin membresía:
-- `conf` (email confirmado) y `pend` (invitada que nunca aceptó).
begin;

select plan(94);

select set_config('tests.org_a', tests.create_org('p-org-a')::text, true);
select set_config('tests.org_b', tests.create_org('p-org-b')::text, true);
select set_config('tests.loc_1', tests.create_location(current_setting('tests.org_a')::uuid, 'L1')::text, true);
select set_config('tests.loc_2', tests.create_location(current_setting('tests.org_a')::uuid, 'L2')::text, true);
select set_config('tests.loc_i', tests.create_location(current_setting('tests.org_a')::uuid, 'LI')::text, true);
select set_config('tests.loc_b', tests.create_location(current_setting('tests.org_b')::uuid, 'LB')::text, true);
update public.locations set status = 'inactive' where id = current_setting('tests.loc_i')::uuid;

select tests.create_user('ana', current_setting('tests.org_a')::uuid, 'owner');
select tests.create_user('mara', current_setting('tests.org_a')::uuid, 'manager');
select tests.create_user('beto', current_setting('tests.org_a')::uuid, 'employee');
select tests.create_user('bia', current_setting('tests.org_b')::uuid, 'owner');
select tests.assign_location('mara', current_setting('tests.loc_1')::uuid);
select tests.assign_location('beto', current_setting('tests.loc_1')::uuid);
select tests.create_user('root');
select tests.make_platform_admin('root');
select tests.create_user('conf');
select tests.create_user('pend');
update auth.users set email_confirmed_at = null where email = 'pend@test.local';

-- ---------------------------------------------------------------------------
-- 1.1 Privilegios: anon y service_role sin EXECUTE, authenticated con EXECUTE
-- ---------------------------------------------------------------------------

select is(
  has_function_privilege(r.role_name, f.signature, 'execute'),
  r.expected,
  format('%s: %s %s EXECUTE', f.signature, r.role_name, case when r.expected then 'tiene' else 'no tiene' end)
)
from (values
  ('public.admin_find_user_by_email(text)'),
  ('public.admin_add_membership(uuid,uuid,text,uuid[])'),
  ('public.admin_list_members(uuid)'),
  ('public.admin_record_invitation(uuid,text,text,boolean)')
) as f(signature)
cross join (values ('anon', false), ('service_role', false), ('authenticated', true)) as r(role_name, expected)
order by f.signature, r.role_name;

select tests.as_user('ana');

select throws_ok(
  $$select * from public.admin_find_user_by_email('conf@test.local')$$,
  '42501',
  'Solo el super-admin puede buscar cuentas por email',
  'admin_find_user_by_email: un owner recibe 42501'
);

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'owner')$$,
    current_setting('tests.org_a'), tests.get_user_id('conf')),
  '42501',
  'Solo el super-admin puede dar de alta membresías',
  'admin_add_membership: un owner recibe 42501'
);

select throws_ok(
  format($$select * from public.admin_list_members(%L)$$, current_setting('tests.org_a')),
  '42501',
  'Solo el super-admin puede ver el equipo desde el panel de administración',
  'admin_list_members: un owner recibe 42501'
);

select throws_ok(
  format($$select public.admin_record_invitation(gen_random_uuid(), 'email', 'new')$$),
  '42501',
  'Solo el super-admin puede registrar invitaciones',
  'admin_record_invitation: un owner recibe 42501'
);

-- ---------------------------------------------------------------------------
-- 1.2 admin_find_user_by_email
-- ---------------------------------------------------------------------------

select tests.as_postgres();
select tests.create_user('gone');
update auth.users set deleted_at = now() where email = 'gone@test.local';

select tests.as_user('root');

select is(
  (select (f.user_id = tests.get_user_id('conf') and f.email_confirmed)::text
     from public.admin_find_user_by_email('  Conf@Test.LOCAL ') f),
  'true',
  'admin_find_user_by_email: encuentra la cuenta confirmada con mayúsculas y espacios'
);

select is(
  (select (f.user_id = tests.get_user_id('pend') and not f.email_confirmed)::text
     from public.admin_find_user_by_email('pend@test.local') f),
  'true',
  'admin_find_user_by_email: la cuenta invitada sin aceptar vuelve con email_confirmed = false'
);

select is_empty(
  $$select * from public.admin_find_user_by_email('nadie@test.local')$$,
  'admin_find_user_by_email: un email desconocido da 0 filas'
);

select is_empty(
  $$select * from public.admin_find_user_by_email('gone@test.local')$$,
  'admin_find_user_by_email: una cuenta borrada (deleted_at) no se encuentra'
);

select is_empty(
  $$select * from public.admin_find_user_by_email('   ')$$,
  'admin_find_user_by_email: un email en blanco da 0 filas'
);

select is_empty(
  $$select * from public.admin_find_user_by_email(null)$$,
  'admin_find_user_by_email: un email NULL da 0 filas'
);

select is(
  (select array_agg(k order by k)::text
     from public.admin_find_user_by_email('conf@test.local') f,
          lateral jsonb_object_keys(to_jsonb(f)) k),
  '{email_confirmed,user_id}',
  'admin_find_user_by_email: solo devuelve user_id y email_confirmed (ni email, ni metadatos, ni fechas)'
);

-- ---------------------------------------------------------------------------
-- 1.3 admin_add_membership
-- ---------------------------------------------------------------------------

select tests.as_postgres();
select tests.create_user('u1');
select tests.create_user('u2');
select tests.create_user('u3');
select tests.create_user('u4');
select tests.create_user('u5');
select tests.create_user('u6');
select tests.create_user('u7');
select tests.create_user('u8');

select tests.as_user('root');

-- Employee con un local.
select set_config(
  'tests.m_u1',
  (public.admin_add_membership(
     current_setting('tests.org_a')::uuid, tests.get_user_id('u1'), 'employee',
     array[current_setting('tests.loc_1')::uuid])).id::text,
  true
);

select is(
  (select (m.organization_id, m.user_id, m.role, m.status, m.created_by)::text
     from public.memberships m where m.id = current_setting('tests.m_u1')::uuid),
  format('(%s,%s,employee,active,%s)', current_setting('tests.org_a'), tests.get_user_id('u1'), tests.get_user_id('root')),
  'admin_add_membership: employee con un local queda activo, en esa organización y creado por el super-admin'
);

select is(
  (select array_agg(ml.location_id)::text from public.membership_locations ml
    where ml.membership_id = current_setting('tests.m_u1')::uuid),
  format('{%s}', current_setting('tests.loc_1')),
  'admin_add_membership: employee con un local: existe la fila en membership_locations'
);

select ok(
  exists (select 1 from public.audit_events
           where action = 'memberships.insert'
             and entity_id = current_setting('tests.m_u1')::uuid
             and organization_id = current_setting('tests.org_a')::uuid
             and actor_id = tests.get_user_id('root'))
  and exists (select 1 from public.audit_events
               where action = 'membership_locations.insert'
                 and entity_id = current_setting('tests.m_u1')::uuid
                 and organization_id = current_setting('tests.org_a')::uuid
                 and actor_id = tests.get_user_id('root')),
  'admin_add_membership: quedan memberships.insert y membership_locations.insert con el actor (el super-admin)'
);

-- Owner sin locales y owner con locales.
select set_config(
  'tests.m_u2',
  (public.admin_add_membership(current_setting('tests.org_a')::uuid, tests.get_user_id('u2'), 'owner')).id::text,
  true
);

select is(
  (select count(*) from public.membership_locations where membership_id = current_setting('tests.m_u2')::uuid),
  0::bigint,
  'admin_add_membership: el owner sin locales se crea sin filas en membership_locations'
);

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'owner', array[%L]::uuid[])$$,
    current_setting('tests.org_a'), tests.get_user_id('u3'), current_setting('tests.loc_1')),
  '22023',
  'El rol owner accede a todos los locales: no se le asignan locales',
  'admin_add_membership: un owner con locales falla con 22023'
);

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'employee')$$,
    current_setting('tests.org_a'), tests.get_user_id('u3')),
  '22023',
  'Elegí al menos un local para este rol',
  'admin_add_membership: un employee sin locales falla con 22023'
);

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'manager', null)$$,
    current_setting('tests.org_a'), tests.get_user_id('u3')),
  '22023',
  'Elegí al menos un local para este rol',
  'admin_add_membership: un manager con locales NULL falla con 22023'
);

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'boss', array[%L]::uuid[])$$,
    current_setting('tests.org_a'), tests.get_user_id('u3'), current_setting('tests.loc_1')),
  '22023',
  'El rol no es válido: usá owner, manager o employee',
  'admin_add_membership: un rol desconocido falla con 22023'
);

-- Ids repetidos: una sola asignación por local.
select set_config(
  'tests.m_u4',
  (public.admin_add_membership(
     current_setting('tests.org_a')::uuid, tests.get_user_id('u4'), 'manager',
     array[current_setting('tests.loc_1')::uuid, current_setting('tests.loc_2')::uuid,
           current_setting('tests.loc_1')::uuid])).id::text,
  true
);

select is(
  (select count(*) from public.membership_locations where membership_id = current_setting('tests.m_u4')::uuid),
  2::bigint,
  'admin_add_membership: los ids de locales repetidos cuentan una sola vez'
);

-- Local de otra organización, inactivo, inexistente: 23503 y no queda nada.
select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'manager', array[%L, %L]::uuid[])$$,
    current_setting('tests.org_a'), tests.get_user_id('u5'),
    current_setting('tests.loc_1'), current_setting('tests.loc_b')),
  '23503',
  'El local no es de este comercio o no está activo',
  'admin_add_membership: un local de otra organización falla con 23503'
);

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'employee', array[%L]::uuid[])$$,
    current_setting('tests.org_a'), tests.get_user_id('u5'), current_setting('tests.loc_i')),
  '23503',
  'El local no es de este comercio o no está activo',
  'admin_add_membership: un local inactivo falla con 23503'
);

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'employee', array[gen_random_uuid()])$$,
    current_setting('tests.org_a'), tests.get_user_id('u5')),
  '23503',
  'El local no es de este comercio o no está activo',
  'admin_add_membership: un local inexistente falla con 23503'
);

select is(
  (select count(*) from public.memberships where user_id = tests.get_user_id('u5')),
  0::bigint,
  'admin_add_membership: tras los tres rechazos no quedó ni la membresía ni la asignación a L1'
);

-- Membresía repetida (activa o deshabilitada): 23505 con el mensaje de la persona.
select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'employee', array[%L]::uuid[])$$,
    current_setting('tests.org_a'), tests.get_user_id('u1'), current_setting('tests.loc_2')),
  '23505',
  'Esa persona ya es parte de este comercio',
  'admin_add_membership: una membresía activa repetida falla con 23505'
);

update public.memberships set status = 'disabled' where id = current_setting('tests.m_u1')::uuid;

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'employee', array[%L]::uuid[])$$,
    current_setting('tests.org_a'), tests.get_user_id('u1'), current_setting('tests.loc_2')),
  '23505',
  'Esa persona ya es parte de este comercio',
  'admin_add_membership: una membresía deshabilitada repetida también falla con 23505'
);

select is(
  (select count(*) from public.membership_locations where membership_id = current_setting('tests.m_u1')::uuid),
  1::bigint,
  'admin_add_membership: el rechazo por repetida no suma asignaciones a la membresía existente'
);

-- Un error que no es el de la membresía repetida sube tal cual (acá, un usuario inexistente).
select throws_like(
  format($$select public.admin_add_membership(%L, gen_random_uuid(), 'owner')$$, current_setting('tests.org_a')),
  '%memberships_user_id_fkey%',
  'admin_add_membership: la FK de un usuario inexistente sube tal cual, sin traducir'
);

-- El mismo usuario puede ser parte de otra organización.
select lives_ok(
  format($$select public.admin_add_membership(%L, %L, 'owner')$$,
    current_setting('tests.org_b'), tests.get_user_id('u1')),
  'admin_add_membership: una persona con membresía en A se suma a B'
);

-- Organización inexistente o suspendida: mensajes propios (no la FK cruda ni un "local inválido").
select throws_ok(
  format($$select public.admin_add_membership(gen_random_uuid(), %L, 'owner')$$, tests.get_user_id('u7')),
  'P0002',
  'El comercio no existe',
  'admin_add_membership: una organización inexistente falla con P0002'
);

select tests.as_postgres();
select set_config('tests.org_s', tests.create_org('p-org-s')::text, true);
update public.organizations set status = 'suspended' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('root');

select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'owner')$$,
    current_setting('tests.org_s'), tests.get_user_id('u7')),
  '55000',
  'El comercio no está activo: no se puede sumar gente',
  'admin_add_membership: una organización suspendida falla con 55000'
);

select tests.as_postgres();
select is(
  (select count(*) from public.memberships where user_id = tests.get_user_id('u7')),
  0::bigint,
  'admin_add_membership: tras rechazar organización inexistente o suspendida no quedó membresía'
);

update public.organizations set status = 'active' where id = current_setting('tests.org_s')::uuid;
select tests.as_user('root');
select lives_ok(
  format($$select public.admin_add_membership(%L, %L, 'owner')$$,
    current_setting('tests.org_s'), tests.get_user_id('u7')),
  'admin_add_membership: reactivada la organización, la membresía se crea'
);

-- Un owner no puede y no se crea nada.
select tests.as_user('ana');
select throws_ok(
  format($$select public.admin_add_membership(%L, %L, 'owner')$$,
    current_setting('tests.org_a'), tests.get_user_id('u6')),
  '42501',
  'Solo el super-admin puede dar de alta membresías',
  'admin_add_membership: un owner recibe 42501'
);
select tests.as_postgres();
select is(
  (select count(*) from public.memberships where user_id = tests.get_user_id('u6')),
  0::bigint,
  'admin_add_membership: la llamada del owner no crea nada'
);

-- ---------------------------------------------------------------------------
-- 1.4 admin_list_members
-- ---------------------------------------------------------------------------

-- Equipo de A al llegar acá: ana y u2 (owners), mara y u4 (managers), beto, `pend` (employees) y
-- u1 (employee deshabilitado). `pend` es una cuenta invitada que nunca aceptó.
-- Las cuentas creadas sin organización no traen nombre: se lo ponemos para probar el orden.
select tests.as_postgres();
update public.profiles p set full_name = split_part(u.email, '@', 1)
  from auth.users u
 where u.id = p.id and coalesce(p.full_name, '') = ''
   and u.email like '%@test.local';

select tests.as_user('root');

select public.admin_add_membership(
  current_setting('tests.org_a')::uuid, tests.get_user_id('pend'), 'employee',
  array[current_setting('tests.loc_2')::uuid]);

select is(
  (select array_agg(l.full_name order by l.rn)::text
     from (select f.*, row_number() over () as rn
             from public.admin_list_members(current_setting('tests.org_a')::uuid) f) l),
  '{ana,u2,mara,u4,beto,pend,u1}',
  'admin_list_members: ordena por estado (activas primero), rol (owner, manager, employee) y nombre'
);

select is(
  (select count(*) from public.admin_list_members(current_setting('tests.org_a')::uuid) f
    where f.user_id = tests.get_user_id('bia')),
  0::bigint,
  'admin_list_members: no trae a las personas de otra organización'
);

select is(
  (select array_agg(f.full_name order by f.full_name)::text
     from public.admin_list_members(current_setting('tests.org_b')::uuid) f),
  '{bia,u1}',
  'admin_list_members: el equipo de B es solo el de B (u1 también es parte de B)'
);

select is(
  (select (f.email, f.role, f.status, f.invitation_pending)::text
     from public.admin_list_members(current_setting('tests.org_a')::uuid) f
    where f.user_id = tests.get_user_id('ana')),
  '(ana@test.local,owner,active,f)',
  'admin_list_members: trae el email de la cuenta, el rol, el estado y la invitación ya aceptada'
);

select is(
  (select (f.status, f.invitation_pending)::text
     from public.admin_list_members(current_setting('tests.org_a')::uuid) f
    where f.user_id = tests.get_user_id('pend')),
  '(active,t)',
  'admin_list_members: la cuenta invitada que nunca aceptó vuelve con invitation_pending = true'
);

select is(
  (select f.status from public.admin_list_members(current_setting('tests.org_a')::uuid) f
    where f.user_id = tests.get_user_id('u1')),
  'disabled',
  'admin_list_members: incluye las membresías deshabilitadas'
);

select is(
  (select f.location_ids::text from public.admin_list_members(current_setting('tests.org_a')::uuid) f
    where f.user_id = tests.get_user_id('ana')),
  '{}',
  'admin_list_members: location_ids es vacío (no NULL) para el owner'
);

select is(
  (select (select array_agg(x order by x) from unnest(f.location_ids) x)::text
     from public.admin_list_members(current_setting('tests.org_a')::uuid) f
    where f.user_id = tests.get_user_id('u4')),
  (select array_agg(x order by x)::text
     from unnest(array[current_setting('tests.loc_1')::uuid, current_setting('tests.loc_2')::uuid]) x),
  'admin_list_members: location_ids trae todos los locales asignados'
);

select is_empty(
  $$select * from public.admin_list_members(gen_random_uuid())$$,
  'admin_list_members: una organización inexistente da 0 filas'
);

select is(
  (select array_agg(k order by k)::text
     from (select distinct jsonb_object_keys(to_jsonb(f)) as k
             from public.admin_list_members(current_setting('tests.org_a')::uuid) f) q(k)),
  '{created_at,email,full_name,invitation_pending,location_ids,membership_id,role,status,user_id}',
  'admin_list_members: devuelve exactamente las columnas pedidas'
);

select tests.as_user('bia');
select throws_ok(
  format($$select * from public.admin_list_members(%L)$$, current_setting('tests.org_a')),
  '42501',
  'Solo el super-admin puede ver el equipo desde el panel de administración',
  'admin_list_members: el owner de B pidiendo el equipo de A recibe 42501'
);

select tests.as_user('mara');
select throws_ok(
  format($$select * from public.admin_list_members(%L)$$, current_setting('tests.org_a')),
  '42501',
  'Solo el super-admin puede ver el equipo desde el panel de administración',
  'admin_list_members: un manager recibe 42501'
);
select tests.as_postgres();

-- ---------------------------------------------------------------------------
-- 1.5 admin_record_invitation
-- ---------------------------------------------------------------------------

select tests.as_user('root');
select set_config(
  'tests.m_pend',
  (select f.membership_id::text from public.admin_list_members(current_setting('tests.org_a')::uuid) f
    where f.user_id = tests.get_user_id('pend')),
  true
);

select public.admin_record_invitation(current_setting('tests.m_pend')::uuid, 'link', 'new');

select is(
  (select (e.organization_id, e.actor_id, e.entity, e.entity_id, e.payload)::text
     from public.audit_events e
    where e.action = 'invitations.sent' and e.entity_id = current_setting('tests.m_pend')::uuid),
  format('(%s,%s,memberships,%s,"{""account"": ""new"", ""delivery"": ""link""}")',
    current_setting('tests.org_a'), tests.get_user_id('root'), current_setting('tests.m_pend')),
  'admin_record_invitation: invitations.sent con la organización de la membresía, el actor y un payload de exactamente dos claves'
);

select public.admin_record_invitation(current_setting('tests.m_pend')::uuid, 'email', 'pending');

select is(
  (select array_agg(e.payload::text order by e.payload::text)
     from public.audit_events e
    where e.action = 'invitations.sent' and e.entity_id = current_setting('tests.m_pend')::uuid),
  array['{"account": "new", "delivery": "link"}', '{"account": "pending", "delivery": "email"}'],
  'admin_record_invitation: sin p_resend registra invitations.sent también para una cuenta pendiente'
);

-- Reenvío.
select public.admin_record_invitation(current_setting('tests.m_pend')::uuid, 'email', 'pending', p_resend => true);

select is(
  (select (e.organization_id, e.actor_id, e.payload)::text
     from public.audit_events e
    where e.action = 'invitations.resent' and e.entity_id = current_setting('tests.m_pend')::uuid),
  format('(%s,%s,"{""account"": ""pending"", ""delivery"": ""email""}")',
    current_setting('tests.org_a'), tests.get_user_id('root')),
  'admin_record_invitation: p_resend registra invitations.resent con el mismo payload de dos claves'
);

select is(
  (select count(*) from public.audit_events
    where action = 'invitations.sent' and entity_id = current_setting('tests.m_pend')::uuid),
  2::bigint,
  'admin_record_invitation: el reenvío no suma ningún invitations.sent'
);

-- Valores fuera de la lista: no se registra nada.
select throws_ok(
  format($$select public.admin_record_invitation(%L, 'sms', 'new')$$, current_setting('tests.m_pend')),
  '22023',
  'El medio de entrega no es válido: usá email o link',
  'admin_record_invitation: un medio fuera de la lista falla con 22023'
);

select throws_ok(
  format($$select public.admin_record_invitation(%L, 'email', 'otra')$$, current_setting('tests.m_pend')),
  '22023',
  'El tipo de cuenta no es válido: usá new o pending',
  'admin_record_invitation: un tipo de cuenta fuera de la lista falla con 22023'
);

select throws_ok(
  format($$select public.admin_record_invitation(%L, null, 'new')$$, current_setting('tests.m_pend')),
  '22023',
  'El medio de entrega no es válido: usá email o link',
  'admin_record_invitation: un medio NULL falla con 22023'
);

select throws_ok(
  format($$select public.admin_record_invitation(%L, 'email', 'new', true)$$, current_setting('tests.m_pend')),
  '22023',
  'Un reenvío solo se hace a una cuenta pendiente',
  'admin_record_invitation: un reenvío con account = new falla con 22023'
);

select throws_ok(
  $$select public.admin_record_invitation(gen_random_uuid(), 'email', 'pending')$$,
  'P0002',
  'La membresía no existe',
  'admin_record_invitation: una membresía inexistente falla con P0002'
);

select is(
  (select count(*) from public.audit_events
    where action like 'invitations.%'
      and organization_id in (current_setting('tests.org_a')::uuid, current_setting('tests.org_b')::uuid)),
  3::bigint,
  'admin_record_invitation: los cinco rechazos no registraron nada (quedan los 3 eventos válidos)'
);

-- El owner de A ve las invitaciones de su organización, sin email, link ni token.
select tests.as_user('ana');

select is(
  (select array_agg(e.action order by e.action)::text from public.audit_events e
    where e.action like 'invitations.%'),
  '{invitations.resent,invitations.sent,invitations.sent}',
  'admin_record_invitation: el owner de A ve en su historial los eventos de invitación y de reenvío'
);

select is(
  (select count(*) from public.audit_events e
    where e.action like 'invitations.%'
      and (e.payload::text ~* '(@|http|token|test\.local)'
           or (select count(*) from jsonb_object_keys(e.payload)) <> 2)),
  0::bigint,
  'admin_record_invitation: ningún evento de invitación trae email, link ni token (solo dos claves)'
);

select tests.as_user('bia');
select is(
  (select count(*) from public.audit_events e where e.action like 'invitations.%'),
  0::bigint,
  'admin_record_invitation: el owner de B no ve las invitaciones de A'
);

-- Un INSERT directo en audit_events sigue prohibido para los roles de la API.
select tests.as_user('root');
select throws_ok(
  $$insert into public.audit_events (action, entity) values ('invitations.sent', 'memberships')$$,
  '42501',
  null,
  'audit_events: un INSERT directo del super-admin (authenticated) sigue fallando con 42501'
);

select tests.as_user('ana');
select throws_ok(
  $$insert into public.audit_events (organization_id, action, entity) values (null, 'x', 'y')$$,
  '42501',
  null,
  'audit_events: un INSERT directo de un owner sigue fallando con 42501'
);

select tests.as_postgres();
set local role service_role;
select throws_ok(
  $$insert into public.audit_events (action, entity) values ('invitations.sent', 'memberships')$$,
  '42501',
  null,
  'audit_events: un INSERT directo de service_role sigue fallando con 42501'
);
-- service_role no tiene USAGE sobre el esquema tests: se vuelve al rol de la sesión directamente.
reset role;

-- ---------------------------------------------------------------------------
-- 1.6 Deshabilitar con la sesión del super-admin (UPDATE común, sin RPC)
-- ---------------------------------------------------------------------------

-- UPDATE de memberships.status con la identidad actual; devuelve cuántas filas afectó (un UPDATE
-- común, con RLS y privilegios de quien llama). Vive solo en esta transacción.
create function tests.set_status(p_id uuid, p_from text, p_to text)
returns bigint
language plpgsql
as $$
declare
  v_rows bigint;
begin
  update public.memberships set status = p_to
   where id = p_id and (p_from is null or status = p_from);
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;


select tests.as_postgres();
select set_config(
  'tests.m_beto',
  (select m.id::text from public.memberships m
    where m.user_id = tests.get_user_id('beto') and m.organization_id = current_setting('tests.org_a')::uuid),
  true
);
select set_config(
  'tests.m_mara',
  (select m.id::text from public.memberships m
    where m.user_id = tests.get_user_id('mara') and m.organization_id = current_setting('tests.org_a')::uuid),
  true
);
select set_config(
  'tests.beto_locations',
  (select array_agg(ml.location_id order by ml.location_id)::text from public.membership_locations ml
    where ml.membership_id = current_setting('tests.m_beto')::uuid),
  true
);

select tests.as_user('beto');
select is(
  (select (private.org_role(current_setting('tests.org_a')::uuid),
           (select count(*) from public.locations))::text),
  '(employee,1)',
  'deshabilitar: antes, beto es employee de A y lee su local'
);

select tests.as_user('root');
select is(
  tests.set_status(current_setting('tests.m_beto')::uuid, 'active', 'disabled'),
  1::bigint,
  'deshabilitar: el super-admin pasa la membresía de active a disabled (1 fila)'
);

select tests.as_user('beto');
select is(
  private.org_role(current_setting('tests.org_a')::uuid),
  null,
  'deshabilitar: en la consulta siguiente org_role de beto en A es NULL'
);
select is(
  (select count(*) from public.locations),
  0::bigint,
  'deshabilitar: en la consulta siguiente beto ya no lee ningún local'
);

select tests.as_postgres();
select is(
  (select (e.payload, e.actor_id, e.organization_id)::text
     from public.audit_events e
    where e.action = 'memberships.update' and e.entity_id = current_setting('tests.m_beto')::uuid),
  format('("{""status"": {""new"": ""disabled"", ""old"": ""active""}}",%s,%s)',
    tests.get_user_id('root'), current_setting('tests.org_a')),
  'deshabilitar: queda memberships.update con {status: {old: active, new: disabled}} y el actor (el super-admin)'
);

select tests.as_user('root');
select is(
  tests.set_status(current_setting('tests.m_beto')::uuid, 'active', 'disabled'),
  0::bigint,
  'deshabilitar: sobre una membresía ya deshabilitada no afecta filas'
);

-- Un owner no puede deshabilitar a nadie.
select tests.as_user('ana');
select is(
  tests.set_status(current_setting('tests.m_mara')::uuid, null, 'disabled'),
  0::bigint,
  'deshabilitar: un owner no afecta ninguna fila (la política es del super-admin)'
);

select tests.as_postgres();
select is(
  (select m.status from public.memberships m where m.id = current_setting('tests.m_mara')::uuid),
  'active',
  'deshabilitar: la membresía que intentó el owner sigue activa'
);
select is(
  (select count(*) from public.audit_events e
    where e.action = 'memberships.update' and e.entity_id = current_setting('tests.m_mara')::uuid),
  0::bigint,
  'deshabilitar: el intento del owner no registró ningún evento'
);

-- ---------------------------------------------------------------------------
-- 1.6b Reactivar con la sesión del super-admin (el mismo UPDATE al revés)
-- ---------------------------------------------------------------------------

select tests.as_user('root');
select is(
  tests.set_status(current_setting('tests.m_beto')::uuid, 'disabled', 'active'),
  1::bigint,
  'reactivar: el super-admin pasa la membresía de disabled a active (1 fila)'
);

select tests.as_user('beto');
select is(
  (select (private.org_role(current_setting('tests.org_a')::uuid),
           (select count(*) from public.locations))::text),
  '(employee,1)',
  'reactivar: en la consulta siguiente beto vuelve a ser employee de A y lee su local'
);

select tests.as_postgres();
select is(
  (select array_agg(ml.location_id order by ml.location_id)::text from public.membership_locations ml
    where ml.membership_id = current_setting('tests.m_beto')::uuid),
  current_setting('tests.beto_locations'),
  'reactivar: las membership_locations de beto siguen iguales'
);
select is(
  (select count(*) from public.audit_events e
    where e.entity_id = current_setting('tests.m_beto')::uuid
      and e.action in ('membership_locations.update', 'membership_locations.delete')),
  0::bigint,
  'reactivar: no toca membership_locations (ningún evento de update ni de delete)'
);

select is(
  (select array_agg(e.payload::text order by e.payload::text)
     from public.audit_events e
    where e.action = 'memberships.update'
      and e.entity_id = current_setting('tests.m_beto')::uuid
      and e.actor_id = tests.get_user_id('root')),
  array['{"status": {"new": "active", "old": "disabled"}}', '{"status": {"new": "disabled", "old": "active"}}'],
  'reactivar: quedan los dos memberships.update (disabled->active y active->disabled) con el actor del super-admin'
);

select tests.as_user('root');
select is(
  tests.set_status(current_setting('tests.m_beto')::uuid, 'disabled', 'active'),
  0::bigint,
  'reactivar: sobre una membresía ya activa no afecta filas'
);

select tests.as_postgres();
select is(
  (select count(*) from public.audit_events e
    where e.action = 'memberships.update' and e.entity_id = current_setting('tests.m_beto')::uuid),
  2::bigint,
  'reactivar: sobre una membresía ya activa no se registra ningún evento'
);

-- Un owner y un manager no pueden reactivar.
select tests.as_user('root');
update public.memberships set status = 'disabled' where id = current_setting('tests.m_beto')::uuid;

select tests.as_user('ana');
select is(
  tests.set_status(current_setting('tests.m_beto')::uuid, 'disabled', 'active'),
  0::bigint,
  'reactivar: un owner no afecta ninguna fila'
);

select tests.as_user('mara');
select is(
  tests.set_status(current_setting('tests.m_beto')::uuid, 'disabled', 'active'),
  0::bigint,
  'reactivar: un manager no afecta ninguna fila'
);

select tests.as_postgres();
select is(
  (select (m.status, (select count(*) from public.audit_events e
                       where e.action = 'memberships.update' and e.entity_id = m.id))::text
     from public.memberships m where m.id = current_setting('tests.m_beto')::uuid),
  '(disabled,3)',
  'reactivar: tras los intentos del owner y del manager sigue deshabilitada y sin eventos de más'
);

select * from finish();

rollback;
