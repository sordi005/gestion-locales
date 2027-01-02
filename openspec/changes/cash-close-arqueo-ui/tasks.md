> Governance **ALTO** (plata): no se escribe código sin el "dale" del CEO al diseño (0.1), y el merge del código necesita otro "dale", después de probarlo en su celular. Strict TDD: cada "RED" escribe primero el test y lo ve fallar **por la razón correcta**; "GREEN" escribe lo mínimo; después se triangulan los escenarios del spec que falten.
>
> Reglas: centavos enteros en TS; Zod antes de la base; guarda del local en cada página y acción; ni el esperado ni la diferencia salen del servidor antes de cerrar; logs sin montos, notas ni nombres. No tocar `src/features/pos`. Base local compartida: avisar antes de `supabase db reset`, pgTAP o Playwright, y arrancar Supabase solo desde la carpeta principal. `pnpm` puede fallar en las worktrees: usar `node_modules/.bin/`. Commit `wip(C-23): …` al terminar cada sección. Skills: `shadcn`, `vitest`, `playwright-best-practices`.

## 0. Aprobación y punto de partida

- [x] 0.1 **[CHECKPOINT — CEO]** "Dale" al "Resumen para el CEO" de `design.md` y respuestas a P1 (efectivo negativo) y P2 (monto al abrir). Anotar el texto literal.
  - 2026-12-29, textual, en el chat de la sesión de la propuesta: "Dale con las A". P1 = A: aviso de efectivo negativo solo para el dueño y el encargado. P2 = A: al abrir se pregunta si hay lo mismo. No cubre el merge del código.
- [x] 0.2 Mirar qué está en marcha (`git worktree list`, `git branch -a`, `gh pr list --state all`, `openspec list`) y rehacer los deltas si `cash-screen` o `domain-result` cambiaron en `main`.
- [x] 0.3 Aplicar las "Correcciones propuestas a la KB", registrar las respuestas como decisión nueva y actualizar C-23 en `CHANGES.md`. Si P1 o P2 no salieron con la opción A, ajustar spec, design y tareas antes de escribir código.
- [x] 0.4 Medir la red de seguridad (Vitest, lint, typecheck) y anotar los números. Si algo falla, PARAR y reportarlo como falla previa.
  - 2026-12-29, en `4d55e6e`: 7.439 pruebas de Vitest, lint y typecheck en verde. `invite-member.test.tsx` pasó el límite de 5 s una vez, con todo corriendo a la vez; aislado pasa (21 de 21).

## 1. Reglas puras

- [x] 1.1 RED → GREEN: lista de billetes y armado del detalle en el dominio de caja, con el total de `countDetailTotalCents`; cantidades vacías, 0, negativas y fuera de rango.
- [x] 1.2 RED → GREEN: esquema Zod de `closeCashSession`, con cada borde del spec: detalle que no suma lo contado, declarado vacío y en $0, nota de 200 y 201 caracteres.
- [x] 1.3 RED → GREEN: conversión a los parámetros de la RPC, exacta al centavo en el borde de `numeric(14,2)`.
- [x] 1.4 RED → GREEN: quién puede ver un resumen (`owner`, `manager`, quien cerró) y texto del resultado (falta, sobra, justa).
- [x] 1.5 RED → GREEN: `CJ-E10` y su significado con el cierre. Un `CJ-E05` traducido no lleva montos ni signo.

## 2. Lecturas del servidor

- [x] 2.1 RED → GREEN: datos de la página de cierre: sesión abierta y medios que no son efectivo, activos o con cobros, solo con id y nombre. No consulta `cash_session_balances` para ningún rol, y el DTO no lleva montos.
- [x] 2.2 RED → GREEN: resumen desde lo congelado, con el `closing_snapshot` validado con Zod, nombres no visibles y hora del local. Sesión abierta, ajena, inexistente o sin permiso → `null`.
- [x] 2.3 RED → GREEN: el último cierre de `getCashScreen` suma el id del resumen solo para quien puede verlo.

## 3. Server Action

- [x] 3.1 RED → GREEN: `closeCashSession`, con cada fila de la tabla de D4.
- [x] 3.2 RED → GREEN: `CJ-E04` propio con el mismo contado, propio con otro, de otra persona y de una sesión de otro local.
- [x] 3.3 RED → GREEN: la respuesta exitosa no contiene la fila de la RPC; suspendida no llama a la base; el log no lleva datos. `tests/tooling/route-guards.test.ts` en verde, sin excepciones nuevas.

