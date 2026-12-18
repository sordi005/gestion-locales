## Why

Ya se puede abrir la caja (C-14) y guardar ventas (C-15), pero no hay forma de cerrarla: nadie calcula cuánta plata tendría que haber en el cajón ni guarda cuánta se contó. C-17 hace esa cuenta y el cierre del lado de la base, y es lo que esperan las pantallas de caja (C-22 y C-23) para la demo de venta y caja en el celular.

## What Changes

- **Efectivo esperado en vivo** (vista `cash_session_balances`, RN-CJ-06): monto inicial + ventas en efectivo + aportes − gastos − pagos a proveedor − retiros − devoluciones, de las cajas abiertas. **Solo lo ven el `owner`, el `manager` y el super-admin**: el `employee` no, por el conteo a ciegas (DD-15, DD-38).
- **Cierre con arqueo** (RPC `close_cash_session`): recibe lo contado, espera a las ventas en curso, calcula el esperado y la diferencia, pide una nota si la diferencia supera la tolerancia del comercio ($ 0 por defecto, DD-38) y congela todo. Los números de una caja cerrada no cambian más.
- **Totales por medio de pago** (tabla `cash_session_method_totals`, RN-CJ-10): cuánto registró el sistema en cada medio y, opcional, cuánto dice Mercado Pago, el banco o el posnet. Después del cierre, `owner` y `manager` pueden cargar o corregir solo ese dato.
- **Carrera de los movimientos corregida**: hoy un gasto, o la anulación de un gasto, puede colarse en una caja que otra persona está cerrando. Los triggers de `cash_movements` pasan a bloquear la sesión, como ya hace la venta.
- **Primera prueba automática con dos conexiones**: un arnés de Vitest que abre dos conexiones reales a la base local y verifica esas esperas en el CI. pgTAP no puede, porque usa una sola.
- **Reglas de caja en TypeScript** (`features/cash/domain/cash.ts`): esperado, diferencia, tolerancia y diferencia entre turnos, en centavos, para las pantallas.
- **Seed**: tres cajas cerradas demo (sin diferencia, con sobrante y con faltante).
- **Fuera de alcance (non-goals)**: pantallas y Server Actions (C-22, C-23), anular ventas (C-18), cierre forzado e historial (C-54), ventas que llegan después del cierre (Etapa 1).

## Capabilities

### New Capabilities
- `cash-close`: efectivo esperado, quién lo ve y cuándo, cierre con arqueo, nota obligatoria, totales por medio congelados y reglas puras de caja.

### Modified Capabilities
- `cash-sessions`: el cierre con arqueo se hace solo con `close_cash_session` y la base exige que los números del cierre sean coherentes.
- `cash-movements`: registrar y anular un movimiento esperan a un cierre en curso.
- `db-test-harness`: suma las pruebas de concurrencia con dos conexiones, también en el CI.
- `dev-seed`: suma cajas cerradas demo, con sus ventas, en "Almacén Demo Sur".
- `domain-result`: suma `CJ-E09` (lo cargado para cerrar no es válido) al catálogo de la app, igual que en KB 13 §10, y el mensaje de `CJ-E05` no revela la diferencia (agregado en el apply, a pedido del Ing. Kioscos).

## Impact

- **Base**: una migración nueva (`supabase migration new cash_close_rpc`) con 1 tabla, 1 vista, 1 RPC, funciones en `private`, CHECKs y el reemplazo de dos funciones de trigger de C-14. Tests pgTAP nuevos (`080`, `081`) y ajustes en `061` y `090`.
- **App**: `features/cash` nace con su dominio puro. Tipos de Supabase regenerados. Sin pantallas.
- **Dependencias**: `pg` y `@types/pg` como dependencias de desarrollo (no llegan a la app). Un paso más en el job `db` del CI, sin renombrarlo.
- **KB**: correcciones propuestas en `design.md`, que se aplican con el OK del fundador.
- **Roadmap**: depende de C-15. Desbloquea C-18, C-22, C-23 y C-54.
- **Governance**: **ALTO** (plata). No se escribe código sin la aprobación del fundador (tarea 0.1).
