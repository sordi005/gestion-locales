> Governance **ALTO** (plata): diseño aprobado (0.1); el merge del código necesita otro "dale" del fundador. **Orden: C-17 se aplica y se archiva antes que C-16.** Strict TDD: cada "RED" escribe primero el test y lo ve fallar **por la razón correcta**; "GREEN" escribe lo mínimo; después se triangulan los escenarios del spec que falten y se ordena con los tests en verde.
>
> Reglas: plata en centavos enteros y `numeric(14,2)`; códigos de dominio en el `hint`; `revoke`/`grant` explícitos en cada función; nada de textos de la base ni datos personales en respuestas o logs. Base local compartida: avisar antes de `supabase db reset` o pgTAP, y arrancar Supabase solo desde la carpeta principal. `pnpm` no arranca en las worktrees: usar `node_modules/.bin/`. Commit `wip(C-16): …` al terminar cada sección. Skills: `supabase`, `supabase-postgres-best-practices`, `vitest`, `playwright-best-practices`.

## 0. Aprobación y punto de partida

- [x] 0.1 **[CHECKPOINT — fundador]** Mostrarle el "Resumen para el fundador" de `design.md` con P1, P2 y P3, y esperar su OK.
  - 2026-12-16, respuesta textual del fundador: "si el ingeniero lo aprueba si". Aprobado por delegación: el Ing. Kioscos que coordina aprobó el diseño sobre el commit 7c5c958, con dos ajustes técnicos que no cambian reglas de negocio (arnés de C-17 para las carreras y nombres con esquema en `SET CONSTRAINTS`).
  - P1: misma venta reenviada con otro contenido → se avisa con el número de la registrada (`VT-E12`) y no se toca.
  - P2: caja cerrada durante el cobro → la venta entra en la caja nueva.
  - P3: más de 10 minutos de diferencia → hora del servidor, guardando también la del celular.
- [x] 0.2 Mirar qué está en marcha. Confirmar que están mergeados el PR de esta propuesta y el archivo de C-17, y que existen `close_cash_session` y `test:db:race`. Si C-17 no está, PARAR.
- [x] 0.3 Actualizar la KB con lo aprobado: 13 §2.3 (local, contenido distinto, búsqueda repetida, caja nueva), 13 §10 (`VT-E12` a `VT-E14`), 04 §Ventas (`device_sold_at`), 05 RN-OF-01 y RN-OF-02, 07 F-05, y la decisión en 09 como **DD-41** (DD-40 es de C-17).
- [x] 0.4 Medir la red de seguridad (Vitest, pgTAP avisando antes, lint, typecheck) y anotar los números. Si algo falla, PARAR y reportarlo como falla previa.
  - 2026-12-18, sobre `9d77464`: Vitest 6801, pgTAP 2816 (27 archivos), lint y typecheck en verde. El typecheck falló al principio solo porque a `node_modules` le faltaba `pg` (lo sumó C-17): se instaló con el lockfile.

## 1. Catálogo de errores y contrato del payload (Vitest)

- [x] 1.1 Partir de la lista de códigos que dejó C-17: volver a contarla y rehacer sobre ella el delta de `domain-result`. RED → GREEN: `result.test.ts` con esa lista más `VT-E12` a `VT-E14` y `isDomainErrorCode("VT-E14")`; después, los tres códigos y sus mensajes en `result.ts`.
- [x] 1.2 RED → GREEN: `sale-payload.test.ts` acepta los ids del seed y rechaza `"P1"`; pasar `z.uuid()` a `z.guid()`, también en el control de `cashSessionId` de `buildSalePayload` (D11).
- [x] 1.3 RED → GREEN: `withCashSession` (D6): cambia solo la caja, no muta, `RangeError` si el id está mal formado. Exportarla en `features/pos`.
- [x] 1.4 Con los tests actuales en verde como aprobación, extraer la función que convierte un error de forma de Zod en `VT-E03` o `PA-E07`, para usarla en la acción.

## 2. RPC: camino feliz, acceso y hora (pgTAP, `074-register-sale.test.sql`)

- [x] 2.1 RED: firma, `security invoker`, `EXECUTE` solo de `authenticated`; venta combinada de KB 13 §2.3 con su respuesta completa; los tres ejemplos de §3.3; los tres roles; ítem manual; dos ventas en la misma transacción.
- [x] 2.2 GREEN: `supabase migration new register_sale_rpc`; `register_sale` con conversión, datos congelados desde `product_costs`, inserciones y controles diferidos por nombre con esquema (`public.…`), de ida y de vuelta (D1, D4, D8, D10).
- [x] 2.3 TRIANGULAR: extremos de montos y cantidades; `12.5` rechazado; $ 19,99 × 1,5 kg; datos congelados tras cambiar el producto; precio de lista distinto; `set_at_sale` sin precio de lista; stock negativo.
- [x] 2.4 RED → GREEN: columna `device_sold_at` con su `GRANT INSERT`, bordes de ±10 minutos y `sold_at` igual en las líneas (D7). Ajustar en `071` la lista de columnas que `authenticated` puede insertar.
- [x] 2.5 RED → GREEN: caja cerrada (`VT-E06`), caja de otro local, de otro comercio e inexistente (`VT-E01`), comercio suspendido (`42501`), `anon` y `service_role` (D6).

