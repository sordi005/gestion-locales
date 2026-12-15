-- C-15 sales-payments-schema: ventas y pagos en la base de datos. Medios de pago, ventas,
-- líneas, pagos, el lugar reservado para documentos fiscales y la vista product_costs, con
-- las invariantes de plata garantizadas por la base para CUALQUIER camino de escritura
-- (también service_role y postgres).
-- Una sola migración, construida por secciones con Strict TDD. Una vez mergeada NUNCA se
-- edita: cualquier corrección va en otra migración.
--
-- Códigos de dominio (KB 13 §10): viajan en el `hint` del error y el mensaje va en español.
--   VT-E02 venta sin líneas · VT-E06 la caja no está abierta · VT-E07 las líneas no suman el
--   total · VT-E09 la venta ya está anulada · VT-E10 falta el motivo de la anulación ·
--   PA-E01 los pagos no suman el total.

-- ---------------------------------------------------------------------------
-- payment_methods: con qué se puede cobrar en cada comercio (RN-PA-02, RN-PA-03).
-- `kind` es text + CHECK: sumar la cuenta corriente en la Etapa 1 es cambiar un CHECK. Los
-- valores son los de PAYMENT_METHOD_KINDS (lo compara tests/tooling/payment-method-kinds).
-- El efectivo: el índice único impide dos activos y el CHECK impide uno inactivo, así que
-- siempre hay exactamente uno (nadie de la API puede borrar).
-- ---------------------------------------------------------------------------
create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name text not null,
  kind text not null,
  is_active boolean not null default true,
  -- Orden en el cobro y tecla 1..9 en la PC. No es único: reordenar no tiene que chocar.
  sort_order int not null,
  requires_reference boolean not null default false,
  created_at timestamptz not null default now(),
  -- Sin FK a auth.users a propósito: el rastro sobrevive aunque se borre el usuario.
  created_by uuid default auth.uid(),
  -- Destino de la FK compuesta de payments: garantiza el comercio y el tipo real del medio.
  constraint payment_methods_id_organization_id_kind_key unique (id, organization_id, kind),
  constraint payment_methods_name_not_blank check (length(trim(name)) > 0),
  constraint payment_methods_name_length_check check (char_length(name) <= 60),
  constraint payment_methods_name_normalized_check check (name = private.normalize_text(name)),
  constraint payment_methods_kind_check
    check (kind in ('cash', 'bank_transfer', 'qr_wallet', 'debit_card', 'credit_card', 'other')),
  constraint payment_methods_sort_order_check check (sort_order >= 1),
  constraint payment_methods_cash_is_active_check check (kind <> 'cash' or is_active),
  constraint payment_methods_cash_no_reference_check check (kind <> 'cash' or not requires_reference)
);

alter table public.payment_methods enable row level security;

-- Sin privilegios hasta el bloque de grants: la guardia de `anon` de 001- sigue verde.
revoke all on public.payment_methods from anon, authenticated, service_role;

create unique index payment_methods_organization_id_lower_name_key
  on public.payment_methods (organization_id, lower(name));
create unique index payment_methods_one_active_cash_key
  on public.payment_methods (organization_id) where kind = 'cash' and is_active;
create index payment_methods_organization_id_idx on public.payment_methods (organization_id);

create function private.normalize_payment_method_text()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := private.normalize_text(new.name);
  return new;
end;
$$;

revoke execute on function private.normalize_payment_method_text()
  from public, anon, authenticated, service_role;

create trigger payment_methods_normalize_text
  before insert or update of name on public.payment_methods
  for each row execute function private.normalize_payment_method_text();

