## Why

La caja ya existe en la base (C-14), pero todavía no hay dónde guardar una venta ni con qué se pagó. C-15 crea esas tablas con las reglas de plata adentro de la base, para que ningún error de la app pueda dejar una venta que no cierra. Es el paso que destraba el registro de ventas (C-16) y el cierre de caja (C-17), los dos que faltan del lado de la base para la demo de venta y caja en el celular.

## What Changes

- **Medios de pago (`payment_methods`)**: cada comercio nace con Efectivo, Transferencia/Alias, Mercado Pago (QR), Débito, Crédito y Otro (RN-PA-02), más **"Fiado (libreta)"** (DD-35, SU-17; pregunta P1 de `design.md`). Los crea un trigger al dar de alta la organización, con backfill para las que ya existen. Siempre hay un solo efectivo y no se puede desactivar (RN-PA-03).
- **Ventas (`sales`, `sale_items`)**: la venta con id del cliente (RN-OF-01), número correlativo por local **asignado por la base** (RN-VT-12), y sus líneas con el nombre, la categoría, el precio y el costo congelados (RN-VT-07). Cada línea de producto dice si el precio fue el del catálogo o uno puesto en el mostrador (`price_source`, contrato de C-13).
- **Pagos (`payments`)**: varios por venta, con recibido y vuelto solo en efectivo (RN-PA-05), referencia opcional (RN-PA-07) y las columnas para integrar Mercado Pago Point o un posnet más adelante, vacías.
- **Reglas de plata en la base**: al confirmar, una venta tiene al menos una línea, el total es la suma de las líneas, los pagos suman exacto el total y hay a lo sumo un pago en efectivo. Si algo no da, **no se guarda nada**.
- **Documentos inmutables**: una venta no se edita ni se borra, ni se le agregan líneas o pagos después de registrada. Solo puede pasar a anulada, con motivo y junto con todos sus pagos. La operación de anular y sus permisos por rol son de C-18.
- **Venta solo con caja abierta**, también cuando alguien cierra la caja en el mismo instante (VT-E06).
- **Vista `product_costs`**: precio y costo vigentes de cada producto, para que C-16 congele el costo. C-31 le suma el costo de la última compra.
- **`fiscal_documents`**: tabla vacía y sin escritura, la puerta para la factura electrónica (DD-05).
- **`cash_movements.sale_id`** pasa a apuntar a una venta real del mismo local.
- **Seguridad**: RLS, privilegios por columna, FKs compuestas y test A↔B en las cinco tablas nuevas.
- **Fixtures y seed**: helpers de test para medios y ventas, y ventas demo en Kiosco Demo Norte.
- **Fuera de alcance (non-goals)**: `register_sale` y sus errores (C-16), efectivo esperado y cierre (C-17), `void_sale` con sus permisos por rol (C-18), pantallas (C-19, C-20, C-26), saldos de fiado (DD-35, Etapa 1), facturación (Etapa 2) y stock (C-31).

## Capabilities

### New Capabilities
- `payment-methods`: medios de pago de cada comercio, los que nacen por defecto, el efectivo único y siempre activo, y quién los lee y configura.
- `sales-records`: ventas y sus líneas, numeración, invariantes al confirmar, inmutabilidad, transición a anulada, acceso por local y el placeholder fiscal.
- `sale-payments`: pagos de una venta, efectivo con vuelto, coherencia con el medio y la sesión de caja, suma exacta y acceso.
- `product-costs`: vista con el precio y el costo vigentes por producto.

### Modified Capabilities
- `cash-movements`: `sale_id` deja de estar suelto y pasa a tener FK compuesta contra `sales`.
- `db-test-harness`: suma fixtures de medios de pago y ventas.
- `dev-seed`: suma las ventas demo.

## Impact

- **Base**: una migración nueva (`supabase migration new sales_payments_schema`) con 5 tablas, 1 vista, triggers, políticas y privilegios. Tests pgTAP nuevos (`070` a `073`) y ajustes en `000`, `010`, `061` (hoy usa una devolución con una venta inventada) y `090`.
- **App**: sin pantallas ni Server Actions. Se regeneran los tipos de Supabase y se suma un test de Vitest que compara los tipos de medio de la base con `PAYMENT_METHOD_KINDS`.
- **Staging**: la migración entra con el merge a `main`; el backfill crea los medios de las organizaciones existentes.
- **Roadmap**: depende de C-14 y C-08. Antes del apply tiene que estar mergeado el archivo de C-14, porque el delta de `cash-movements` modifica su spec. Desbloquea C-16, C-17, C-26, C-31 y C-46.
- **Governance**: **ALTO** (plata). No se escribe código hasta la aprobación del fundador (tarea 0.1).
