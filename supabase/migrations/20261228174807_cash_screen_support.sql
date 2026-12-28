-- C-22 cash-open-movements-ui: lo que la pantalla de caja necesita y la API no ofrecía.
-- Diseño aprobado el 2026-12-19 (DD-43). Ver openspec/changes/cash-open-movements-ui/design.md (D2).
--
-- Solo agrega: una vista, una función de lectura y un permiso de columna. No toca tablas, datos
-- guardados, políticas ni triggers.

-- ---------------------------------------------------------------------------
-- 1. Lo cobrado en el turno por medio de pago, en vivo. Lo suma la base porque la API corta en
-- `max_rows` filas sin dar error: sumado en la app, un turno largo mostraría un total menor.
--
-- `security_invoker`: RLS de payments y cash_sessions decide qué sesiones ve cada uno. La fila
-- del efectivo es solo para owner/manager del local y el super-admin, con el mismo filtro que
-- cash_session_balances: con ella el employee sabría el esperado antes de contar (DD-40).
-- Solo sesiones abiertas: las cerradas se leen de cash_session_method_totals.
-- ---------------------------------------------------------------------------
create view public.cash_session_live_method_totals
with (security_invoker = true)
as
select s.id as cash_session_id,
       s.organization_id,
       s.location_id,
       pa.payment_method_id,
       pa.method_kind,
       pm.name as method_name,
       sum(pa.amount) as amount,
       count(*) as payments_count
  from public.cash_sessions s
  join public.payments pa
    on pa.cash_session_id = s.id
   and pa.status = 'confirmed'
  join public.payment_methods pm
    on pm.id = pa.payment_method_id
 where s.status = 'open'
   and (
     pa.method_kind <> 'cash'
     or (select private.location_role(s.location_id)) in ('owner', 'manager')
     or (select private.is_platform_admin())
   )
 group by s.id, s.organization_id, s.location_id, pa.payment_method_id, pa.method_kind, pm.name;

revoke all on public.cash_session_live_method_totals from public, anon, authenticated, service_role;
grant select on public.cash_session_live_method_totals to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. ¿La sesión está olvidada (RN-CJ-12, RN-CJ-14)? `private` no está expuesto a la API y el
-- límite no se repite en la app. Misma comparación y mismo reloj que open_cash_session.
-- NULL si la sesión no existe o quien llama no la ve (RLS).
-- ---------------------------------------------------------------------------
create function public.cash_session_is_forgotten(p_session_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select s.status = 'open'
         and now() - s.opened_at > private.cash_session_forgotten_after()
    from public.cash_sessions s
   where s.id = p_session_id;
$$;

revoke execute on function public.cash_session_is_forgotten(uuid) from public, anon;
grant execute on function public.cash_session_is_forgotten(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. El celular genera el id del movimiento, como el de la venta (DD-31): un reintento después de
-- un corte choca con la clave primaria en lugar de cargar el gasto dos veces. RLS, las FKs
-- compuestas y los triggers siguen decidiendo todo lo demás.
-- ---------------------------------------------------------------------------
grant insert (id) on public.cash_movements to authenticated;