-- Medios por defecto (KB 13 §3.1, DD-39): idempotente, la usan el trigger del alta y el
-- backfill. `security definer` porque create_organization corre `security invoker` con la
-- sesión del super-admin, que no tiene política de inserción acá. Sin EXECUTE para la API.
create function private.ensure_default_payment_methods(p_organization_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.payment_methods (organization_id, name, kind, sort_order)
  select o.id, d.name, d.kind, d.sort_order
    from public.organizations o
   cross join (
     values
       ('Efectivo',            'cash',          1),
       ('Transferencia/Alias', 'bank_transfer', 2),
       ('Mercado Pago (QR)',   'qr_wallet',     3),
       ('Débito',              'debit_card',    4),
       ('Crédito',             'credit_card',   5),
       ('Otro',                'other',         6),
       ('Fiado (libreta)',     'other',         7)
   ) as d (name, kind, sort_order)
   where o.id = p_organization_id
     and not exists (
       select 1 from public.payment_methods m where m.organization_id = o.id
     );
$$;

revoke execute on function private.ensure_default_payment_methods(uuid)
  from public, anon, authenticated, service_role;

create function private.create_default_payment_methods()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.ensure_default_payment_methods(new.id);
  return null;
end;
$$;

revoke execute on function private.create_default_payment_methods()
  from public, anon, authenticated, service_role;

create trigger organizations_create_default_payment_methods
  after insert on public.organizations
  for each row execute function private.create_default_payment_methods();

-- Backfill: los comercios que ya existían (staging) reciben sus medios. Idempotente.
select private.ensure_default_payment_methods(o.id) from public.organizations o;

-- Privilegios: `kind` no se edita (reescribiría el significado de los pagos viejos: si está
-- mal, se desactiva el medio y se crea otro). Nadie de la API tiene DELETE ni TRUNCATE.
grant select, insert, update on public.payment_methods to service_role;
grant select on public.payment_methods to authenticated;
grant insert (organization_id, name, kind, is_active, sort_order, requires_reference)
  on public.payment_methods to authenticated;
grant update (name, is_active, sort_order, requires_reference)
  on public.payment_methods to authenticated;

create policy payment_methods_select on public.payment_methods
  for select to authenticated
  using (
    (select private.org_role(organization_id)) is not null
    or (select private.is_platform_admin())
  );

create policy payment_methods_insert on public.payment_methods
  for insert to authenticated
  with check (
    (select private.org_role(organization_id)) = 'owner'
    and (select private.org_is_active(organization_id))
  );

create policy payment_methods_update on public.payment_methods
  for update to authenticated
  using (
    (select private.org_role(organization_id)) = 'owner'
    and (select private.org_is_active(organization_id))
  )
  with check (
    (select private.org_role(organization_id)) = 'owner'
    and (select private.org_is_active(organization_id))
  );

-- ---------------------------------------------------------------------------
-- fiscal_documents: lugar reservado para la factura electrónica (DD-05). Sin uso en la
-- Etapa 0: nadie de la API escribe. La FK a `sales` se agrega más abajo, porque las dos tablas
-- se apuntan entre sí.
-- ---------------------------------------------------------------------------
create table public.fiscal_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  sale_id uuid,
  doc_type text,
  status text,
  -- Nota de crédito -> documento original.
  related_document_id uuid,
  provider_payload jsonb,
  created_at timestamptz not null default now(),
  constraint fiscal_documents_id_location_id_organization_id_key
    unique (id, location_id, organization_id),
  constraint fiscal_documents_location_fkey
    foreign key (location_id, organization_id)
    references public.locations (id, organization_id),
  constraint fiscal_documents_related_document_fkey
    foreign key (related_document_id, location_id, organization_id)
    references public.fiscal_documents (id, location_id, organization_id),
  constraint fiscal_documents_status_check check (status in ('pending', 'authorized', 'rejected'))
);

alter table public.fiscal_documents enable row level security;

revoke all on public.fiscal_documents from anon, authenticated, service_role;

create index fiscal_documents_sale_id_location_id_organization_id_idx
  on public.fiscal_documents (sale_id, location_id, organization_id);
create index fiscal_documents_related_document_id_idx
  on public.fiscal_documents (related_document_id, location_id, organization_id);
