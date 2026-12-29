## Resumen para el CEO

Este change arma el **cierre de la caja**: el cajero cuenta la plata, cierra, y recién ahí se entera de si sobra o falta.

**Qué ve el cajero, paso a paso**

1. En "Caja" toca **"Cerrar la caja"**.
2. **Cuenta la plata.** Escribe el total, o toca "Contar por billetes", pone cuántos hay de cada uno y Vendí suma.
3. **Revisa y cierra.** Ve lo que contó. Si quiere, anota cuánto dice Mercado Pago, el banco o el posnet. Toca "Cerrar la caja".
4. Si no coincide, lee **"El conteo no coincide"**, sin cuánto ni si falta o sobra. Cuenta de nuevo, o escribe una nota y cierra.
5. Con la caja cerrada ve el resultado: "Faltan $ 300", con la cuenta completa. Puede imprimirlo y cerrar su sesión.

```
 1. Contar                    2. Revisar y cerrar           3. Resumen
┌──────────────────────────┐ ┌──────────────────────────┐ ┌──────────────────────────┐
│ Contá la plata del cajón │ │ Contaste       $ 12.700  │ │ Caja cerrada · hoy 14:05 │
│ $ 20.000 × [ 0 ]         │ │ [Contar de nuevo]        │ │ Faltan $ 300             │
│ $ 10.000 × [ 1 ]         │ │                          │ │ Debería haber  $ 13.000  │
│ $  2.000 × [ 1 ]         │ │ ▸ Comparar otros medios  │ │ Contaste       $ 12.700  │
│ ...                      │ │   (opcional)             │ │ Nota: Vuelto mal dado    │
│ Monedas y lo suelto      │ │                          │ │ ▸ Ver la cuenta          │
│          [ $ 700 ]       │ │ Una caja cerrada no se   │ │ Cobrado por medio        │
│ Total          $ 12.700  │ │ vuelve a abrir.          │ │ Movimientos              │
│ [Seguir]                 │ │ [Cerrar la caja]         │ │ [Imprimir][Cerrar sesión]│
└──────────────────────────┘ └──────────────────────────┘ └──────────────────────────┘
```

**Qué puede hacer cada uno**

| | Empleado | Encargado y dueño |
|---|---|---|
| Contar y cerrar la caja, también la olvidada | Sí | Sí |
| Ver cuánto debería haber mientras cuenta | No | No en esas pantallas |
| Ver el resumen del turno | Solo si la cerró él | Siempre |

**Casos que pasan en un kiosco**

| Situación | Qué hace la pantalla |
|---|---|
| Sale a mirar Mercado Pago en el mismo celular | Al volver, el conteo sigue ahí |
| Se corta internet al cerrar | Dice que no pudo confirmar y ofrece reintentar. No cierra dos veces |
| Otra persona cerró antes | Dice quién fue y que este conteo no se guardó |
| Alguien vende mientras se cuenta | Esa venta entra en la cuenta y el conteo no coincide. La pantalla pide no cobrar mientras tanto |
| Guarda un gasto o un retiro | Lee "Gasto de $ 1.500 guardado", sin tener que buscarlo en la lista |
| El dueño se quiere llevar plata | La pantalla le recuerda cargar el retiro **antes** de contar |

**Qué pasa si sale mal**: una caja cerrada no se reabre ni se corrige. Si se cerró con un conteo equivocado, la diferencia queda registrada con su nota. Por eso hay un paso para revisar.

**Lo que decidiste (2026-12-29: "Dale con las A")**

- **P1 = A**: cuando la cuenta da plata negativa, se avisa solo al dueño y al encargado.
- **P2 = A**: al abrir, se pregunta "¿Hay lo mismo?" en lugar de dejar el monto ya escrito.

Las opciones que se evaluaron están al final.

## Context

Verificado contra el código en `8f854bf`:

- **Base (C-17)**: `close_cash_session(sesión, contado, detalle, declarado, nota)` valida, bloquea la sesión, calcula y congela. `CJ-E05` llega sin montos. **Devuelve la fila cerrada entera**, con el esperado y la diferencia.
- **Reintento**: si la caja ya está cerrada, falla con `CJ-E04`, aunque la haya cerrado la misma persona un segundo antes.
- **Lectura**: cualquiera con acceso al local lee por la API las sesiones cerradas y sus totales. La base no distingue quién la cerró.
- **Dominio**: `@/features/cash` ya tiene `countDetailTotalCents` y `CountDetail`, en centavos. La base espera `{denominations: [{value, quantity}], loose}` en pesos.
- **Pantalla (C-22)**: `CashView` cambia sola de abierta a cerrada con cada lectura. El dueño ve "Debería haber" en la caja en vivo.
- **Guardar un movimiento**: `onSaved` cierra la hoja y borra el aviso anterior. No hay ninguna confirmación, ni visible ni para un lector de pantalla (hallazgo 3 del diagnóstico de Impeccable).
- **Marco**: no hay estilos de impresión en ningún lado.
- KB: `13` §5.4 y §6, `07` F-08, RN-CJ-07 a RN-CJ-14, RN-ES-11, RN-AU-03; DD-15, DD-38, DD-40, DD-41, DD-43. Ninguna `PQ` abierta frena este change.

## Goals / Non-Goals

**Goals:**
- Cerrar la caja con una mano, en un celular de 375 px, en dos pasos.
- Que ni el esperado ni la diferencia salgan del servidor antes de cerrar.
- Que un corte, una recarga o dos celulares no confundan qué quedó guardado.
- Dejar una página de resumen que C-54 (historial) pueda usar.

**Non-Goals:** los de "Fuera de alcance" de la propuesta.

## Decisions

### D1. Dos páginas propias, no una hoja sobre la caja

`/caja/cerrar` (contar y revisar) y `/caja/cierre/[sessionId]` (resumen).

- La caja en vivo del dueño trae el esperado. Con una hoja encima, el número seguiría en la página. En una página aparte **no se consulta para ningún rol**: ahí el conteo es ciego también para él, aunque lo haya visto antes en "Caja".
- El resumen con dirección propia se puede recargar, imprimir y abrir desde otro dispositivo.

Cada página llama a `requireLocationContext`. Sin `loading.tsx` en el segmento.

### D2. Contar: el total o por billetes

- Arranca con un solo campo, vacío. $ 0 vale, pero se escribe.
- "Contar por billetes" muestra $ 20.000, $ 10.000, $ 2.000, $ 1.000, $ 500, $ 200 y $ 100, más "Monedas y lo suelto". La lista es una constante del dominio de caja; un billete nuevo es una línea. No se comparte con los atajos de C-20, que son otra cosa.
- El total sale de `countDetailTotalCents`. El detalle viaja solo si se contó así, y siempre suma lo contado porque el total se calcula de él.
- Arriba, dos avisos cortos: no cobrar mientras se cuenta, y cargar antes el retiro si alguien se lleva plata.

*Alternativa*: mostrar siempre los billetes. Se descarta: son ocho campos para quien ya sabe el total.

### D3. Los otros medios, adentro de "Revisar"

Un bloque cerrado, "Comparar otros medios (opcional)", con un campo por medio que no sea efectivo: los activos y los que tengan cobros en esa caja, los mismos que acepta la base. Vacío es "no lo miré" y no viaja; 0 es "dice $ 0". No se muestra lo que registró el sistema: se compara en el resumen.

*Alternativa*: un tercer paso. Se descarta: suma un toque en cada cierre para algo opcional.

### D4. La acción `closeCashSession`

`closeCashSession(locationId, { sessionId, countedCents, countDetail, declaredByMethod, note })`: guarda del local → `writable` → Zod → RPC.

