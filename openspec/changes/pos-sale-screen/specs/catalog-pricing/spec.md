## MODIFIED Requirements

### Requirement: Historial de precios registrado por la base
La tabla `public.price_changes` SHALL existir con: `id uuid` PK, `organization_id uuid NOT NULL` FK a `organizations(id)`, `product_id uuid NOT NULL` (FK compuesta a `products`), `old_price numeric(14,2) NULL`, `new_price numeric(14,2) NOT NULL`, `source text NOT NULL CHECK (source in ('manual','quick_create','bulk_update','bulk_revert','catalog_import','sale_counter'))`, `bulk_update_id uuid NULL`, `import_id uuid NULL`, `changed_at timestamptz NOT NULL default now()` y `changed_by uuid NULL`. MUST cumplir: `bulk_update_id` no NULL si y solo si `source in ('bulk_update','bulk_revert')`, e `import_id` no NULL si y solo si `source = 'catalog_import'` (las FKs de esas dos columnas las agregan C-52 y C-28 cuando existan sus tablas).
Un trigger `AFTER INSERT OR UPDATE OF sale_price` sobre `products` (`private.record_price_change()`, `security definer`, `search_path = ''`) SHALL insertar una fila por cada producto que se crea con precio (`old_price` NULL) y por cada cambio real de `sale_price` (RN-PC-02), con `changed_by = auth.uid()` (NULL sin usuario), sea cual sea el camino (pantalla, RPC, API directa, importación, seed). Un `UPDATE` que deja el mismo precio MUST NOT registrar nada.

#### Scenario: Alta con precio
- **WHEN** el `owner` de A crea un producto con `sale_price = 1200`
- **THEN** hay una fila en `price_changes` con ese producto, `old_price` NULL, `new_price = 1200`, `source = 'manual'` y `changed_by` = el `owner`

#### Scenario: Alta sin precio
- **WHEN** se crea un producto sin precio
- **THEN** no se registra ninguna fila

#### Scenario: Cambio de precio
- **WHEN** el `manager` de A cambia ese precio de 1200 a 1350
- **THEN** se agrega una fila con `old_price = 1200`, `new_price = 1350` y `changed_by` = el `manager`

#### Scenario: Mismo precio o cambio de otra columna
- **WHEN** se ejecuta `update products set sale_price = sale_price` o se cambia solo el nombre
- **THEN** no se agrega ninguna fila

#### Scenario: Escritura sin usuario
- **WHEN** como `postgres` (por ejemplo, el seed) se cambia un precio
- **THEN** se registra con `changed_by` NULL y `source = 'manual'`

### Requirement: RPC para el precio inicial
`public.set_initial_sale_price(p_product_id uuid, p_sale_price numeric) returns public.products` SHALL existir como `security invoker`, `set search_path = ''`, con `EXECUTE` revocado de `PUBLIC` y `anon` y otorgado a `authenticated` y `service_role`. Asigna el precio **solo si el producto no tenía**: `sale_price` `NULL` o `0` (RN-PC-01, caminos del alta rápida de C-12 y de la venta de C-19). Para esa escritura fija `app.price_change_source` en `'quick_create'` si era `NULL` y en `'sale_counter'` si era `0`, lo vacía al terminar y devuelve la fila actualizada. Sirve a cualquier rol de la organización; RLS y la guardia del `employee` siguen siendo la frontera. Errores en español, con el código de la causa:
- `p_sale_price` NULL, negativo o con más de 2 decimales, o `0` para un producto que ya estaba en `0` → `23514`;
- producto inexistente o no visible para quien llama → `P0002` "El producto no existe";
- el producto ya tiene un precio mayor a 0 (también si otro usuario se lo puso en el medio) → `55000` "El producto ya tiene precio: cambiarlo es del dueño o del encargado";
- sin permiso para escribirlo (por ejemplo, organización suspendida) → `42501`.
Cualquier otro error MUST subir tal cual.

#### Scenario: Empleado pone el primer precio
- **WHEN** el `employee` de A llama `set_initial_sale_price(<producto sin precio>, 850)`
- **THEN** devuelve el producto con `sale_price = 850` y el historial tiene una fila `quick_create` con `old_price` NULL

#### Scenario: Producto que ya tiene precio
- **WHEN** el `employee` o el `owner` de A la llaman sobre un producto con precio
- **THEN** falla con `55000` y el precio no cambia

#### Scenario: Producto de otra organización
- **WHEN** el `employee` de A la llama con un producto de B
- **THEN** falla con `P0002` y el producto de B no cambia

#### Scenario: Precio inválido
- **WHEN** se llama con `NULL`, `-1` o `10.555`
- **THEN** cada llamada falla con `23514` sin tocar el producto

#### Scenario: anon no la ejecuta
- **WHEN** se consulta `has_function_privilege('anon', 'public.set_initial_sale_price(uuid,numeric)', 'execute')`
- **THEN** es `false`

#### Scenario: Producto en $ 0
- **WHEN** el `employee` de A la llama con 850 sobre un producto con `sale_price = 0`
- **THEN** queda en 850 y el historial tiene una fila `sale_counter` con `old_price = 0` y `changed_by` = el `employee`

#### Scenario: Dos personas corrigen el mismo $ 0
- **WHEN** la segunda llama después de que la primera lo dejó en 850
- **THEN** falla con `55000` y el precio sigue en 850