create index fiscal_documents_location_id_organization_id_idx
  on public.fiscal_documents (location_id, organization_id);
create index fiscal_documents_organization_id_idx on public.fiscal_documents (organization_id);

-- ---------------------------------------------------------------------------
-- sales: una fila por venta (RN-VT-*). El id lo genera el cliente (RN-OF-01): sin DEFAULT, para
-- que un reintento nunca cree otra venta. `sale_number` lo pone la base (trigger de más abajo).
-- ---------------------------------------------------------------------------
create table public.sales (
  id uuid primary key,
  organization_id uuid not null,
  location_id uuid not null,
  cash_session_id uuid not null,
  sale_number int not null,
  -- Instante del cobro en el dispositivo (RN-OF-02); `created_at` es la recepción.
  sold_at timestamptz not null,
  total numeric(14,2) not null,
  status text not null default 'completed',
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  voided_in_session_id uuid,
  fiscal_document_id uuid,
  -- La cola sin conexión de la Etapa 1 usa 'offline_queue' y `late_sync` (RN-OF-05).
  origin text not null default 'online',
  late_sync boolean not null default false,
  created_at timestamptz not null default now(),
  -- Obligatorio: sin autor no hay control ni anulación propia. Sin FK a auth.users a propósito.
  created_by uuid not null default auth.uid(),
  -- Destinos de las FKs compuestas de líneas, movimientos y documentos, y de los pagos.
  constraint sales_id_location_id_organization_id_key unique (id, location_id, organization_id),
  constraint sales_id_cash_session_id_location_id_organization_id_key
    unique (id, cash_session_id, location_id, organization_id),
  constraint sales_location_id_sale_number_key unique (location_id, sale_number),
  -- La caja es del mismo local y comercio que la venta; igual la de la anulación.
  constraint sales_cash_session_fkey
    foreign key (cash_session_id, location_id, organization_id)
    references public.cash_sessions (id, location_id, organization_id),
  constraint sales_voided_in_session_fkey
    foreign key (voided_in_session_id, location_id, organization_id)
    references public.cash_sessions (id, location_id, organization_id),
  constraint sales_fiscal_document_fkey
    foreign key (fiscal_document_id, location_id, organization_id)
    references public.fiscal_documents (id, location_id, organization_id),
  constraint sales_total_check check (total > 0),
  constraint sales_status_check check (status in ('completed', 'voided')),
  constraint sales_origin_check check (origin in ('online', 'offline_queue')),
  -- Coherencia de la anulación (respaldo de guard_sale_update).
  constraint sales_voided_has_reason_check
    check (status <> 'voided' or (voided_at is not null and void_reason is not null)),
  constraint sales_completed_has_no_void_check check (
    status <> 'completed'
    or (voided_at is null and voided_by is null and void_reason is null and voided_in_session_id is null)
  ),
  constraint sales_void_reason_length_check check (char_length(void_reason) <= 200),
  constraint sales_void_reason_normalized_check check (
    void_reason is null or (void_reason <> '' and void_reason = private.normalize_text(void_reason))
  )
);

alter table public.sales enable row level security;

revoke all on public.sales from anon, authenticated, service_role;

-- Historial y estadísticas del local.
create index sales_location_id_sold_at_idx on public.sales (location_id, sold_at desc);
-- Cubren las FKs compuestas; la primera también sirve para las ventas de una caja.
create index sales_cash_session_id_location_id_organization_id_idx
  on public.sales (cash_session_id, location_id, organization_id);
create index sales_voided_in_session_id_location_id_organization_id_idx
  on public.sales (voided_in_session_id, location_id, organization_id);
create index sales_fiscal_document_id_location_id_organization_id_idx
  on public.sales (fiscal_document_id, location_id, organization_id);
create index sales_organization_id_idx on public.sales (organization_id);

alter table public.fiscal_documents
  add constraint fiscal_documents_sale_fkey
    foreign key (sale_id, location_id, organization_id)
    references public.sales (id, location_id, organization_id);

