# 07 — Flujos Principales

Flujos de punta a punta. Notación: **UI** = PWA (Client Component) · **LC** = caché local (IndexedDB) · **SA** = Server Action · **RSC** = Server Component · **DB** = Postgres con RLS · **ST** = Supabase Storage · **AUTH** = Supabase Auth.

| # | Flujo | Actor | Prioridad |
|---|---|---|---|
| F-01 | Alta de un cliente (visita de configuración) | super-admin | D1 |
| F-02 | Sesión y contexto de tenant | todos | D1 |
| F-03 | Escaneo y alta rápida de un producto | cajero / empleado | D1 |
| F-04 | Apertura de caja | cajero | D1 |
| F-05 | Venta en el mostrador con pagos combinados | cajero | D1 |
| F-06 | Anulación de una venta | encargado / cajero (ventana) | D1 |
| F-07 | Movimiento de caja | cajero | D1 |
| F-08 | Cierre de caja con arqueo | cajero | D1 |
| F-09 | Ingreso de mercadería con vencimientos (y pago desde caja) | empleado | D1 |
| F-10 | Revisión de vencimientos | empleado / encargado | D1 |
| F-11 | Registro de merma | empleado | D1 |
| F-12 | Conteo (inicial con lotes de apertura / parcial / final) | encargado + equipo | D1 / D30 |
| F-13 | Importación de catálogo | super-admin / dueño | D1 |
| F-14 | Actualización masiva de precios | dueño | M1 |
| F-15 | Consulta de estadísticas | dueño | M1 |
| F-16 | Venta sin conexión (cola, Etapa 1) | cajero | E1 |

---

## F-01 — Alta de un cliente (visita de configuración)
**Disparador:** el comercio acepta el piloto. **Actor:** super-admin, en persona.

1. En `/admin/organizaciones/nueva` crea la organización (nombre, slug, zona horaria) → RPC `create_organization` genera los medios de pago por defecto. Desde el detalle de la organización agrega sus locales → RPC `create_location` crea la "Caja 1" de cada uno. Las escrituras de tenancy van con la sesión del super-admin (RLS y `audit_events` con su `actor_id`).
2. Invita a cada persona: email, nombre, rol y locales (hace falta al menos un local activo). El servidor decide según el estado de la cuenta:
   - **Cuenta nueva:** se crea la cuenta y se envía la invitación; la persona aparece como "Invitación pendiente".
   - **Cuenta pendiente** (invitada y sin aceptar): se reusa, sin duplicar nada; se entrega una invitación nueva.
   - **Cuenta existente** (ya tiene contraseña, por ejemplo trabaja en otro comercio): no se reinvita; se le suma la membresía y entra con su contraseña de siempre.
   La entrega depende del entorno (`INVITE_DELIVERY`, 08): **email** en local y en CI (y en producción cuando C-36 sume el SMTP propio); **link** en staging (`INVITE_DELIVERY=link`): la pantalla muestra el link a `/auth/confirm` con un botón "Copiar", una sola vez, y el super-admin se lo manda por WhatsApp. Ese link es una llave (quien lo abre primero define la contraseña): no se guarda, no se loguea y no va a la auditoría.
3. **Reenviar invitación** (junto a "Invitación pendiente"): reusa el camino de cuenta pendiente sin crear membresía; manda otro email o muestra un link nuevo. El link nuevo **anula el anterior**. Si la persona ya aceptó, avisa que entra con su contraseña. Queda auditado como `invitations.resent`.
4. **Deshabilitar** / **Reactivar** una persona (con confirmación): cambia `memberships.status`; la persona pierde (o recupera, con el mismo rol y locales) el acceso en su próxima consulta. Auditado por el trigger de tenancy. No hay baja de un solo local ni cambio de rol o locales de una membresía existente (change posterior).
5. Importa el catálogo del comercio (F-13) o, si no hay lista, lo arma escaneando con el equipo.
6. Configura con el dueño: medios de pago que usa (por ejemplo, alias), botones de venta rápida, categorías sin vencimiento (`tracks_expiry = false`) y servicios sin stock.
7. Instala la PWA en el celular (y en la PC si hay); prueba la cámara (y el lector USB si hay).
8. Cada paso queda en `audit_events`.

