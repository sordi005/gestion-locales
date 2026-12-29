## Why

La pantalla de venta (C-19) arma el carrito, pero "Cobrar" solo avisa que el cobro no está disponible. Falta la pieza que cierra la venta: elegir cómo paga el cliente, ver el vuelto y registrarla con `register_sale` (C-16). Sin ella no hay demo.

## What Changes

- **Cobro en la misma pantalla de Vender**: arranca todo en efectivo, deja sumar otros medios (propone lo que falta) y muestra siempre cuánto falta o cuánto hay que devolver.
- **Efectivo**: cuánto entregó el cliente, con botones de billetes, y el **vuelto en grande**. Si paga justo, no hay que escribir nada.
- **Referencia** opcional en los medios que no son efectivo; obligatoria si el medio la exige (absorbe US-033).
- **Teclado en la PC**: de principio a fin sin mouse (`1`-`9`, dígitos, `Enter`, `Esc`).
- **Registro sin cobrar dos veces**: antes de mandar la venta se guarda en el dispositivo exactamente lo que se manda. Si se corta internet o se recarga la página, se reintenta lo mismo con el mismo `id`.
- **La pantalla nunca dice "registrada" sin la confirmación del servidor** (RN-OF-04), y si no lo sabe, lo dice.
- **Caja cerrada durante el cobro**: lleva a abrirla y registra la misma venta en la caja nueva (DD-41).
- **Después de cobrar**: vuelto, número de venta y resumen, con un carrito nuevo ya listo para escanear.
- **Fuera de alcance**: comprobante (C-24), historial y anulación (C-25), cobro con una mano y teclado numérico propio (C-21), reintento automático y latido (C-34), cola sin conexión (Etapa 1), configurar los medios (C-26), descuentos (PQ-11), cobrar de verdad con Mercado Pago o posnet (Etapa 2).

## Capabilities

### New Capabilities
- `pos-checkout-screen`: el cobro en pantalla: entrada, medios, montos, efectivo y vuelto, referencia, teclado y resumen final.
- `pos-sale-submission`: el envío de la venta: qué se guarda antes de mandar, estados, reintento, qué hacer con cada rechazo y la caja cerrada.

### Modified Capabilities
- `pos-cart-storage`: la fila guardada suma el envío sin respuesta, y ese envío bloquea cancelar o empezar otra venta sin querer.
- `pos-sale-screen`: la página entrega la caja abierta y los medios de pago a la pantalla.

## Impact

- **App**: `src/features/pos/` (`domain/`, `cart-storage/`, `sale-screen/`, `server.ts`) y `src/app/(app)/l/[locationId]/vender/page.tsx`.
- **Base**: ninguna migración, tabla ni permiso nuevo. `register_sale` y `registerSale` se usan como están.
- **Dependencias**: ninguna nueva.
- **Tests**: Vitest, Testing Library y Playwright (PC solo con teclado y celular).
- **Governance**: MEDIO en `CHANGES.md`. Como toca cobros, **el código espera el "dale" del CEO al diseño**, y el PR espera su prueba en el celular.
- **Orden**: C-19 tiene que estar archivado antes de archivar este change, porque modifica dos specs que nacen ahí.
- **Roadmap**: desbloquea C-21 y C-24.
