**Aprobado por el CEO el 2026-12-29**, con A en P1 y P2. El "dale" cubre programar; el merge de la tanda B espera su prueba.

## 1. Tanda A: preparación

- [x] 1.1 Rama `feat/C-20-checkout-state` desde `origin/main`; leer `design.md` y las notas de C-20 en `CHANGES.md`
- [x] 1.2 Comprobar D6 con una prueba descartable: una Server Action que no contesta, un segundo envío y una recarga. Si la recarga no libera la cola, frenar y traer el cambio de diseño

## 2. Tanda A: estado del cobro (TDD)

- [x] 2.1 `domain/sale-state.ts`: fase `checkout` con las acciones de los medios, el entregado, la referencia y volver; tablas de KB 13 §3.3
- [x] 2.2 Entrar al cobro: carrito vacío, total 0 y código buscándose (`checkout_unavailable` se borra en 5.1: sin la pantalla, "Cobrar" quedaría trabado en `main`)
- [x] 2.3 Lecturas y respuestas tardías durante el cobro: no cambian nada y avisan
- [x] 2.4 `domain/submission.ts`: un caso por fila de la tabla de D5, con y sin `uncertain`, y el número de intento
- [x] 2.5 `lastSale` y venta nueva en el mismo paso; `voided`

## 3. Tanda A: guardado (TDD)

- [x] 3.1 `domain/stored-cart.ts` versión 2 con `pending` y `uncertain`; lectura de la versión 1; envío dañado
- [x] 3.2 `cart-store.ts` y `cart-session.ts`: guardar el envío y esperar el resultado antes de mandar; `taken`, `cleared` y falla
- [x] 3.3 `clear-carts.ts`: aviso de "Cerrar sesión" con un envío sin respuesta, sin sumar Zod ni dominio a la entrada angosta
- [x] 3.4 Cancelar, "Empezar de nuevo" y la pregunta por antigüedad respetan `uncertain`

## 4. Tanda A: cierre

- [x] 4.1 Revisar que ningún log, URL ni aviso lleve el payload o la referencia
- [x] 4.2 `pnpm check` y `pnpm build`; PR de la tanda A con commits convencionales

### Lo que la tanda B tiene que saber

- **1.2 comprobada** (Next 16.4.6, build de producción, Chromium, 3 de 3): con un envío colgado, el segundo no sale; al recargar, el reenvío llega en menos de 100 ms. `router.refresh()` también queda detrás del envío colgado: hace falta `location.reload()`. Un envío que esperaba en la cola puede salir justo al recargar; con el mismo `id` no duplica.
- **Recargar sin red** deja la página de error del navegador (la venta sigue guardada). Conviene probar `serverIsReachable()` antes de recargar.
- **Mandar** se dispara mirando `phase.submission` con estado `sending` y su `attempt`, una vez por número: el reducer ya ignora el segundo toque. Antes, `await session.saveSale({ cart, ...saleSubmission(state) })`: con `lost` no se manda; con `not_saved` se manda, pero no se puede recargar al reintentar.
- **Guardar cada cambio** con `saveSale` y el estado completo, en lugar de `save(cart)`: el carrito nuevo y el borrado del envío van en la misma escritura.
- **Textos que faltan** en `sale-screen`: `checkout_blocked` con `looking_up`, `readingIgnored`, la pregunta `confirm_leave` (`soldAt` puede ser `null`) y un medio con nombre vacío (ya no está activo).
- **Referencia**: el dominio la recorta, así que el campo guarda su texto y lo pasa al salir; si no, no se puede escribir un espacio.

## 5. Tanda B: datos y envío

- [x] 5.1 `getSaleAvailability` y la página: `cashSessionId` y medios activos; test de lo que cruza al cliente. "Cobrar" manda `methods` y `lookingUp`: hacer `methods` obligatorio y borrar `checkout_unavailable` con su texto
- [x] 5.2 Hook de envío: guardar, mandar, tope de 15 segundos, respuesta tardía, reintento y recarga
- [x] 5.3 Comprobación del servidor cuando el indicador no está en línea
- [x] 5.4 Retomar el envío al abrir; caja cerrada y "Registrar en la caja nueva"; panel sin caja con una venta esperando

## 6. Tanda B: pantalla

- [x] 6.1 Panel del cobro: total, medios, montos, quitar, pendiente y referencia
- [x] 6.2 Efectivo: "Entregó", billetes, "Borrar", vuelto y faltante
- [x] 6.3 Estados del envío: mandando, no se sabe, rechazos, `VT-E12` y dejar la venta
- [x] 6.4 Resumen de la venta registrada
- [x] 6.5 Teclado: foco del panel, campos, `Enter` mantenido, espera de 60 ms y ayuda `?`
- [x] 6.6 "Cobrar" deshabilitado sin productos
- [x] 6.7 360 px sin desplazamiento horizontal, botones de 44 px o más, etiquetas y anuncios accesibles

## 7. Tanda B: E2E

- [x] 7.1 PC solo con teclado: efectivo justo, efectivo con vuelto y Mercado Pago con efectivo; comprobar los pagos en la base
- [x] 7.2 Medio que supera lo pendiente, referencia obligatoria y medio desactivado
- [x] 7.3 Respuesta perdida, recarga durante el envío y doble toque: una sola venta en la base
- [x] 7.4 Caja cerrada durante el cobro y venta en la caja nueva
- [x] 7.5 Celular: venta con la cámara falsa, billetes y resumen
- [x] 7.6 Actualizar los tests de C-19 que esperan "El cobro todavía no está disponible"

## 8. Tanda B: cierre

- [x] 8.1 KB: 07 F-05, 08 §Pantalla de venta y la decisión con P1 y P2 en 09; notas para C-21, C-24, C-25 y C-34 en `CHANGES.md`
- [x] 8.2 `pnpm check`, `pnpm build`, `pnpm check:client-bundle` y E2E; PR de la tanda B
- [x] 8.3 Prueba del CEO en el celular: justo, con vuelto, combinado y modo avión justo al confirmar
- [ ] 8.4 (después de la sección 9) Archivar este change y actualizar la ficha de `cepa-hq`

## 9. Mejoras de uso (prueba del CEO, 2027-01-02)

- [x] 9.1 Spec `pos-checkout-screen`, D2 y D10
- [ ] 9.2 Pago combinado: botón "Paga una parte en efectivo", efectivo en $ 0 a la vista y medios habilitados
- [ ] 9.3 "Volver" y `Esc` retroceden un paso
- [ ] 9.4 "Atrás" del celular y del navegador: un paso en el cobro, nada durante un envío
- [ ] 9.5 E2E de "atrás" y del pago combinado, en celular y PC; capturas a 360 px
- [ ] 9.6 Prueba del CEO en el celular
