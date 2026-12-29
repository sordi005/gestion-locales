-- Precio $ 0 (C-19 tanda C, design D9, DD-42; completa RN-PC-01). Un precio de $ 0 vale como
-- "sin precio": cualquier rol de la organización, también el `employee`, lo corrige UNA vez con
-- un precio mayor a 0 y queda en el historial como 'sale_counter'. Cambiar un precio mayor a 0
-- sigue siendo del dueño o del encargado, y nadie puede volver un precio a NULL.
--
-- Sin tablas nuevas ni cambios de privilegios: `create or replace` conserva el dueño y los
-- GRANT/REVOKE de C-08, y los triggers siguen apuntando a las mismas funciones.

alter table public.price_changes
  drop constraint price_changes_source_check;
alter table public.price_changes
  add constraint price_changes_source_check
    check (source in ('manual', 'quick_create', 'bulk_update', 'bulk_revert', 'catalog_import',
                      'sale_counter'));

-- Única diferencia con C-08: en UPDATE, además de partir de NULL, el `employee` puede partir de 0
-- si el precio nuevo es mayor a 0. El `coalesce` es necesario: sin él, `0 -> NULL` daría una
-- condición NULL y el `if` dejaría pasar el cambio.
create or replace function private.guard_employee_product_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.org_role(new.organization_id) is distinct from 'employee' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.reference_cost is not null
       or new.reference_cost_source is not null
       or new.preferred_supplier_id is not null
       or new.quick_sale_position is not null
       or new.quick_sale_label is not null then
      raise exception 'El alta rápida no admite costo, proveedor habitual ni botón de venta rápida: eso lo carga el dueño o el encargado'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if (to_jsonb(new) - 'sale_price' - 'sale_price_updated_at' - 'reference_cost_updated_at' - 'updated_at')
     is distinct from
     (to_jsonb(old) - 'sale_price' - 'sale_price_updated_at' - 'reference_cost_updated_at' - 'updated_at') then
    raise exception 'Solo el dueño o el encargado pueden editar un producto: el empleado únicamente puede ponerle el precio inicial'
      using errcode = '42501';
  end if;

  if new.sale_price is distinct from old.sale_price
     and old.sale_price is not null
     and not (old.sale_price = 0 and coalesce(new.sale_price, 0) > 0) then
    raise exception 'El producto ya tiene precio: cambiarlo es del dueño o del encargado'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- Diferencias con C-08: acepta un producto en 0 (exige un precio mayor a 0 y registra
-- 'sale_counter') y el UPDATE solo pisa el precio que se leyó, así dos personas a la vez no se
-- pisan: la segunda vuelve a evaluar el WHERE sobre la fila bloqueada y no toca nada.
create or replace function public.set_initial_sale_price(p_product_id uuid, p_sale_price numeric)
returns public.products
language plpgsql
set search_path = ''
as $$
declare
  v_product public.products;
  v_previous_price numeric;
begin
  -- Precio válido: no vacío, no negativo y con a lo sumo 2 decimales (no se redondea plata en silencio).
  if p_sale_price is null then
    raise exception 'El precio no puede estar vacío' using errcode = '23514';
  end if;
  if p_sale_price < 0 then
    raise exception 'El precio no puede ser negativo' using errcode = '23514';
  end if;
  if p_sale_price <> round(p_sale_price, 2) then
    raise exception 'El precio no puede tener más de 2 decimales' using errcode = '23514';
  end if;

  -- Lo que RLS no deja ver es, para quien llama, como si no existiera.
  select * into v_product from public.products where id = p_product_id;
  if not found then
    raise exception 'El producto no existe' using errcode = 'P0002';
  end if;
  v_previous_price := v_product.sale_price;
  if v_previous_price > 0 then
    raise exception 'El producto ya tiene precio: cambiarlo es del dueño o del encargado'
      using errcode = '55000';
  end if;
  if v_previous_price = 0 and p_sale_price = 0 then
    raise exception 'El precio tiene que ser mayor a $ 0' using errcode = '23514';
  end if;

  -- El ajuste vale solo para esta transacción y se vacía al terminar.
  perform set_config(
    'app.price_change_source',
    case when v_previous_price is null then 'quick_create' else 'sale_counter' end,
    true
  );
  update public.products
     set sale_price = p_sale_price
   where id = p_product_id and sale_price is not distinct from v_previous_price
  returning * into v_product;

  if not found then
    -- El UPDATE no tocó ninguna fila: otro usuario le puso precio en el medio o la política no
    -- deja escribir (por ejemplo, organización suspendida).
    perform set_config('app.price_change_source', '', true);
    select * into v_product from public.products where id = p_product_id;
    if found and v_product.sale_price is distinct from v_previous_price then
      raise exception 'El producto ya tiene precio: cambiarlo es del dueño o del encargado'
        using errcode = '55000';
    end if;
    raise exception 'No tenés permiso para asignar el precio de este producto'
      using errcode = '42501';
  end if;

  perform set_config('app.price_change_source', '', true);
  return v_product;
end;
$$;
