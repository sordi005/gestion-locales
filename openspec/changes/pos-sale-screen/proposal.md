## Why

El carrito (C-13), el catálogo en el dispositivo (C-11), el escáner (C-10), el alta rápida (C-12) y el registro de la venta (C-16) ya existen, pero ninguna pantalla los une: hoy no se puede armar una venta. C-19 hace esa pantalla. Es la pieza siguiente del camino crítico y la base de la demo en el celular.

## What Changes

- **Pantalla "Vender"** en `/l/[locationId]/vender` para los tres roles: escanear, buscar por nombre, cambiar cantidades, quitar líneas y ver siempre el total. El menú suma "Vender" y pasa a ser la pantalla de inicio de quien atiende.
- **Todo lo que no es un escaneo simple tiene salida**: código desconocido (alta rápida o ítem manual), producto sin precio, producto por peso, producto desactivado y venta de algo sin código.
- **Carrito guardado en el dispositivo** (RN-OF-03): sobrevive a recargar, cerrar la pestaña o quedarse sin internet. Va separado por persona y por local, y el `id` de la venta se conserva.
- **Cierre de sesión**: avisa si hay una venta sin cobrar y borra el carrito solo cuando la persona cierra sesión a propósito. Que la sesión venza ya no lo borra.
- **Sin caja abierta no se vende** (RN-VT-06): la pantalla lo dice y lleva a abrirla cuando exista C-22.
- **Teclado en la PC** (US-020, US-092): atajos, foco en el campo del código y ayuda con `?`.
- **Piso para el celular**: la misma pantalla se puede usar a 360 px con la cámara. El diseño de celular terminado sigue siendo C-21.
- **Producto con precio $ 0** (P1, pendiente del CEO): se trata igual que uno sin precio; cualquier empleado puede corregirlo una vez y queda registrado. Necesita una migración chica.
- **Fuera de alcance**: el cobro (C-20), abrir la caja (C-22), el diseño final de celular (C-21), la grilla de venta rápida y `F4` (C-26), el reintento y el latido de conexión (C-34), el contador de vencimientos (C-39), cambiar el precio de una línea o hacer descuentos (PQ-11) y la balanza con etiqueta (PQ-12).

## Capabilities

### New Capabilities
- `pos-sale-screen`: la pantalla de venta: acceso, caja abierta, entradas, líneas, total, teclado, avisos y layout.
- `pos-cart-storage`: el carrito guardado en el dispositivo: alcance por persona y local, `id` de la venta, recuperación, pestañas y limpieza.

### Modified Capabilities
- `auth-session`: la limpieza al cerrar sesión recibe el motivo y el botón avisa antes de perder datos.
- `product-quick-create`: el modo "Poné el precio" ofrece, en la venta, vender igual si no se pudo guardar, o pasar a ítem manual.
- `catalog-pricing`, `catalog-access-control`, `catalog-price-editing`: un precio $ 0 cuenta como "sin precio" para el primer precio, con origen `sale_counter` (solo si P1 = A).
- `app-shell`: "Vender" construida y destino de inicio.
- `pos-hotkeys`: la ayuda muestra solo los atajos que funcionan en la pantalla.
- `cash-sessions`: lectura de la caja abierta del local.

## Impact

- **App**: `src/features/pos/` (estado, almacenamiento, componentes), `src/features/cash/server.ts` (nuevo), `src/app/(app)/l/[locationId]/vender/`, `src/app/logout-cleanups.tsx`, `features/auth`, `features/catalog/quick-create` y `features/tenancy/domain/navigation.ts`.
- **Base**: una migración solo si P1 = A: la función `set_initial_sale_price`, la guardia del `employee` y la lista de orígenes de `price_changes`. Sin tablas nuevas.
- **Dependencias**: ninguna nueva (`idb` y `fake-indexeddb` ya están).
- **Tests**: Vitest, Testing Library y Playwright (PC solo con teclado y celular). Cambia el destino después de ingresar, así que hay que ajustar al menos siete specs de E2E que esperan `/l/<id>`.
- **Governance**: **MEDIO**, salvo la tanda del precio $ 0, que es **ALTO** (permiso sobre precios) y va en su propio PR con el "dale" del CEO.
- **Roadmap**: desbloquea C-20, C-26 y C-39. C-22 comparte la lectura de la caja abierta y la barra inferior del celular.