-- Antes de insertar una venta (D4, D5), en este orden:
--   1. Bloquea la sesión con FOR SHARE y exige que esté abierta (VT-E06). El bloqueo es la
--      clave: si otra persona está cerrando la caja, la venta espera, relee y se rechaza; y un
--      cierre espera a las ventas en curso. private.session_is_open no alcanza: no espera.
--      Dos ventas no se bloquean entre sí en este paso.
--   2. Suma 1 al contador del local y pisa `sale_number`. La fila del local queda bloqueada
--      hasta el COMMIT: los números salen seguidos y, si la venta falla, el número vuelve.
-- `security definer`: authenticated no tiene UPDATE sobre last_sale_number ni lo debe tener.
-- Corre antes que RLS: si la política rechaza la venta, también se deshace el número.
create function private.prepare_sale_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session_status text;
begin
  select s.status
    into v_session_status
    from public.cash_sessions s
   where s.id = new.cash_session_id
     for share;

  if v_session_status is distinct from 'open' then
    raise exception 'La caja no está abierta: no se pueden registrar ventas'
      using errcode = '55000', hint = 'VT-E06';
  end if;

  update public.locations l
     set last_sale_number = l.last_sale_number + 1
   where l.id = new.location_id
  returning l.last_sale_number into new.sale_number;

  return new;
end;
$$;

revoke execute on function private.prepare_sale_insert()
  from public, anon, authenticated, service_role;

create trigger sales_prepare_insert
  before insert on public.sales
  for each row execute function private.prepare_sale_insert();

-- ---------------------------------------------------------------------------
-- Privilegios y políticas de sales y fiscal_documents (D9). Lo que no está en el INSERT de
-- authenticated (número, estado, origen, autor, anulación) sale de los DEFAULT y los triggers.
-- El UPDATE de la anulación tiene privilegio de columna pero NO política: hasta C-18
-- (void_sale) ningún usuario puede anular.
-- ---------------------------------------------------------------------------
grant select, insert, update on public.sales to service_role;
grant select on public.sales to authenticated;
grant insert (id, organization_id, location_id, cash_session_id, sold_at, total)
  on public.sales to authenticated;
grant update (status, void_reason, voided_in_session_id) on public.sales to authenticated;

create policy sales_select on public.sales
  for select to authenticated
  using (
    (select private.has_location_access(location_id))
    or (select private.is_platform_admin())
  );

create policy sales_insert on public.sales
  for insert to authenticated
  with check (
    (select private.has_location_access(location_id))
    and (select private.org_is_active(organization_id))
    and created_by = (select auth.uid())
    and (select private.session_is_open(cash_session_id))
  );

grant select on public.fiscal_documents to authenticated, service_role;

create policy fiscal_documents_select on public.fiscal_documents
  for select to authenticated
  using ((select private.location_role(location_id)) in ('owner', 'manager'));

