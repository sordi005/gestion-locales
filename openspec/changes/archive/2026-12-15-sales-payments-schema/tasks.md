> Governance **ALTO** (plata): diseño aprobado por el fundador (0.1). Strict TDD: cada "RED" escribe primero el test y lo ve fallar **por la razón correcta**; "GREEN" escribe lo mínimo; después se triangulan los escenarios del spec que falten y se ordena con los tests en verde.
>
> Reglas: plata en `numeric(14,2)`; `organization_id` + RLS + test A↔B por tabla; `revoke`/`grant` explícitos en tablas, vista y funciones; políticas `<tabla>_<comando>`; FKs compuestas e indexadas; sin `DELETE`. Códigos de dominio en el `hint`. Base local compartida: avisar al fundador antes de `supabase db reset` o pgTAP, y arrancar Supabase solo desde la carpeta principal. Commit `wip(C-15): …` al terminar cada sección. Skills: `supabase`, `supabase-postgres-best-practices`, `vitest`.

## 0. Aprobación y punto de partida

- [x] 0.1 **[CHECKPOINT — fundador]** Mostrarle el "Resumen para el fundador" de `design.md` y esperar su OK.
  - Respuesta del fundador (2026-12-15): diseño aprobado sin cambios, con las dos recomendaciones sobre el fiado ("Sí, aprobado"). Queda como DD-39.
  - P1: "Fiado (libreta)" activo en todos los comercios desde el primer día, último de la lista; el dueño que no fía lo desactiva.
  - P2: el fiado cobrado en efectivo se anota como aporte (`deposit`) con la descripción "Pago de fiado", sin tipo nuevo. Si paga por Mercado Pago, no se anota en la caja.
- [x] 0.2 Mirar qué está en marcha (`git worktree list`, `git branch -a`, `gh pr list --state all`, `openspec list`). Confirmar que está mergeado el PR de esta propuesta.
  - 2026-12-15: PR #65 mergeado (`5fc5444`); ninguna otra rama ni sesión tocaba este change.
- [x] 0.3 Actualizar la KB con la parte técnica del diseño: `04` §Pagos, §Ventas y §RLS (columnas generadas, `price_source`, `Σ líneas = total`, número asignado por la base, lectura del super-admin) y `13` §2.3 (pasos 3 y 5). La parte del fiado ya quedó en la KB con la propuesta (DD-39).
- [x] 0.4 Medir la red de seguridad (Vitest, pgTAP avisando antes, lint, typecheck) y anotar los números. Si algo falla, PARAR y reportarlo como falla previa.
  - Antes de empezar: pgTAP 2357 (21 archivos), Vitest 6735 (245 archivos), lint y typecheck en verde.

## 1. Medios de pago

- [x] 1.1 RED (`070-payment-methods.test.sql`): 7 medios en orden al crear una organización con `create_organization` y con `INSERT` directo; idempotencia; función sin `EXECUTE` para la API; nombre repetido; tipo inválido; efectivo que no se desactiva, no se duplica y no exige referencia; acceso por rol; `kind` sin `UPDATE`; sin `DELETE`; organización suspendida; `tests.assert_cross_tenant_denied('public.payment_methods', …)`.
- [x] 1.2 GREEN: `supabase migration new sales_payments_schema`; tabla, CHECKs, índices, normalización, privilegios, políticas, función y trigger de alta, y backfill (D1).
- [x] 1.3 RED → GREEN (Vitest, `tests/tooling`): el CHECK de `kind` de las migraciones coincide con `PAYMENT_METHOD_KINDS`. Ver el RED con un valor alterado en un fixture de texto.

## 2. Ventas: tabla, número y caja abierta

- [x] 2.1 RED (`071-sales.test.sql`): columnas y tipos (`col_type_is` de plata e instantes); `id` sin DEFAULT; `created_by` obligatorio; sesión de otro local; correlativo por local, sin saltos tras un fallo e ignorando el valor recibido; `employee` que vende sin permiso sobre `last_sale_number`; `VT-E06` como `employee` y como `postgres`.
- [x] 2.2 GREEN: `fiscal_documents` (sin la FK a `sales`), `sales` con sus UNIQUE, CHECKs e índices, la FK de `fiscal_documents` y `private.prepare_sale_insert()` (bloqueo `FOR SHARE` de la sesión y después el número; D4, D5).
- [x] 2.3 RED: acceso a `sales` (local ajeno, organización suspendida, a nombre de otro, columnas no escribibles, lectura del super-admin) y a `fiscal_documents` (nadie escribe, `manager` lee, `employee` no); A↔B de `public.sales` y `public.fiscal_documents`.
- [x] 2.4 GREEN: privilegios por columna y políticas (D9), sin política de `UPDATE`.

## 3. Líneas

- [x] 3.1 RED (`071-sales.test.sql`): redondeo de `line_total`; `sold_at` copiado; coherencia de `product` y `manual`; `price_source` sin DEFAULT; `cost_basis` y `unit_cost`; nombre de 200 caracteres; `line_no` repetido; producto y categoría ajenos; línea agregada a una venta vieja (`55000`); `UPDATE` rechazado también para `postgres`; A↔B de `public.sale_items`.
- [x] 3.2 GREEN: tabla, columna generada, CHECKs con nombre, índices, trigger de inserción (sello y `sold_at`), trigger que rechaza `UPDATE`, privilegios y políticas (D3, D7, D10).

