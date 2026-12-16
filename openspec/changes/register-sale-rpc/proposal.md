## Why

La base ya sabe guardar una venta (C-15) y el carrito ya sabe armarla (C-13), pero nada las une: falta la operación que recibe el cobro y lo registra entero, una sola vez, aunque se corte internet y el cajero toque "Confirmar" dos veces. La usan la pantalla de venta (C-19) y la de cobro (C-20), así que es el paso que destraba la demo en el celular.

## What Changes

- **Operación `register_sale` en la base** (`security invoker`): recibe el local y el payload de C-13, y guarda venta, líneas y pagos en una sola transacción. Congela nombre, categoría, precio de lista y costo de cada producto (RN-VT-07).
- **Reintento seguro** (RN-OF-01, DD-31): la misma venta enviada dos veces, también a la vez, queda registrada una sola vez y las dos respuestas traen el mismo número. Si llega el mismo `id` con **otro contenido**, se rechaza con un código nuevo en vez de responder "registrada" con datos viejos (P1).
- **Server Action `registerSale`**: valida el payload con Zod y con las funciones de C-13, llama a la RPC y devuelve la venta o un error con código y mensaje en español. Nunca muestra ni loguea texto de la base.
- **Tres códigos de error nuevos** para KB 13 §10: `VT-E12` (id ya usado con otro contenido), `VT-E13` (no se pudo confirmar, reintentar es seguro) y `VT-E14` (sin permiso o cuenta suspendida).
- **Hora de la venta** (RN-OF-02): con más de 10 minutos de diferencia se usa la hora del servidor, y la del dispositivo queda en una columna nueva, `sales.device_sold_at` (P3).
- **Corrección al contrato de C-13**: si la caja se cerró durante el cobro, el reintento lleva la caja nueva. Hoy la spec pide reenviar exactamente el mismo payload, que apunta a la caja cerrada y se rechazaría siempre (P2).
- **Ids demo**: el payload acepta los ids del seed (`z.guid()`, el criterio que ya usan el catálogo y el panel).
- **Fuera de alcance (non-goals)**: pantallas (C-19, C-20), aviso de conexión (C-34), cierre de caja (C-17), anulación (C-18), stock (C-31), cola sin conexión (Etapa 1) y permisos para cambiar precios (PQ-11, abierta).

## Capabilities

### New Capabilities
- `sale-registration`: la RPC `register_sale` y la Server Action `registerSale`: atomicidad, idempotencia, validaciones, datos congelados, hora de la venta, acceso y traducción de errores.

### Modified Capabilities
- `sale-payload`: el reintento con caja reabierta cambia solo `cash_session_id`, y los ids de la base se validan con `z.guid()`.
- `domain-result`: el catálogo suma `VT-E12`, `VT-E13` y `VT-E14`.

## Impact

- **Base**: una migración nueva (columna nullable `sales.device_sold_at` con su privilegio de `INSERT`, la RPC y dos funciones de apoyo en `private`). Test pgTAP nuevo (`074-register-sale`). Se regeneran los tipos.
- **App**: `src/features/pos/` (acción, lectura de medios, traducción de errores), `src/shared/lib/result.ts` y una extracción chica de `features/catalog/domain/db-errors.ts` a `shared`. Sin pantallas.
- **Tests**: Vitest, pgTAP un spec de Playwright `api` con pedidos simultáneos y casos nuevos en el arnés de dos conexiones de C-17.
- **KB**: 13 §2.3 y §10, 04 §Ventas, 05 RN-OF-01 y RN-OF-02, 07 F-05. Se editan en el apply (DD-41).
- **Roadmap**: depende de C-13 y C-15, y se aplica después de C-17 (usa su cierre, su arnés y su lista de códigos). Desbloquea C-20, C-18 y la cola de la Etapa 1.
- **Governance**: **ALTO** (plata). Diseño aprobado por delegación del fundador el 2026-12-16 (tarea 0.1). El merge del código necesita otro "dale".