-- ---------------------------------------------------------------------------
-- Venta sellada (D7). Las sumas no alcanzan para proteger una venta vieja: una línea de $ 0
-- las mantiene y restaría stock. Por eso líneas y pagos solo se insertan en la MISMA
-- transacción que creó la venta: `now()` es fijo durante la transacción y `created_at` no es
-- escribible por la API. Devuelve el `sold_at` de la venta (lo copian las líneas).
-- `security definer`: tiene que ver la venta sin depender de la RLS de quien escribe. Si la
-- venta es ajena, deja pasar y la rechaza la política.
-- ---------------------------------------------------------------------------
create function private.require_unsealed_sale(p_sale_id uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sold_at timestamptz;
begin
  select s.sold_at
    into v_sold_at
    from public.sales s
   where s.id = p_sale_id
     and s.created_at = now();

  if not found then
    raise exception 'La venta ya está registrada: no admite líneas ni pagos nuevos'
      using errcode = '55000';
  end if;
  return v_sold_at;
end;
$$;

revoke execute on function private.require_unsealed_sale(uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- sale_items: qué se llevó el cliente, con los datos congelados al vender (RN-VT-07).
-- `line_total` lo calcula la base, con el mismo redondeo que lineTotalCents (C-13).
-- ---------------------------------------------------------------------------
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  sale_id uuid not null,
  line_no int not null,
  item_type text not null,
  product_id uuid,
  description text not null,
  category_id uuid,
  quantity numeric(12,3) not null,
  unit_price numeric(14,2) not null,
  -- De dónde salió el precio. Sin DEFAULT: un olvido de la RPC tiene que fallar, no quedar
  -- como "catalog". NULL en las manuales.
  price_source text,
  list_price numeric(14,2),
  line_total numeric(14,2) not null generated always as (round(quantity * unit_price, 2)) stored,
  unit_cost numeric(14,2),
  cost_basis text not null,
  -- Copia de sales.sold_at (la pone el trigger): índices de stock y estadísticas sin joins.
  sold_at timestamptz not null,
  constraint sale_items_sale_id_line_no_key unique (sale_id, line_no),
  constraint sale_items_sale_fkey
    foreign key (sale_id, location_id, organization_id)
    references public.sales (id, location_id, organization_id),
  constraint sale_items_product_fkey
    foreign key (product_id, organization_id)
    references public.products (id, organization_id),
  constraint sale_items_category_fkey
    foreign key (category_id, organization_id)
    references public.categories (id, organization_id),
  constraint sale_items_line_no_check check (line_no >= 1),
  constraint sale_items_item_type_check check (item_type in ('product', 'manual')),
  constraint sale_items_quantity_check check (quantity > 0),
  constraint sale_items_unit_price_check check (unit_price >= 0),
  constraint sale_items_list_price_check check (list_price >= 0),
  constraint sale_items_unit_cost_check check (unit_cost >= 0),
  constraint sale_items_price_source_check check (price_source in ('catalog', 'set_at_sale')),
  constraint sale_items_cost_basis_check
    check (cost_basis in ('last_purchase_cost', 'reference_cost', 'none')),
  constraint sale_items_cost_coherence_check check ((cost_basis = 'none') = (unit_cost is null)),
  -- Coherencia por tipo de línea (D10).
  constraint sale_items_product_check
    check (item_type <> 'product' or (product_id is not null and price_source is not null)),
  constraint sale_items_manual_check check (
    item_type <> 'manual' or (
      product_id is null and category_id is null and price_source is null
      and list_price is null and unit_cost is null and quantity = trunc(quantity)
    )
  ),
  constraint sale_items_description_not_blank check (length(trim(description)) > 0),
  constraint sale_items_description_length_check check (char_length(description) <= 200),
  constraint sale_items_description_normalized_check
    check (description = private.normalize_text(description))
);

alter table public.sale_items enable row level security;

revoke all on public.sale_items from anon, authenticated, service_role;

-- Stock y más vendidos.
create index sale_items_location_id_product_id_sold_at_idx
  on public.sale_items (location_id, product_id, sold_at);
create index sale_items_sale_id_location_id_organization_id_idx
  on public.sale_items (sale_id, location_id, organization_id);
create index sale_items_product_id_organization_id_idx
  on public.sale_items (product_id, organization_id);
create index sale_items_category_id_organization_id_idx
  on public.sale_items (category_id, organization_id);
create index sale_items_organization_id_idx on public.sale_items (organization_id);

create function private.prepare_sale_item_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.sold_at := private.require_unsealed_sale(new.sale_id);
  new.description := private.normalize_text(new.description);
  return new;
end;
$$;

revoke execute on function private.prepare_sale_item_insert()
  from public, anon, authenticated, service_role;

create trigger sale_items_prepare_insert
  before insert on public.sale_items
  for each row execute function private.prepare_sale_item_insert();

create function private.reject_sale_item_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Las líneas de una venta no se editan: anulá la venta y rehacela'
    using errcode = '55000';
end;
$$;

revoke execute on function private.reject_sale_item_update()
  from public, anon, authenticated, service_role;

create trigger sale_items_reject_update
  before update on public.sale_items
  for each row execute function private.reject_sale_item_update();

-- Privilegios: nadie actualiza ni borra líneas.
grant select, insert on public.sale_items to service_role;
grant select on public.sale_items to authenticated;
grant insert (
  organization_id, location_id, sale_id, line_no, item_type, product_id, description, category_id,
  quantity, unit_price, price_source, list_price, unit_cost, cost_basis
) on public.sale_items to authenticated;

create policy sale_items_select on public.sale_items
  for select to authenticated
  using (
    (select private.has_location_access(location_id))
    or (select private.is_platform_admin())
  );

create policy sale_items_insert on public.sale_items
  for insert to authenticated
  with check (
    (select private.has_location_access(location_id))
    and (select private.org_is_active(organization_id))
  );

-- ---------------------------------------------------------------------------
-- payments: con qué se pagó la venta (RN-PA-*). Un pago no puede decir otra caja que la de su
-- venta ni otro tipo que el real de su medio: el arqueo suma por `method_kind`, y un tipo mal
-- copiado sería un faltante fantasma. Las dos cosas las garantizan las FKs compuestas.
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  sale_id uuid not null,
  cash_session_id uuid not null,
  payment_method_id uuid not null,
  method_kind text not null,
  -- Monto aplicado a la venta (no lo que entregó el cliente).
  amount numeric(14,2) not null,
  cash_received numeric(14,2),
  change_given numeric(14,2) generated always as (cash_received - amount) stored,
  -- Número de operación o, en un fiado, el nombre del cliente (SU-17): es un dato personal,
  -- nunca va a logs.
  reference text,
  -- Sin uso en la Etapa 0 (MP Point / posnet a futuro).
  external_provider text,
  external_id text,
  status text not null default 'confirmed',
  created_at timestamptz not null default now(),
  -- Sin FK a auth.users a propósito: el rastro sobrevive aunque se borre el usuario.
  created_by uuid default auth.uid(),
  constraint payments_sale_fkey
    foreign key (sale_id, cash_session_id, location_id, organization_id)
    references public.sales (id, cash_session_id, location_id, organization_id),
  constraint payments_payment_method_fkey
    foreign key (payment_method_id, organization_id, method_kind)
    references public.payment_methods (id, organization_id, kind),
  constraint payments_amount_check check (amount > 0),
  -- `is not null` explícito: en SQL una comparación con NULL no hace fallar un CHECK.
  constraint payments_cash_received_check check (
    case when method_kind = 'cash'
      then cash_received is not null and cash_received >= amount
      else cash_received is null
    end
  ),
  constraint payments_cash_no_reference_check check (method_kind <> 'cash' or reference is null),
  constraint payments_reference_length_check check (char_length(reference) <= 100),
  constraint payments_reference_normalized_check
    check (reference is null or (reference <> '' and reference = private.normalize_text(reference))),
  constraint payments_external_pair_check check ((external_provider is null) = (external_id is null)),
  constraint payments_status_check check (status in ('confirmed', 'voided'))
);

