-- C-07 platform-admin-onboarding: RPCs del super-admin para dar de alta equipos.
--
-- Sin tablas ni políticas nuevas (D6). Cuatro RPCs en `public`, todas con `set search_path = ''`,
-- `private.is_platform_admin()` al inicio (si no, 42501), errores en español con código y
-- `revoke execute ... from public, anon, service_role` + `grant execute ... to authenticated`.
--
--   · admin_find_user_by_email   security definer: lee auth.users (ningún rol de la API puede).
--   · admin_add_membership       security invoker: los INSERT pasan por RLS, las FKs compuestas y
--                                el trigger de auditoría con el super-admin como actor.
--   · admin_list_members         security definer: necesita el email de auth.users.
--   · admin_record_invitation    security definer: escribe audit_events (ningún rol de la API puede).
--
-- Deshabilitar y reactivar una membresía NO necesitan RPC: son un UPDATE común de
-- memberships.status con la sesión del super-admin (privilegio de columna + política de C-04),
-- auditado por el trigger de la tabla.

-- ---------------------------------------------------------------------------
-- admin_find_user_by_email: ¿hay una cuenta con ese email y ya confirmó?
-- Devuelve a lo sumo una fila y nunca el email, los metadatos ni las fechas: solo el id y un
-- booleano.
-- ---------------------------------------------------------------------------
create function public.admin_find_user_by_email(p_email text)
returns table (user_id uuid, email_confirmed boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_platform_admin()) then
    raise exception 'Solo el super-admin puede buscar cuentas por email'
      using errcode = '42501';
  end if;

  return query
  select u.id, u.email_confirmed_at is not null
    from auth.users u
   where lower(u.email) = lower(trim(p_email))
     and u.deleted_at is null
   limit 1;
end;
$$;

revoke execute on function public.admin_find_user_by_email(text)
  from public, anon, service_role;
grant execute on function public.admin_find_user_by_email(text) to authenticated;

-- ---------------------------------------------------------------------------
-- admin_add_membership: la membresía y sus locales nacen juntos, en una sola llamada.
--
-- `security invoker` a propósito (como create_organization): corre con los permisos del
-- super-admin, así que los INSERT pasan por RLS, las FKs compuestas y el trigger de auditoría
-- (con el super-admin como actor). Lo que aporta la RPC es la regla de locales por rol, la
-- atomicidad (si algo falla, no queda nada) y los mensajes claros.
--
-- Errores: 42501 no es super-admin; 22023 rol o regla de locales; P0002 la organización no existe;
-- 55000 la organización no está activa (suspendida); 23503 algún local no existe, no es de esa
-- organización o no está activo; 23505 la persona ya tiene membresía (activa o deshabilitada).
-- Cualquier otro error (FK de un usuario inexistente, por ejemplo) sube tal cual.
-- ---------------------------------------------------------------------------
create function public.admin_add_membership(
  p_organization_id uuid,
  p_user_id uuid,
  p_role text,
  p_location_ids uuid[] default '{}'
)
returns public.memberships
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_location_ids uuid[];
  v_valid_locations integer;
  v_membership public.memberships;
  v_constraint text;
  v_table text;
  v_org_status text;
begin
  if not (select private.is_platform_admin()) then
    raise exception 'Solo el super-admin puede dar de alta membresías'
      using errcode = '42501';
  end if;

  if p_role is null or p_role not in ('owner', 'manager', 'employee') then
    raise exception 'El rol no es válido: usá owner, manager o employee'
      using errcode = '22023';
  end if;

  select o.status into v_org_status
    from public.organizations o
   where o.id = p_organization_id;
  if not found then
    raise exception 'El comercio no existe'
      using errcode = 'P0002';
  end if;
  if v_org_status <> 'active' then
    raise exception 'El comercio no está activo: no se puede sumar gente'
      using errcode = '55000';
  end if;

  -- Sin repetidos y sin NULL (NULL y vacío son lo mismo: ningún local).
  select coalesce(array_agg(distinct l), '{}')
    into v_location_ids
    from unnest(coalesce(p_location_ids, '{}')) as l
   where l is not null;

  if p_role = 'owner' and cardinality(v_location_ids) > 0 then
    raise exception 'El rol owner accede a todos los locales: no se le asignan locales'
      using errcode = '22023';
  end if;
  if p_role <> 'owner' and cardinality(v_location_ids) = 0 then
    raise exception 'Elegí al menos un local para este rol'
      using errcode = '22023';
  end if;

  if cardinality(v_location_ids) > 0 then
    select count(*)
      into v_valid_locations
      from public.locations loc
     where loc.id = any (v_location_ids)
       and loc.organization_id = p_organization_id
       and loc.status = 'active';
    if v_valid_locations <> cardinality(v_location_ids) then
      raise exception 'El local no es de este comercio o no está activo'
        using errcode = '23503';
    end if;
  end if;

  begin
    insert into public.memberships (organization_id, user_id, role)
    values (p_organization_id, p_user_id, p_role)
    returning * into v_membership;
  exception
    when unique_violation then
      -- Solo se traduce la membresía repetida; cualquier otra unicidad se re-lanza tal cual.
      get stacked diagnostics v_constraint = constraint_name, v_table = table_name;
      if v_constraint = 'memberships_organization_id_user_id_key' and v_table = 'memberships' then
        raise exception 'Esa persona ya es parte de este comercio'
          using errcode = '23505';
      end if;
      raise;
  end;

  insert into public.membership_locations (membership_id, location_id, organization_id)
  select v_membership.id, l, p_organization_id
    from unnest(v_location_ids) as l;

  return v_membership;