**Bootstrap del primer super-admin** (una sola vez por proyecto de Supabase, fuera de las migraciones): `scripts/bootstrap-platform-admin.ts --email … --confirm-host <host de NEXT_PUBLIC_SUPABASE_URL>`. `--confirm-host` es la guardia contra correrlo en el proyecto equivocado (sin coincidencia exacta no toca nada). Crea la cuenta (si no existe) con un link de invitación impreso una sola vez e inserta en `platform_admins` de forma idempotente. Lo corre solo el fundador, desde su máquina; nunca en Vercel ni en el CI.

**Errores:** email ya registrado en otra organización → se agrega la membresía sin crear usuario (cuenta existente). Límite de envío del SMTP → configurar un SMTP propio antes de la visita (08, gotchas); en staging se evita con la entrega por link. Link vencido (1 hora en local) → la persona usa "¿Olvidaste tu contraseña?" o el super-admin usa "Reenviar invitación".

## F-02 — Sesión y contexto de tenant
**Disparador:** cualquier request a una ruta protegida.

```
Navegador → middleware/proxy: refresca la sesión (cookies @supabase/ssr)
          → RSC /l/[locationId]/…: createServerClient() con el JWT del usuario
          → DB: SELECT … (RLS: has_location_access(location_id))
          ← filas solo del tenant
```
1. El middleware refresca la sesión y redirige a `/login` si no hay usuario.
2. En el servidor, la identidad se valida con `auth.getUser()` (o `getClaims()`), **nunca con `getSession()`**.
3. El `locationId` de la URL se valida contra las membresías. Sin acceso → `notFound()`.
4. Todas las consultas pasan por RLS. La guarda en la aplicación es para la UX.

**Errores:** membresía deshabilitada → RLS devuelve vacío o rechaza la escritura; la UI muestra "sin acceso" y cierra la sesión.

## F-03 — Escaneo y alta rápida de un producto
**Disparador:** escaneo en cualquier flujo operativo.

1. UI: la cámara del celular decodifica el código, o el lector USB (si hay) escribe dígitos + Enter (la pantalla de venta los capta aunque el foco esté en otro lado, por velocidad de tipeo). Sin código, se busca por nombre o se usa un botón de venta rápida.
2. UI normaliza (`normalizeBarcode`: solo dígitos, variantes con y sin cero a la izquierda).
3. **LC**: busca en la caché local del catálogo. Si no está y hay conexión, confirma contra **DB** (`product_barcodes`), por si la caché está desactualizada.
4. Encontrado → vuelve al flujo de origen.
5. No encontrado → hoja de alta rápida (código precargado; nombre; precio si viene de la venta) → SA `createProduct` → actualiza la caché. Desde la venta, alternativa: "vender como ítem manual".

**Errores:** lectura parcial (dígito verificador inválido en un EAN) → pide re-escanear. Dos usuarios crean el mismo código → la violación de `UNIQUE (organization_id, barcode_norm)` devuelve el producto existente.

## F-04 — Apertura de caja
**Disparador:** inicio de turno o primera venta sin sesión abierta. **Actor:** cajero.

```
UI  /l/[id]/vender → RSC: ¿hay sesión open en la caja del local?
    ├─ sí → pantalla de venta
    └─ no → UI "Abrir caja": "en el último cierre se contaron $X, ¿hay lo mismo?" (DD-46)
            → SA openCashSession(registerId, openingFloat)
              → RPC open_cash_session(): verifica que no haya otra open (índice único parcial);
                guarda previous_session_id, opening_expected, opening_difference
            ← sesión abierta → pantalla de venta
```
**Errores:**
- Hay una sesión abierta de otro turno (olvidada) → la pantalla de caja avisa desde cuándo está abierta y quién la abrió, y que hay que contarla y cerrarla antes de abrir otra; mientras tanto **se puede seguir vendiendo en esa** (DD-43) → F-08, o cierre forzado por `owner`/`manager` (RN-CJ-12).
- Dos dispositivos abren a la vez → el índice único parcial rechaza el segundo, que toma la sesión ya abierta y ve un aviso con quién la abrió y con cuánto (su monto no se guarda).