alter table public.payments enable row level security;

revoke all on public.payments from anon, authenticated, service_role;

-- Un solo pago en efectivo por venta (RN-PA-10): falla en el acto y no admite carreras.
create unique index payments_one_cash_per_sale_key
  on public.payments (sale_id) where method_kind = 'cash';
create unique index payments_external_provider_external_id_key
  on public.payments (external_provider, external_id) where external_id is not null;
-- Totales por medio de una caja (arqueo).
create index payments_cash_session_id_payment_method_id_idx
  on public.payments (cash_session_id, payment_method_id);
create index payments_sale_id_cash_session_id_idx
  on public.payments (sale_id, cash_session_id, location_id, organization_id);
create index payments_payment_method_id_organization_id_method_kind_idx
  on public.payments (payment_method_id, organization_id, method_kind);
create index payments_location_id_idx on public.payments (location_id);
create index payments_organization_id_idx on public.payments (organization_id);

create function private.prepare_payment_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_unsealed_sale(new.sale_id);
  new.reference := nullif(private.normalize_text(new.reference), '');
  return new;
end;
$$;

revoke execute on function private.prepare_payment_insert()
  from public, anon, authenticated, service_role;

create trigger payments_prepare_insert
  before insert on public.payments
  for each row execute function private.prepare_payment_insert();

