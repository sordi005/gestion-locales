**Aprobado por el CEO el 2026-12-29**, con A en P1 y P2. El "dale" cubre programar; el merge de la tanda B espera su prueba.

## 1. Tanda A: preparación

- [ ] 1.1 Rama `feat/C-20-checkout-state` desde `origin/main`; leer `design.md` y las notas de C-20 en `CHANGES.md`
- [ ] 1.2 Comprobar D6 con una prueba descartable: una Server Action que no contesta, un segundo envío y una recarga. Si la recarga no libera la cola, frenar y traer el cambio de diseño

## 2. Tanda A: estado del cobro (TDD)

- [ ] 2.1 `domain/sale-state.ts`: fase `checkout` con las acciones de los medios, el entregado, la referencia y volver; tablas de KB 13 §3.3
- [ ] 2.2 Entrar al cobro: carrito vacío, total 0 y código buscándose; borrar `checkout_unavailable`
- [ ] 2.3 Lecturas y respuestas tardías durante el cobro: no cambian nada y avisan
- [ ] 2.4 `domain/submission.ts`: un caso por fila de la tabla de D5, con y sin `uncertain`, y el número de intento
- [ ] 2.5 `lastSale` y venta nueva en el mismo paso; `voided`

## 3. Tanda A: guardado (TDD)

- [ ] 3.1 `domain/stored-cart.ts` versión 2 con `pending` y `uncertain`; lectura de la versión 1; envío dañado
- [ ] 3.2 `cart-store.ts` y `cart-session.ts`: guardar el envío y esperar el resultado antes de mandar; `taken`, `cleared` y falla
- [ ] 3.3 `clear-carts.ts`: aviso de "Cerrar sesión" con un envío sin respuesta, sin sumar Zod ni dominio a la entrada angosta
- [ ] 3.4 Cancelar, "Empezar de nuevo" y la pregunta por antigüedad respetan `uncertain`

## 4. Tanda A: cierre

- [ ] 4.1 Revisar que ningún log, URL ni aviso lleve el payload o la referencia
- [ ] 4.2 `pnpm check` y `pnpm build`; PR de la tanda A con commits convencionales

## 5. Tanda B: datos y envío

- [ ] 5.1 `getSaleAvailability` y la página: `cashSessionId` y medios activos; test de lo que cruza al cliente
- [ ] 5.2 Hook de envío: guardar, mandar, tope de 15 segundos, respuesta tardía, reintento y recarga
- [ ] 5.3 Comprobación del servidor cuando el indicador no está en línea
- [ ] 5.4 Retomar el envío al abrir; caja cerrada y "Registrar en la caja nueva"; panel sin caja con una venta esperando

## 6. Tanda B: pantalla

- [ ] 6.1 Panel del cobro: total, medios, montos, quitar, pendiente y referencia
- [ ] 6.2 Efectivo: "Entregó", billetes, "Borrar", vuelto y faltante
- [ ] 6.3 Estados del envío: mandando, no se sabe, rechazos, `VT-E12` y dejar la venta
- [ ] 6.4 Resumen de la venta registrada
- [ ] 6.5 Teclado: foco del panel, campos, `Enter` mantenido, espera de 60 ms y ayuda `?`
- [ ] 6.6 "Cobrar" deshabilitado sin productos
- [ ] 6.7 360 px sin desplazamiento horizontal, botones de 44 px o más, etiquetas y anuncios accesibles

## 7. Tanda B: E2E

- [ ] 7.1 PC solo con teclado: efectivo justo, efectivo con vuelto y Mercado Pago con efectivo; comprobar los pagos en la base
- [ ] 7.2 Medio que supera lo pendiente, referencia obligatoria y medio desactivado
- [ ] 7.3 Respuesta perdida, recarga durante el envío y doble toque: una sola venta en la base
- [ ] 7.4 Caja cerrada durante el cobro y venta en la caja nueva
- [ ] 7.5 Celular: venta con la cámara falsa, billetes y resumen
- [ ] 7.6 Actualizar los tests de C-19 que esperan "El cobro todavía no está disponible"

## 8. Tanda B: cierre

- [ ] 8.1 KB: 07 F-05, 08 §Pantalla de venta y la decisión con P1 y P2 en 09; notas para C-21, C-24, C-25 y C-34 en `CHANGES.md`
- [ ] 8.2 `pnpm check`, `pnpm build`, `pnpm check:client-bundle` y E2E; PR de la tanda B
- [ ] 8.3 Prueba del CEO en el celular: justo, con vuelto, combinado y modo avión justo al confirmar
- [ ] 8.4 Archivar este change y actualizar la ficha de `cepa-hq`