## F-05 — Venta en el mostrador con pagos combinados
**Disparador:** un cliente quiere comprar. **Actor:** cajero (PC o celular).

```
UI  escanea / busca / botón rápido / ítem manual → línea en el carrito (precio del catálogo en LC)
    carrito persistido en LC a cada cambio, por persona y local (RN-OF-03); id de venta = UUID generado al abrir el carrito;
    corregir, vaciar, recargar o volver del cobro NO lo cambian (DD-42)
UI  "Cobrar" (tecla o botón) → pantalla de cobro:
      total  →  pago 1: Efectivo por el total (por defecto)
             →  [agregar medio] p. ej. Mercado Pago (QR) por $X → efectivo = pendiente
             →  efectivo: recibido $R → vuelto = R − monto efectivo
      pendiente = 0 → "Confirmar"
UI  → si el indicador no está en línea, prueba el servidor: si no contesta, no manda nada y sigue en el cobro
    → guarda el envío completo en LC ANTES de mandarlo (C-20): un reintento o una recarga mandan exactamente lo mismo
UI  → SA registerSale({ id, cash_session_id, sold_at, items[], payments[] })
        → Zod + reglas de dominio (funciones puras: totales, pendiente, vuelto)
        → RPC register_sale(payload)  [transacción única, idempotente por id]
            · si ya existe una venta con ese id → devuelve la existente (reintento); con otro contenido → VT-E12
            · verifica sesión open del local; asigna sale_number (lock de locations)
            · congela precio de lista, costo y base por línea (product_costs)
            · inserta sales + sale_items + payments
            · COMMIT → constraint trigger: ≥1 línea, Σ pagos = total, ≤1 efectivo
      ← { sale_number, vuelto } → UI borra el envío guardado, abre un carrito nuevo y muestra el resumen con el vuelto grande + comprobante (C-24)
```
**Errores:**
- Producto sin precio o en $ 0 → no entra al carrito hasta asignarle precio (RN-PC-01) o venderlo como ítem manual. Si el precio no se pudo guardar, se vende igual con el precio escrito y un aviso.
- Producto desactivado → no entra como producto; se avisa y se ofrece como ítem manual con su nombre y su precio ya puestos; si va por peso, con el importe vacío (DD-42).
- Sesión vencida con una venta cargada → la venta queda guardada y aparece al volver a ingresar. "Cerrar sesión" con una venta cargada → avisa que se pierde y pide confirmar (DD-42).
- Pendiente ≠ 0 → no se puede confirmar. Medio no efectivo por más del pendiente → error de validación.
- Sesión cerrada mientras el carrito estaba abierto (otro dispositivo cerró la caja) → la RPC rechaza; la UI pide abrir caja y reintenta la misma venta (mismo `id`) cambiando solo la caja: entra en la **caja nueva** (DD-41).
- La venta ya se había registrado, se perdió la respuesta y el cajero cambió el carrito → VT-E12: la UI avisa "ya se registró como la N.º X" y lo que faltó se cobra en una venta nueva (DD-41).
- Sin respuesta en 15 segundos, error de red o VT-E13 → la UI dice **"No sabemos si la venta se registró"** y bloquea el carrito; "Reintentar" manda el mismo envío (idempotente; Etapa 0 online-only). Si el segundo intento tampoco responde, se puede **dejarla y empezar otra**, con el aviso de que puede haber quedado registrada (DD-45). Cortes prolongados: cola F-16 en Etapa 1 (DD-31).
- Se recarga o se cierra la app con un envío sin respuesta → al volver a abrir Vender se manda solo una vez más, con su caja original. Sin caja abierta, la pantalla avisa que hay una venta esperando.
- Rechazo después de un envío sin respuesta → no prueba que la venta no exista: la UI lo avisa y conserva el `id` hasta tener una respuesta definitiva.
- Se escanea un producto con el cobro abierto → no entra ni cambia los pagos; se avisa que hay que volver al carrito.
- Stock teórico negativo → no bloquea; queda como inconsistencia (RN-ST-08).