-- Un pago no se edita: solo pasa `confirmed -> voided` (la venta y sus pagos se anulan juntos,
-- lo exige check_sale_integrity). `change_given` queda afuera de la comparación: es una columna
-- generada y en un trigger BEFORE todavía no tiene su valor.
create function private.guard_payment_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'confirmed'
     or new.status <> 'voided'
     or (to_jsonb(old) - 'status' - 'change_given')
        is distinct from (to_jsonb(new) - 'status' - 'change_given') then
    raise exception 'Un pago no se edita: solo se anula junto con su venta'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_payment_update()
  from public, anon, authenticated, service_role;

create trigger payments_guard_update
  before update on public.payments
  for each row execute function private.guard_payment_update();

-- Igual que en sales: el UPDATE de la anulación no tiene política hasta C-18.
grant select, insert, update on public.payments to service_role;
grant select on public.payments to authenticated;
grant insert (
  organization_id, location_id, sale_id, cash_session_id, payment_method_id, method_kind, amount,
  cash_received, reference
) on public.payments to authenticated;
grant update (status) on public.payments to authenticated;

create policy payments_select on public.payments
  for select to authenticated
  using (
    (select private.has_location_access(location_id))
    or (select private.is_platform_admin())
  );

create policy payments_insert on public.payments
  for insert to authenticated
  with check (
    (select private.has_location_access(location_id))
    and (select private.org_is_active(organization_id))
  );

-- ---------------------------------------------------------------------------
-- Anulación (D8): acá la cerradura, en C-18 la llave. Una venta nunca se edita: solo pasa
-- `completed -> voided`, con motivo, una vez; cuándo y quién los completa la base para que no se
-- puedan falsear. Rige también para service_role y postgres.
-- ---------------------------------------------------------------------------
create function private.guard_sale_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_void_columns constant text[] :=
    array['status', 'void_reason', 'voided_at', 'voided_by', 'voided_in_session_id'];
begin
  if (to_jsonb(old) - v_void_columns) is distinct from (to_jsonb(new) - v_void_columns) then
    raise exception 'Una venta registrada no se edita: anulala con un motivo y rehacela'
      using errcode = '55000';
  end if;

  if old.status = 'voided' then
    raise exception 'La venta ya está anulada'
      using errcode = '55000', hint = 'VT-E09';
  end if;

  if new.status <> 'voided' then
    raise exception 'Una venta registrada solo se puede anular'
      using errcode = '55000';
  end if;

  new.void_reason := nullif(private.normalize_text(new.void_reason), '');
  if new.void_reason is null then
    raise exception 'Para anular una venta hay que indicar el motivo'
      using errcode = '55000', hint = 'VT-E10';
  end if;

  new.voided_at := now();
  new.voided_by := (select auth.uid());
  return new;
end;
$$;

revoke execute on function private.guard_sale_update()
  from public, anon, authenticated, service_role;

create trigger sales_guard_update
  before update on public.sales
  for each row execute function private.guard_sale_update();