## 3. RPC: rechazos con código (pgTAP)

- [x] 3.1 RED: tabla de casos entre marcas (payload inválido → código) para `VT-E02`, `VT-E03`, `VT-E04`, `VT-E07` y `PA-E01` a `PA-E07`; en cada caso, el `hint`, el detalle y que no quedó nada guardado ni se gastó un número. Sumar casos con dos problemas a la vez (total y pagos).
- [x] 3.2 GREEN: validaciones en el orden de `checkSalePayload`, con `detail` JSON (D1, D8, D9).
- [x] 3.3 RED → GREEN: lo que solo sabe la base: `VT-E05` (inactivo, inexistente, ajeno), fracción en un producto por unidad, `catalog` sin precio de lista, medio de otro comercio, descripción con solo caracteres invisibles.
- [x] 3.4 RED → GREEN (Vitest): la misma tabla contra `checkSalePayload`, y el test de `tests/tooling` que compara las dos copias. Ver el RED con un caso alterado.

## 4. RPC: reintentos (pgTAP)

- [x] 4.1 RED: mismo payload dos veces; caja cerrada, producto y medio desactivados después; reintento con otra caja; venta anulada (armada como `postgres`).
- [x] 4.2 GREEN: `private.find_registered_sale`, llamada antes de cualquier control (D2).
- [x] 4.3 RED: contenido distinto, campo por campo (total, línea, cantidad, precio, origen, descripción, medio, monto, recibido, referencia, local); diferencias que no cuentan; `id` ajeno sin detalle.
- [x] 4.4 GREEN: comparación y `VT-E12` (D3).
- [x] 4.5 GREEN: bloque `exception` alrededor del `INSERT` de `sales`, con la segunda búsqueda ante choque de clave o `VT-E06`. Su RED son 5.1 y 5.2.

## 5. Simultáneos de verdad

- [x] 5.1 RED → GREEN (Playwright, proyecto `api`, `register-sale.api.spec.ts`, tenant descartable): 8 llamadas en paralelo con el mismo payload → una venta y un número; 8 ventas distintas en paralelo → números seguidos. Verlo fallar sin el bloque de 4.5.
- [x] 5.2 RED → GREEN (arnés de C-17, `tests/db/`, `test:db:race`): el reintento espera al primer envío y devuelve su venta; si el primero se cancela, el segundo registra con ese número; y el reintento contra `close_cash_session`, frenado con la fila de la caja (D12), devuelve la venta y no `VT-E06`. Ver fallar este último sin la segunda búsqueda. Correrlo dos veces sin `db reset`: sin datos sueltos.
- [x] 5.3 Medir una venta de 500 líneas y 10 pagos, y anotar el tiempo. Hecho 2026-12-18: 0,25 s en la base local; el reintento, 0,12 s.

## 6. Server Action

- [x] 6.1 Con los tests del catálogo en verde como aprobación, mover `dbErrorLogFields` y su lectura segura a `shared`.
- [x] 6.2 RED → GREEN: `mapRegisterSaleError` con la tabla de D9, incluidos `hint` raro, detalle que no es JSON y clave no permitida.
- [x] 6.3 RED: `registerSale` con Supabase simulado: orden de los pasos, forma inválida y total manipulado sin llamar a la RPC, `PA-E05` y `PA-E06` que sí la llaman, falla al leer los medios, red caída y respuesta inválida (`VT-E13`), y "Marta" ausente de la respuesta y del log.
- [x] 6.4 GREEN: `queries.ts`, `actions.ts` y el tipo `RegisteredSale`. Tipos regenerados; `route-guards` y los límites de arquitectura en verde.

## 7. Cierre

- [x] 7.1 `db reset` desde cero (avisando), pgTAP completo, guardias de `001`, tipos sin diferencias y `supabase db advisors` sin avisos nuevos. Hecho 2026-12-18: pgTAP 2988/2988 (28 archivos), tipos sin diff, advisors solo en el esquema `tests`.
- [x] 7.2 Vitest, lint, typecheck, build, `check:client-bundle`, `test:db:race` y el proyecto `api` de Playwright en verde; anotar los números. Hecho 2026-12-18: Vitest 254 archivos y 6905 tests, `test:db:race` 15/15 dos veces seguidas sin datos sueltos, Playwright `api` 64/64, lint, typecheck, build y bundle en verde.
- [x] 7.3 Actualizar `CHANGES.md`: estado de C-16 y las "Entregas a otros changes" en C-17, C-18, C-19, C-20 y C-34. Sumar el control nuevo a la regla 11 de `AGENTS.md`.
- [ ] 7.4 Commits `feat(C-16): …`, PR con el CI en verde y el "dale" del fundador antes de mergear (ALTO).