## F-06 — Anulación de una venta
**Disparador:** error de carga o devolución. **Actor:** `owner`/`manager`, o el cajero dentro de la ventana (RN-VT-09).

1. UI: historial de ventas → venta → "Anular" → motivo obligatorio (y opción "anular y rehacer").
2. SA `voidSale(id, reason)` → RPC `void_sale()`: verifica permisos (rol, ventana, sesión), pasa la venta y sus pagos a `voided`, guarda `voided_in_session_id` (sesión abierta en ese momento).
3. Efectos derivados (sin escrituras extra): la venta deja de restar stock en `stock_events`; si su sesión sigue abierta, el esperado de `cash_session_balances` baja solo.
4. Si la sesión de la venta **ya cerró**: la UI informa "anulación posterior al cierre" y, si se devolvió efectivo, ofrece registrar un movimiento `refund` en la sesión abierta (F-07).
5. "Anular y rehacer": abre un carrito nuevo (nuevo `id`) con las mismas líneas para editar y cobrar.
6. Evento en `audit_events`.

**Errores:** el cajero fuera de la ventana o de otra sesión → "Pedile a un encargado". Venta con documento fiscal (Etapa 2) → requiere nota de crédito (RN-VT-11).

## F-07 — Movimiento de caja
**Disparador:** gasto, pago a proveedor, retiro o aporte durante el turno.

1. UI `/l/[id]/caja` → "Movimiento" → tipo → monto → descripción (gasto) / proveedor y compra opcional (pago a proveedor).
   - Si el proveedor no está en la lista, cualquier rol lo agrega ahí mismo escribiendo solo el nombre; se muestran antes los parecidos (DD-43, RN-PR-01).
2. SA `registerCashMovement` → INSERT en `cash_movements` con el `id` generado en el dispositivo (RLS: sesión abierta del local). Un reintento con el mismo `id` no duplica; si no se sabe si se guardó, CJ-E10.
3. El esperado se recalcula en la vista.

**Errores:** sin sesión abierta → pide abrir caja. Anular un movimiento con la sesión cerrada → rechazado (RN-CJ-11).

## F-08 — Cierre de caja con arqueo
**Disparador:** fin del turno. **Actor:** cajero.

```
UI  "Cerrar la caja" (/l/[id]/caja/cerrar) → paso 1: contar (arqueo ciego; ayuda por billetes)
                 → paso 2: revisar lo contado y, opcional, declarar los otros medios
UI  → SA closeCashSession(sessionId, counted, countDetail?, declaredByMethod?, note?)
        → RPC close_cash_session():
            · bloquea la sesión (FOR UPDATE): espera ventas y movimientos en curso
            · expected = private.cash_session_breakdown(session)   (RN-CJ-06)
            · difference = counted − expected; si |difference| > tolerancia y no hay nota
              → CJ-E05 "el conteo no coincide", SIN montos ni signo (DD-40): recontar o nota
            · guarda expected_cash, counted_cash, cash_difference, closing_snapshot
            · inserta cash_session_method_totals (sistema vs. declarado por medio)
            · status = closed, close_kind = counted
      ← resumen: esperado, contado, diferencia, totales por medio, anulaciones del turno
UI  /l/[id]/caja/cierre/[sessionId]: el resumen, imprimible → cerrar sesión de usuario (cambio de turno)
    lo ven owner, manager y quien cerró (RN-ES-11)
```
**Errores:** ventas en vuelo de otro dispositivo → la RPC toma un lock de la sesión; una venta que llega después del cierre es rechazada (o, con la cola sin conexión, entra como `late_sync`, RN-OF-05). Diferencia sin nota → avisa que no coincide y pide recontar o una nota, sin mostrar la diferencia (DD-40). Caja ya cerrada (CJ-E04): si la cerró la misma persona con el mismo contado, era un reintento y se muestra el resumen; si la cerró otra persona, o la misma con otro conteo, se avisa quién la cerró y que este conteo no se guardó. Sin saber si se cerró (CJ-E10) → se reintenta con los mismos datos.

