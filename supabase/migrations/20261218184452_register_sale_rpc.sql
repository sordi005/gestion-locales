-- C-16 register-sale-rpc: registrar una venta con sus líneas y sus pagos, toda junta o nada, una sola
-- vez por `id`. Diseño aprobado el 2026-12-16 (DD-41, por delegación del fundador). Ver
-- openspec/changes/register-sale-rpc/design.md (D1 a D12).
--
-- Contrato para la Server Action y para la cola de la Etapa 1:
--
--   public.register_sale(p_location_id uuid, p_payload jsonb) returns jsonb
--
--   · `p_payload` es el de src/features/pos/domain/sale-payload.ts: centavos y milésimas enteros.
--   · Devuelve id, sale_number, status, sold_at, cash_session_id, total_cents, change_cents y
--     already_registered (true = la venta ya estaba; `status` puede ser 'voided').
--   · `security invoker`: manda la RLS de quien vende. EXECUTE solo para authenticated (una venta sin
--     autor no existe). Se puede llamar por la API sin pasar por la Server Action: por eso controla todo.
--   · Errores: código de dominio en el `hint` y, en el `detail`, un JSON chico con claves fijas
--     (line_no, index, field, reason, sale_number). Nunca un valor del payload: la referencia de un
--     fiado es un dato personal.
--       22023  VT-E02, VT-E03, VT-E04, VT-E05, VT-E07 y PA-E01 a PA-E07: el payload no se puede vender
--       P0002  VT-E01: no hay una caja con ese id en ese local que la persona pueda ver
--       55000  VT-E06: la caja está cerrada · VT-E12: el id ya se usó con otro contenido
--       42501  sin hint: comercio suspendido o sin acceso (lo dice la RLS)
--   · Un rechazo no guarda nada ni gasta un número.

-- ---------------------------------------------------------------------------
-- D7. Hora del dispositivo, solo cuando difería más de 10 minutos y se usó la del servidor (RN-OF-02).
-- Queda sellada con el resto de la venta: guard_sale_update compara todas las columnas.
-- ---------------------------------------------------------------------------
alter table public.sales add column device_sold_at timestamptz;

grant insert (device_sold_at) on public.sales to authenticated;

-- ---------------------------------------------------------------------------
-- Forma del payload. El chequeo de tipo y la conversión van en pasos SEPARADOS: en una misma expresión
-- SQL no garantiza el orden y un texto donde va un número fallaría sin código (como en C-17).
-- ---------------------------------------------------------------------------