## 4. Pantalla de cierre

- [x] 4.1 RED → GREEN (Testing Library): contar el total y por billetes, cambiar de modo, campo vacío y $0.
- [x] 4.2 RED → GREEN: revisar, otros medios cerrado por defecto, "Contar de nuevo" sin perder nada.
- [x] 4.3 RED → GREEN: `CJ-E05` con sus dos salidas; la nota aparece recién ahí.
- [x] 4.4 RED → GREEN: envío único, bloqueo con `CJ-E10`, reintento y "ya la cerró otra persona".
- [x] 4.5 RED → GREEN: conteo guardado por persona y sesión, sin la nota; `sessionStorage` roto; limpieza al cerrar la caja y al cerrar sesión (`cash/logout-cleanup`, con su entrada en ESLint y su test de que es angosta).
- [x] 4.6 Página `/caja/cerrar` con su guarda. Probar que `revalidatePath` no desmonta el paso al resumen (D7).

## 5. Resumen e impresión

- [x] 5.1 RED → GREEN: componente del resumen: falta, sobra, justa, esperado negativo, declarados, anulados tachados y sin nota.
- [x] 5.2 Página `/caja/cierre/[sessionId]` con su guarda, 404 uniforme y "Cerrar sesión".
- [x] 5.3 RED → GREEN: clases de impresión en el marco y en el resumen.

## 6. Cambios en la pantalla de caja

- [x] 6.1 RED → GREEN: "Cerrar la caja" en la caja en vivo y en el aviso de caja olvidada; enlace al último resumen. Ajustar el E2E de C-22 que comprueba que ese botón no está.
- [x] 6.2 RED → GREEN (según P1): aviso de efectivo negativo para `owner` y `manager`; en $0 no aparece; el DTO del `employee` no trae ninguna marca.
- [x] 6.3 RED → GREEN (según P2): apertura con la pregunta. Ajustar los tests de Vitest y Playwright que abren la caja.
- [x] 6.4 RED → GREEN: aviso de movimiento o anulación sin confirmar cuando la caja ya se cerró (D13).
- [x] 6.5 RED → GREEN: confirmación al guardar (D14): cada tipo con su monto, dos iguales seguidas, reintento exitoso con la caja abierta y ya cerrada; ausente con `CJ-E10`, `CJ-E04` y al cerrar sin confirmar; se borra al abrir otra hoja.

## 7. De punta a punta (Playwright, con tenants descartables)

- [x] 7.1 PC solo teclado: turno de 13 §6.2, cierre con −$300, nota y resumen; y un cierre sin diferencia.
- [x] 7.2 A ciegas: con montos únicos, ni el HTML, ni los datos de React, ni la respuesta de la acción traen el esperado o la diferencia antes de cerrar, para `employee` y `owner`. Control: el resumen sí los trae.
- [x] 7.3 Dos navegadores cierran a la vez, y una venta rechazada con `VT-E06` después del cierre.
- [x] 7.4 Corte de red después de guardar: reintento y recarga terminan en el mismo resumen.
- [x] 7.5 Resumen por rol, incluido el 404 de otro empleado y de otro comercio; caja olvidada que se cierra y deja abrir otra.
- [x] 7.6 Celular a 375 × 812 px, con cada control de 44 px o más, y vista de impresión emulada.
- [x] 7.7 Celular a 360 × 640 px con varios movimientos cargados: al guardar, la confirmación queda entera dentro de la pantalla, sin desplazarse ni quedar tapada por la barra inferior.

## 8. Cierre del change

- [ ] 8.1 `openspec validate cash-close-arqueo-ui --strict`, Vitest, Playwright, lint, typecheck, build y `check:client-bundle`.
- [x] 8.2 Revisión con dos jueces (`judgment-day`), con foco en lo que llega al navegador antes de cerrar y en los reintentos.
- [ ] 8.3 PR con la explicación en simple. **[CHECKPOINT — CEO]** Prueba en su celular, como empleado y como dueño: cargar un gasto y ver que dice que se guardó, cerrar con diferencia, cerrar justo, ver el resumen y volver a abrir. Esperar su "dale".
- [ ] 8.4 Después del merge: comprobar staging, actualizar `CHANGES.md` (estado y notas para C-20, C-24 y C-54), archivar el change y actualizar la ficha en `cepa-hq`.