end;
$$;

revoke execute on function public.admin_add_membership(uuid, uuid, text, uuid[])
  from public, anon, service_role;
grant execute on function public.admin_add_membership(uuid, uuid, text, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- admin_list_members: el equipo de una organización para la pantalla del super-admin.
-- `security definer` porque necesita el email de auth.users (ningún rol de la API lo lee). El
-- owner ve a su equipo por las políticas de `memberships`, no por esta RPC. Orden: activas
-- primero, después owner, manager y employee, y por nombre.
-- ---------------------------------------------------------------------------
create function public.admin_list_members(p_organization_id uuid)
returns table (
  membership_id uuid,
  user_id uuid,
  full_name text,
  email text,
  role text,
  status text,
  location_ids uuid[],
  invitation_pending boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_platform_admin()) then
    raise exception 'Solo el super-admin puede ver el equipo desde el panel de administración'
      using errcode = '42501';
  end if;

  return query
  select m.id,
         m.user_id,
         coalesce(p.full_name, ''),
         u.email::text,
         m.role,
         m.status,
         coalesce(
           (select array_agg(ml.location_id order by ml.location_id)
              from public.membership_locations ml
             where ml.membership_id = m.id),
           '{}'::uuid[]
         ),
         u.email_confirmed_at is null,
         m.created_at
    from public.memberships m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
   where m.organization_id = p_organization_id
   order by (m.status <> 'active'),
            case m.role when 'owner' then 0 when 'manager' then 1 else 2 end,
            lower(coalesce(p.full_name, '')),
            m.created_at,
            m.id;
end;
$$;

revoke execute on function public.admin_list_members(uuid)
  from public, anon, service_role;
grant execute on function public.admin_list_members(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- admin_record_invitation: deja en audit_events que se entregó (o se reenvió) una invitación.
-- `security definer` porque ningún rol de la API inserta en audit_events (mismo criterio que C-64).
-- El payload se arma acá adentro con dos claves fijas (delivery y account): la función no recibe
-- JSON libre, así que no hay forma de colarle un email, un link ni un token.
--
-- Errores: 42501 no es super-admin; 22023 medio o tipo de cuenta fuera de la lista, o un reenvío
-- a una cuenta que no es pendiente; P0002 la membresía no existe.
-- ---------------------------------------------------------------------------
create function public.admin_record_invitation(
  p_membership_id uuid,
  p_delivery text,
  p_account text,
  p_resend boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resend boolean := coalesce(p_resend, false);
  v_organization_id uuid;
begin
  if not (select private.is_platform_admin()) then
    raise exception 'Solo el super-admin puede registrar invitaciones'
      using errcode = '42501';
  end if;

  if p_delivery is null or p_delivery not in ('email', 'link') then
    raise exception 'El medio de entrega no es válido: usá email o link'
      using errcode = '22023';
  end if;
  if p_account is null or p_account not in ('new', 'pending') then
    raise exception 'El tipo de cuenta no es válido: usá new o pending'
      using errcode = '22023';
  end if;
  if v_resend and p_account <> 'pending' then
    raise exception 'Un reenvío solo se hace a una cuenta pendiente'
      using errcode = '22023';
  end if;

  select m.organization_id
    into v_organization_id
    from public.memberships m
   where m.id = p_membership_id;
  if not found then
    raise exception 'La membresía no existe'
      using errcode = 'P0002';
  end if;

  insert into public.audit_events (organization_id, actor_id, action, entity, entity_id, payload)
  values (
    v_organization_id,
    (select auth.uid()),
    case when v_resend then 'invitations.resent' else 'invitations.sent' end,
    'memberships',
    p_membership_id,
    jsonb_build_object('delivery', p_delivery, 'account', p_account)
  );
end;
$$;

revoke execute on function public.admin_record_invitation(uuid, text, text, boolean)
  from public, anon, service_role;
grant execute on function public.admin_record_invitation(uuid, text, text, boolean) to authenticated;
