## Why

La app ya abre la caja y anota movimientos (C-22), y la base ya sabe cerrarla (C-17), pero el cajero no tiene cómo hacerlo. Sin cierre no hay arqueo: el dueño no sabe si sobra o falta plata, y una caja olvidada queda abierta para siempre.

## What Changes

- **Cerrar la caja en dos pasos** (`/l/[id]/caja/cerrar`), pensado primero para un celular de 375 px:
  1. **contar** la plata del cajón: el total, o billete por billete con la suma hecha;
  2. **revisar y cerrar**, con la opción de anotar lo que dicen Mercado Pago, el banco o el posnet.
- **Conteo a ciegas para todos los roles**: esas pantallas no reciben el esperado. Si el conteo no coincide, se avisa sin montos ni signo, y se cuenta de nuevo o se deja una nota (DD-40).
- **Resumen del turno** (`/l/[id]/caja/cierre/[sessionId]`): esperado, contado, diferencia, cuenta detallada, ventas, anulaciones, medios y movimientos. Se puede imprimir. Lo ven el dueño, el encargado y quien cerró.
- **Cambio de turno**: al terminar, ofrece cerrar la sesión de la persona.
- **Cortes y dos celulares**: reintentar no cierra dos veces, y si otra persona cerró antes, la pantalla lo dice.
- **Caja olvidada**: el aviso suma el botón "Contar y cerrar la caja".
- **Aviso de efectivo negativo**, solo para el dueño y el encargado. Aprobado (P1 = A).
- **Abrir la caja respondiendo si hay lo mismo que en el último cierre**, en lugar de encontrar el monto ya escrito. Aprobado (P2 = A).
- **Confirmación al guardar un movimiento**: hoy la hoja se cierra sin decir nada, y en un celular chico la lista queda fuera de la vista. El cajero duda y lo carga dos veces.
- **Texto corregido** para el movimiento sin confirmar cuando la caja ya se cerró (pendiente de C-22).
- **Fuera de alcance (non-goals)**: historial de cajas, cierre forzado y corrección de lo declarado después del cierre (C-54), comprobante de venta (C-24), devoluciones (C-25), configurar la tolerancia, cierre sin conexión y cualquier cambio en la pantalla de venta o de cobro (C-19, C-20).

## Capabilities

### New Capabilities
- `cash-close-screen`: el cierre de caja en la app (conteo, revisión, nota, acción `closeCashSession`) y el resumen del turno, imprimible y con acceso por rol.

### Modified Capabilities
- `cash-screen`: botón para cerrar la caja (también en la olvidada), acceso al último resumen, aviso de efectivo negativo (P1), apertura con pregunta (P2), confirmación al guardar un movimiento y aviso correcto cuando la caja se cerró con un movimiento sin confirmar.
- `domain-result`: `CJ-E10` cubre también el cierre.

## Impact

- **Base**: sin migraciones. Usa `close_cash_session` y las tablas de C-17 como están.
- **App**: `features/cash` suma lecturas, una acción y componentes; dos páginas nuevas; la clase de impresión en el marco; una tarea de limpieza al cerrar sesión.
- **No toca** `src/features/pos`: puede ir en paralelo con C-20.
- **Pruebas**: Vitest y Playwright (PC solo teclado, celular a 375 px, dos dispositivos, corte de red y respuesta cruda del servidor).
- **Dependencias**: ninguna nueva de npm.
- **KB**: correcciones propuestas en `design.md`; se aplican con la aprobación del diseño.
- **Roadmap**: depende de C-17 y C-22, ya en `main`. Desbloquea C-54.
- **Governance**: **ALTO** (plata). El CEO aprobó el diseño el 2026-12-29 (tarea 0.1); el merge del código necesita otro "dale".
