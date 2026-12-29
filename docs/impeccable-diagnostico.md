# Diagnóstico de Vender y Caja con Impeccable (29/12/2026)

Una sola pasada de `critique` (Impeccable 4.13.22) sobre Vender (C-19) y Caja (C-22). **No se cambió ninguna pantalla.** Son sugerencias: cada una se decide en su change.

**Cómo se hizo:** código en `8f854bf`, y las dos pantallas abiertas con el usuario demo dueño de Norte a 375×812 y 360×640, sin guardar ventas ni movimientos. Fue una sola revisión, no las dos independientes que propone la herramienta. El escáner automático no encontró nada.

**Sin probar:** la cámara real, la pantalla en PC, el uso como empleado y guardar un movimiento de verdad (el hallazgo 3 sale del código).

## Los 5 hallazgos

| # | Pantalla | Problema | Por qué le importa a un kiosquero | Change |
|---|---|---|---|---|
| 1 | Vender, celular | Cada producto ocupa 97 px: a 360×640 entran unos 3. La lista arranca a 327 px y el total fijo, a 466. Con la cámara abierta (unos 185 px, calculado) la lista queda abajo del total. El aviso dice "Leído: 7799…", no el nombre | Escanea varias cosas seguidas y no ve si entró la correcta | C-21 |
| 2 | Vender | El tacho quita el producto al instante, sin "Deshacer". En cambio, restar la última unidad sí pregunta | Un toque de más con el cliente enfrente obliga a buscar y cargar de nuevo; si no lo nota, cobra de menos | C-21 |
| 3 | Caja | Al guardar un gasto o un retiro, la hoja se cierra sin decir "Guardado". La lista donde aparece arranca a 852 px, fuera de la pantalla | Duda si quedó y puede cargarlo dos veces; después la caja no cierra | C-23 |
| 4 | Vender y Caja | No se ve la marca: los botones principales son negros y la letra es Geist, no el azul `#2554c7` e Inter de `marca/vendi/uso.md`. En Vender, "Escanear con la cámara" y "Cobrar" son dos botones negros iguales | El ojo no va derecho a "Cobrar", y en la demo la app no se reconoce como Vendí | C-20 |
| 5 | Vender | Con la venta vacía, "Cobrar" se ve listo para usar con $ 0,00 al lado, mientras "Cancelar venta" aparece apagado. Recién al tocarlo avisa que no hay productos | El empleado nuevo toca algo que no hace nada y cree que falló | C-20 |

Dónde mirar: 1 y 2, `src/features/pos/sale-screen/sale-lines.tsx` y `domain/sale-state.ts` (`remove_line`); 3, `src/features/cash/components/cash-view.tsx` (`onSaved`); 4, `src/app/globals.css` (`--primary`) y `src/app/layout.tsx`; 5, `sale-screen.tsx` (`SaleTotal`).

El 4 toca estilos compartidos: cambia toda la app, no solo el cobro.

## Descartado por la marca

- Cambiar Inter por "gastada" (es una regla de la herramienta): Inter es la letra de Vendí.
- `bolder`, `colorize` y `overdrive` no se usan en este proyecto.

## Dónde quedó la herramienta

**No está en `main`.** Son decenas de archivos de terceros y sus ayudantes se cargarían en todas las sesiones. Quedó en la rama `chore/impeccable-diagnostico`, sin mergear, para la repasada de pantallas (DD-44): `.claude/skills/impeccable/`, `.claude/agents/impeccable-*.md`, `.impeccable/config.json` (telemetría, actualizaciones y hook apagados) y una línea en `.gitattributes`. **No borrar esa rama.**

**Fuera del repo**, en la PC de Santiago: `~/.impeccable/bin/` (el programa `0.1.57/impeccable.exe`, `.verified` y `.engine-announced`) y la caché de npm. Para sacarla, borrar esa carpeta.