## 4. Pagos

- [x] 4.1 RED (`072-sale-payments.test.sql`): `method_kind` falseado; sesión distinta a la de la venta; medio ajeno; vuelto generado; efectivo sin recibido y con recibido menor; recibido en un medio electrónico; referencia en efectivo; dos efectivos; referencia en blanco; id externo repetido; pago agregado después; cambios de monto y medio; `voided → confirmed`; sin `DELETE`; acceso por rol; A↔B de `public.payments`.
- [x] 4.2 GREEN: tabla, columna generada, CHECKs, índices, triggers (sello e inmutabilidad), privilegios y políticas.

## 5. Invariantes al confirmar y anulación

- [x] 5.1 RED (`072-sale-payments.test.sql`, con `SET CONSTRAINTS ALL IMMEDIATE` dentro de la sentencia que falla): venta sin líneas (`VT-E02`), líneas ≠ total (`VT-E07`), pagos ≠ total y sin pagos (`PA-E01`), y los tres ejemplos válidos de KB 13 §3.3. Repetir un caso como `employee`.
- [x] 5.2 GREEN: `private.check_sale_integrity` y los constraint triggers diferidos en las tres tablas (D6).
- [x] 5.3 RED (`071-sales.test.sql`): anulación válida; sin motivo (`VT-E10`); dos veces (`VT-E09`); venta sin sus pagos y pago sin su venta; sesión de anulación de otro local; cambio de otras columnas; `owner` por la API no cambia ninguna fila.
- [x] 5.4 GREEN: trigger de transición de `sales` y CHECKs de coherencia de la anulación (D8).

## 6. Caja, costos, fixtures y seed

- [x] 6.1 RED (`061-cash-movements.test.sql`): `refund` con venta inexistente y de otro local fallan; el caso que hoy acepta una venta inventada pasa a usar una venta real. GREEN: FK compuesta e índice.
- [x] 6.2 RED (`073-product-costs.test.sql`): con y sin costo, tipos de columna, aislamiento y `anon`. GREEN: vista `security_invoker` (D11).
- [x] 6.3 RED (`010-tests-helpers.test.sql` y `has_function` en `000`) → GREEN: `tests.payment_method_of` y `tests.create_sale`. Usarlos en los tests de las secciones 2 a 5 donde simplifiquen.
- [x] 6.4 RED (`090-dev-seed.test.sql`) → GREEN: ventas demo en `supabase/seed.sql`, cada una en un solo bloque `DO`.

## 7. Cierre

- [x] 7.1 Con dos conexiones `psql` a la base local, verificar a mano que una venta espera a un cierre sin confirmar y falla con `VT-E06`, y que dos ventas simultáneas reciben números seguidos. Anotar el resultado acá.
  - 2026-12-15, con dos conexiones reales:
  - Dos ventas a la vez en el mismo local: la segunda esperó 2 s a la primera y los números salieron seguidos. Si la primera se cancela (`rollback`), la segunda toma ese número: no queda salto.
  - Cierre sin confirmar y venta: la venta esperó y, al confirmarse el cierre, falló con `VT-E06`. No quedó ninguna venta en la caja cerrada.
  - Venta sin confirmar y cierre con `FOR UPDATE`: el cierre esperó y su suma incluyó la venta. El cierre fue simulado con los helpers de prueba: la RPC real es C-17.
- [x] 7.2 Suite pgTAP completa, guardias de RLS, de `anon` y de FKs sin índice, y test de cobertura A↔B. Regenerar los tipos de Supabase. `supabase db advisors` sin avisos nuevos.
  - `db reset` desde cero y pgTAP **2673** (25 archivos) en verde, con las guardias de `001`. Tipos regenerados. `db advisors --local`: sin avisos.
- [x] 7.3 Confirmar que staging no tiene `cash_movements` con `sale_id`.
  - 2026-12-15, consulta de solo lectura: 0 filas en `cash_movements`, 0 con `sale_id`.
- [x] 7.4 Vitest, lint, typecheck y build en verde; anotar los números.
  - Vitest **6740**, eslint, typecheck y `next build` en verde.
- [x] 7.5 Actualizar `CHANGES.md`: estado de C-15 y las "Entregas a otros changes" de `design.md` en C-16, C-17, C-18, C-26 y C-31.
- [x] 7.6 Commits `feat(C-15): …`, PR con el CI en verde y el "dale" del fundador antes de mergear (ALTO).

## Ajustes técnicos del apply

No cambian ninguna regla de negocio.

- Los constraint triggers de `sale_items` y `payments` corren también en `DELETE`, por si alguien borra con permisos de administrador.
- `change_given` queda afuera de la comparación del trigger de `payments`: es una columna generada y en un `BEFORE UPDATE` todavía no está calculada.
- Una venta `voided` que conserva pagos confirmados se rechaza con `PA-E01`.
- `service_role` solo tiene `SELECT` e `INSERT` en `sale_items`.
- La sesión demo de C-14 ahora abre hace 3 horas, para que las ventas demo caigan adentro.
- `AGENTS.md`, tabla de controles: la regla 10 ya tiene control y la 8 suma los tests nuevos.
