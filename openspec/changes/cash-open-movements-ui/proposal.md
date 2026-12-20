## Why

La base ya sabe abrir la caja (C-14), cobrar (C-16) y cerrar (C-17), pero el cajero no tiene pantalla para hacerlo. Sin caja abierta no se puede vender, así que C-22 es un paso obligado para la demo de venta y caja en el celular.

## What Changes

- **Pantalla "Caja"** (`/l/[id]/caja`), pensada primero para un celular de 375 px:
  - **sin caja abierta**: abrirla con el monto contado, que viene propuesto del último cierre; si cambia, muestra la diferencia entre turnos;
  - **con caja abierta**: quién la abrió y cuándo, lo cobrado por medio de pago, los movimientos y cuatro botones para cargar gasto, pago a proveedor, retiro o aporte.
- **Conteo a ciegas también en los datos que viajan**: el dueño y el encargado ven el efectivo vendido y el esperado. El empleado no los ve, y el servidor tampoco se los manda al navegador (DD-38, DD-40).
- **Anular un movimiento** con motivo: dueño o encargado, con la caja abierta.
- **Dos celulares abren a la vez**: el segundo entra a la caja que ya se abrió, con un aviso.
- **Caja olvidada** (más de 16 horas abierta): aviso de que hay que contarla y cerrarla. El botón de cierre llega con C-23.
- **Pago a un proveedor que no está en la lista**: se agrega escribiendo solo el nombre.
- **Server Actions** `openCashSession`, `registerCashMovement`, `voidCashMovement` y `createCashSupplier`, con reintento seguro si se corta internet.
- **Una migración chica**, sin tablas nuevas ni cambios en datos guardados: dos lecturas y un permiso que la pantalla necesita y la API no ofrece. Justificada en `design.md` (D2).
- **Código nuevo `CJ-E10`**: "no pudimos confirmar si se guardó".
- **Fuera de alcance (non-goals)**: cierre y arqueo (C-23), pantalla de venta (C-19), devoluciones (C-25), compra vinculada al pago (C-33), cierre forzado e historial (C-54), gestión de proveedores (C-56), carga de movimientos sin conexión.

## Capabilities

### New Capabilities
- `cash-screen`: la pantalla de caja del local (apertura, caja en vivo, movimientos, anulación, caja olvidada, vuelta a la venta) y sus Server Actions.

### Modified Capabilities
- `cash-close`: suma los totales en vivo por medio de pago, sin la fila del efectivo para el `employee`.
- `cash-sessions`: el límite de caja olvidada se puede consultar desde la app sin repetir el número.
- `cash-movements`: el cliente puede mandar el `id` del movimiento, para reintentar sin duplicar.
- `client-ids`: suma el id de movimiento de caja.
- `domain-result`: suma `CJ-E10`.
- `app-shell`: "Caja" pasa a estar construida y aparece en el menú; la barra inferior del celular suma "Más" cuando hay cinco secciones o más.
- `tenant-context`: con "Caja" construida y "Vender" todavía no, el inicio pasa a ser la caja.

## Impact

- **Base**: una migración (1 vista, 1 función de lectura, 1 permiso de columna). Tests pgTAP nuevos y un ajuste en `061`. Tipos regenerados.
- **App**: `features/cash` suma consultas, acciones y componentes; una página; una línea en el registro de secciones.
- **Pruebas**: Vitest, pgTAP y Playwright (PC con teclado y celular a 375 px).
- **Dependencias**: ninguna nueva de npm.
- **KB**: correcciones propuestas en `design.md`, que se aplican con la aprobación del diseño.
- **Roadmap**: depende de C-14, C-17 y C-09, ya en `main`. Desbloquea C-23 y C-25, y le da a C-19 el destino cuando no hay caja abierta.
- **Governance**: **ALTO** (plata). No se escribe código sin la aprobación del fundador (tarea 0.1).