-- ¿Es un número JSON entero, con valor absoluto de hasta `p_max`? Un decimal NO se redondea: (jsonb)::bigint
-- convertiría 12.5 en 13 sin avisar.
create function private.is_json_integer(p_value jsonb, p_max numeric)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) <> 'number' then
    return false;
  end if;
  -- Solo dígitos: `1500.0` vale lo mismo, pero después no se puede convertir a bigint.
  if (p_value #>> '{}') !~ '^-?[0-9]+$' then
    return false;
  end if;
  return abs((p_value #>> '{}')::numeric) <= p_max;
end;
$$;

-- Deja pasar solo un payload que se puede convertir sin sorpresas. Las reglas de negocio (cantidades,
-- sumas, pagos) no van acá: las controla register_sale. Forma inválida = VT-E03 o, si está en los pagos,
-- PA-E07, igual que salePayloadShapeError en TypeScript.
create function private.check_sale_payload_shape(p_payload jsonb)
returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  -- Topes: MAX_CENTS, MAX_QUANTITY_MILLI, MAX_SALE_ITEMS y MAX_SALE_PAYMENTS de TypeScript.
  c_max_cents constant numeric := 99999999999999;
  c_max_milli constant numeric := 999999999999;
  c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_code text := 'VT-E03';
  v_where jsonb := '{}';
  v_field text;
  v_item jsonb;
  v_position bigint;
  v_instant timestamptz;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    v_field := 'payload';
  elsif p_payload -> 'version' is distinct from '1'::jsonb then
    v_field := 'version';
  elsif jsonb_typeof(p_payload -> 'id') is distinct from 'string'
        or (p_payload ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    v_field := 'id';
  elsif jsonb_typeof(p_payload -> 'cash_session_id') is distinct from 'string'
        or (p_payload ->> 'cash_session_id') !~ c_uuid then
    v_field := 'cash_session_id';
  elsif jsonb_typeof(p_payload -> 'sold_at') is distinct from 'string'
        or (p_payload ->> 'sold_at') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$' then
    v_field := 'sold_at';
  elsif not private.is_json_integer(p_payload -> 'total_cents', c_max_cents) then
    v_field := 'total_cents';
  elsif jsonb_typeof(p_payload -> 'items') is distinct from 'array' then
    v_field := 'items';
  elsif jsonb_typeof(p_payload -> 'payments') is distinct from 'array' then
    v_code := 'PA-E07';
    v_field := 'payments';
  end if;

  if v_field is null then
    -- Un 45 de un mes 13 tiene la forma correcta y no existe.
    begin
      v_instant := (p_payload ->> 'sold_at')::timestamptz;
    exception
      when data_exception then
        v_field := 'sold_at';
    end;
  end if;

  if v_field is null then
    if jsonb_array_length(p_payload -> 'items') > 500 then
      v_field := 'items';
    elsif jsonb_array_length(p_payload -> 'payments') > 10 then
      v_code := 'PA-E07';
      v_field := 'payments';
    end if;
  end if;

  if v_field is null then
    for v_item, v_position in
      select e.value, e.ordinality from jsonb_array_elements(p_payload -> 'items') with ordinality e
    loop
      if jsonb_typeof(v_item) <> 'object' then
        v_field := 'items';
      elsif not private.is_json_integer(v_item -> 'line_no', 500) then
        v_field := 'line_no';
      elsif (v_item ->> 'line_no')::numeric <> v_position then
        v_field := 'line_no';
      elsif v_item -> 'item_type' not in ('"product"'::jsonb, '"manual"'::jsonb) or v_item -> 'item_type' is null then
        v_field := 'item_type';
      elsif not private.is_json_integer(v_item -> 'quantity_milli', c_max_milli) then
        v_field := 'quantity_milli';
      elsif not private.is_json_integer(v_item -> 'unit_price_cents', c_max_cents) then
        v_field := 'unit_price_cents';
      elsif v_item ->> 'item_type' = 'product' then
        if jsonb_typeof(v_item -> 'product_id') is distinct from 'string' or (v_item ->> 'product_id') !~ c_uuid then
          v_field := 'product_id';
        elsif v_item -> 'price_source' not in ('"catalog"'::jsonb, '"set_at_sale"'::jsonb) or v_item -> 'price_source' is null then
          v_field := 'price_source';
        elsif v_item ? 'description' then
          v_field := 'description';
        end if;
      elsif v_item ? 'product_id' then
        v_field := 'product_id';
      elsif v_item ? 'price_source' then
        v_field := 'price_source';
      elsif jsonb_typeof(v_item -> 'description') is distinct from 'string'
            or char_length(v_item ->> 'description') > 120 then
        v_field := 'description';
      end if;

      if v_field is not null then
        v_where := jsonb_build_object('line_no', v_position);
        exit;
      end if;
    end loop;
  end if;

  if v_field is null then
    v_code := 'PA-E07';
    for v_item, v_position in
      select e.value, e.ordinality - 1 from jsonb_array_elements(p_payload -> 'payments') with ordinality e
    loop
      if jsonb_typeof(v_item) <> 'object' then
        v_field := 'payments';
      elsif jsonb_typeof(v_item -> 'payment_method_id') is distinct from 'string'
            or (v_item ->> 'payment_method_id') !~ c_uuid then
        v_field := 'payment_method_id';
      elsif jsonb_typeof(v_item -> 'method_kind') is distinct from 'string'
            or (v_item ->> 'method_kind') not in ('cash', 'bank_transfer', 'qr_wallet', 'debit_card', 'credit_card', 'other') then
        v_field := 'method_kind';
      elsif not private.is_json_integer(v_item -> 'amount_cents', c_max_cents) then
        v_field := 'amount_cents';
      elsif v_item ->> 'method_kind' = 'cash' then
        if not private.is_json_integer(v_item -> 'cash_received_cents', c_max_cents) then
          v_field := 'cash_received_cents';
        elsif v_item ->> 'reference' is not null then
          v_field := 'reference';
        end if;
      elsif v_item ->> 'cash_received_cents' is not null then
        v_field := 'cash_received_cents';
      elsif jsonb_typeof(coalesce(v_item -> 'reference', 'null'::jsonb)) not in ('string', 'null')
            or char_length(v_item ->> 'reference') > 100 then
        v_field := 'reference';
      end if;

      if v_field is not null then
        v_where := jsonb_build_object('index', v_position);
        exit;
      end if;
    end loop;
  end if;

  if v_field is not null then
    raise exception 'Los datos de la venta no tienen la forma esperada'
      using errcode = '22023', hint = v_code,
            detail = (jsonb_build_object('reason', 'invalid_shape', 'field', v_field) || v_where)::text;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- D2, D3. La venta con el `id` del payload: NULL si no existe (o quien llama no la puede ver), el
-- resultado para la pantalla si coincide, o VT-E12 si el contenido es otro.
--
-- `volatile` A PROPÓSITO: register_sale la llama más de una vez y cada llamada tiene que ver lo último
-- confirmado. Si fuera `stable` usaría la foto del comienzo y la segunda búsqueda no serviría de nada.
--
-- No se compara: la caja (la venta pudo entrar en la anterior y el reintento traer la nueva), `sold_at`
-- (la base pudo corregirlo), el nombre actual del producto ni el orden de los pagos.
-- Supone que check_sale_payload_shape ya pasó.
-- ---------------------------------------------------------------------------
create function private.find_registered_sale(p_location_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_change numeric;
begin
  select * into v_sale from public.sales s where s.id = (p_payload ->> 'id')::uuid;
  if not found then
    return null;
  end if;

  if v_sale.location_id is distinct from p_location_id
     or v_sale.total <> (p_payload ->> 'total_cents')::numeric / 100
     or exists (
       select 1
         from (select * from public.sale_items si where si.sale_id = v_sale.id) i
         full join jsonb_to_recordset(p_payload -> 'items') as l (
           line_no int, item_type text, product_id uuid, description text, quantity_milli bigint,
           unit_price_cents bigint, price_source text
         ) on l.line_no = i.line_no
        where i.line_no is null
           or l.line_no is null
           or i.item_type <> l.item_type
           or i.product_id is distinct from l.product_id
           or i.quantity <> l.quantity_milli::numeric / 1000
           or i.unit_price <> l.unit_price_cents::numeric / 100
           or i.price_source is distinct from l.price_source
           or (i.item_type = 'manual' and i.description <> private.normalize_text(l.description))
     )
     -- Los pagos, sin importar el orden: EXCEPT ALL también distingue un pago repetido.
     or exists (
       with stored as (
         select p.payment_method_id, p.method_kind, p.amount, p.cash_received, p.reference
           from public.payments p
          where p.sale_id = v_sale.id
       ), sent as (
         select p.payment_method_id, p.method_kind, p.amount_cents::numeric / 100,
                p.cash_received_cents::numeric / 100, nullif(private.normalize_text(p.reference), '')
           from jsonb_to_recordset(p_payload -> 'payments') as p (
             payment_method_id uuid, method_kind text, amount_cents bigint, cash_received_cents bigint, reference text
           )
       )
       (table stored except all table sent) union all (table sent except all table stored)
     )
  then
    raise exception 'Esta venta ya se registró con otro contenido'
      using errcode = '55000', hint = 'VT-E12',
            detail = jsonb_build_object('sale_number', v_sale.sale_number)::text;
  end if;

  select coalesce(sum(p.change_given), 0) into v_change from public.payments p where p.sale_id = v_sale.id;

  return jsonb_build_object(
    'id', v_sale.id,
    'sale_number', v_sale.sale_number,
    'status', v_sale.status,
    'sold_at', v_sale.sold_at,
    'cash_session_id', v_sale.cash_session_id,
    'total_cents', (v_sale.total * 100)::bigint,
    'change_cents', (v_change * 100)::bigint,
    'already_registered', true
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- La RPC. Orden de los pasos:
--   1. Forma del payload.
--   2. ¿Ya está registrada? ANTES que cualquier control: si se cobró, hay que decirlo aunque la caja ya
--      esté cerrada o un producto se haya desactivado.
--   3. La caja es de este local (VT-E01).
--   4. Las mismas reglas que checkSalePayload y en el MISMO orden: con dos problemas a la vez, la app y la
--      base dan el mismo código (tabla de casos en el test 074 y en Vitest).
--   5. Lo que solo sabe la base: producto vendible, fracción en un producto por unidad, precio de lista.
--   6. Guardar, y correr acá los controles de sumas de C-15 para que fallen adentro y con su código.
--
-- El ESTADO de la caja no se lee acá: una lectura sin bloqueo podría ver "abierta" mientras otra persona
-- la cierra. Lo decide el trigger del INSERT (prepare_sale_insert, C-15), que toma la caja con FOR SHARE,
-- espera al cierre en curso y rechaza con VT-E06. El número también lo pone ese trigger.
-- ---------------------------------------------------------------------------
create function public.register_sale(p_location_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  c_max_amount constant numeric := 999999999999.99;
  v_registered jsonb;
  v_sale_id uuid;
  v_session_id uuid;
  v_organization_id uuid;
  v_total numeric;
  v_sold_at timestamptz;
  v_device_sold_at timestamptz;
  v_sale_number int;
  v_lines_count int;
  v_lines_total numeric;
  v_bad_quantity int;
  v_bad_fraction int;
  v_bad_price int;
  v_bad_description int;
  v_bad_range int;
  v_lines jsonb;
  v_line record;
  v_payments jsonb;
  v_index int;
  v_cash_count int;
  v_paid numeric;
  v_non_cash numeric;
  v_change numeric;
  v_hint text;
  v_constraint text;
begin
  -- 1 y 2.
  perform private.check_sale_payload_shape(p_payload);

  v_registered := private.find_registered_sale(p_location_id, p_payload);
  if v_registered is not null then
    return v_registered;
  end if;

  v_sale_id := (p_payload ->> 'id')::uuid;
  v_session_id := (p_payload ->> 'cash_session_id')::uuid;
  v_total := (p_payload ->> 'total_cents')::numeric / 100;

  -- 3. Cubre la caja de otro local, la de otro comercio y la que no existe, sin decir cuál.
  select s.organization_id into v_organization_id
    from public.cash_sessions s
   where s.id = v_session_id
     and s.location_id = p_location_id;
  if not found then
    raise exception 'No hay una caja abierta en este local'
      using errcode = 'P0002', hint = 'VT-E01';
  end if;

  -- 4a. Líneas. Redondeo por línea, igual que la columna generada `line_total` y que lineTotalCents.
  select count(*),
         sum(l.line_total),
         min(l.line_no) filter (where l.quantity <= 0),
         min(l.line_no) filter (where l.item_type = 'manual' and l.quantity <> trunc(l.quantity)),
         min(l.line_no) filter (where l.unit_price <= 0),
         min(l.line_no) filter (where l.item_type = 'manual' and private.normalize_text(l.description) = ''),
         min(l.line_no) filter (where l.line_total > c_max_amount)
    into v_lines_count, v_lines_total, v_bad_quantity, v_bad_fraction, v_bad_price, v_bad_description, v_bad_range
    from (
      select i.line_no, i.item_type, i.description,
             i.quantity_milli::numeric / 1000 as quantity,
             i.unit_price_cents::numeric / 100 as unit_price,
             round((i.quantity_milli::numeric / 1000) * (i.unit_price_cents::numeric / 100), 2) as line_total
        from jsonb_to_recordset(p_payload -> 'items') as i (
          line_no int, item_type text, description text, quantity_milli bigint, unit_price_cents bigint
        )
    ) l;

  if v_lines_count = 0 then
    raise exception 'La venta no tiene ninguna línea'
      using errcode = '22023', hint = 'VT-E02';
  end if;

  if coalesce(v_bad_quantity, v_bad_fraction) is not null then
    raise exception 'La cantidad de una línea no es válida'
      using errcode = '22023', hint = 'VT-E03',
            detail = jsonb_build_object(
              'line_no', least(v_bad_quantity, v_bad_fraction),
              'reason', case when v_bad_quantity <= coalesce(v_bad_fraction, v_bad_quantity) then 'not_positive' else 'not_whole_unit' end
            )::text;
  end if;

  if coalesce(v_bad_price, v_bad_description) is not null then
    raise exception 'Una línea no tiene precio o descripción'
      using errcode = '22023', hint = 'VT-E04',
            detail = (
              jsonb_build_object('line_no', least(v_bad_price, v_bad_description))
              || case when v_bad_price <= coalesce(v_bad_description, v_bad_price) then '{}'::jsonb else '{"field": "description"}'::jsonb end
            )::text;
  end if;

  if v_bad_range is not null or v_lines_total > c_max_amount then
    raise exception 'El importe de la venta es demasiado grande'
      using errcode = '22023', hint = 'VT-E03',
            detail = jsonb_strip_nulls(jsonb_build_object('line_no', v_bad_range, 'reason', 'out_of_range'))::text;
  end if;

  if v_lines_total = 0 then
    raise exception 'El total de la venta es cero'
      using errcode = '22023', hint = 'VT-E03', detail = '{"reason": "zero_total"}';
  end if;

  if v_lines_total <> v_total then
    raise exception 'El total no coincide con la suma de las líneas'
      using errcode = '22023', hint = 'VT-E07';
  end if;

  -- 4b. Pagos, con los medios reales del comercio (una sola lectura).
  select coalesce(jsonb_agg(jsonb_build_object(
           'index', e.ordinality - 1,
           'method_id', (e.value ->> 'payment_method_id')::uuid,
           'kind', e.value ->> 'method_kind',
           'available', coalesce(m.is_active and m.kind = e.value ->> 'method_kind', false),
           'needs_reference', coalesce(m.requires_reference, false),
           'amount', (e.value ->> 'amount_cents')::numeric / 100,
           'received', (e.value ->> 'cash_received_cents')::numeric / 100,
           'reference', nullif(private.normalize_text(e.value ->> 'reference'), '')
         ) order by e.ordinality), '[]')
    into v_payments
    from jsonb_array_elements(p_payload -> 'payments') with ordinality e
    left join public.payment_methods m
      on m.id = (e.value ->> 'payment_method_id')::uuid
     and m.organization_id = v_organization_id;

  if jsonb_array_length(v_payments) = 0 then
    raise exception 'La venta no tiene pagos'
      using errcode = '22023', hint = 'PA-E01';
  end if;

  select min(p.index) into v_index
    from jsonb_to_recordset(v_payments) as p (index int, available boolean)
   where not p.available;
  if v_index is not null then
    raise exception 'Un medio de pago no está disponible'
      using errcode = '22023', hint = 'PA-E05', detail = jsonb_build_object('index', v_index)::text;
  end if;

  select min(p.index) filter (where p.amount <= 0),
         count(*) filter (where p.kind = 'cash'),
         sum(p.amount),
         coalesce(sum(p.amount) filter (where p.kind <> 'cash'), 0)
    into v_index, v_cash_count, v_paid, v_non_cash
    from jsonb_to_recordset(v_payments) as p (index int, kind text, amount numeric);
  if v_index is not null then
    raise exception 'El monto de un pago no es válido'
      using errcode = '22023', hint = 'PA-E07', detail = jsonb_build_object('index', v_index)::text;
  end if;
  if v_cash_count > 1 then
    raise exception 'Hay más de un pago en efectivo'
      using errcode = '22023', hint = 'PA-E04';
  end if;
  if v_non_cash > v_total then
    raise exception 'Los pagos que no son en efectivo superan el total'
      using errcode = '22023', hint = 'PA-E02';
  end if;
  if v_paid <> v_total then
    raise exception 'Los pagos no suman el total de la venta'
      using errcode = '22023', hint = 'PA-E01';
  end if;

  select min(p.index) into v_index
    from jsonb_to_recordset(v_payments) as p (index int, kind text, needs_reference boolean, reference text)
   where p.kind <> 'cash' and p.needs_reference and p.reference is null;
  if v_index is not null then
    raise exception 'Falta la referencia de un pago'
      using errcode = '22023', hint = 'PA-E06', detail = jsonb_build_object('index', v_index)::text;
  end if;

  select min(p.index) into v_index
    from jsonb_to_recordset(v_payments) as p (index int, kind text, amount numeric, received numeric)
   where p.kind = 'cash' and p.received < p.amount;
  if v_index is not null then
    raise exception 'El efectivo recibido no alcanza'
      using errcode = '22023', hint = 'PA-E03', detail = jsonb_build_object('index', v_index)::text;
  end if;

  -- 5. Datos congelados de cada producto (RN-VT-07), en UNA sola lectura para todas las líneas: lo que se
  -- controla es lo que se guarda.
  select jsonb_agg(jsonb_build_object(
           'line_no', i.line_no,
           'item_type', i.item_type,
           'product_id', p.id,
           'is_active', p.status = 'active',
           'unit', p.unit,
           'description', case when i.item_type = 'manual' then i.description else p.name end,
           'category_id', p.category_id,
           'quantity', i.quantity_milli::numeric / 1000,
           'unit_price', i.unit_price_cents::numeric / 100,
           'price_source', i.price_source,
           'list_price', c.sale_price,
           'unit_cost', c.unit_cost,
           'cost_basis', coalesce(c.cost_basis, 'none')
         ) order by i.line_no)
    into v_lines
    from jsonb_to_recordset(p_payload -> 'items') as i (
      line_no int, item_type text, product_id uuid, description text, quantity_milli bigint,
      unit_price_cents bigint, price_source text
    )
    left join public.products p on p.id = i.product_id and p.organization_id = v_organization_id
    left join public.product_costs c on c.product_id = p.id;

  for v_line in
    select l.*
      from jsonb_to_recordset(v_lines) as l (
        line_no int, item_type text, is_active boolean, unit text, quantity numeric, price_source text, list_price numeric
      )
     where l.item_type = 'product'
     order by l.line_no
  loop
    if v_line.is_active is not true then
      raise exception 'Un producto no existe o está inactivo'
        using errcode = '22023', hint = 'VT-E05', detail = jsonb_build_object('line_no', v_line.line_no)::text;
    end if;
    if v_line.unit = 'unit' and v_line.quantity <> trunc(v_line.quantity) then
      raise exception 'Un producto que se vende por unidad tiene una fracción'
        using errcode = '22023', hint = 'VT-E03',
              detail = jsonb_build_object('line_no', v_line.line_no, 'reason', 'not_whole_unit')::text;
    end if;
    -- Un producto con precio no puede quedar sin precio (RN-PC-02): ese "catalog" es falso.
    if v_line.price_source = 'catalog' and v_line.list_price is null then
      raise exception 'Un producto no tiene precio de venta'
        using errcode = '22023', hint = 'VT-E04', detail = jsonb_build_object('line_no', v_line.line_no)::text;
    end if;
  end loop;

  -- 6. Hora (D7): hasta 10 minutos de diferencia, justo incluidos, vale la del dispositivo.
  v_sold_at := (p_payload ->> 'sold_at')::timestamptz;
  if v_sold_at < now() - interval '10 minutes' or v_sold_at > now() + interval '10 minutes' then
    v_device_sold_at := v_sold_at;
    v_sold_at := now();
  end if;

  -- El bloque deshace el número que tomó el trigger si el INSERT falla. Nunca ON CONFLICT DO NOTHING:
  -- gastaría un número. Antes de responder VT-E06 o un choque de clave se busca OTRA VEZ el `id`: otro
  -- envío de esta misma venta pudo registrarla mientras este esperaba (D2). Decir "caja cerrada" sobre
  -- una venta registrada haría que el cajero la cobre de nuevo.
  begin
    insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, device_sold_at, total)
    values (v_sale_id, v_organization_id, p_location_id, v_session_id, v_sold_at, v_device_sold_at, v_total)
    returning sale_number into v_sale_number;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      v_registered := private.find_registered_sale(p_location_id, p_payload);
      if v_registered is not null then
        return v_registered;
      end if;
      if v_constraint <> 'sales_pkey' then
        raise;
      end if;
      -- El id es de una venta que esta persona no puede ver: no se le dice nada más.
      raise exception 'Esta venta ya se registró con otro contenido'
        using errcode = '55000', hint = 'VT-E12';
    when object_not_in_prerequisite_state then
      get stacked diagnostics v_hint = pg_exception_hint;
      if v_hint = 'VT-E06' then
        v_registered := private.find_registered_sale(p_location_id, p_payload);
        if v_registered is not null then
          return v_registered;
        end if;
      end if;
      raise;
  end;

  insert into public.sale_items (
    organization_id, location_id, sale_id, line_no, item_type, product_id, description, category_id, quantity,
    unit_price, price_source, list_price, unit_cost, cost_basis
  )
  select v_organization_id, p_location_id, v_sale_id, l.line_no, l.item_type, l.product_id, l.description,
         l.category_id, l.quantity, l.unit_price, l.price_source, l.list_price, l.unit_cost, l.cost_basis
    from jsonb_to_recordset(v_lines) as l (
      line_no int, item_type text, product_id uuid, description text, category_id uuid, quantity numeric,
      unit_price numeric, price_source text, list_price numeric, unit_cost numeric, cost_basis text
    );

  insert into public.payments (
    organization_id, location_id, sale_id, cash_session_id, payment_method_id, method_kind, amount, cash_received,
    reference
  )
  select v_organization_id, p_location_id, v_sale_id, v_session_id, p.method_id, p.kind, p.amount, p.received,
         p.reference
    from jsonb_to_recordset(v_payments) as p (
      index int, method_id uuid, kind text, amount numeric, received numeric, reference text
    )
   order by p.index;

  -- Los controles de C-15 corren ahora, así una suma mala falla adentro y con su código, y vuelven a
  -- quedar diferidos: si no, otra venta en la misma transacción fallaría con VT-E02 al insertarse, antes
  -- que sus líneas. Por nombre y con esquema (search_path vacío), para no tocar restricciones ajenas.
  set constraints public.sales_check_integrity, public.sale_items_check_integrity,
    public.payments_check_integrity immediate;
  set constraints public.sales_check_integrity, public.sale_items_check_integrity,
    public.payments_check_integrity deferred;

  select coalesce(sum(p.change_given), 0) into v_change from public.payments p where p.sale_id = v_sale_id;

  return jsonb_build_object(
    'id', v_sale_id,
    'sale_number', v_sale_number,
    'status', 'completed',
    'sold_at', v_sold_at,
    'cash_session_id', v_session_id,
    'total_cents', (v_total * 100)::bigint,
    'change_cents', (v_change * 100)::bigint,
    'already_registered', false
  );
end;
$$;

-- Las de apoyo necesitan EXECUTE porque la RPC corre con los permisos de quien vende. No abren nada:
-- `private` no está publicado en la API y las tres son `security invoker` (ven lo que ve la persona).
revoke execute on function
  public.register_sale(uuid, jsonb),
  private.find_registered_sale(uuid, jsonb),
  private.check_sale_payload_shape(jsonb),
  private.is_json_integer(jsonb, numeric)
from public, anon, authenticated, service_role;

grant execute on function
  public.register_sale(uuid, jsonb),
  private.find_registered_sale(uuid, jsonb),
  private.check_sale_payload_shape(jsonb),
  private.is_json_integer(jsonb, numeric)
to authenticated;