## F-09 — Ingreso de mercadería con vencimientos (y pago desde caja)
**Disparador:** llega mercadería. **Actor:** empleado.

```
UI  → SA createPurchaseDraft(locationId, supplierId?)        → DB purchases(draft)
loop por producto:
UI  escanea (F-03) → cantidad → vencimiento (DDMMAA) → costo
UI  → SA upsertPurchaseItem(...)                              → DB purchase_items
UI  → SA registerPurchase(purchaseId, paidFromCash?: amount)
        → RPC register_purchase(): valida RN-CO-02; crea lots (1 por ítem con vencimiento);
          completa preferred_supplier_id vacío; si paidFromCash → cash_movements(supplier_payment)
          en la sesión abierta; pasa a 'registered' — todo en una transacción
      ← resumen: N ítems, M lotes, próximos vencimientos, pago registrado
```
**Errores:** falta el vencimiento en un producto que lo controla → error por ítem. Fecha sospechosa → confirmación (RN-CO-05). Pago desde caja sin sesión abierta → se registra la compra sin pago y se avisa. Corte de conexión → el borrador queda en la DB.

## F-10 — Revisión de vencimientos
**Disparador:** apertura del turno (contador visible en la pantalla de venta).

1. RSC consulta los lotes `open` con `expires_on ≤ hoy + warning_days`, calcula el nivel y el saldo FEFO (función pura sobre `stock_events`).
2. UI agrupa por nivel y por producto + fecha.
3. Acciones: **Puse en oferta** → `lot_actions(marked_on_sale)` · **Retiré N** → `registerWaste(expired, lotId, N)` · **No queda** → `verifyLot(lotId, 0)` (cierra el lote) · **Quedan N** → `verifyLot(lotId, N)`.

**Errores:** otro usuario ya cerró el lote → "ya actualizado" y la UI refresca.

## F-11 — Registro de merma
1. UI: escanea → tipo → cantidad → lote (si es `expired`, se propone el más antiguo vencido) → nota.
2. SA `registerWaste` → valorización por cascada (`product_costs`) → guarda `unit_value` y `valuation_basis`.
3. Si agota el saldo estimado del lote → ofrece cerrarlo.

**Errores:** cantidad mayor al saldo estimado → advertencia sin bloquear. Tipo `other` sin nota → error.

## F-12 — Conteo (inicial / parcial / final)
```
Encargado → SA openCount(type)                                     → stock_counts(open)
Equipo (N dispositivos):
  escanea → cantidad → [si tracks_expiry y opening: 1..n fechas + cantidad c/u]
  → SA recordCountLine(...)                                        → stock_count_items
Encargado → revisa (productos sin contar por categoría, duplicados)
          → SA closeCount(countId)
             → RPC close_count(): status = closed;
               calcula y congela stock_count_results (teórico en el instante de cada producto)
               opening → crea lots(origin = opening_count) por (producto, fecha)
```
Con ventas en tiempo real se puede contar en horario de venta, producto por producto (RN-ST-11).

**Errores:** la suma de las fechas no coincide con la cantidad → cuadrar o marcar la diferencia como "sin fecha". Otro conteo `opening` abierto en el local → se rechaza. Ventas tardías anteriores al cierre → `has_late_data` y recálculo explícito (RN-ST-09).

## F-13 — Importación de catálogo
**Disparador:** alta del cliente o lista nueva de precios. Detalle del motor en `11_importacion_de_catalogo.md`.