| Respuesta de la base | Qué devuelve la acción | Qué ve la persona |
|---|---|---|
| Cerrada | `ok`, `closed`, con el id | El resumen |
| `CJ-E04`, la cerró la misma persona con el mismo contado | `ok`, `closed` | El resumen: era un reintento |
| `CJ-E04`, cualquier otro caso | `ok`, `already_closed`, con quién y si puede ver el resumen | "Beto ya cerró esta caja. Tu conteo no se guardó" |
| `CJ-E05` | error `CJ-E05` | "El conteo no coincide" (D5) |
| `CJ-E09` | error `CJ-E09` | El mensaje, con todo lo escrito |
| `42501`, `P0002` | error `CJ-E07` | Sin permiso |
| Corte o error desconocido | error `CJ-E10` | "No pudimos confirmar", con "Reintentar" |

- **La fila que devuelve la RPC no cruza al navegador.** La acción devuelve estado e id; los números los lee la página del resumen.
- Antes de leer quién cerró, comprueba que la sesión sea de ese local.
- El contado viaja como texto (`fromCents`). Los montos dentro del JSON tienen que ser números: se convierten desde ese texto. Con 14 cifras no se pierde ningún centavo, y un test lo prueba en el borde.
- En los logs, solo paso y código. Nunca montos ni la nota.

### D5. "No coincide" sin dar pistas

Ante `CJ-E05`, la revisión muestra el aviso y dos salidas: **"Contar de nuevo"** (con lo ya escrito) o **la nota**, obligatoria, y "Cerrar con la nota". El campo de la nota no aparece antes, para que nadie la deje por las dudas.

Si después recuenta, la nota escrita se conserva y viaja, aunque el nuevo conteo coincida: la base la guarda.

El cajero puede probar varios conteos hasta que no se pida nota. Es un límite aceptado en DD-40, y los intentos no se guardan.

### D6. No perder el conteo

Comparar con Mercado Pago obliga a cambiar de app, y un celular con poca memoria puede cerrar la pestaña. El conteo se guarda en `sessionStorage`, por persona y sesión de caja: modo, cantidades, total y montos declarados. **La nota no se guarda**, porque puede nombrar a alguien.

Se borra al cerrar la caja, al ver que ya estaba cerrada y al tocar "Cerrar sesión". Si `sessionStorage` falla, la pantalla funciona igual, sin memoria. La limpieza necesita una entrada pública angosta, `@/features/cash/logout-cleanup`, igual que las de catálogo y venta.

### D7. Cortes y dos celulares

- Con `CJ-E10`, la revisión queda bloqueada con los mismos datos y dos botones: "Reintentar" e "Ir a la caja".
- Si la persona recarga y el cierre había entrado, `/caja/cerrar` ya no encuentra una caja abierta: lo dice, y ofrece el resumen si puede verlo.
- **Trampa de Next**: `revalidatePath` dentro de la acción vuelve a dibujar la página actual, que ya no tiene caja abierta. Lo que decide a dónde ir vive en un componente que sobrevive a ese cambio, como el aviso de `CashView`. La página no hace `redirect` por su cuenta: competiría con el paso al resumen.
- Se pasa al resumen con `replace`: "atrás" no vuelve al conteo.

### D8. El resumen

Sale solo de lo congelado: `cash_sessions`, `closing_snapshot`, `cash_session_method_totals` y los movimientos de esa sesión, que ya no cambian. El `closing_snapshot` se valida con Zod. No se recalcula nada.

- Primero la respuesta: "Faltan $ 300", "Sobran $ 300" o "La caja cerró justa". Después esperado, contado, nota, quién abrió y quién cerró.
- Si el esperado dio negativo, lo explica. Acá lo lee cualquiera que vea el resumen, porque la caja ya cerró.
- Los medios sin cobros ni monto declarado no se listan. Los declarados muestran su diferencia.
- **Quién lo ve**: `owner`, `manager` y quien cerró. A los demás, el 404 uniforme. Lo decide la app: por la API, un empleado del local ya puede leer una caja cerrada (C-14, C-17). No es una barrera de seguridad, y cerrarlo ahí sería otra decisión.
- Con la caja cerrada, "Caja" ofrece "Ver el resumen del último cierre" a quien puede verlo.