-- ---------------------------------------------------------------------------
-- Una venta que no cierra no se guarda (D6). Corre al confirmar la transacción, cuando ya están
-- la venta, sus líneas y sus pagos. Un solo pago en efectivo lo garantiza el índice único.
-- `security definer`: una suma filtrada por la RLS de quien escribe daría un falso error.
-- ---------------------------------------------------------------------------
create function private.check_sale_integrity(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total numeric(14,2);
  v_status text;
  v_items_count bigint;
  v_items_total numeric;
  v_confirmed_total numeric;
begin
  select s.total, s.status
    into v_total, v_status
    from public.sales s
   where s.id = p_sale_id;
  if not found then
    return;
  end if;

  select count(*), coalesce(sum(i.line_total), 0)
    into v_items_count, v_items_total
    from public.sale_items i
   where i.sale_id = p_sale_id;

  if v_items_count = 0 then
    raise exception 'La venta no tiene ninguna línea'
      using errcode = '23514', hint = 'VT-E02';
  end if;

  if v_items_total <> v_total then
    raise exception 'Las líneas no suman el total de la venta'
      using errcode = '23514', hint = 'VT-E07';
  end if;

  -- `amount` es siempre mayor que 0: en una venta anulada, 0 confirmado = todos anulados.
  select coalesce(sum(p.amount), 0)
    into v_confirmed_total
    from public.payments p
   where p.sale_id = p_sale_id
     and p.status = 'confirmed';

  if v_status = 'completed' and v_confirmed_total <> v_total then
    raise exception 'Los pagos no suman el total de la venta'
      using errcode = '23514', hint = 'PA-E01';
  end if;

  if v_status = 'voided' and v_confirmed_total <> 0 then
    raise exception 'Una venta anulada no puede tener pagos confirmados'
      using errcode = '23514', hint = 'PA-E01';
  end if;
end;
$$;

revoke execute on function private.check_sale_integrity(uuid)
  from public, anon, authenticated, service_role;

-- Trigger de las tres tablas: en `sales` la venta es la fila; en las otras, `sale_id`.
create function private.check_sale_integrity_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  perform private.check_sale_integrity(
    (case when tg_table_name = 'sales' then v_row ->> 'id' else v_row ->> 'sale_id' end)::uuid
  );
  return null;
end;
$$;

revoke execute on function private.check_sale_integrity_trigger()
  from public, anon, authenticated, service_role;

create constraint trigger sales_check_integrity
  after insert or update on public.sales
  deferrable initially deferred
  for each row execute function private.check_sale_integrity_trigger();

-- DELETE incluido: la API no puede borrar, pero postgres tampoco puede dejar una venta que no cierra.
create constraint trigger sale_items_check_integrity
  after insert or delete on public.sale_items
  deferrable initially deferred
  for each row execute function private.check_sale_integrity_trigger();

create constraint trigger payments_check_integrity
  after insert or update or delete on public.payments
  deferrable initially deferred
  for each row execute function private.check_sale_integrity_trigger();

-- ---------------------------------------------------------------------------
-- cash_movements.sale_id (C-14 la dejó sin FK hasta que existieran las ventas): una devolución
-- apunta a una venta real del mismo local y comercio.
-- ---------------------------------------------------------------------------
create index cash_movements_sale_id_location_id_organization_id_idx
  on public.cash_movements (sale_id, location_id, organization_id);

alter table public.cash_movements
  add constraint cash_movements_sale_fkey
    foreign key (sale_id, location_id, organization_id)
    references public.sales (id, location_id, organization_id);

-- ---------------------------------------------------------------------------
-- product_costs: precio y costo vigentes por producto (RN-PC-07). Hasta que existan compras el
-- costo es el de referencia. C-31 la extiende con CREATE OR REPLACE VIEW, que solo permite
-- agregar columnas al final y no cambiar tipos: por eso los tipos van explícitos.
-- ---------------------------------------------------------------------------
create view public.product_costs
with (security_invoker = true)
as
select
  p.id as product_id,
  p.organization_id,
  p.sale_price,
  p.reference_cost,
  p.reference_cost::numeric(14,2) as unit_cost,
  (case when p.reference_cost is null then 'none' else 'reference_cost' end)::text as cost_basis
from public.products p;

revoke all on public.product_costs from anon, authenticated, service_role;
grant select on public.product_costs to authenticated, service_role;