```
UI  → SA createImport() → imports(uploaded) + URL de subida firmada
UI  → ST PUT archivo  (directo)
UI  parsea en el navegador (SheetJS) → plantilla (autodetectada o asistente) → filas normalizadas
UI  → SA validateImport(importId, filas por lotes de 1–2k)
      ← previsualización: altas / actualizaciones / sin cambios / conflictos / errores
UI  elige campos a actualizar → SA commitImport(importId, updateFields)
        → RPC commit_catalog_import(): transacción única; verifica SHA-256; upsert de products
          y product_barcodes; price_changes(catalog_import); catalog_import_changes
      ← resumen → la caché local de los dispositivos se actualiza en la próxima sincronización
```
**Errores:** códigos `IMP-*` en 11. Más del 5 % de filas con error → no se permite confirmar (RN-IM-09).

## F-14 — Actualización masiva de precios
**Disparador:** aumento de un proveedor o de una categoría. **Actor:** `owner`.

1. UI `/org/precios` → "Actualizar por %" → alcance (categoría / proveedor habitual / selección / todo) → % → redondeo.
2. SA `previewBulkPriceUpdate` → función pura calcula precio nuevo y margen por producto → UI muestra la tabla; el dueño excluye los que no quiere.
3. SA `applyBulkPriceUpdate` → RPC `apply_price_bulk_update()`: en una transacción, inserta `price_bulk_updates`, actualiza `products.sale_price` (el trigger registra `price_changes` con `bulk_update_id`).
4. Los dispositivos toman los precios nuevos en la próxima sincronización de la caché (los carritos abiertos conservan el precio con el que se agregó cada línea, RN-PC-06).
5. Reversión: SA `revertBulkPriceUpdate` restaura los que no cambiaron después (RN-PC-05).

**Errores:** productos sin precio → se omiten y se listan. Precio nuevo menor al costo → aviso.

## F-15 — Consulta de estadísticas
1. RSC `/org/estadisticas?loc=…&from=…&to=…` → RPC `stats_*` (security invoker, RLS) → agregados por día, hora, sesión, medio, producto, categoría y proveedor, en la zona del local.
2. Funciones puras derivan ticket promedio, márgenes, rankings, coberturas y calidad de datos.
3. UI: tarjetas + gráficos; imprimible.

**Errores:** rangos muy grandes → límite de 12 meses por consulta (**Suposición**). Sin costos → la ganancia se muestra con su cobertura y un aviso.

## F-16 — Venta sin conexión — **decidida (DD-31): Etapa 0 = Opción A, Etapa 1 = Opción B**
**Siempre (cualquier etapa):** el indicador de conexión es visible; el carrito está en LC; `registerSale` reintenta con el mismo `id`; ninguna venta se muestra como registrada sin confirmación del servidor.

**Opción A (Etapa 0, mínimo):** con el corte prolongado, la UI pasa a "modo contingencia": el cajero cobra por fuera y anota en papel; al volver la conexión, carga las ventas con su hora real (`sold_at` manual, marcada) — **o** las deja como un ítem manual por el total si no recuerda el detalle. *Los pilotos se eligen con internet estable (PQ-03).*

**Opción B (Etapa 1, cola de ventas):**
```
UI  sin conexión → registerSale falla por red
UI  → LC outbox.put({ id, sold_at, cash_session_id, items, payments, origin: 'offline_queue' })
      comprobante con código provisorio (RN-OF-06) → carrito nuevo
... vuelve la conexión ...
UI  sincronizador: por cada venta en outbox (orden por sold_at)
      → SA registerSale(payload)  (idempotente por id)
        ├─ OK → borra de outbox; actualiza sale_number
        ├─ sesión ya cerrada → la RPC la acepta con late_sync = true y marca has_late_sales (RN-OF-05)
        └─ error de validación → queda en "ventas a revisar" para el encargado (nunca se descarta)
```
Detalle de opciones, riesgos y recomendación: `13_ventas_pagos_y_caja.md` §8.