### D9. Imprimir

`window.print()` y estilos `print:` de Tailwind: el marco y los botones no salen, y el detalle sale desplegado. Sin `@page`: el ticket de 80 mm es de C-24, y una regla global los mezclaría. Se prueba emulando la impresión en Playwright. No se asume que haya impresora (SU-12).

### D10. Cambio de turno

El resumen termina con "Cerrar sesión", el botón que ya existe (`LogoutButton`), con su aviso de venta sin cobrar. Lo pone la página, no `features/cash`. No se cierra solo: quien cierra puede ser el dueño, que sigue trabajando.

### D11. Efectivo negativo (P1)

Con `expected_cash < 0`, la tarjeta "Debería haber en el cajón" suma:

> **La cuenta da menos de $ 0.** En un cajón no puede haber plata negativa. Fijate si la caja se abrió con más plata de la que se anotó, si falta cargar un aporte o si hay un movimiento mal cargado.

- Se dibuja solo en la variante del DTO que ya trae el esperado. Para el `employee` no viaja ni el aviso ni una marca: sería una pista antes de contar (DD-40).
- Es un aviso sobre el estado de la caja. **Sigue sin haber** aviso al cargar un retiro o un gasto, para ningún rol, como fija `cash-screen`.
- No frena nada: ni vender, ni cargar, ni cerrar.

### D12. Abrir la caja con una pregunta (P2)

Con un cierre contado anterior:

> En el último cierre (hoy 14:05) se contaron **$ 12.700**. Contá la plata del cajón. ¿Hay lo mismo?
> **[Sí, hay $ 12.700]**  **[No, hay otra cantidad]**

"Sí" abre con ese monto: un toque, como hoy. "No" muestra el campo **vacío**, con la diferencia entre turnos mientras se escribe. Sin cierre contado anterior queda como hoy. `openCashSession` y la base no cambian: RN-CJ-03 sigue proponiendo el monto.

No impide mentir. Cambia un "aceptar" por una respuesta.

### D13. Movimiento sin confirmar y caja cerrada (pendiente de C-22)

Hoy el aviso manda a mirar una lista que ya no está. Si después de refrescar la caja está cerrada, dice: "No pudimos confirmar si se guardó, y la caja ya se cerró. Si no llegó a entrar, no quedó en ese cierre", con el enlace al resumen para quien puede verlo. Para los demás: "Pedile al dueño o al encargado que lo mire en el resumen".

### D14. Decir que el movimiento se guardó

Al guardar, la pantalla dice "Gasto de $ 1.500,00 guardado", con el tipo y el monto que se enviaron. Sin esa confirmación, el cajero puede cargarlo otra vez y la caja no cierra.

- **Dónde**: justo arriba de los cuatro botones de movimientos, que es donde vuelve el foco, y se desplaza hasta quedar a la vista. No arriba de todo, donde están los demás avisos: a 360 × 640 px puede quedar fuera de la pantalla.
- **Cuánto dura**: hasta abrir otra hoja, anular un movimiento o descartarla. Sin reloj: quien está atendiendo puede mirar tarde.
- **Lector de pantalla**: una región `role="status"` que ya está en la página. El texto se escribe con la hoja cerrada, porque mientras está abierta el resto queda oculto para el lector. Al borrarse entre una carga y otra, dos gastos iguales se anuncian las dos veces.
- **Vive en `CashView`**, no en la caja abierta: un reintento puede confirmar un movimiento cuando la caja ya se cerró. En ese caso se muestra igual, y aclara que quedó en la caja que se cerró.

**Convive con D13 sin mezclarse**: la confirmación sale solo con un éxito del servidor. Con `CJ-E10`, con `CJ-E04` o al cerrar la hoja sin confirmar no aparece, y la anterior ya se borró al abrir esa hoja. Nunca se ven juntos "guardado" y "no pudimos confirmar". Si el reintento sale bien, la confirmación es la normal.

