# Tablero de negocio — qué falta para el Día 1

> Actualizado: 2026-12-01 · Lo mantiene el responsable de negocio. Fuente: `knowledge-base/10_preguntas_abiertas.md` y `knowledge-base/12_piloto_y_etapas.md` §3.
> Ordenado por lo que más frena. "Kioscos" = se responde en las visitas con la [guía de visitas](https://claude.ai/artifact/Qym6MX5sew5D3pNQhHAGAr) (copia en `docs/negocio/guia-visitas.md`).

**Lo único urgente esta semana: que Santiago visite de 8 a 10 kioscos.** Con esas visitas se responden 9 de las 14 cosas de esta lista, entre ellas las 3 que hoy frenan la caja y las ventas.

**Actualización (2026-12-11): se levanta el "todo quieto".** Santiago da por respondidas PQ-03, PQ-04 y PQ-05 con la primera ronda de visitas, y decide dejar el fiado fuera del sistema (DD-35, DD-36). Los pilotos (PQ-09) se buscan en una segunda ronda, con la venta y la caja andando. Quedan abiertas PQ-06, PQ-07, PQ-15, PQ-16, PQ-17 y el acuerdo del piloto (PQ-18 + PQ-25).

**Decisión anterior de Santiago (2026-12-01): "todo quieto".** No se abre ningún change nuevo, ni siquiera los que no dependen de las visitas, hasta tener las respuestas de PQ-05, PQ-02, PQ-04 y PQ-09. Solo se termina C-07, que ya estaba en marcha. Según el ingeniero principal, cada semana sin visitas corre el Día 1 casi una semana (desde la caja quedan de 5 a 7 semanas de trabajo).

## 1. Frena el sistema hoy

| # | Qué falta | Quién lo resuelve | Qué frena | Próximo paso |
|---|---|---|---|---|
| 1 | **PQ-05** Turnos, caja y usuarios: cuántos turnos, si cuentan la plata al cambiar, quién la retira, un cajón o más, si cada empleado tiene email, qué no debe ver el empleado | Kioscos (bloque A de la guía) | C-14 caja, C-15 ventas, C-22/C-23 pantallas de caja (G-5) | Visitas |
| 2 | **PQ-02** Fiado: si lo dan, a cuántos clientes y cómo lo anotan | Kioscos responden; Santiago decide si entra en el piloto (con el ingeniero principal) | **No se puede proponer C-15** sin esta respuesta | Visitas (bloque B) y después decisión |
| 3 | **PQ-04** Medios de pago reales y quién controla las transferencias y los QR | Kioscos (bloque C) | C-15, C-20 cobro, C-26 configuración (G-5) | Visitas |
| 4 | **PQ-09** Pilotos elegidos y fecha de arranque | Santiago, con la tabla de puntaje de la guía | Todo el cronograma del piloto (G-2) | Visitas → puntuar → 3 pilotos y 2 de reserva |

## 2. Hace falta antes del Día 1, pero no frena hoy

| # | Qué falta | Quién lo resuelve | Qué frena | Próximo paso |
|---|---|---|---|---|
| 5 | **PQ-06** Validar las propuestas del lead técnico: venta rápida, ventas que se anulan y no se editan, efectivo con vuelto, aumento de precios por % | Santiago (pasa antes por el ingeniero principal) | C-18/C-25 anulación, C-20, C-26, C-52 (G-6) | Decidirla de a una, con escenas de kiosco |
| 6 | **PQ-03 (resto)** Impresora, celular propio o del kiosco, cómo anda internet | Kioscos (bloque D) | C-24 comprobante, C-21 celular; elección del piloto (G-3) | Visitas |
| 7 | **PQ-07** ¿El cajero anula su propia venta en los primeros 10 minutos o llama al dueño? | Santiago con los kioscos (bloque E) | C-18/C-25 anulación | Visitas, después decisión |
| 8 | **PQ-15** Cierre de caja: ¿el empleado cuenta sin saber cuánto debería haber? | Kioscos (bloque E) | C-22/C-23 | Visitas |
| 9 | **PQ-18 + PQ-25** Acuerdo del piloto: datos, confidencialidad, "no factura", qué pasa con los datos al terminar | Borrador: responsable de negocio. Revisión: abogado o contador | Firmar antes del Día 1 (G-7) | Armar el borrador mientras Santiago visita |
| 10 | **PQ-08** Lista de productos: Excel o papel, con precio, con costo, cuántos | Kioscos (bloque D) | C-27 a C-29 importación (se pueden postergar) (G-4) | Visitas |
| 11 | **G-8** Contratar Supabase Pro y Vercel Pro (ya decidido, DD-32) | Santiago | Producción con backups el Día 1 | Contratar cuando haya fecha de arranque |

## 3. Puede esperar al mes del piloto

| # | Qué falta | Quién lo resuelve | Para cuándo |
|---|---|---|---|
| 12 | **PQ-17** Precio después del piloto | Santiago (pasa antes por el ingeniero principal: costos de infraestructura y soporte) | Reunión de cierre, días 31 a 35. Los kioscos lo van a preguntar: la guía ya tiene la respuesta honesta |
| 13 | ~~PQ-16 Nombre del producto~~ **Rindo, nombre de trabajo (DD-47; antes Vendí, DD-37)** | Santiago | Falta confirmar el nombre definitivo, elegir su dominio (`vendikiosco.com.ar` y `vendicaja.com.ar` eran para el nombre anterior) y registrar la marca en INPI (antes de cobrar) |
| 14 | PQ-10 factura, PQ-11 descuentos, PQ-12 productos por peso, PQ-13 redondeo, PQ-20 avisos de vencimiento, PQ-26 compra por caja y venta por unidad | Kioscos (bloque E) y Santiago | Semana 1 del piloto o cuando se proponga el change que los usa |

Ya resuelto, no se vuelve a preguntar: venta sin conexión (DD-31, G-1), planes pagos (DD-32), el celular como entrada principal (DD-33), base de productos compartida (DD-34).

## Registro de visitas

| Fecha | Kioscos visitados | Charlas completas | Interés caliente | PQ respondidas |
|---|---|---|---|---|
| 2026-12-03 | 3 | 3 | 1 (y 1 tibio) | Ninguna cerrada todavía: son solo señales (ver abajo) |

**Primeras señales (3 kioscos, no alcanzan para cerrar ninguna PQ):**
- PQ-05: 2 o 3 turnos por día, de 2 a 4 empleados. Dos kioscos cuentan la plata en cada cambio de turno y uno solo al final del día.
- PQ-02: dos de tres dan fiado, a unos 3 o 4 clientes cada uno.
- PQ-04: efectivo y Mercado Pago en todos; dos usan "todos los medios".
- PQ-03: uno tiene PC y lector de códigos, con un sistema viejo en el que cargan los productos a mano; el más interesado (interés caliente) dice que puede conseguir una PC. Todos tienen wifi.
- PQ-08: lista de productos sin dato claro todavía.

**Seguimiento por WhatsApp:** se mandó a los 3 el 2026-12-04. Al 2026-12-09 ninguno dijo que sí y el de interés caliente no respondió. Aprendizaje: el interés en el mostrador no es compromiso. Hay que pedir el sí en la misma visita y volver en persona, no solo por WhatsApp.