*Alternativa*: un cartel flotante que se va solo. Se descarta: suma una dependencia, puede tapar botones y desaparece antes de que lo lean.

### Entregas a otros changes

- **C-20**: una venta que quedó sin confirmar en un aparato no se ve desde el cierre. Si entra después, va a la caja nueva (DD-41).
- **C-24**: el marco ya no sale al imprimir. C-24 define su propio tamaño de papel.
- **C-54**: el historial enlaza a `/caja/cierre/[sessionId]`. Suma el cierre forzado (sin contado) y corregir lo declarado después.

### Correcciones propuestas a la KB

Se aplican en la tarea 0.3, con la aprobación del diseño:

- `13` §5.4: declarar otros medios va junto con la revisión; §10: `CJ-E10` incluye el cierre.
- `13` §5.2 y `05` RN-CJ-03: la apertura pregunta si hay lo mismo (P2).
- `13` §5.3: aviso de efectivo negativo (P1).
- `05` RN-ES-11: el `employee` ve el resumen de la caja que cerró él.
- `07` F-08: el resumen tiene su página, y el caso de otra persona que cerró antes.
- `09`: una decisión nueva con las respuestas (el número que siga; DD-44 ya está tomado en el PR de C-20).

## Risks / Trade-offs

- [Se vende en otro celular mientras se cuenta] → La base cuenta esa venta y el conteo no coincide. La pantalla lo pide antes; no se frena ninguna venta.
- [Un conteo mal escrito y con nota queda para siempre] → El paso de revisar muestra el total y avisa que no se reabre.
- [El dueño vio el esperado antes de contar] → Es quien controla. Quien se cuida del número servido es el empleado.
- [Quien cierra puede no ser quien vendió] → El resumen dice quién abrió y quién cerró; no reparte la diferencia entre personas.
- [El conteo queda en el dispositivo] → Solo en esa pestaña, sin la nota, y se borra al cerrar la caja o la sesión.
- [Dos changes tocan `CHANGES.md` y la KB a la vez] → Esta propuesta no los toca. Se actualizan en el apply, con C-19 y C-20 ya mergeados.

## Migration Plan

1. Mergear esta propuesta con el diseño aprobado.
2. Implementar en una rama desde `main`. Sin migraciones: la app nueva funciona con la base de hoy.
3. El CEO la prueba en su celular antes del merge.
4. Volver atrás: revertir la app. Las cajas ya cerradas quedan bien guardadas.

## Open Questions

Ninguna abierta. El CEO aprobó el diseño el 2026-12-29, en el chat de esta sesión: "Dale con las A". P1 = A y P2 = A.

Cómo se plantearon:

**P1. La cuenta de la caja dio −$ 11.600 y la pantalla no lo explica. ¿Qué hacemos?**

- **A (recomendada): un aviso solo para el dueño y el encargado** (D11). Lo ve quien puede arreglarlo. El empleado no recibe ninguna pista antes de contar.
- **B: el aviso para todos.** El empleado puede avisar antes, pero se entera de que la cuenta está mal y pierde sentido contar a ciegas.
- **C: dejarlo como está.** No cuesta nada, pero el dueño ve un número imposible y puede pensar que Vendí anda mal.

**P2. Al abrir, el monto del último cierre ya viene escrito. Eso invita a tocar "Abrir" sin contar. ¿Qué hacemos?**

- **A (recomendada): preguntar "¿Hay lo mismo?"** (D12), con "Sí, hay $ 12.700" o "No, hay otra cantidad". Es igual de rápido y obliga a contestar. No impide que alguien diga que sí sin contar.
- **B: campo vacío y sin mostrar el monto anterior.** Es lo más estricto: hay que contar para escribir algo. Es más lento en cada apertura, y quien abre se entera después de que no coincide.
- **C: dejarlo como está y mirarlo en el piloto.** No cuesta nada ahora, pero si nadie cuenta al abrir, un faltante de un turno aparece en el siguiente.
