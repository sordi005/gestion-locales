# CHANGES — Secuencia de Implementación

> Índice canónico de todos los changes del proyecto **Rindo** (repo `gestion-yes`; nombre de trabajo, DD-47, no usar la marca del cliente anterior en ningún lugar visible).
> **Regenerado el 2026-10-01** a partir de la KB reescrita tras el pivot (comercio independiente: ventas + pagos combinados + caja + stock + estadísticas). La versión anterior de este archivo (capa de control sobre un POS ajeno) quedó obsoleta y fue reemplazada por completo.
> Cada change es atómico: un agente puede implementarlo en una sesión (~4-6 horas), con Strict TDD (RED → GREEN → TRIANGULATE → REFACTOR).
> Alcance detallado: **Etapa 0 (piloto)**. Las Etapas 1 y 2 figuran solo como "futuro" al final.
> **Leer este archivo antes de ejecutar cualquier `/opsx:propose`.**

---

## Cómo usar este documento

1. Identificar el change a implementar (verificar que sus dependencias están en `openspec/changes/archive/` y que **no tiene un bloqueo abierto** en su campo `Estado`).
2. Leer los docs de la knowledge-base indicados en "Leer antes" y revisar `knowledge-base/10_preguntas_abiertas.md` (¿alguna PQ bloquea o condiciona este change?).
3. Ejecutar `/opsx:propose <nombre-del-change>` (nombre kebab-case sin el prefijo `C-NN`, p. ej. `foundation-setup`).
4. Al terminar el change (`/opsx:apply`), archivarlo con `/opsx:archive <nombre-del-change>`.
5. Marcar el checkbox `[x]` en el campo `Estado` de este archivo.

**Convenciones de este documento**

- **Niveles de governance**: BAJO = LOW · MEDIO = MEDIUM · ALTO = HIGH · CRITICO = CRITICAL (tabla de criticidad de `08_arquitectura_propuesta.md`). CRITICO: solo análisis y propuesta, se escribe con aprobación humana explícita. ALTO: proponer y esperar revisión antes de escribir. MEDIO: implementar por pasos con checkpoints. BAJO: autonomía si los tests pasan. Auth, RLS, tenancy, anulaciones, caja y RPCs de dinero son CRITICO o ALTO.
- **Prioridad** (campo `Estado`): `D1` tiene que estar el Día 1 del piloto (hito "Listo para el Día 1" = C-37) · `S1` semana 1 del piloto · `M1` durante el mes · `D30` Día 30 (KB 06 y 12). Las prioridades `S1` de C-38 a C-43 son una decisión del lead técnico (ver "Mínimo para el Día 1"): la KB las marca D1; C-44 y C-45 ya eran semana 1 / M1 en la KB.
- **Bloqueos**: `⛔ BLOQUEADO` = no se puede ni proponer hasta que se responda la PQ indicada. `⚠ CONDICIONAL` = se puede construir, pero hay que validar la PQ (con el fundador o con los pilotos) antes de cerrar el diseño; ver "Bloqueos y condicionales por preguntas abiertas".
- **Gate de negocio** = las condiciones G-1 a G-8 de `12_piloto_y_etapas.md` §3. No es lo mismo que los `GATE N` técnicos de más abajo (puntos de sincronización de paralelismo).
- **Migraciones**: el esquema solo cambia vía `supabase/migrations/`; cada tabla o política nueva trae su test pgTAP de cruce entre organizaciones A↔B (RN-TE-02, US-005) y el CI falla si una tabla de `public` no tiene RLS.
- **Skills a cargar** (último punto de cada "Leer antes"): skills del proyecto ya instaladas (`supabase`, `supabase-postgres-best-practices`, `shadcn`, `playwright-best-practices`, `vitest`); el orquestador las inyecta al sub-agente desde `.atl/skill-registry.md`.

**Decisiones del fundador posteriores a la KB (aplicadas en este roadmap)**

1. **PQ-01 (venta sin conexión) está DECIDIDA (DD-31):** el piloto de la Etapa 0 es **solo en línea** (aviso + reintento; pilotos con internet estable). Las ventas nacen **listas para la cola** desde el día 1: UUID generado en el cliente (C-13), creación idempotente `register_sale` (C-16), `sold_at` del dispositivo, catálogo en caché local (C-11) y carrito persistido (C-19); el comportamiento sin conexión del piloto es C-34. **La cola sin conexión (outbox + sincronizador) es Etapa 1** (ver "Futuro"). Las secciones de la KB que todavía la describen como abierta (05 RN-OF, 06 US-093, 12 G-1/H4, 13 §8, README) se leen con DD-31 por encima.
2. **Infraestructura:** planes gratuitos mientras se desarrolla (Supabase Free de staging, Vercel Hobby solo para previews de desarrollo, sin datos reales); **planes pagos de Supabase (Pro, backups) y Vercel (Pro, uso comercial) desde el Día 1 del piloto**: el change de producción es C-36 y va antes de C-37. Esto responde PQ-19 (aún no reflejado en KB 09/10).
3. **Skills instaladas** para los sub-agentes: `supabase`, `supabase-postgres-best-practices`, `shadcn`, `playwright-best-practices`, `vitest`.
4. **Base de productos compartida desde el piloto (DD-34, 2026-11-04; resuelve PQ-21) y entrada principal por cámara del celular (DD-33):** change nuevo **C-64 `shared-product-base`** (ALTO), aprobado por el fundador el 2026-11-05. Va en la fase 2 **antes de C-12**, que pasa a depender de él. Lleva el id siguiente al último para no renumerar el roadmap.
5. **Búsqueda por nombre tolerante (2026-11-24, tras probar C-12 en el celular contra staging):** change nuevo **C-65 `tolerant-name-search`** (MEDIO). Los nombres de la base compartida vienen abreviados por las cadenas ("Deo ...", marcas en mayúsculas) y los tipeados a mano tienen errores: la búsqueda del mostrador pasa a tolerar abreviaturas y sinónimos, errores de tipeo y unidades equivalentes (sin tocar los datos de ningún comercio), la base compartida se limpia solo donde es seguro, el alta a mano suma una pista en el nombre y se arregla la presentación repetida en la sugerencia. Va **después de C-12 y antes de C-19** (la venta, con el cliente esperando, necesita encontrar por nombre). Lleva el id siguiente al último.

---

## Árbol de dependencias

Las flechas `(+ C-NN)` indican dependencias adicionales a la del padre directo. Las ramas se muestran en bloques separados para que el árbol sea legible.

**Tronco (plataforma, acceso y tenancy)**

```
C-01 foundation-setup
  ├── C-02 ci-testing-pipeline
  │     └── C-04 tenancy-schema-rls                    ← CRITICO: desbloquea TODO lo demás
  │           ├── C-05 auth-session-flows
  │           │     ├── C-06 tenant-context-app-shell
  │           │     │     ├── C-09 catalog-crud-pricing-ui    (+ C-08, C-03)   → ver "Rama catálogo"
  │           │     │     ├── C-11 catalog-local-cache        (+ C-08, C-03)
  │           │     │     ├── C-64 shared-product-base        (+ C-08, C-03)   ← ALTO; antes de C-12
  │           │     │     └── C-35 pwa-installable
  │           │     └── C-07 platform-admin-onboarding
  │           │           └── C-36 production-environment-setup  (+ C-02)   ← planes pagos antes del Día 1
  │           ├── C-08 catalog-schema-rls                 → ver "Rama catálogo"
  │           └── C-14 cash-sessions-schema               (+ C-08)   → ver "Rama dinero"
  └── C-03 shared-domain-primitives
        ├── C-10 scanner-component                        ← sin DB
        ├── C-13 pos-payments-domain                      ← sin DB
        ├── C-27 catalog-import-engine                    ← sin DB
        ├── C-30 expiry-date-input                        ← sin DB
        └── C-38 stock-fefo-domain                        ← sin DB  [S1]
```

**Rama catálogo y captura (bajo C-08)**

```
C-08 catalog-schema-rls
  ├── C-09 catalog-crud-pricing-ui                        (+ C-06, C-03)
  │     ├── C-12 product-quick-create                     (+ C-10, C-11, C-64)
  │     │     └── C-65 tolerant-name-search               (+ C-11, C-64)   → ver "Rama pantalla de venta"
  │     ├── C-22 cash-open-movements-ui                   (+ C-14, C-17)   → ver "Rama dinero"
  │     ├── C-26 pos-owner-config                         (+ C-19, C-15)
  │     ├── C-52 price-bulk-update                        (+ C-11)   [M1]
  │     │     └── C-53 price-history-revert               [M1]
  │     └── C-58 internal-barcode-generator               (+ C-03)   [M1]
  ├── C-11 catalog-local-cache                            (+ C-06, C-03)
  ├── C-64 shared-product-base                            (+ C-06, C-04, C-03)   ← la cola se alimenta también de C-28
  └── C-28 catalog-import-schema-commit
        └── C-29 catalog-import-wizard-ui                 (+ C-27, C-06)
```

**Rama dinero (bajo C-14): caja, ventas y pagos**

```
C-14 cash-sessions-schema                                 (+ C-08)
  └── C-15 sales-payments-schema                          ✅ PQ-02 / PQ-04 / PQ-05
        ├── C-16 register-sale-rpc                        (+ C-13)
        │     ├── C-18 void-sale-rpc                      (+ C-17)
        │     └── C-24 sale-receipt                       (+ C-20)
        ├── C-17 cash-close-rpc
        │     ├── C-22 cash-open-movements-ui             (+ C-14, C-09)
        │     │     └── C-23 cash-close-arqueo-ui
        │     │           └── C-54 cash-history-forced-close   [M1]
        │     └── C-46 stats-sales-summary                (+ C-15, C-06)   → ver "Rama estadísticas"
        └── C-31 purchases-lots-schema                    (+ C-08)   → ver "Rama compras y vencimientos"
```

**Rama pantalla de venta (bajo C-12)**

```
C-12 product-quick-create
  ├── C-65 tolerant-name-search                           (+ C-11, C-64)   ← antes de C-19
  └── C-19 pos-sale-screen                                (+ C-10, C-11, C-13, C-14, C-06, C-65)
        ├── C-20 pos-checkout-payments-ui                 (+ C-16, C-13)
        │     ├── C-21 pos-mobile-layout
        │     ├── C-24 sale-receipt                       (+ C-16)
        │     │     └── C-25 sales-history-void-ui        (+ C-18, C-22)
        │     ├── C-34 connection-guard-retry
        │     └── C-59 cart-price-override                (+ C-49)   ⛔ BLOQUEADO PQ-11   [M1]
        ├── C-26 pos-owner-config                         (+ C-15, C-09)
        └── C-39 expiry-panel                             (+ C-31, C-38)   [S1]
              └── C-57 expiry-thresholds-config           [M1]
```

**Rama compras y vencimientos (bajo C-31)**

```
C-31 purchases-lots-schema                                (+ C-08, C-15)
  ├── C-32 register-purchase-rpc                          (+ C-14)
  │     └── C-33 purchase-entry-flow                      (+ C-30, C-12)
  │           ├── C-55 void-purchase-waste                (+ C-41, C-43)   [M1]
  │           └── C-56 suppliers-purchases-history        [M1]
  └── C-40 waste-schema-valuation                         [S1]
        ├── C-41 waste-registration-flow                  (+ C-12)
        └── C-42 counts-schema-close-rpc
              ├── C-43 lot-alert-actions                  (+ C-39, C-41)
              ├── C-44 opening-count-flow                 (+ C-12, C-10, C-30)
              │     └── C-60 partial-final-counts         [D30]
              │           └── C-61 count-differences      (+ C-40)
              │                 └── C-62 losses-report    (+ C-40, C-46)
              │                       └── C-63 pilot-month-summary-print   (+ C-47, C-48, C-50, C-54)
              └── C-45 stock-query                        (+ C-38)
```

**Rama importación de catálogo (D1, degradable por PQ-08)**

```
C-03 shared-domain-primitives
  └── C-27 catalog-import-engine                          ← sin DB
        └── C-29 catalog-import-wizard-ui                 (+ C-28, C-06)
C-08 catalog-schema-rls
  └── C-28 catalog-import-schema-commit
```

**Rama estadísticas y control (M1)**

```
C-46 stats-sales-summary                                  (+ C-15, C-17, C-06)
  ├── C-47 stats-profit-margin                            (+ C-31)
  │     └── C-50 owner-mobile-summary                     (+ C-39)
  ├── C-48 stats-rotation-purchases                       (+ C-31, C-42)
  └── C-49 owner-control-panel                            (+ C-17, C-18)
C-07 + C-17 + C-32 + C-43  →  C-51 pilot-usage-dashboard
```

**Hito "Listo para el Día 1"**

```
C-21 + C-23 + C-25 + C-26 + C-33 + C-34 + C-35 + C-36   →   C-37 day1-e2e-readiness
```

### Mapa de hitos de la KB (12 §4) a changes

| Hito KB | Changes | Nota |
|---|---|---|
| H0 Fundación | C-01 a C-07 | CRITICO |
| H1 Catálogo | C-08 a C-12, C-64 (base compartida), C-65 (búsqueda tolerante), C-26 (botones), C-27 a C-29 (importación) | La importación es degradable si PQ-08 = ningún piloto tiene lista |
| H2 Venta y pagos | C-13, C-15, C-16, C-18 a C-21, C-24, C-25, C-26 (medios) | ALTO |
| H3 Caja | C-14, C-17, C-22, C-23 | ALTO |
| H4 Sin conexión | C-34 (+ invariantes en C-13, C-16, C-19) | DD-31: solo en línea; cola = Etapa 1 |
| H5 Compras y vencimientos | **D1:** C-30 a C-33 · **S1 (movidos):** C-38 a C-43 | Ver "Mínimo para el Día 1" |
| H6 PWA | C-35 | |
| — Listo para el Día 1 | C-36, C-37 | |
| H7 Conteo inicial y stock | C-42, C-44, C-45 | Semana 1 |
| H8 Estadísticas y control | C-46 a C-51 | Semanas 1-3 |
| H9 Operación del mes | C-52 a C-59 | Semanas 1-3 |
| H10 Cierre | C-60 a C-63 | Día 30 |

### Mínimo para el Día 1 (qué es indispensable y qué se puede diferir)

> El sistema **es la caja**: si el Día 1 no se puede vender y cerrar la caja, el piloto no empieza. Criterio de corte: lo que genera datos **irrecuperables** (ventas, pagos, caja) es innegociable; lo que **consume** datos ya capturados (paneles, mermas, conteos, estadísticas) puede llegar después sin perder nada.

| Nivel | Changes | Cantidad |
|---|---|---|
| **Hito completo "Listo para el Día 1"** | C-01 a C-37 + C-64 + C-65, menos la importación C-27 a C-29 (pasa a S1, DD-38) | **36** |
| **Núcleo irreducible** (se puede abrir la caja y cobrar) | C-01 a C-26 + C-34, C-35, C-36, C-37, C-64, C-65 | **32** |
| Diferible bajo presión, en este orden de recorte | 1) ~~C-27, C-28, C-29 (importación)~~: **ya diferidos a S1** por el fundador (DD-38); el catálogo del Día 1 se arma escaneando con la base compartida, C-12 e ítem manual · 2) C-30, C-31, C-32, C-33 (compras con vencimiento: pasan a la semana 1; lo no cargado se recupera con los remitos y el conteo inicial) | 3 + 4 |
| **Movidos de D1 (KB) a S1** por propuesta del lead técnico, aprobada por el fundador (DD-38) (consumen lo que C-33 captura) | C-38 (FEFO), C-39 (panel), C-40 + C-41 (mermas), C-42 (esquema de conteos), C-43 (acciones sobre alertas). C-44 (conteo inicial) y C-45 (stock) ya eran semana 1 / M1 en la KB | 6 |
| Nunca recortar | C-01 a C-26, C-34, C-35, C-36, C-37, C-64, C-65: multi-tenant + RLS, catálogo, base de productos compartida (DD-33: sin lector ni Excel, es la carga inicial), búsqueda por nombre tolerante, venta PC y celular, pagos combinados, anulación, caja con arqueo, PWA, producción, E2E | — |

**Aprobado por el fundador (2026-12-14, DD-38):** panel, acciones y mermas van a la semana 1 (la KB 06/12 los marcaba D1). La condición para que sea seguro: C-39 a C-43 tienen que estar listos **antes del primer vencimiento real** del comercio; C-33 (captura de lotes) se mantiene en el Día 1.

### Bloqueos y condicionales por preguntas abiertas

> **PQ-01 ya NO bloquea** (decidida, DD-31). Ningún change de la Etapa 0 está bloqueado por la venta sin conexión, el fiado ni los dispositivos: todo se puede construir ya. Lo único bloqueado es C-59. Los `⚠` indican qué hay que validar antes de **cerrar** el diseño del change (no de proponerlo).

| Change | Estado | Pregunta(s) | Qué hacer mientras tanto |
|---|---|---|---|
| C-59 `cart-price-override` | ⛔ **BLOQUEADO** | PQ-11 (¿se permite cambiar el precio de una línea? ¿quién? ¿descuentos o redondeo del total?) | No proponer. Cambiar el precio vía catálogo (C-09) o vender como ítem manual (`F8`) |
| C-15 `sales-payments-schema` | ✅ RESPONDIDA (2026-12-11) | ✅ PQ-02 (DD-35, fiado fuera; venta fiada con el medio "Fiado (libreta)", SU-17), PQ-04 (7 medios por defecto con Fiado, DD-39), PQ-05 (DD-36). Dejar el tipo de medio de pago extensible para una futura cuenta corriente | Construir con los 7 medios por defecto ("Fiado (libreta)" incluido, DD-39) y `employee` con lectura del local (propuesta de 04 §RLS) |
| C-14 `cash-sessions-schema` | ✅ RESPONDIDA (2026-12-11) | ✅ PQ-05 respondida (DD-36, SU-04); supuestos SU-03 un cajón, SU-16 email por empleado | Una caja por local, modelo listo para varias (DD-16) |
| C-19 `pos-sale-screen` | ⚠ CONDICIONAL | ✅ PQ-03 (DD-36: casi todos con celular, pocos con PC o lector). Sigue PQ-12 (productos por peso, parcial). Los atajos son una propuesta que se valida en la visita | Implementar el mapa de atajos de 08 como datos configurables |
| C-20 `pos-checkout-payments-ui` | ✅ RESPONDIDA (2026-12-14) | ✅ PQ-06 (DD-38: efectivo con vuelto), ✅ PQ-04 | Construir según 13 §3; ajustar medios en la visita |
| C-21 `pos-mobile-layout` | ✅ RESPONDIDA (2026-12-11) | ✅ PQ-03 (DD-36): casi todos cobran con el celular, pocos con PC o lector. Sigue abierta solo PQ-24 (impresora), que es de C-24 | Se mantiene en D1: el celular es la entrada principal |
| C-22 / C-23 `cash-*-ui` | ✅ RESPONDIDA (2026-12-14) | ✅ PQ-05 (DD-36), ✅ PQ-15 (DD-38: arqueo ciego, el cajero ve su diferencia al cerrar, nota en toda diferencia) | Arqueo ciego (DD-15) y tolerancia $0 por defecto, ambos parametrizables |
| C-18 / C-25 `void-sale-*` | ✅ RESPONDIDA (2026-12-14) | ✅ PQ-06 (DD-38: se anula, no se edita), ✅ PQ-07 (DD-38: ventana de 10 min para el cajero, configurable) | `sale_void_window_minutes = 10` como parámetro de la organización |
| C-24 `sale-receipt` | ✅ RESPONDIDA (2026-12-14) | ✅ PQ-24 (DD-38: impresión del navegador, sin impresora térmica configurada) | Comprobante en pantalla + impresión del navegador |
| C-26 `pos-owner-config` | ⚠ CONDICIONAL (solo PQ-12) | ✅ PQ-04, ✅ PQ-06 (DD-38: venta rápida). Sigue PQ-12 (por peso, parcial; no frena) | Medios por defecto; botones configurables |
| C-27 / C-28 / C-29 importación | ⏸ **S1** (DD-38) | PQ-08 parcial: el fundador los pasó a la semana 1. Se retoman cuando un kiosco muestre su lista | El catálogo del Día 1 se arma escaneando con la base compartida |
| C-34 `connection-guard-retry` | ✅ PQ-01 decidida | PQ-03: verificar la estabilidad de internet de cada piloto (criterio de elección) | Construir según DD-31 |
| C-35 `pwa-installable` | ✅ PQ-16 decidida (DD-37, nombre actualizado en DD-47) | Nombre y `short_name` "Rindo"; `vendi` solo en el `id` técnico | Nombre en una constante única (`PRODUCT_NAME` en `brand.ts`) |
| C-36 `production-environment-setup` | ✅ PQ-19 decidida por el fundador | Pago de Supabase Pro y Vercel Pro **desde el Día 1** (pendiente reflejarlo en KB 09/10) | Desarrollo y staging en planes gratuitos |
| C-39 / C-57 vencimientos | ⚠ CONDICIONAL | PQ-20 (umbrales y categorías sin vencimiento) | Defaults 7 y 3 días (SU-08), ajustables en la semana 1 |
| C-52 `price-bulk-update` | ⚠ CONDICIONAL | ✅ PQ-06 (DD-38), PQ-13 (redondeo) | Redondeos `none` / `up_10` / `up_50` / `up_100` |

**Gate de negocio previo al piloto** (`12_piloto_y_etapas.md` §3, no son changes): G-1 venta sin conexión ✅ (DD-31 + C-34) · G-2 pilotos y fecha (PQ-09) · G-3 dispositivos e internet verificados (PQ-03) · G-4 catálogo disponible (PQ-08) · G-5 medios, turnos y usuarios (PQ-04, PQ-05) · G-6 propuestas LT validadas (PQ-06) · G-7 acuerdo de piloto firmado (PQ-18, PQ-25) · G-8 producción en planes pagos (C-36).

### Paralelismo por fase

> Cada "gate" es un punto de sincronización. Los changes dentro de un grupo pueden ejecutarse en paralelo. Agente A = backend core/DB y RPCs de dinero, Agente B = backend aux/dominio/caché/importación/compras, Agente C = frontend/flujos de UI.

```
GATE 0: ninguna
  → C-01 foundation-setup                          [Agente A]

GATE 1: C-01 ✓
  → C-02 ci-testing-pipeline                       [Agente A]
  → C-03 shared-domain-primitives                  [Agente B]

GATE 2: C-02 ✓
  → C-04 tenancy-schema-rls                        [Agente A]

GATE 3: C-03 ✓                                     ← FORK (4 changes sin base de datos; corren mientras A hace C-04 → C-05)
  → C-13 pos-payments-domain                       [Agente B]
  → C-27 catalog-import-engine                     [Agente B]
  → C-10 scanner-component                         [Agente C]
  → C-30 expiry-date-input                         [Agente C]
  → C-38 stock-fefo-domain                         [diferible, S1]

GATE 4: C-04 ✓                                     ← FORK
  → C-05 auth-session-flows                        [Agente A]
  → C-08 catalog-schema-rls                        [Agente B]

GATE 5: C-05 ✓
  → C-06 tenant-context-app-shell                  [Agente C]
  → C-07 platform-admin-onboarding                 [Agente A]
  → C-36 production-environment-setup              [Agente A — con C-07 y C-02 ✓; ir al final, pagar los planes antes del Día 1]

GATE 6: C-04 + C-08 ✓                              ← FORK
  → C-14 cash-sessions-schema                      [Agente A]
  → C-28 catalog-import-schema-commit              [Agente B]

GATE 7: C-06 + C-08 ✓ (+ C-03)                     ← FORK
  → C-09 catalog-crud-pricing-ui                   [Agente C]
  → C-11 catalog-local-cache                       [Agente B]
  → C-35 pwa-installable                           [Agente C — solo necesita C-06]

GATE 8: C-14 ✓
  → C-15 sales-payments-schema                     [Agente A]

GATE 9: C-15 ✓                                     ← FORK
  → C-16 register-sale-rpc                         [Agente A — con C-13 ✓]
  → C-17 cash-close-rpc                            [Agente B]
  → C-31 purchases-lots-schema                     [Agente B — con C-08 ✓]

GATE 7b: C-06 + C-08 ✓ (+ C-03, C-04)
  → C-64 shared-product-base                       [Agente B — ALTO: diseño aprobado antes de programar]

GATE 10: C-09 + C-10 + C-11 + C-64 ✓
  → C-12 product-quick-create                      [Agente C]

GATE 10b: C-12 ✓ (+ C-11, C-64)
  → C-65 tolerant-name-search                      [Agente C]

GATE 11: C-12 + C-65 ✓ (+ C-13, C-14, C-10, C-11, C-06)
  → C-19 pos-sale-screen                           [Agente C]

GATE 12: C-16 + C-17 ✓                             ← FORK
  → C-18 void-sale-rpc                             [Agente A]
  → C-22 cash-open-movements-ui                    [Agente A / C — con C-09 y C-14 ✓]

GATE 13: C-19 ✓                                    ← FORK
  → C-20 pos-checkout-payments-ui                  [Agente C — con C-16 ✓]
  → C-26 pos-owner-config                          [Agente B — con C-15 y C-09 ✓]

GATE 14: C-20 ✓                                    ← FORK
  → C-21 pos-mobile-layout                         [Agente C]
  → C-24 sale-receipt                              [Agente C]
  → C-34 connection-guard-retry                    [Agente A]

GATE 15: C-22 ✓
  → C-23 cash-close-arqueo-ui                      [Agente A]

GATE 16: C-18 + C-24 + C-22 ✓
  → C-25 sales-history-void-ui                     [Agente C]

GATE 17: C-31 ✓
  → C-32 register-purchase-rpc                     [Agente B — con C-14 ✓]

GATE 18: C-32 + C-30 + C-12 ✓
  → C-33 purchase-entry-flow                       [Agente B]

GATE 19: C-27 + C-28 + C-06 ✓
  → C-29 catalog-import-wizard-ui                  [Agente B]

GATE 20 (HITO: Listo para el Día 1): C-21 + C-23 + C-25 + C-26 + C-33 + C-34 + C-35 + C-36 ✓   (C-29 pasó a S1, DD-38)
  → C-37 day1-e2e-readiness                        [Agentes A + B + C]

GATE 21 (semana 1): C-31 ✓ y C-38 ✓ (+ C-19 ✓)    ← FORK
  → C-40 waste-schema-valuation                    [Agente A]
  → C-39 expiry-panel                              [Agente B]
  → C-46 stats-sales-summary                       [Agente C — con C-15, C-17, C-06 ✓; M1]

GATE 22: C-40 ✓                                    ← FORK
  → C-42 counts-schema-close-rpc                   [Agente A]
  → C-41 waste-registration-flow                   [Agente C — con C-12 ✓]

GATE 23: C-42 + C-41 + C-39 ✓                      ← FORK
  → C-43 lot-alert-actions                         [Agente A]
  → C-44 opening-count-flow                        [Agente B — con C-12, C-10 y C-30 ✓]
  → C-45 stock-query                               [Agente C — con C-38 ✓]

GATE 24 (M1): C-46 ✓                               ← FORK GRANDE
  → C-47 stats-profit-margin                       [Agente B — con C-31 ✓]
  → C-48 stats-rotation-purchases                  [Agente B — con C-31 y C-42 ✓]
  → C-49 owner-control-panel                       [Agente C — con C-17 y C-18 ✓]
  → C-52 price-bulk-update                         [Agente A — con C-09 y C-11 ✓] → C-53 price-history-revert

GATE 25 (M1): C-47 + C-39 ✓ → C-50 owner-mobile-summary [C] · C-23 + C-17 ✓ → C-54 cash-history-forced-close [A]
  · C-33 + C-41 + C-43 ✓ → C-55 void-purchase-waste [B] · C-07 + C-17 + C-32 + C-43 ✓ → C-51 pilot-usage-dashboard [C]
  · C-33 ✓ → C-56 · C-39 ✓ → C-57 · C-09 ✓ → C-58 (BAJO, diferibles)
  · C-20 + C-49 ✓ → C-59 cart-price-override  ⛔ PQ-11

GATE 26 (cierre, D30): C-44 ✓
  → C-60 partial-final-counts → C-61 count-differences (+ C-40) → C-62 losses-report (+ C-46) → C-63 pilot-month-summary-print (+ C-47, C-48, C-50, C-54)   [cadena lineal, Agente A]
```

### Camino crítico (13 changes — mínimo irreducible hasta "Listo para el Día 1")

```
C-01 → C-02 → C-04 → C-05 → C-06 → C-09 → C-12 → C-65 → C-19 → C-20 → C-24 → C-25 → C-37
                                    └─ C-64 ─┘
```

C-64 (base de productos compartida) corre en paralelo con C-09: los dos dependen de C-06 + C-08 y los dos tienen que estar archivados antes de C-12. El largo del camino no cambia (12), pero con C-09 ya archivado, **C-64 es hoy lo único que frena a C-12**. Actualización 2026-11-18: C-64 archivado, **C-12 queda desbloqueado**. Actualización 2026-11-24: **C-12 archivado**; C-65 (búsqueda tolerante) entra entre C-12 y C-19 y el camino pasa a **13**. De las dependencias de C-19 ya están listos C-06, C-10, C-11, C-12 y C-13; **faltan C-14** (`cash-sessions-schema`) **y C-65**. Actualización 2026-11-26: **C-65 archivado**; a C-19 le falta solo C-14.

Ramas terminales obligatorias que corren **en paralelo** y deben estar archivadas antes de C-37: la rama dinero (`C-04 → C-08 → C-14 → C-15 → C-16 → C-18 → C-25*`, `C-17 → C-22 → C-23`), `C-21`, `C-26`, `C-34`, `C-35`, `C-36`, y las diferibles `C-29` (importación) y `C-33` (compras). \*C-25 también cierra la cadena del dinero.

**Camino crítico hasta el resumen del Día 30** (14 changes): `C-01 → C-02 → C-04 → C-08 → C-14 → C-15 → C-31 → C-40 → C-42 → C-44 → C-60 → C-61 → C-62 → C-63`.

### Plan óptimo con 3 agentes

```
Paso │ Agente A (Backend Core/DB)         │ Agente B (Backend Aux/Dominio)        │ Agente C (Frontend/Flujos)
─────┼────────────────────────────────────┼───────────────────────────────────────┼──────────────────────────────────
  1  │ C-01 foundation-setup              │          —                            │          —
  2  │ C-02 ci-testing-pipeline           │ C-03 shared-domain-primitives         │          —
  3  │ C-04 tenancy-schema-rls            │ C-13 pos-payments-domain              │ C-10 scanner-component
  4  │ C-05 auth-session-flows            │ C-08 catalog-schema-rls               │ C-30 expiry-date-input
  5  │ C-14 cash-sessions-schema          │ C-27 catalog-import-engine            │ C-06 tenant-context-app-shell
  6  │ C-15 sales-payments-schema         │ C-11 cache · C-64 shared-product-base │ C-09 catalog-crud-pricing-ui
  7  │ C-16 register-sale-rpc             │ C-17 cash-close-rpc                   │ C-12 product-quick-create · C-65 tolerant-name-search
  8  │ C-07 platform-admin-onboarding     │ C-31 purchases-lots-schema            │ C-19 pos-sale-screen
  9  │ C-18 void-sale-rpc                 │ C-32 register-purchase-rpc            │ C-20 pos-checkout-payments-ui
 10  │ C-22 cash-open-movements-ui        │ C-28 catalog-import-schema-commit     │ C-24 sale-receipt
 11  │ C-23 cash-close-arqueo-ui          │ C-29 catalog-import-wizard-ui         │ C-25 sales-history-void-ui
 12  │ C-36 production-environment-setup  │ C-33 purchase-entry-flow              │ C-21 pos-mobile-layout
 13  │ C-34 connection-guard-retry        │ C-26 pos-owner-config                 │ C-35 pwa-installable
 14  │ C-37 day1-e2e-readiness            │ C-37 (soporte E2E)                    │ C-37 (soporte E2E)   ← DÍA 1
─────┼────────────────────────────────────┼───────────────────────────────────────┼──────────────────────────────────
 P1  │ C-40 waste-schema-valuation        │ C-38 stock-fefo-domain                │ C-46 stats-sales-summary
 P2  │ C-42 counts-schema-close-rpc       │ C-39 expiry-panel                     │ C-41 waste-registration-flow
 P3  │ C-43 lot-alert-actions             │ C-44 opening-count-flow               │ C-45 stock-query
 P4  │ C-52 price-bulk-update             │ C-47 stats-profit-margin              │ C-49 owner-control-panel
 P5  │ C-54 cash-history-forced-close     │ C-48 stats-rotation-purchases         │ C-50 owner-mobile-summary
 P6  │ C-53 price-history-revert          │ C-55 void-purchase-waste              │ C-51 pilot-usage-dashboard
 P7  │ C-60 partial-final-counts          │ C-56 suppliers-purchases-history      │ C-57 expiry-thresholds-config
 P8  │ C-61 count-differences             │ C-58 internal-barcode-generator       │ C-59 cart-price-override  ⛔
 P9  │ C-62 losses-report                 │          —                            │          —
 P10 │ C-63 pilot-month-summary-print     │          —                            │          —
```

> El plan maximiza el paralelismo por dependencias, no fija el calendario del piloto. Los pasos 1-14 son el **Día 1** (36 changes, con C-64 y C-65; la importación C-27/C-28/C-29 pasó a la semana 1, DD-38); si el calendario aprieta, se recortan C-30 a C-33 (ver "Mínimo para el Día 1"). Los pasos P1-P3 son la **semana 1** y tienen prioridad sobre P4+ (lotes, mermas y conteo inicial antes del primer vencimiento); P4+ se reordena según lo que pida el dueño. C-59 solo se ejecuta cuando PQ-11 esté respondida; no frena a ningún otro. Un solo desarrollador puede seguir la columna que quiera: las columnas indican qué changes se pueden correr en paralelo con worktrees.

---

## FASE 0 — Cimientos

> C-02 y C-03 pueden proponerse en paralelo una vez archivado C-01.

### [C-01] `foundation-setup`
- **Estado**: `[x]` completado (archivado 2026-10-05) · Prioridad **D1**
- **Scope**: Scaffolding del proyecto Next.js + tooling, sin lógica de negocio
  - Next.js (última estable, App Router) + React 19 + TypeScript `strict: true`, pnpm, ESLint + Prettier, Tailwind CSS + shadcn/ui inicializados (`components.json`)
  - Estructura de KB 08 §Estructura de directorios: `src/app`, `src/features`, `src/shared/{db,ui,lib}`, `tests/{e2e,fixtures/imports}`; regla `app → features → shared` verificada por lint
  - `supabase init` (`supabase/config.toml`, `migrations/`, `tests/`, `seed.sql` vacío); clientes `shared/db/{server,browser}.ts` con `@supabase/ssr` y `shared/db/admin.ts` con `import 'server-only'` (sin uso todavía)
  - Vitest + Testing Library y Playwright (proyectos `desktop-keyboard` y `mobile`) con un test de humo de cada uno
  - `.env.example` con las variables de KB 08 (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_SITE_URL`, `SUPABASE_PROJECT_ID`, `SENTRY_DSN` opcional); ningún secreto con valor por defecto
  - Desarrollo en **planes gratuitos** (decisión del fundador): proyecto Supabase de staging (Free) y Vercel Hobby solo para previews de desarrollo, sin datos reales
  - `.gitignore`, README de arranque y convención de Conventional Commits documentada
  - Tests: `vitest run` y `playwright test` de humo en verde; `tsc --noEmit` y `eslint` limpios
- **Dependencias**: ninguna
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/02_descripcion_general.md` §Stack tecnológico, §Entornos
  - `knowledge-base/08_arquitectura_propuesta.md` §Estructura de directorios, §Estrategia de testing, §Variables de entorno
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-03, DD-23, DD-26
  - Skills a cargar: `shadcn`, `vitest`, `playwright-best-practices`, `supabase`

---

### [C-02] `ci-testing-pipeline`
- **Estado**: `[x]` completado (archivado 2026-10-07) · Prioridad **D1**
- **Scope**: Pipeline de CI y guardias automáticas
  - GitHub Actions: jobs `lint`, `typecheck`, `unit` (Vitest), `db` (`supabase start` + `supabase test db` pgTAP), `e2e` (Playwright PC y mobile) con caché de pnpm
  - Guardia que **falla el CI si alguna tabla de `public` no tiene RLS habilitado** (US-005 CA-3), con esquema vacío pasa trivialmente
  - Job que corre `supabase gen types` y verifica que `src/shared/db/types.ts` no tiene diff
  - Helpers pgTAP reutilizables (`tests.create_user(org, role)`, `tests.as_user(...)`, `tests.assert_cross_tenant_denied(table)`) y la convención "toda tabla nueva trae su test A↔B"
  - Vercel: proyecto vinculado y previews por PR apuntando al Supabase de **staging** (nunca a producción)
  - Convención: un PR por change
  - Tests: el pipeline corre verde sobre C-01; un PR de prueba con una tabla sin RLS falla el job `db`
- **Dependencias**: C-01
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/08_arquitectura_propuesta.md` §Estrategia de testing, §Seguridad (Integridad multi-tenant)
  - `knowledge-base/06_funcionalidades.md` US-005
  - `knowledge-base/05_reglas_de_negocio.md` RN-TE-02, RN-TE-08
  - `knowledge-base/02_descripcion_general.md` §Entornos
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`, `playwright-best-practices`, `vitest`

---

### [C-03] `shared-domain-primitives`
- **Estado**: `[x]` completado (archivado 2026-10-26, PR #16, en `openspec/changes/archive/2026-10-26-shared-domain-primitives/`) · Prioridad **D1**
- **Scope**: Utilidades puras de `src/shared/lib` (sin I/O), con tests de tabla
  - `result.ts`: `Result<T, E>` con `ok`/`err` para las Server Actions (códigos de dominio `VT-E*`, `PA-E*`, `CJ-E*`)
  - `money.ts`: montos en **centavos enteros** (`toCents`/`fromCents`), parseo de entrada AR (`1.234,56`), formateo ARS, suma y multiplicación sin coma flotante, redondeo de línea `round(quantity × unit_price, 2)`; la conversión ocurre solo en los bordes (gotcha 1)
  - `dates.ts`: "hoy" y "día" en la zona del local (`America/Argentina/Mendoza`, UTC−3), conversión UTC ↔ local, `daysUntil(expiresOn, today)` (vencido desde el día siguiente, RN-VE-02), fecha serial de Excel → fecha
  - `barcode.ts`: `normalizeBarcode` (solo dígitos; sin espacios, guiones ni apóstrofos), variantes con y sin cero a la izquierda (UPC-A ↔ EAN-13), dígito verificador EAN-8/13 y UPC-A (inválido = advertencia), detección de notación científica
  - `ids.ts`: UUID v7 generado en el cliente (id de venta, RN-OF-01)
  - Tests: RN-CA-03, RN-VE-02, RN-GL-03, gotchas 1 y 16; cada función con al menos 2 casos (feliz + borde)
  - **Notas de C-08 (contrato de `normalizeBarcode`)**: la base valida `barcode_norm ~ '^[0-9]{1,14}$'` con al menos un dígito distinto de cero y **no transforma nada** (lo que no cumple da `23514`). La app tiene que entregar solo dígitos: sin espacios, guiones ni apóstrofo inicial, sin notación científica, nada de 15 dígitos o más. Un código de solo ceros es inválido. El dígito verificador no lo mira la base (la advertencia es de la app). La clave de comparación es `barcode_key = ltrim(barcode_norm, '0')`: `012345678905`, `0012345678905` y `12345678905` son el mismo código. Copiar al test la tabla de casos válidos e inválidos de la tarea 3.4 de `openspec/changes/archive/2026-10-22-catalog-schema-rls/tasks.md` (hecho: `barcode.test.ts` la copia tal cual).
  - **Notas para los consumidores (API final de C-03, `src/shared/lib/`; specs en `openspec/specs/` (`domain-result`, `money-cents`, `local-dates`, `barcode-normalization`, `client-ids`))**:
    - **Convenciones**: todo es puro y sin I/O; las fallas esperables vuelven como `Result` (`ok`/`err`/`isOk`/`isErr`) y los bugs de programación lanzan `RangeError`. Los instantes se pasan por parámetro (`now: Date`); nada lee el reloj salvo `newSaleId`. `uuid` solo se importa en `ids.ts`.
    - **C-10 (escáner)**: `normalizeBarcode(raw)` -> `Result<{ norm, key, warnings }, BarcodeRejection>`, nunca lanza. Si `warnings` incluye `"invalid_check_digit"` -> pedir re-escanear (el código es válido para la base, la decisión es de la UI). Rechazos: `empty`, `scientific_notation`, `decimal`, `invalid_characters`, `too_long`, `all_zeros`.
    - **C-11 y C-12 (caché y alta rápida)**: comparar y buscar con `barcodeKey(norm)` / `isSameBarcode(a, b)` (igual a la columna `barcode_key = ltrim(barcode_norm, '0')`), nunca con `ltrim` a mano ni con una lista de variantes. Una Server Action que escribe en `product_barcodes` puede exigir el tipo `BarcodeNorm` y revalidar con `isBarcodeNorm` (cruza JSON como `string`).
    - **C-13 (carrito y cobro)**: tipos `Cents` / `QuantityMilli` (enteros `number`; `MAX_CENTS`, `MAX_QUANTITY_MILLI`), `toCents` / `fromCents` en el borde con la base (texto decimal, nunca `* 100`), `lineTotalCents(unitPriceCents, quantityMilli)` (mismo redondeo que `round(numeric, 2)` de Postgres: mitad lejos de cero), `sumCents`, `parseArsAmount` / `parseArQuantity` (`Result` con motivo: `empty`, `invalid_format`, `too_many_decimals`, `negative`, `out_of_range`), `ActionResult<T>`, `domainError(code, details?)` con los 26 códigos `VT-*`/`PA-*`/`CJ-*` de KB 13 §10 (`DOMAIN_ERROR_CODES`, `DOMAIN_ERROR_MESSAGES`, `isDomainErrorCode`), y `newSaleId()` al abrir el carrito (UUID v7 = llave de idempotencia de `register_sale`; `isUuidV7` para validar el payload).
    - **C-14, C-17 y C-23 (caja)**: `formatArs(cents, { symbol? })` (siempre con centavos y un espacio no separable (U+00A0) entre el `$` y el número, por ejemplo `$ 1.500,00`; el negativo va delante del símbolo, `-$ 1.500,00`, para las diferencias de caja), y los códigos `CJ-E01` a `CJ-E08` ya están en el catálogo.
    - **C-27 (importación)**: `normalizeBarcode` `scientific_notation` y `decimal` -> `IMP-E05`; `warnings: ["invalid_check_digit"]` -> `IMP-W01`; `isScientificNotation(raw)` suelto si hace falta; `excelSerialToLocalDate(serial, { date1904 })` -> `Result<LocalDate, "invalid_serial">` (pasar `wb.Workbook.WBProps.date1904` de SheetJS). Los códigos `IMP-*` los define C-27 en su módulo con el mismo patrón `Result<T, E>`.
    - **C-30 y C-39 (vencimientos)**: `todayLocal(now, timeZone?)` (zona por defecto `DEFAULT_TIME_ZONE = "America/Argentina/Mendoza"`; pasar `organizations.timezone` cuando exista otra), `daysUntil(expiresOn, today)`, `isExpired(expiresOn, today)` (vencido desde el día siguiente, RN-VE-02), `addDays`, `formatLocalDate`, `formatLocalDateTime`, `toLocalDate`, `toLocalDateTime`, `localDateTimeToUtc`, `localDayBoundsUtc`. `LocalDate` es un `string` `YYYY-MM-DD` (sin marca); `isLocalDate` para validar. La guardia `purity.test.ts` falla si alguien mete `Date.now()`, `new Date()`, `Math.random()`, `crypto.` o `process.env` en `result`, `money`, `dates` o `barcode`.
- **Dependencias**: C-01
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/05_reglas_de_negocio.md` §Catálogo (RN-CA-03), §Vencimientos (RN-VE-02), §Globales (RN-GL-03), §Venta sin conexión (RN-OF-01)
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (1, 14, 16)
  - `knowledge-base/13_ventas_pagos_y_caja.md` §10 Errores de dominio
  - Skills a cargar: `vitest`

---

## FASE 1 — Tenancy, acceso y administración de plataforma

> Dominio **CRITICO** (auth, RLS, membresías, secret key, auditoría): cada change se propone y se revisa antes de escribir código. Archivado C-05, los changes C-06 y C-07 pueden ir en paralelo.

### [C-04] `tenancy-schema-rls`
- **Estado**: `[x]` completado (archivado 2026-10-13, PR #5) · Prioridad **D1**
- **Scope**: Esquema multi-tenant y RLS (fundación de US-005)
  - Migración 001: `organizations` (con `timezone`, `expiry_warning_days`, `expiry_critical_days`, `cash_difference_tolerance`, `sale_void_window_minutes`, `slow_mover_days`), `locations` (con `last_sale_number`), `profiles` (trigger de alta sobre `auth.users`), `platform_admins`, `memberships`, `membership_locations`, `audit_events` (append-only)
  - `UNIQUE (id, organization_id)` en tablas padre y FKs compuestas con `organization_id` como convención (RN-TE-08)
  - Esquema `private`: `is_platform_admin()`, `org_role(org)`, `has_location_access(loc)`, `location_role(loc)`; `security definer`, `stable`, `set search_path = ''`, `revoke execute` a `public`/`anon`; se invocan como `(select private.fn(...))`
  - Políticas RLS de 04 §RLS para todas las tablas de este change; índices `(organization_id)` y `(location_id)`
  - RPC `create_organization` y `create_location` (solo `platform_admin`, auditadas). Los **medios de pago por defecto** y la **"Caja 1"** los agregan C-15 y C-14 con triggers `AFTER INSERT` sobre `organizations` y `locations` (más backfill), para no acoplar este change a tablas que todavía no existen
  - `supabase/seed.sql`: 2 organizaciones demo ("Kiosco Demo Norte", "Almacén Demo Sur"), 1-2 locales cada una, un usuario por rol y un `platform_admin` (credenciales de prueba solo en el seed)
  - Tests pgTAP: la org A no lee, inserta ni actualiza filas de la B en ninguna tabla; membresía `disabled` pierde el acceso; `employee` sin local asignado ve 0 filas; la FK compuesta impide referenciar otra organización; los helpers no son ejecutables por `anon`; el job RLS del CI en verde
  - CI: sumar `supabase db advisors` como paso informativo (no bloqueante) del job `db` (decisión del fundador en C-02)
  - Helpers pgTAP: C-02 dejó `tests.create_user(identifier)`; este change agrega la sobrecarga `tests.create_user(identifier, org, role)` con la membresía real, y cada tabla nueva trae su `tests.assert_cross_tenant_denied` (lo exige el test de cobertura de Vitest)
  - Staging: verificado el 2026-10-13 en el run `38422351265` de `deploy-staging`: `migration list` Local = Remote `20261008200225` y el panel muestra las siete tablas con RLS (**Database** → **Migrations**) (C-02 tarea 13.3)
  - Staging (plan gratuito): el proyecto se pausa tras ~1 semana sin uso y el `SUPABASE_ACCESS_TOKEN` puede vencer. Si `deploy-staging` falla con «project is paused» o «Invalid access token», es una de esas dos causas (la guardia frena antes de tocar la base)
- **Dependencias**: C-01, C-02
- **Governance**: CRITICO
- **Leer antes**:
  - `knowledge-base/04_modelo_de_datos.md` §Tenancy y acceso, §Convenciones comunes, §RLS (funciones helper y políticas)
  - `knowledge-base/03_actores_y_roles.md` §Modelo de pertenencia, §RBAC
  - `knowledge-base/05_reglas_de_negocio.md` §Tenancy (RN-TE-01 a RN-TE-08), RN-AU-04, RN-AU-05
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-02, DD-22, DD-24
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-05] `auth-session-flows`
- **Estado**: `[x]` completado (archivado 2026-10-16, PR #7, en `openspec/changes/archive/2026-10-16-auth-session-flows/`) · Prioridad **D1**
- **Scope**: Autenticación con Supabase Auth (US-002, US-003)
  - Email + contraseña con `@supabase/ssr` (cookies httpOnly); `middleware.ts` o `proxy.ts` según la versión de Next.js instalada (gotcha 19) que refresca la sesión y redirige a `/login`
  - Rutas: `/login`, `/recuperar-contrasena`, `/auth/callback`, `/auth/confirm` (token hash de invitación y recupero), `/actualizar-contrasena` (requiere sesión temporal válida); link vencido o usado → error claro con opción de pedir otro
  - Credenciales inválidas → mensaje genérico que no revela si el email existe; en el servidor se valida con `getUser()`/`getClaims()`, **nunca** `getSession()`
  - Sin registro público (RN-AU-01): signups deshabilitados en `supabase/config.toml`
  - Cierre de sesión con hook de limpieza de datos locales (lo consume C-11)
  - Tests: Vitest (guardas), Playwright (login, recupero, link vencido, invitación con el correo local **Mailpit**: la CLI 2.119 reemplazó a Inbucket), pgTAP del trigger de `profiles`; verificación estática de que `getSession()` no se usa en el servidor
  - Follow-up de C-04 (archivado 2026-10-13): verificar que el rol `authenticated` lee por la Data API las tablas de tenencia. El panel marca «API Disabled» y «custom Data API permissions» en las 7 tablas, probablemente porque `anon` no tiene privilegios; si `authenticated` no lee, migración correctiva
  - Follow-up de C-04 (revisión doble): cerrar el alta abierta. En local, un `POST /auth/v1/signup` crea usuario y perfil; hoy `supabase/config.toml` tiene `enable_signup = true` en `[auth]` y `[auth.email]`: hay que deshabilitarlo ahí y en el panel de Auth (RN-TE-04 y RN-AU-01: sin registro por cuenta propia)
  - **Resultado de C-05 (2026-10-15)**: ambos follow-ups de C-04 cerrados. La Data API anda con una sesión real (`authenticated` lee las siete tablas de tenencia y `anon` recibe `42501`; no hizo falta migración correctiva) y el alta pública quedó cerrada con `[auth] enable_signup = false` (el `enable_signup` de `[auth.email]` NO se toca: en la CLI apaga el proveedor de email entero y rompe el ingreso con contraseña). En staging queda por hacer a mano en el panel (guía en `README.md`, "Auth de staging"). Los límites de `[auth.rate_limit]` están altos **solo** en `supabase/config.toml` local (ver la nota de C-36). Detalle de decisiones y de la revisión doble en `openspec/changes/auth-session-flows/` (hasta que se archive)
- **Dependencias**: C-04
- **Governance**: CRITICO
- **Leer antes**:
  - `knowledge-base/03_actores_y_roles.md` §Rutas públicas
  - `knowledge-base/07_flujos_principales.md` F-02
  - `knowledge-base/06_funcionalidades.md` US-002, US-003
  - `knowledge-base/08_arquitectura_propuesta.md` §Seguridad (Autenticación), §Gotchas técnicos (11, 17, 19)
  - Skills a cargar: `supabase`, `playwright-best-practices`

---

### [C-06] `tenant-context-app-shell`
- **Estado**: `[x]` completado (archivado 2026-10-21, PR #9, en `openspec/changes/archive/2026-10-21-tenant-context-app-shell/`) · Prioridad **D1**
- **Scope**: Contexto de organización/local y shell responsive (US-002, US-004)
  - Layout `(app)/l/[locationId]/…` que valida el `locationId` contra las membresías (sin acceso → `notFound()`, sin filtrar su existencia); selector de local para `owner` y usuarios con varios locales; el local activo va en la URL (DD-24)
  - `features/tenancy`: contexto org/local/rol/usuario en RSC y guardas espejo de la matriz de 03 (`requireRole` y afines); nombre del usuario activo siempre visible
  - Redirección por rol y dispositivo: `employee` con un solo local → `/l/[id]/vender`; `owner` → `/org/estadisticas` en celular y `/l/[id]/vender` en PC (**Suposición**); mientras no exista C-46, el `owner` en celular cae en `/l/[id]/caja`
  - Shell responsive con shadcn: navegación lateral en PC e inferior en celular; las rutas aún no construidas no aparecen en el menú
  - Organización `suspended`: aviso y modo solo lectura (RN-TE-06); membresía deshabilitada → "sin acceso" y cierre de sesión
  - Hook de limpieza de IndexedDB y carrito al cerrar sesión
  - Tests: Vitest + Testing Library (guardas y redirecciones); Playwright: el usuario de A no entra a `/l/[locationB]` (404), el `employee` solo ve sus locales, la membresía deshabilitada cierra la sesión
  - **Notas de C-05 (para este change)**:
    - **Identidad en el servidor:** `requireUser()` (devuelve `{ id, email }` y redirige a `/login` si no hay sesión completa) y `getAuthState()` (devuelve `{ kind, user }`) se importan de `@/features/auth/server` (`server-only`). Nunca `getSession()` (un test falla si aparece en `src/`).
    - **El proxy no es la frontera:** `src/proxy.ts` deja pasar a propósito los POST de Server Actions (header `Next-Action`: una redirección rompería el cliente de Next) y solo refresca la sesión. La protección es que **cada página protegida y cada Server Action** llame a `requireUser()` o `requirePasswordSetup()`. Sumar un test de convención que recorra `src/app/**/page.tsx` y todo export de un archivo `"use server"` y falle si uno protegido no verifica (las acciones públicas —`login`, `requestPasswordReset`, `confirmLink`, `logout`— van en una lista de excepciones con su motivo).
    - **Reemplazar la bienvenida provisoria:** `src/app/page.tsx` (+ `WelcomeScreen` y su test) pasa a la redirección por rol y dispositivo.
    - **Limpieza al cerrar sesión:** punto único de registro en `src/app/logout-cleanups.tsx` (`registerLogoutCleanup(name, task)` de `@/features/auth/logout-cleanup`, ver el comentario del archivo); C-06 registra ahí el estado del local activo.
    - **E2E:** hoy cada spec ingresa por la UI con los usuarios del seed (`tests/e2e/support/auth-ui.ts`); con muchas pantallas protegidas, sumar un proyecto de setup con `storageState` por rol (D14).
    - **Endurecimientos que quedaron como INFO de la revisión doble:** (1) `React.cache` para `getAuthState` antes de que haya varias llamadas por request (hoy es una consulta por request y `getClaims()` verifica el JWT local); (2) `safeNextPath` acepta formas con segmentos punto como `/.//host` (hoy Next normaliza los paths con `//` con un 308): rechazar cuando el pathname resuelto difiere o empieza con `//`; (3) un `getClaims()` que lanza (cookie de sesión adulterada) hoy da un 500 en todas las rutas desde el proxy: `try/catch` que lo trate como `none` (ver la distinción "no se pudo verificar" en la nota de C-11); (4) el guardia de `getSession(` solo ve llamadas literales: evaluar una regla de ESLint; (5) `src/shared/db/browser.ts` no tiene restricción de uso: evaluar `no-restricted-imports`; (6) mostrar el email de la cuenta en `/actualizar-contrasena`.
  - **Notas de C-06 (para los changes siguientes)**:
    - **C-07:** cambiar la rama `platform-admin` de `decideHome` (hoy dibuja la pantalla provisoria `PlatformAdminHome`) por `redirect("/admin")` y usar `requirePlatformAdmin()` de `@/features/tenancy/server` en `/admin/*`; decidir la restricción de imports de `@/shared/db/admin` (hoy sin regla de lint); el alta y la baja de membresías cambian el contexto de tenant (se lee en cada request: la membresía deshabilitada saca a la persona en su próximo toque).
    - **C-09:** `/org/[orgId]/catalogo` con `requireOrgContext(orgId, roles)` (ruta con id de organización: T1, KB 03 y DD-24 actualizados); marcar `catalogo` como `built: true` en `SECTIONS` (`src/features/tenancy/domain/navigation.ts`).
    - **C-11:** registrar la limpieza de IndexedDB y del carrito con `registerLogoutCleanup` (C-06 no registra nada: el local va en la URL y el marco no guarda estado); distinguir "no se pudo verificar la sesión" de "sin sesión".
    - **C-19, C-22, C-46:** marcar `built: true` en el registro (`vender`, `caja`, `estadisticas`) en el mismo PR que la página; el menú y la redirección de inicio (`decideHome`) la toman sola.
    - **Acciones de escritura:** toda Server Action que escribe chequea `writable` del contexto (organización `suspended` = solo lectura, RN-TE-06) además de su guarda de rol.
    - **D8 terminó en el plan B:** la salida por falta de acceso es una página `/auth/sin-acceso` + Server Action `signOutNoAccess` (verificado en la tarea 0.3b: un Route Handler que redirige con 303 no da una navegación completa en una navegación del cliente).
    - **`membership_locations` no tiene `DELETE`, ni siquiera con la secret key (`service_role`):** un futuro "quitar un local a un empleado" necesita una columna de estado o una RPC (hoy solo se deshabilita la membresía entera o se desactiva el local).
    - **Next 16.3.8 → 16.4.x queda pendiente como un change aparte (seguridad):** `16.4.1` corrige un DoS de App Router con Server Actions (alto) y dos RCE críticos (`use cache` con typed arrays e Image Optimization con SVG; el proyecto no usa ninguno); conviene subir a `16.4.2` (tarea 0.3j).
    - **E2E:** sesiones guardadas por rol (proyecto `setup`, solo lectura), tenant descartable (`tests/e2e/support/tenant-fixture.ts`) y `workers: 3` en local; ver el README.
    - **INFO de la revisión doble (no se corrigieron, teóricos):**
      - Las sesiones compartidas por `storageState` (proyecto `setup`, solo lectura) chocan con la rotación del refresh token si una corrida de E2E supera el `jwt_expiry` (1 h): una corrida más larga necesitaría ingresar de nuevo.
      - Un `getClaims()` que falla solo en el servidor (y no en el proxy) podría armar un bucle con el proxy; tiene relación con la distinción "no se pudo verificar la sesión" de la nota de C-11.
      - `buildTenantContext` falla cerrado ante un valor de enum desconocido (rol o estado nuevo en la base): es intencional, la app muestra la pantalla de error en lugar de adivinar.
      - La barra inferior del celular se desborda con más de 4 secciones: C-19 y C-46 tienen que limitarla o agregar "Más".
      - Ronda 2 (teóricos): el test de convención de guardas no comprueba que la guarda sea alcanzable ni con qué argumento se llama, y no cubre las rutas de metadatos ni `generateMetadata`, las rutas `.js`/`.jsx`, ni las Server Actions de `src/features/*/actions.ts` que reciban un `locationId`: **C-19 tiene que guardar sus acciones con `requireLocationContext`/`requireLocationRole`**.
      - Ronda 2: la regla de ESLint del dominio todavía permite importar `@/features/*/server` y `@/features/*/components`, y los relativos `../queries` / `../server`; endurecerla cuando haya más features.
      - Ronda 2: `AutoSubmit` podría entrar en bucle si `signOut` tiene éxito pero las cookies sobreviven; considerar llamar siempre a `clearSessionCookies()` en `signOutThisDevice`.
      - Ronda 2: un `owner` cuya organización no tiene ningún local activo cuenta como "sin acceso" (`hasTenantAccess`): decisión de producto para C-07/C-09 (abrir una PQ: ¿ve igual el área de la organización?).
      - Ronda 2: nada comprueba que no haya un `<Suspense>` alrededor de los `children` de un layout de local (convertiría el 404 en 200); hoy el test de `loading.tsx` cubre solo ese archivo.
      - Ronda 2: el E2E de uniformidad del 404 no compara los encabezados de las respuestas, solo el contenido.
      - Ronda 2: los restos `e2e-*` de la base local crecen con cada corrida: correr `supabase db reset` de vez en cuando.
- **Dependencias**: C-05
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/03_actores_y_roles.md` §RBAC, §Rutas protegidas
  - `knowledge-base/07_flujos_principales.md` F-02
  - `knowledge-base/06_funcionalidades.md` US-002, US-004
  - `knowledge-base/08_arquitectura_propuesta.md` §Patrones aplicados, §Seguridad
  - Skills a cargar: `supabase`, `shadcn`, `playwright-best-practices`

---

### [C-07] `platform-admin-onboarding`
- **Estado**: `[x]` completado (archivado 2026-12-10, PR #51 mergeado el 2026-12-01 con 525d707; en `openspec/changes/archive/2026-12-10-platform-admin-onboarding/`; prueba en staging hecha el 2026-12-10, tarea 9.3) · Prioridad **D1**
- **Scope**: Alta de clientes por el super-admin (US-001, F-01)
  - `/admin/organizaciones`: crear organización (nombre, slug, zona horaria) y locales vía RPC `create_organization`/`create_location` (C-04); listado
  - Invitar usuarios: Server Action **server-only** (`shared/db/admin.ts` con la secret key) → `auth.admin.inviteUserByEmail` → `profiles`, `memberships` (`owner`/`manager`/`employee`) y `membership_locations`; si el email ya existe en otra organización, solo se agrega la membresía; deshabilitar una membresía
  - Cada acción queda en `audit_events` (RN-AU-05)
  - Script de bootstrap del primer `platform_admin` con la secret key, **fuera del SQL versionado** (`scripts/bootstrap-platform-admin.ts`)
  - Guardas: `/admin/*` solo `platform_admin`; la secret key nunca llega al cliente (test que escanea el bundle)
  - Tests: pgTAP (solo ADM crea organizaciones, locales y membresías; deshabilitada corta el acceso en la siguiente consulta), Vitest (guardas), Playwright (alta completa con invitación vía Mailpit)
  - Nota de C-04: las escrituras de tenancy (`create_organization`, `create_location`, altas de `memberships` y `membership_locations`, cambios de estado) las hace el super-admin **con su propia sesión** (políticas ADM y `security invoker`): no hace falta la secret key para eso, solo para invitar usuarios por Auth. C-04 no incluye baja de asignaciones: `membership_locations` no tiene `DELETE` para nadie; si hace falta sacar a alguien de un local (hoy solo se deshabilita la membresía entera), C-07 decide si suma esa baja con política ADM y auditoría. `status` de organizaciones y locales no es escribible por la API: el pase a `suspended`/`inactive` también lo define C-07 (RPC propia). Las RPCs de C-04 quedan documentadas en la migración (comentario junto a cada función). Visibilidad de `profiles` (decisión del fundador 2026-10-09): el owner ve a todo su equipo (activo o deshabilitado); manager y employee solo ven a los miembros activos que comparten un local con ellos (`private.can_view_profile`), así que las pantallas que muestran "quién vendió / quién abrió la caja" (C-19+) deben tolerar un perfil no visible (texto neutro).
  - **Notas de C-05 (para este change)**:
    - **Inbucket → Mailpit:** la CLI 2.119 reemplazó Inbucket por Mailpit (`http://127.0.0.1:54324`; el contenedor se sigue llamando `supabase_inbucket_<proyecto>`). Los E2E de C-05 ya traen los helpers para leerlo (`tests/e2e/support/{mailpit,supabase-admin,fixtures}.ts`, con la fixture `invitedUser`): son el modelo del E2E de alta completa de este change. Variable `MAILPIT_URL` en `.env.local` (la arma `scripts/ci/local-supabase-env.ts`).
    - **Cómo invitar:** `auth.admin.inviteUserByEmail(email, { data: { full_name }, redirectTo })`. El `full_name` del `data` lo copia a `profiles.full_name` el trigger de C-04 (sin él el perfil queda con `full_name` NULL y la bienvenida saluda por el email); el `redirectTo` es `<origen de la request>/auth/callback`, con `resolveRedirectOrigin` (`src/features/auth/domain/redirect-origin.ts`), como hacen los pedidos de recupero. `supabase/tests/030-auth-invited-user.test.sql` ya caracteriza el perfil de un invitado (sin contraseña, sin email confirmado, `invited_at`).
    - **El lado receptor ya existe:** la invitación abre `/auth/confirm?token_hash=…&type=invite` (dos pasos: el GET no gasta el link, el POST "Continuar" lo verifica), define la contraseña en `/actualizar-contrasena` y entra. Con el link vencido o usado, el invitado pide otro desde "¿Olvidaste tu contraseña?" (Supabase le manda un recupero, no otra invitación) y no depende del super-admin.
    - **Staging con la plantilla estándar (D8):** el plan Free con el SMTP por defecto no permite plantillas propias (desde 2026-06-03). Una invitación creada con `inviteUserByEmail` no puede usar PKCE (no hay navegador que guarde el verificador), así que con la plantilla estándar el link vuelve con los tokens en el **fragmento** de la URL (`#access_token=…`), que el servidor no ve. C-07 tiene que resolver las invitaciones de staging con plantilla propia (requiere SMTP propio) o con otro mecanismo; en local y en el CI ya funcionan con las plantillas de `supabase/templates/`.
    - **Límite del PKCE en staging:** `/auth/callback` canjea el código sin `flowId`; si alguien pide dos links de recupero y abre primero el más viejo, fallan los dos (documentado en `design.md`, Risks). Si el SMTP propio (C-36) no lo resuelve, evaluar pasar el `sb_flow_id` que auth-js agrega al `redirectTo`.
    - **Seed intacto:** los E2E nunca crean usuarios `@demo.test` ni piden recuperos para los del seed (lo exige `090-dev-seed.test.sql`); usan `e2e-<aleatorio>@e2e.test` y los borran.
  - **Fix post-archivo de C-07 (2026-12-11)**: en la prueba de staging del 2026-12-10 el fundador hizo clic en "Nueva organización" (PC, apenas cargó la página) y "no pasó nada"; por URL andaba. Causa: `/admin/organizaciones/nueva` es dinámica y no tiene `loading.tsx` (a propósito, para que el 404 salga con su estado), así que Next no la precarga y el clic espera al servidor sin cambiar nada en pantalla; con la función de Vercel en frío eso parece un botón muerto. Descartado con clic y toque reales sobre el build de producción: nada tapa el botón y un clic antes de la hidratación igual navega. Arreglo: `LinkPendingIcon` (`src/shared/ui/link-pending-icon.tsx`, con `useLinkStatus` de Next) cambia el "+" del botón por una ruedita y anuncia "Abriendo…" mientras espera. E2E nuevo `tests/e2e/admin-new-organization-button.spec.ts` (frena la respuesta del servidor y exige el aviso). Spec `platform-admin-area` actualizada. Pendiente: los demás enlaces del admin hacia pantallas dinámicas (menú, filas del listado, "Volver") tienen la misma espera sin aviso.
  - **Notas de C-07 para los changes siguientes (2026-11-30)**:
    - **Resultado:** alta de organizaciones, locales y equipo desde `/admin/organizaciones`, con invitación por email (`INVITE_DELIVERY=email`) o por link (`link`, para staging), cuenta existente (solo se suma la membresía), "Reenviar invitación", "Deshabilitar" y "Reactivar" (estos dos últimos entraron en C-07 por decisión del fundador del 2026-11-24). Bootstrap del primer super-admin con `scripts/bootstrap-platform-admin.ts`. Verificación final: Vitest 6733, pgTAP 2157 (19 archivos), Playwright 316 pasan / 0 fallas, lint, typecheck, build y escaneo del bundle en verde; `judgment-day` aprobado en 2 rondas.
    - **Para C-36:** ver su entrada (`INVITE_DELIVERY` en producción, SMTP propio, bootstrap con `--confirm-host`, `otp_expiry`).
    - **Para C-09 y C-46:** PQ-28 (el dueño de una organización sin locales activos cuenta como "sin acceso"; la UI del admin no deja invitar sin un local activo).
    - **Para después (todavía sin número en el roadmap):** cambiar el rol o los locales de una membresía existente, sacar a alguien de **un** local (`membership_locations` sigue sin `DELETE`) y suspender una organización o un local desde la UI (respuesta 4 del fundador y lista de fuera de alcance). "Reactivar" y "Reenviar invitación" **ya están hechos** en C-07.
    - **INFO de la revisión doble a tener presente:** los listados no tienen paginación (alcanza para el piloto); las organizaciones `e2e-…` creadas por las pruebas no se pueden borrar en local (las limpia un `db reset`); reactivar una membresía de una organización suspendida no está bloqueado.
    - **Entorno de desarrollo (para futuras sesiones):** Playwright ahora levanta **dos servidores** (el proyecto `link-mode` usa el suyo, con `INVITE_DELIVERY=link` y `.next-link`); en esta máquina `pnpm` por corepack puede estar roto (usar los binarios de `node_modules/.bin`); staging recibe las migraciones solo después del merge a `main` (`deploy-staging.yml`), por eso la prueba 9.3 va después del merge.
- **Dependencias**: C-05
- **Governance**: CRITICO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-001
  - `knowledge-base/07_flujos_principales.md` F-01
  - `knowledge-base/03_actores_y_roles.md` §Actores del sistema, §RBAC
  - `knowledge-base/08_arquitectura_propuesta.md` §Seguridad (Secretos, Super-admin)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-21, DD-22
  - Skills a cargar: `supabase`, `playwright-best-practices`

---

## FASE 2 — Catálogo, precios y captura

> C-09, C-11 y C-35 pueden proponerse en paralelo una vez archivados C-06 y C-08. C-10 solo necesita C-03 y puede hacerse antes.

### [C-08] `catalog-schema-rls`
- **Estado**: `[x]` completado (archivado 2026-10-22, PR #13, en `openspec/changes/archive/2026-10-22-catalog-schema-rls/`) · Prioridad **D1**
- **Scope**: Esquema del catálogo con RLS (base de US-010 a US-016)
  - Migración: `categories`, `products` (`unit` unit/kg, `tracks_stock`, `tracks_expiry`, `CHECK (NOT tracks_expiry OR tracks_stock)`, `sale_price`, `reference_cost`, `preferred_supplier_id`, `quick_sale_position`/`quick_sale_label` únicos por organización, `updated_at` con índice `(organization_id, updated_at)` para el delta), `product_barcodes` (`UNIQUE (organization_id, barcode_norm)`), `product_location_settings` (`min_stock`), `suppliers` (`UNIQUE (organization_id, lower(name))`), `price_changes` (append-only; trigger sobre `products.sale_price` con `source`)
  - FKs compuestas con `organization_id`; sin DELETE (se desactiva); RLS según 04 §RLS (el `employee` hace alta rápida y fija el precio **solo si era NULL**, vía RPC)
  - Seed: ~40 productos con EAN-13 válidos (incluye UPC-A ↔ EAN-13), productos sin código con botón de venta rápida, un servicio con `tracks_stock = false`, un producto por peso, productos sin vencimiento; proveedores
  - Tests pgTAP: RLS A↔B por tabla, unicidad de código por organización, el `employee` no edita precios salvo el inicial, `price_changes` registra cada cambio, FK compuesta contra productos ajenos
  - **Resultado de C-08 (2026-10-22)**: una sola migración `20261021150913_catalog_schema_rls.sql` con las seis tablas (`categories`, `suppliers`, `products`, `product_barcodes`, `product_location_settings`, `price_changes`), 16 políticas `<tabla>_<select|insert|update>`, privilegios por columna, sin `DELETE` y 8 funciones nuevas de `private` (la única `security definer` es la del historial). La unicidad de un código es por `barcode_key` (el código sin ceros a la izquierda, columna generada): el UPC-A y su EAN-13 con `0` son el mismo código. Pública solo la RPC `set_initial_sale_price`. Seed: Norte con 40 productos, 7 categorías y 4 proveedores; Sur con 8 productos y 2 categorías. Verificación: pgTAP 13 archivos / 1376 tests, RLS con 3.000 productos por debajo de 35 ms (umbral 100 ms), `db advisors` sin hallazgos propios. Respuestas del fundador (tarea 0.1): el `employee` puede leer `reference_cost` en la base (la app lo oculta: C-09 y C-11); en C-08 no se borran códigos de barras; un producto con precio no vuelve a NULL (se desactiva); los ceros a la izquierda no distinguen códigos. Detalle, tabla de casos de códigos y mediciones en `openspec/changes/catalog-schema-rls/` (design.md y tasks.md).
- **Dependencias**: C-04
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/04_modelo_de_datos.md` §Catálogo y precios, §Índices relevantes, §RLS
  - `knowledge-base/05_reglas_de_negocio.md` §Catálogo (RN-CA-01 a RN-CA-11), §Precios y costos (RN-PC-01, RN-PC-02), §Proveedores
  - `knowledge-base/03_actores_y_roles.md` §RBAC (productos, precios, proveedores)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-27, DD-29
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-09] `catalog-crud-pricing-ui`
- **Estado**: `[x]` completado (archivado 2026-11-01, PR #19, en `openspec/changes/archive/2026-11-01-catalog-crud-pricing-ui/`) · Prioridad **D1**
- **Scope**: ABM del catálogo y precio individual (US-013, US-016)
  - `/org/catalogo`: listado con búsqueda; alta y edición de producto (nombre, códigos con unicidad, categoría, unidad, `tracks_stock`/`tracks_expiry`, stock mínimo, costo de referencia, proveedor habitual); desactivar en vez de borrar; categorías CRUD
  - Server Actions `createProduct`, `updateProduct`, `deactivateProduct`, `createCategory` (Zod → `Result<T, E>`)
  - Cambio de precio individual: muestra el costo y el margen `(precio − costo) / precio`, avisa si queda por debajo del costo (RN-PC-08) y muestra el historial del producto (`price_changes`)
  - `shared/ui/<MoneyInput/>` (centavos; teclado numérico en celular)
  - Productos sin precio claramente indicados; los botones de venta rápida los configura C-26
  - Tests: Vitest (esquemas Zod, margen y aviso), Testing Library (`<MoneyInput/>`), Playwright (código duplicado → error amable; `employee` no edita)
  - **Notas de C-08**:
    - **Guardia del `employee` en la base** (`private.guard_employee_product_write`, trigger `BEFORE` en `products`): el `employee` da de alta sin costo, origen del costo, proveedor habitual ni botón de venta rápida, y en un `UPDATE` solo puede cambiar `sale_price` de NULL a un valor. La app debe reflejarlo (ocultar y no enviar esos campos) y mapear el `42501`. `owner` y `manager` escriben todo.
    - **Un precio no vuelve a NULL** (`23514`): para sacar un producto de la venta se **desactiva** (`status = 'inactive'`). Un inactivo no puede tener botón (`CHECK`): al desactivar, en el **mismo** `UPDATE` poner `quick_sale_position` y `quick_sale_label` en NULL (la UI saca el botón).
    - **Códigos de barras:** no hay `DELETE` en `product_barcodes` (respuesta 2 del fundador). Un código mal cargado se corrige con `UPDATE` o se pasa a otro producto; si C-09 necesita **quitar** códigos, hace falta una migración nueva (`GRANT DELETE`, política y test pgTAP). Duplicados: `23505` sobre `product_barcodes_organization_id_barcode_key_key` (mismo código en otra variante de ceros) o `..._barcode_norm_key`; nombres repetidos: `categories_organization_id_lower_name_key` y `suppliers_organization_id_lower_name_key`.
    - **Costo:** `reference_cost` y `reference_cost_source` (`import` o `manual`) van juntos (los dos NULL o los dos con valor); las fechas `sale_price_updated_at` y `reference_cost_updated_at` las estampa un trigger (no se escriben desde la app). Los textos los normaliza un trigger (espacios, Unicode); marca y etiqueta en blanco quedan NULL.
    - **El `employee` puede LEER `reference_cost` en la base** (respuesta 1 del fundador): la app no debe mostrárselo ni mandarlo al cliente. El historial (`price_changes`) lo ven solo `owner`, `manager` y super-admin.
  - **Resultado de C-09 (2026-10-29)**: sin migración (el fundador confirmó los 16 valores recomendados de la tarea 0.1). Rutas `/org/[orgId]/catalogo` (listado), `…/nuevo`, `…/[productId]` (ficha con códigos, stock mínimo, precio, historial y estado) y `…/categorias`, solo para `owner`/`manager` (el `employee` recibe 404 y no ve "Catálogo"). Feature `src/features/catalog/` (dominio puro, `queries.ts`, `mutations.ts`, `actions.ts` con nueve Server Actions y errores propios `CA-E01`…`CA-E10`), marco de organización (`buildOrgShellModel`, `ShellModel.location` nullable), `marginBasisPoints`/`formatBasisPointsPercent` en `money.ts` y `<MoneyInput/>`. Verificación: Vitest 126 archivos / 3379 tests (baseline 92 / 2473), pgTAP 13 / 1376 sin cambios, Playwright 248 + 7 salteados (baseline 202 + 3), lint, typecheck y build en verde. `judgment-day` aprobado en dos rondas: ninguna vía de costo, proveedor, venta rápida o historial hacia el `employee`; cada acción con su guarda y su chequeo de `writable` antes de la base; sin texto de Postgres hacia el cliente; búsqueda sin `.or()` ni `select("*")`. Los ids se validan con `z.guid()` porque los UUID del seed no siguen la variante RFC. Detalle en `openspec/changes/archive/2026-11-01-catalog-crud-pricing-ui/` (tasks.md 0.2, 0.3, 12.1 y 12.2); specs en `openspec/specs/` (`catalog-management`, `catalog-price-editing`, `money-input`, y `money-cents`, `app-shell` y `tenant-context` actualizadas).
  - **Notas para changes posteriores**:
    - **C-11** (caché local): leer con las listas de columnas por rol (`PRODUCT_COLUMNS_BASIC` para el `employee`, nunca costo, proveedor ni venta rápida) y armar el DTO con `toProductView(row, role)`; los dos están en `src/features/catalog/domain/product-view.ts`.
    - **C-12** (alta rápida): reutilizar `createProduct` (acepta `employee`). Para el `employee` se descartan **antes** de validar el costo, el proveedor, el stock mínimo y la venta rápida; el resultado es la vista básica. Un código ya cargado responde `CA-E02` con el nombre del producto que lo tiene (chequeo previo); si la carrera se da en el `INSERT`, el producto se crea y vuelve `ok` con `warnings`. `listSuppliers` devuelve `[]` para el `employee`. Las acciones se llaman dentro de `startTransition`/`useActionState` (un `notFound()` de la guarda se resuelve en el límite de Next).
    - **C-26** (venta rápida): la ficha muestra el botón como dato de solo lectura ("Botón N: etiqueta") y `deactivateProduct` lo saca en el mismo `UPDATE`.
    - **C-52** (precio masivo): reutilizar `marginBasisPoints` (`money.ts`), `belowCost` y `resolveProductCost` (`catalog/domain/cost.ts`; hoy recibe `lastPurchaseCostCents: null`, C-32 lo completa).
    - **C-53** (historial): la ficha muestra los últimos 20 de `price_changes` (`PRICE_HISTORY_LIMIT`, `toPriceHistoryEntry`, "Otra persona"/"Sistema"); el historial completo y la reversión son de C-53.
    - **Pendientes que quedaron fuera** (riesgo bajo, no bloquean el piloto): el alta no es atómica (si falla un paso posterior al `INSERT` del producto que no sea la carrera del código, devuelve error con el producto creado; la RPC atómica de la pregunta 9 lo resolvería); dos personas cargando a la vez el primer código de un producto chocan con el índice de principal y ven `CA-E10`; apagar "Controla stock" conserva los mínimos guardados; en el área de organización "Cambiar de local" solo cuenta los locales de esa organización; la búsqueda por nombre distingue acentos (pregunta 12).
  - **Notas de C-07 (PQ-28)**: el dueño de una organización sin locales activos hoy cuenta como "sin acceso" y la UI del admin no deja invitar sin un local activo; qué debe ver ese dueño (aviso, crear su primer local u otra cosa) se resuelve acá o en C-46 (`knowledge-base/10_preguntas_abiertas.md` PQ-28).
- **Dependencias**: C-08, C-06, C-03
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-013, US-016
  - `knowledge-base/05_reglas_de_negocio.md` RN-CA-02, RN-CA-06, RN-CA-07, RN-CA-09, RN-CA-11, RN-PC-01, RN-PC-02, RN-PC-07, RN-PC-08
  - `knowledge-base/03_actores_y_roles.md` §RBAC (productos, precio de venta)
  - Skills a cargar: `shadcn`, `vitest`, `playwright-best-practices`

---

### [C-10] `scanner-component`
- **Estado**: `[x]` completado (archivado 2026-11-09, PR #27, en `openspec/changes/archive/2026-11-09-scanner-component/`) · Prioridad **D1**
- **Scope**: Componente único de escaneo (US-091, parte de US-011)
  - `shared/ui/<Scanner/>` + `shared/lib/hid-scanner.ts`: captura global del lector USB (HID) por velocidad de tipeo (< 30 ms entre teclas + `Enter`) aunque el foco esté en otro lado; no confunde el tipeo humano; sin autocompletar
  - Cámara: `BarcodeDetector` si existe; si no, `@zxing/browser` (iOS); requiere HTTPS y gesto del usuario; modo continuo (venta) y de un disparo (compras, conteos)
  - Feedback sonoro y háptico; normalización con `normalizeBarcode` (C-03); lectura parcial con dígito verificador inválido → pide re-escanear
  - Un solo componente reutilizado por venta, compras, mermas y conteos
  - Tests: Vitest + Testing Library (ráfagas rápidas vs. tipeo humano, `Enter`, foco en otro input), Playwright con cámara falsa (`--use-fake-device-for-media-stream`) en el viewport mobile
  - **Notas de C-08**: buscar un código escaneado es una igualdad `barcode_key = ltrim(<código normalizado>, '0')` dentro de la organización (índice del UNIQUE `(organization_id, barcode_key)`); el contrato de `normalizeBarcode` está en las notas de C-03.
  - **Resultado de C-10 (2026-11-06)**: la **cámara del celular es la entrada principal** (fundador, 2026-11-04: la mayoría de los kioscos chicos no tiene lector); el lector USB es el camino secundario. Sin migración. Componente compuesto `Scanner = { Root, Camera, Input, Status }` en `src/shared/ui/scanner.tsx` (+ `scanner-context.ts`, `scanner-camera.tsx`); lógica pura en `src/shared/lib/scanner/` (multiplicador `N*`, resultado del escaneo con la regla del dígito verificador inválido, mensajes, ritmo de lectura, filtro de avistamientos, reanudación, estados de cámara, bucle de lectura, feedback) y `src/shared/lib/hid-scanner.ts` + `scanner/hid-capture.ts` para el lector. Cámara: `BarcodeDetector` nativo si soporta EAN/UPC; si no, ZXing (`@zxing/browser@0.2.1`, `@zxing/library@0.23.0`), solo por `import()` dinámico desde `zxing-engine.ts`, precargado cuando el navegador queda libre: chunk de 468 KiB (122 KiB gzip), fuera del JavaScript inicial de todas las rutas. Formatos EAN-13, EAN-8, UPC-A y UPC-E. Un producto quieto frente a la cámara cuenta una vez (hace falta ausencia real: ≥ 2 cuadros sin verlo y `max(500 ms, 2,5 × ritmo)`); la cámara se apaga al salir de la app y vuelve sola si fueron ≤ 5 min con permiso dado; pausa a los 2 min sin uso en los dos modos (el modo "un disparo" lo confirmó el fundador el 2026-11-06); "un disparo" mantiene la cámara 30 s para "Escanear otro". Página de prueba `/e2e/escaner` solo con `E2E_HARNESS=1` (la pone el `webServer` de Playwright; nunca Vercel) y con sesión; video falso `.y4m` generado en `tests/e2e/global-setup.ts`. Verificación: Vitest 167 archivos / 4.574 tests (baseline 146 / 4.009), pgTAP 13 / 1.376 sin cambios, Playwright 270 + 23 salteados con `--workers=1` (baseline 261 + 18; las specs de cámara solo corren en `mobile`), lint, typecheck, `format:check` y build en verde. `judgment-day` en dos rondas: la 1 tuvo un crítico (un producto quieto se contaba varias veces en celulares lentos) y 9 avisos reales, todos arreglados y re-juzgados; la 2, sin críticos, con sus avisos reales arreglados sin re-juicio → APROBADO. La prueba a mano en celulares reales (tarea 11.3) pasó a C-12 por decisión del fundador. Detalle en `openspec/changes/archive/2026-11-09-scanner-component/` (tasks.md 0.2, 0.3, 11.1, 11.2 y 11.3); spec en `openspec/specs/barcode-scanner/`.
  - **Fix post-archivo de C-10 (2026-11-10)**: confirmación de 3 lecturas en la cámara (`src/shared/lib/scanner/read-confirmation.ts`, antes del filtro de repeticiones): un código se acepta recién cuando se lee igual en 3 cuadros sin otro código en el medio. Motivo: lectura falsa con dígito verificador válido reportada por el fundador (impreso `7790490998309`, la cámara aceptó `4790080998309`). Spec `barcode-scanner` actualizada; el tipeo y el lector USB no cambian.
  - **Notas para changes posteriores (de C-10)**:
    - **C-21** (venta en el celular): usa `<Scanner.Camera mode="continuous">` y compone su búsqueda por nombre al lado de la cámara (el escáner no busca productos).
    - **C-12 y C-19**: resuelven `scan.norm` con `findByBarcode` (caché de C-11) y usan `scan.multiplier`; no reimplementan `N*`. Mientras esté abierta una hoja o diálogo sin escáner propio, pasan `enabled={false}` al `Scanner.Root` (los diálogos abiertos de Radix ya cortan la captura del lector, pero `enabled` es el contrato).
    - **C-33, C-41 y C-44** (compras, mermas, conteos): usan `mode="single"`. Un producto que sigue a la vista no se vuelve a leer con "Escanear otro": hay que sacarlo de cuadro.
    - **C-26**: puede guardar la preferencia de sonido y pasarla como `sound` al `Root`.
    - Un campo que quiera recibir el código como texto (por ejemplo, un buscador) lleva `data-scan-passthrough`.
    - `.env.local` en Windows: crearlo con `... | Set-Content -Encoding utf8NoBOM .env.local` (con `>` PowerShell lo escribe en UTF-16 y Supabase/Next no lo leen); Node 22.17 necesita `--experimental-strip-types` para el script.
    - La corrección "celular primero" de la KB (DD-33, DD-34) la hizo otra sesión (rama `docs/kb-catalog-onboarding-devices`).
- **Dependencias**: C-01, C-03
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-011, US-091
  - `knowledge-base/08_arquitectura_propuesta.md` §Pantalla de venta (POS), §Gotchas técnicos (8, 9)
  - `knowledge-base/07_flujos_principales.md` F-03
  - `knowledge-base/02_descripcion_general.md` §Stack tecnológico (escaneo)
  - Skills a cargar: `vitest`, `playwright-best-practices`

---

### [C-11] `catalog-local-cache`
- **Estado**: `[x]` completado (archivado 2026-11-03, PR #22, en `openspec/changes/archive/2026-11-03-catalog-local-cache/`) · Prioridad **D1**
- **Scope**: Caché local del catálogo con delta (DD-30, parte de US-011)
  - `features/catalog/cache` (IndexedDB, por ejemplo Dexie): productos activos, códigos, precios, categorías y botones de venta rápida; infraestructura extensible para los medios de pago (los agrega C-20); sincronización por delta con `GET /api/catalog/delta?since=` (Route Handler con auth y RLS; incluye desactivaciones); sync al volver al foco y periódica
  - Búsqueda sobre la caché en < 200 ms: tolera ceros a la izquierda y texto parcial sin acentos
  - **Sin costos ni datos de otros locales** en la caché del `employee` (08 §Seguridad): el delta filtra por rol
  - `navigator.storage.persist()`; reconstrucción desde el servidor si el navegador borra el almacenamiento (gotcha 10); borrado al cerrar sesión (hook de C-05/C-06)
  - Base de la cola sin conexión de la Etapa 1 (DD-31), **sin outbox** en la Etapa 0
  - Tests: Vitest con `fake-indexeddb` (delta, desactivaciones, búsqueda con/sin ceros y acentos), prueba de que el `employee` no recibe `reference_cost`, medición < 200 ms con 3.000 productos
  - **Notas de C-05 (para este change, y para C-19)**:
    - **Registrar la limpieza:** en `src/app/logout-cleanups.tsx` (punto único, montado en el layout raíz; ver el comentario del archivo) con `registerLogoutCleanup("<nombre>", tarea)` de `@/features/auth/logout-cleanup`. `LogoutButton` corre `runLogoutCleanups()` antes de la acción `logout`, y `LoginForm` la corre al montarse. Cada tarea tiene un tope de 3 s; una que falla o se cuelga no frena a las demás ni el cierre de sesión.
    - **Cookies `httpOnly` (D2):** el navegador no ve la sesión de Supabase, así que no se puede usar `browser.ts` ni Realtime directo desde el cliente. La sincronización (`GET /api/catalog/delta`) y todo dato del usuario pasan por Route Handlers o Server Actions con la sesión de la cookie.
    - **Contrato `getClaims()` / limpieza (hay que resolverlo ANTES de registrar una limpieza que toque datos sin sincronizar, DD-31):** hoy un `getClaims()` con error se trata como "sin sesión" y `LoginForm` corre `runLogoutCleanups()` al montarse; es inofensivo en C-05 (no hay tareas registradas), pero con la cola de ventas offline sería pérdida de datos. Hay que: (1) distinguir "no se pudo verificar la sesión" (red, Supabase caído) de "no hay sesión"; (2) no borrar datos solo porque se montó `/login`; (3) permitir que una limpieza pueda **vetar o conservar** lo que todavía no se sincronizó. Además `src/app/error.tsx` cierra sesión con un `<form action={logout}>` común, sin pasar por `LogoutButton`: las limpiezas no corren antes, corren al llegar a `/login`.
  - **Notas de C-08**:
    - **Delta:** `products`, `product_barcodes` y `categories` tienen `updated_at` (lo mueve un trigger solo si cambia algún valor) e índice `(organization_id, updated_at)` para el delta; `suppliers` y `product_location_settings` también tienen `updated_at`, pero sin ese índice (si hiciera falta sincronizarlas por delta, se agrega). Desactivar un producto mueve `updated_at`, así que la desactivación viaja en el delta; no hay borrados. `updated_at = now()` es la hora de **inicio** de la transacción: pedir el delta con un solape de unos segundos (`since − 5 s`) y deduplicar por `id`.
    - **Filtrar para el `employee`:** la base le deja leer `reference_cost`, `reference_cost_source` y `reference_cost_updated_at`; el Route Handler del delta tiene que sacarlos de lo que le manda (y no cachear `price_changes`).
    - **Búsqueda por código:** la caché guarda `barcode_key` (el código sin ceros a la izquierda) y compara contra `ltrim(<escaneado>, '0')`, igual que la base.
    - **Medición:** con 3.000 productos la lista completa tarda unos 30 ms y el delta unos 15 ms bajo RLS (mediciones de la tarea 9.3 de C-08).
  - **Resultado de C-11 (2026-11-03)**: sin migración (el fundador confirmó los 10 valores recomendados de la tarea 0.1). Endpoint `GET /api/catalog/delta?location=<uuid>[&since=<ISO>]` (`src/app/api/catalog/delta/route.ts`): `getAuthState()` primero (401), después el local (404 uniforme para mal formado, ajeno, no asignado, inactivo, inexistente y super-admin), después `since` (400; acotado entre 2000 y ahora + 1 día); errores de la base → 503 sin texto de Postgres; headers anti-caché en todas las respuestas. Respuesta `{ version, mode, organizationId, userId, cursor, products, barcodes, categories }`: la misma proyección para todos los roles, **sin costo, origen del costo, proveedor, datos por local, stock ni historial**; el delta pide `updated_at >= since − 60 s` y el cursor nunca retrocede. El proxy suma el tipo de ruta `api` (`/api` y `/api/…` siguen sin redirigir; las páginas sin sesión siguen yendo a `/login`). Caché en `src/features/catalog/cache/` (`idb@8.0.4`, `fake-indexeddb@6.2.6` en los tests): base `catalog-cache` con `meta`, `products`, `barcodes` y `categories`; escritura atómica; completa cada 6 h o ante cambio de persona, organización o formato; Web Lock `catalog-cache-sync` y `BroadcastChannel` entre pestañas; `storage.persist()`; búsqueda en memoria (`foldText`, `searchCatalog`, `findByBarcode` con `barcodeKey`). Provider `CatalogCacheProvider` montado en `src/app/(app)/l/[locationId]/layout.tsx` (solo cruzan `userId`, `organizationId` y `locationId`); limpieza `catalog-cache` registrada en `src/app/logout-cleanups.tsx` desde la entrada angosta `@/features/catalog/logout-cleanup`. Verificación: Vitest 146 archivos / 4009 tests (baseline 126 / 3379), pgTAP 13 / 1376 sin cambios, Playwright 261 + 18 salteados con `--workers=1` (baseline 248 + 7), lint, typecheck, `format:check` y build en verde. Búsqueda con 3.000 productos y 4.000 códigos: p95 de 10 ms por texto y < 1 ms por código; armado del índice p95 67 ms (umbral 200 ms). `judgment-day` en tres rondas, sin hallazgos críticos en ninguna: ninguna vía de costo o proveedor, 404 uniforme y proxy cerrado en todas; las fallas de sincronización entre pestañas y de cierre de sesión se arreglaron; la tercera ronda se cerró por decisión del fundador sin ronda 4 (sus arreglos no tuvieron re-juicio). Detalle en `openspec/changes/archive/2026-11-03-catalog-local-cache/` (tasks.md 0.2, 0.3, 3.4, 11.2 y 11.5); specs en `openspec/specs/` (`catalog-delta-api` y `catalog-local-cache` nuevas; `auth-session` y `catalog-management` actualizadas).
  - **Notas para changes posteriores**:
    - **Cualquier Route Handler nuevo bajo `/api`**: el proxy ya no lo protege (no redirige). Tiene que llamar a `getAuthState()` primero y responder 401 en JSON; `getTenantContext()` llama a `requireUser()`, que hace `redirect()` si la sesión no es completa, así que va después y dentro de un `try/catch`.
    - **C-12** (alta rápida): resolver con `findByBarcode` de `useCatalogCache()` y, después de un alta, llamar a `refresh()` (si ya había una sincronización en curso, `refresh()` se suma a esa y puede no traer el alta: confirmar contra la base como pide F-03).
    - **C-19** (pantalla de venta): usar `search`, `findByBarcode` y `status` (`loading`, `ready`, `stale`, `memory-only`, `unauthenticated`, `no-access`). Resolver el contrato de limpiezas de C-05 (distinguir "no se pudo verificar la sesión" de "sin sesión" y permitir que una limpieza vete el borrado de lo no sincronizado). Hoy un `getClaims()` que falla en el servidor llega como 401 y la pestaña pasa a `unauthenticated` (reintenta cada 5 minutos, conserva la caché). Hay un instante entre el segundo aviso `cleared(logout)` y el fin del `logout()` en que una sincronización disparada por `refresh()` podría volver a llenar la base; hoy lo vuelve a borrar la limpieza de `/login`, pero si C-19 llama a `refresh()` seguido conviene una marca de "cerrando sesión" que rechace escrituras.
    - **C-20** (medios de pago): sumar el conjunto a `DATASETS` y una línea en `catalogDeltaSchema` (`datasets.ts`), extender `CatalogData`, `mergeSyncResult`, `hasChanges` y la escritura completa en memoria, la lectura del servidor (`cache/server.ts`) y subir `CACHE_FORMAT_VERSION` (la sincronización no recorre el registro sola: ver D6).
    - **C-26** (venta rápida): leer `quickSale` (`{ position, label } | null`; la etiqueta puede ser `null`) de cada producto de la caché.
    - **C-29** (conteos): la caché trae los cambios por delta con un solape de 60 s; confirmar en lotes cortos o apoyarse en la completa de cada 6 h.
    - **C-52** (precio masivo) y la búsqueda del admin de C-09: reutilizar `foldText` (búsqueda sin acentos) de `cache/domain/catalog-index.ts`.
    - **Pendientes que quedaron fuera** (riesgo bajo para un piloto de 1 a 3 kioscos): una persona con dos organizaciones abiertas en dos pestañas hace que cada una vuelva a bajar el catálogo completo cada minuto (la base es una sola por dispositivo; se arregla separándola por organización); el endpoint verifica la identidad dos veces por pedido (`getAuthState` y `getTenantContext`); el corte de páginas asume `max_rows ≥ 1000` en PostgREST (hoy 1000 en `supabase/config.toml`); si se vuelve a una versión anterior después de subir el formato, la limpieza no puede abrir la base (`VersionError`).
    - **Tests en el navegador:** con 3 workers y la máquina cargada, specs que ya existían fallan por el `toHaveURL` de 5 s después del login; con `--workers=1` pasan todas. Confirmar en CI.
- **Dependencias**: C-08, C-06, C-03
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-30, DD-31
  - `knowledge-base/08_arquitectura_propuesta.md` §Patrones aplicados (caché local), §Seguridad (Datos locales), §Gotchas técnicos (10)
  - `knowledge-base/06_funcionalidades.md` US-011
  - `knowledge-base/02_descripcion_general.md` §Superficie de API
  - Skills a cargar: `vitest`, `supabase`

---

### [C-64] `shared-product-base`
- **Estado**: `[x]` completado (archivado 2026-11-18, PRs #29 a #32, en `openspec/changes/archive/2026-11-18-shared-product-base/`) · Prioridad **D1**
- **Scope**: Base de productos compartida en dos niveles (DD-34, RE-04, US-010, US-012)
  - Tabla global `public.shared_products` (código → nombre, marca, presentación) **sin `organization_id`** (excepción documentada a la regla 5), RLS sin políticas y sin privilegios para la API; nunca precios, costos ni qué comercio carga o vende cada producto
  - Consulta para tenants solo por la RPC `lookup_shared_product` (cuatro columnas; nunca la fuente ni las fechas) y la Server Action `lookupSharedProduct` + `toQuickCreateSuggestion` para C-12
  - Filtro automático en SQL y en `barcode.ts` (`sharedBaseEligibility`): largo 8/12/13, dígito verificador, prefijos 20–29, peso variable y otros rangos GS1 restringidos
  - Cola "en revisión" privada alimentada por un trigger que nunca frena el alta (C-09, C-12 y C-28); promoción diaria con `pg_cron` cuando 2 o más comercios coinciden en el nombre; al resolverse, la cola olvida qué comercios votaron
  - Revisión del super-admin (`/admin/base-de-productos`, RPCs `admin_*`, auditoría sin ids de organización)
  - Carga inicial con `scripts/shared-products/` desde SEPA / Precios Claros (tarea 1: licencia, PQ-27) y Open Food Facts de respaldo (ODbL, atribución en `/fuentes-de-datos`); RPC de carga solo para `service_role`, que rechaza cualquier campo de precio
  - Tests pgTAP de privacidad: ningún tenant ve la tabla, la cola, la fuente ni quién cargó qué
  - **Respuestas del fundador (2026-11-05):** aporte a la cola sin opt-in (se avisa en el acuerdo del piloto); 2 comercios alcanzan; en C-12 el dígito inválido es un aviso con "cargar igual" (el rechazo duro es solo para la base compartida); nombres del SEPA en "tipo oración"; los códigos de 14 dígitos quedan afuera hasta PQ-26; la excepción a la regla 5 va en la KB y en la migración, no en `CLAUDE.md`
  - **Resultado de C-64 (2026-11-12)**: una sola migración `20261105233009_shared_product_base.sql` (rescatada de la base local el 2026-11-10, cuando la primera implementación se perdió al borrarse su sesión, y rehecha la parte de tests, TS, script y pantallas). pgTAP 18 archivos / 2.060 tests (antes 13 / 1.376), Vitest 187 / 4.845, Playwright de la base compartida 20/20. Tras el `judgment-day`: votos por tanda (sin costo por fila en importaciones), votos fantasma descartados, el rechazo se recuerda por código y nombre, solo cuentan comercios activos, un texto con `$` nunca se promueve solo ni se carga. Licencias SEPA (CC BY 4.0 / 2.5 AR) y Open Food Facts (ODbL / DbCL) aprobadas (PQ-27 decidida). **Pendiente para antes de abrir el registro al público: limitar cuántas consultas hace cada usuario a `lookup_shared_product`** (hoy una cuenta podría recorrer la base).
  - **Staging (tarea 11.3, cerrada 2026-11-17)**: carga real del SEPA del 2026-11-16 (17 cadenas, un zip por cadena): **75.791 productos** (56.891 con marca, 25.658 con presentación) y el job `shared-products-consensus` activo. La revisión de 50 al azar con el fundador trajo dos arreglos de limpieza con recarga: unidades de las cadenas unificadas y el código de envase sacado del final de los nombres (#30 a #32). **Pendiente antes del Día 1: rotar la secret key de staging**, que quedó expuesta en un chat.
- **Dependencias**: C-03, C-04, C-06, C-08 (no depende de C-07: usa `requirePlatformAdmin()` de C-06; C-07 la suma al menú del admin)
- **Governance**: ALTO (toca la separación entre tenants)
- **Leer antes**:
  - `openspec/changes/shared-product-base/` (proposal, design, specs y tasks)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-33, DD-34, RE-04
  - `knowledge-base/10_preguntas_abiertas.md` PQ-21 (decidida), PQ-26, PQ-27
  - `knowledge-base/04_modelo_de_datos.md` §Catálogo y precios, §RLS
  - `knowledge-base/05_reglas_de_negocio.md` RN-CA-03, RN-CA-04, RN-CA-05
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`, `vitest`, `shadcn`, `playwright-best-practices`

---

### [C-12] `product-quick-create`
- **Estado**: `[x]` completado (archivado 2026-11-24, PR #44, en `openspec/changes/archive/2026-11-24-product-quick-create/`; specs: `product-quick-create` (nueva), `catalog-management` y `app-shell` (actualizadas)) · Prioridad **D1**. **Pendiente antes del Día 1:** la prueba a mano en los demás equipos (Android de gama baja, iPhone con Safari, PC con webcam y lector USB, y el encendedor `6902004095218`); en el celular del fundador anduvo bien (2026-11-23).
- **Scope**: Alta rápida de un producto desconocido (US-012, F-03)
  - Hoja `<QuickCreateProduct/>`: un código desconocido la abre con el código precargado; pide nombre y, si viene de la venta, **precio**; alternativa "vender como ítem manual" (callback para C-19)
  - Reutiliza la Server Action `createProduct` (C-09); si dos usuarios crean el mismo código, la violación de `UNIQUE` devuelve el producto existente
  - Resolución: caché local y, ante un fallo, confirmación contra la DB por si la caché está desactualizada (F-03 paso 3)
  - Actualiza la caché local (C-11) y vuelve al flujo de origen; reutilizable por venta, compras, mermas y conteos
  - Tests: Vitest + Testing Library (flujo, duplicado), Playwright (escanear código desconocido → alta → producto agregado), pgTAP (el `employee` inserta pero no edita)
  - **Notas de C-08**:
    - **RPC `set_initial_sale_price(p_product_id uuid, p_sale_price numeric)`** (devuelve la fila de `products`; sirve a cualquier rol de la organización y solo para el **primer** precio; origen `quick_create`. C-19: también acepta un producto en $ 0, con origen `sale_counter`). Errores: `23514` (precio vacío, negativo o con más de 2 decimales), `P0002` (el producto no existe o no es visible), `55000` (ya tiene precio: lo cambia el dueño o el encargado), `42501` (sin permiso, por ejemplo organización suspendida). Un `numeric` fuera de rango sube como `22003`.
    - **Alta del `employee`:** inserta el producto con nombre, unidad y, si ya tiene el precio, `sale_price`; sin costo, proveedor ni botón. Después agrega el código en `product_barcodes` (puede agregar, no cambiar ni mover códigos).
    - **Carrera por el mismo código:** si dos usuarios crean el mismo código, el segundo recibe `23505` sobre `product_barcodes_organization_id_barcode_key_key` (o `..._barcode_norm_key` si es idéntico): buscar el producto por `barcode_key = ltrim(código, '0')` y devolver ese.
  - **Notas de C-64 (base compartida)**:
    - **Cuándo llamar:** solo si el código no está en la caché local (C-11) **ni** en la base del comercio, y recién después de la confirmación contra la DB. Import: `lookupSharedProduct` desde `@/features/shared-products/server`; el mapper y los tipos (`toQuickCreateSuggestion`, `SharedProductSuggestion`) desde `@/features/shared-products`. La acción recibe el código tal como se leyó (la acción lo normaliza) y devuelve `ok(sugerencia | null)` o `err(SP-E01)`; un código interno, de peso variable o con dígito inválido vuelve `ok(null)` sin tocar la base.
    - **El error es "sin sugerencia":** `SP-E01` (o cualquier falla de red) no se muestra como error ni frena el alta: la hoja sigue vacía y editable.
    - **`toQuickCreateSuggestion(s)` devuelve `{ name, brand }`:** el nombre ya trae la presentación agregada al final ("Alfajor X 50 g") salvo que ya estuviera en el nombre. Se precarga en los campos del formulario, siempre editables.
    - **Una sugerencia tardía nunca pisa lo escrito:** si cuando llega la respuesta la persona ya tocó el nombre (o la marca), se descarta o solo completa los campos que siguen vacíos. Un campo tocado es de la persona.
    - **Atribución:** al pie de la hoja, una línea fija "Nombres sugeridos con datos públicos (ver fuentes)", con link a `/fuentes-de-datos`. Nunca la fuente de cada producto.
    - **Dígito verificador inválido en el alta rápida (decisión del fundador, 2026-11-05, pregunta 3):** en el nivel 1 (el comercio) es un aviso fuerte "volvé a escanear" con un botón "cargar igual"; el catálogo de cada comercio acepta lo que cargue (`normalizeBarcode` lo da como advertencia `invalid_check_digit`, nunca como rechazo). El rechazo duro existe solo en la base compartida (nivel 2, `sharedBaseEligibility` y la base).
    - El alta alimenta sola la cola de la base compartida (trigger de C-64): C-12 no tiene que hacer nada más.
  - **Resultado de C-12 (2026-11-19)**: **sin migración**. Dos Server Actions nuevas: `findProductByBarcode` (cualquier rol, incluye inactivos; un código rechazado vuelve `ok(null)`) y `setInitialSalePrice` (envuelve la RPC `set_initial_sale_price`; CA-E08 "Otra persona ya le puso precio."); `mapCatalogDbError` ahora mapea 55000, P0002 y 22003. Hoja `<QuickCreateProduct/>` (`src/features/catalog/quick-create/`) con modo alta y modo "Poner precio" (también para un producto encontrado por nombre, 41133c6); opción "Se vende por peso" (unidad `kg`, precio por kilo); la sugerencia de la base compartida solo completa campos vacíos y sin tocar, y una respuesta de otro código se descarta; avisos "Revisá que el número coincida con el de la caja" y, con dígito inválido, "Cargar igual"; duplicados resueltos con una consulta previa y el manejo de la carrera (devuelve el existente). Dominio puro `resolveScan` + `useScanResolver` (caché primero, después confirma contra la DB). Pantalla **"Productos"** (`/l/[locationId]/productos`, sección `productos`, los tres roles, después de "Vender"): escanear o buscar por nombre (caché local, sin acentos, sin consultas al servidor). Verificación: Vitest 207 archivos / 5.783 tests (final, tras 11.6d), pgTAP 18 / 2.063 (base 18 / 2.060; las 3 aserciones nuevas de `kg` en 041), Playwright (11.4, con main y Next 16.4.6) 301 pasaron / 2 fallaron / 24 salteados; los 2 fallos eran del lector USB de `product-quick-create` y eran de temporización de la prueba: arreglados solo en el test con `tests/e2e/support/usb-reader.ts` (marcas de tiempo por CDP; 80/80 solo y 40/40 bajo carga) y el spec completo en ambos proyectos da 27 passed / 1 skipped / 0 fallos; lint, typecheck, format y build en verde. 11.4 marcada `[x]`. Decisión del fundador (2026-11-20): un primer precio de $0 queda bloqueado (11.6d).
  - **Pendientes y límites de C-12**: en una carrera exacta al insertar, el segundo producto queda sin código (aceptado por el fundador, respuesta 2 de la 0.1); una etiqueta de balanza (prefijo 20–29) no debe guardarse como código de producto (change futuro); la prueba a mano en celulares reales (11.5) sigue pendiente y hay que hacerla antes del Día 1; sigue pendiente limitar la frecuencia de `lookup_shared_product` (viene de C-64).
  - **Notas para C-19**: montar la hoja con `origin="sale"`, `onSellAsManualItem` y `mode="price"` para pedir el precio al cobrar un producto sin precio (se guarda para la próxima vez); decidir qué hacer con un producto inactivo; para un producto `kg`, tipear el peso y calcular el total.
  - **Notas para C-33, C-41 y C-44**: C-33 suma "agregar cantidad / vencimiento / costo" sobre la pantalla "Productos"; C-41 y C-44 reutilizan la hoja.
  - **Mejoras futuras (sin número todavía)**: lectura de etiquetas de balanza con precio o peso en el código (prefijo 20–29) y precio sugerido por costo + margen al cargar.
  - **Prueba a mano pendiente de C-10 (tarea 11.3 del change archivado)**: en la primera pantalla con el escáner, probar en un Android de gama baja (2-3 años), un Android de gama media, un iPhone con Safari y una PC con webcam (y un lector USB si hay): tiempo del toque a la primera lectura, venta continua de 10 productos distintos y el mismo producto quieto, linterna, cambio de cámara, salir a WhatsApp y volver, pausa a los 2 minutos, calor y batería en 15 minutos, "Sin internet → Probar de nuevo". Anotar modelos, tiempos y ajustes de umbrales. Sumar los casos difíciles que encontró el fundador el 2026-11-10 probando con el celular como webcam de la PC: un código **muy chico, curvo y brillante** (encendedor, `6902004095218`; no se leyó por esa vía) y una etiqueta curva de frasco (`7790490998309`, que antes del fix de 3 lecturas se leyó mal). Si el código chico tampoco se lee en el celular de verdad, evaluar para ZXing más resolución de lectura (`MAX_DECODE_WIDTH`) y `TRY_HARDER` cuando el equipo es rápido.
- **Dependencias**: C-09, C-10, C-11, C-64
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-012
  - `openspec/specs/shared-product-base/spec.md` (requisito "Contrato de sugerencia para el alta rápida", una vez archivado C-64)
  - `knowledge-base/07_flujos_principales.md` F-03
  - `knowledge-base/05_reglas_de_negocio.md` RN-CA-05, RN-VT-05, RN-PC-01
  - `knowledge-base/13_ventas_pagos_y_caja.md` §2.2
  - Skills a cargar: `shadcn`, `vitest`

### [C-65] `tolerant-name-search`
- **Estado**: `[x]` completado (archivado 2026-11-26, PR #48, en `openspec/changes/archive/2026-11-26-tolerant-name-search/`) · Prioridad **D1**. Propuesta en PR #47. Resultado: búsqueda tolerante en "Productos" (abreviaturas, errores de tipeo, unidades), sugerencia y carga con nombres limpios, pista del nombre en el alta rápida y en "Catálogo → Nuevo producto". Base compartida de staging recargada con la limpieza nueva (2026-11-25, OK del fundador; 75.791 productos). Prueba a mano del fundador en el celular aprobada; `judgment-day` aprobado en 2 rondas
- **Scope**: Búsqueda por nombre tolerante, limpieza segura de la base compartida y pista en el alta a mano (US-011, US-012). Decisiones del fundador del 2026-11-24
  - **Búsqueda tolerante** en la caché local (sin servidor), con un módulo puro compartido `src/shared/lib/product-text/`: diccionario de abreviaturas y sinónimos de dos sentidos ("desodorante" ⇄ "deo", "galletitas" ⇄ "gall", "shampoo" ⇄ "sha"...; las abreviaturas coinciden solo como palabra entera; el comienzo de 3+ letras de una palabra del diccionario trae sus abreviaturas), errores de tipeo (Damerau-Levenshtein: 1 en palabras de 4 a 7 letras, 2 en las de 8 o más, nada bajo 4 ni en números; en los dos sentidos) y unidades equivalentes ("700cc" = "700 ml"; cc/cm3 → ml, gr/grm → g, lt → l)
  - **Orden por niveles**: exacto (la regla de hoy, con su orden) → con normalización y sinónimos → con errores de tipeo (siempre se muestran, después de los exactos); tope 50; el código manda. Todo precalculado al armar el índice: p95 < 200 ms con 3.000 productos (objetivo interno ≤ 50 ms). Arregla la búsqueda de todos los comercios **sin tocar sus datos**
  - **Limpieza de la base compartida solo donde es seguro**: expandir una abreviatura segura **solo en la primera palabra** ("Deo ..." → "Desodorante ..."; las ambiguas como "Alf" no), unidades dentro del nombre después de un número ("700 cm3" → "700 ml") y marcas en mayúsculas a mayúscula inicial ("REXON" → "Rexon"; siglas como LG o 3M quedan), en la columna y dentro del nombre. Las mismas funciones corren al cargar (scripts) y al leer (`toQuickCreateSuggestion`), así la sugerencia sale limpia sin esperar una recarga. Límite: los nombres de línea cortados por la cadena ("activ emot") no se traducen; los cubre la búsqueda
  - **Bug**: la sugerencia no repite la presentación si el nombre ya tiene la misma cantidad con una unidad equivalente ("Gin HEREDERO 700 cm3 700 ml" → "Gin Heredero 700 ml"; también 1 l = 1000 ml); 150 g ≠ 50 g
  - **Alta a mano**: solo una pista en el campo "Nombre": "Ej: Crema corporal Nivea 400 ml". Cero toques de más; nunca partir el nombre en campos obligatorios. Ideas futuras (no ahora): "¿quisiste decir…?" y "¿ya tenés este producto?"
  - **Recarga de la base compartida de staging** con la limpieza nueva: solo con el **OK explícito del fundador**, después de un ensayo y la revisión de 50 nombres al azar antes/después. Producción (C-36) usa la limpieza nueva directamente
  - Fuera de alcance: búsqueda en el servidor, sinónimos por comercio, prefijos de cadenas de tiendas (HG, Lb, Sp), guía de nombres para el admin, límite de consultas a `lookup_shared_product` (pendiente de C-64), cambiar datos de los comercios
  - Tests: Vitest (módulo puro, índice y niveles, rendimiento con abreviaturas y errores, mapper, limpieza de la carga), Testing Library (pista), Playwright en "Productos" (buscar "desodorante" y con un error de tipeo)
  - **Archivo**: sin espera; C-12 ya está archivado (2026-11-24), así que el requisito nuevo se suma a `openspec/specs/product-quick-create/`
- **Dependencias**: C-11, C-12, C-64
- **Governance**: MEDIO (búsqueda y funciones puras de limpieza); la recarga de la base compartida de staging necesita el OK del fundador (la base compartida es ALTO)
- **Leer antes**:
  - `openspec/changes/tolerant-name-search/` (proposal, design, specs y tasks)
  - `openspec/specs/catalog-local-cache/spec.md` (requisitos "Búsqueda local por código y por texto" y "Búsqueda en menos de 200 ms con 3.000 productos")
  - `openspec/specs/shared-product-base/spec.md` (requisito "Contrato de sugerencia para el alta rápida")
  - `openspec/specs/shared-product-ingestion/spec.md` (requisito "Script de carga inicial desde SEPA y Open Food Facts")
  - `openspec/changes/product-quick-create/` (o su archivo, cuando exista)
  - `knowledge-base/06_funcionalidades.md` US-011, US-012
  - `knowledge-base/08_arquitectura_propuesta.md` §Patrones aplicados (caché local del catálogo)
  - Skills a cargar: `vitest`, `playwright-best-practices`, `shadcn`

---

## FASE 3 — Núcleo de dinero: ventas, pagos y caja (DB y dominio)

> Dominio **ALTO** (RPCs de dinero, constraint triggers, anulaciones): se propone y se espera revisión antes de escribir. Después de C-15, C-16 y C-17 pueden ir en paralelo; C-18 espera a ambos. C-13 es puro y se puede hacer apenas termine C-03.

### [C-13] `pos-payments-domain`
- **Estado**: `[x]` completado (archivado 2026-11-19, PR #36, en `openspec/changes/archive/2026-11-19-pos-payments-domain/`; decisiones del fundador en su `design.md`) · Prioridad **D1**
- **Scope**: Dominio puro de carrito, cobro combinado y payload de venta (cliente y servidor comparten estas funciones)
  - `features/pos/domain/cart.ts`: agregar línea, reescaneo suma 1 (RN-VT-03), `N*`, cantidades en kg (hasta 3 decimales), quitar línea, ítem manual sin stock (RN-VT-04), línea de venta rápida, totales en centavos; errores VT-E02, VT-E03, VT-E04
  - `features/payments/domain/payments.ts`: pendiente, vuelto, "todo efectivo" por defecto, propuesta del pendiente al agregar un medio (RN-PA-06), máximo 1 efectivo, `requires_reference`; errores PA-E01 a PA-E07 (13 §10)
  - `features/pos/domain/sale-payload.ts`: arma el payload de `register_sale` (13 §2.3) con **`id` UUID v7 generado al abrir el carrito**, `sold_at` del dispositivo y `cash_received`; payload autocontenido, serializable e idempotente: **listo para la cola de la Etapa 1** (DD-31)
  - `features/pos/domain/hotkeys.ts`: mapa de atajos de 08 §Pantalla de venta como datos (`F2`, `F4`, `F8`, `F9`, `Esc`, `+`/`-`, `Supr`, `N*`, `?`, `1`-`9`) sin teclas reservadas del navegador; teclas 1-9 por `sort_order` de los medios
  - Tests de tabla (RED → GREEN → TRIANGULATE): los ejemplos de 13 §3.3 (todo efectivo, mitad MP y efectivo, tres medios, inválido PA-E02), redondeo de línea, kg, reescaneo, propiedad "Σ pagos = total"
  - **Notas para los consumidores (API final de C-13; entradas públicas `@/features/pos` y `@/features/payments`, solo dominio puro)**:
    - **Convenciones**: estado inmutable y funciones puras; las fallas esperables vuelven como `Result` con `VT-*` / `PA-*` (`domainError`) y los bugs de programación lanzan `RangeError`. Nada lee el reloj ni el azar: el id entra en `openCart(id)` y el instante en `buildSalePayload({ now, … })`. Desde otra feature se importa solo la entrada pública (ESLint prohíbe `@/features/*/domain/...`).
    - **C-15 (esquema de ventas)**: `PAYMENT_METHOD_KINDS` va al `CHECK` de `payment_methods.kind` con un test que los compare; columna `price_source text check (price_source in ('catalog','set_at_sale'))` en `sale_items`, obligatoria en las líneas `product` y `NULL` en las `manual`, **sin DEFAULT** (corregido en C-15: con un DEFAULT, olvidarse de mandarla quedaría guardado como "precio de catálogo").
    - **C-16 (`register_sale`)**: Server Action = `salePayloadSchema.safeParse` → `checkSalePayload(payload, methods)` (recalcula totales con `lineTotalCents`/`sumCents` y pagos con `validatePayments`; VT-E07 si el total no coincide) → RPC. El payload viene en **centavos enteros** (`total_cents`, `unit_price_cents`, `amount_cents`, `cash_received_cents`) con `version`; convertir al borde con `fromCents`. Comparar `method_kind` con el `kind` real del medio. Guardar `price_source`; en las líneas `set_at_sale` **no** rechazar porque el catálogo tenga otro precio o `NULL`. Validar con `products.unit` que un producto por unidad no lleve fracciones (VT-E03). Los `product_id`, `payment_method_id` y `cash_session_id` tienen que ser UUID válidos (`z.uuid()` de Zod 4 exige versión y variante RFC: ids de seed como `00000000-0000-0000-0000-000000000001` no pasan). Siempre correr `salePayloadSchema` antes de `checkSalePayload` (la continuidad de `line_no` vive en el esquema). **Decidir en C-16** si se rechazan dos líneas con el mismo `product_id` (el carrito nunca las arma: una línea por producto). Recomendación: si llega un `id` existente con otro contenido (otro `total_cents`), devolver error en vez de la venta vieja.
    - **C-19 (pantalla de venta)**: `openCart(newSaleId())` al abrir el carrito; el reducer usa `addProduct`, `addProductWithPrice`, `scanQuantity` (con `Scan.multiplier`; en kg devuelve `ask_weight`), `addManualItem`, `incrementLine`, `decrementLine`, `setLineQuantity`, `removeLine`, `cartTotals`, `checkCartForCheckout`. Resultados: `needs_price` → pedir el precio y guardarlo en el catálogo o pasar a ítem manual (nunca dejar de vender); `decrementLine` → `changed` (aviso "Se quitó 1 <producto>"), `confirm_removal` ("¿Quitar <producto> de la venta?", `Enter`/`Esc`) o `edit_weight`. Atajos con `resolveHotkey(evento, "cart")` y la ayuda con `hotkeyHelp`. **Antes de construir la pantalla, resolver el conflicto de RBAC del precio $ 0** (KB 03, RN-PC-01, specs `catalog-pricing` / `catalog-price-editing`, `set_initial_sale_price` falla con $ 0) y el origen propio en `price_changes` (ver design §"Entregas a otros changes").
    - **C-20 (cobro)**: `startCheckout(total, methods)` arranca todo en efectivo; el **efectivo es el resto** (nunca se tipea su monto): el cajero tipea los otros medios (`addPayment`, `setPaymentAmount`, `setPaymentReference`, `removePayment`) y lo recibido (`setCashReceived`); mostrar `pendingCents` / `changeCents`. Al confirmar: `confirmCheckout` → `buildSalePayload` con `now` en ese momento. **El payload armado es la unidad de reintento**: si el resultado es incierto, bloquear el carrito y reenviar el mismo payload. Teclas `1`-`9` con `paymentMethodSlots`; el choque dígitos/monto se resuelve por foco.
    - **C-26 (medios de pago)**: `PaymentMethod` (`id`, `name`, `kind`, `requiresReference`, `sortOrder`, `isActive`); `sort_order` define las teclas `1`-`9` (los inactivos y del décimo en adelante quedan sin tecla); a lo sumo un efectivo activo.
    - **C-34 (sin conexión)**: guardar y reenviar el mismo payload ya armado (mismo `id` y mismo contenido), nunca rearmarlo desde el carrito.
- **Dependencias**: C-03
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/13_ventas_pagos_y_caja.md` §2.2, §2.3, §3, §10, §11
  - `knowledge-base/05_reglas_de_negocio.md` §Ventas, §Pagos, §Fórmulas (Cobro)
  - `knowledge-base/08_arquitectura_propuesta.md` §Pantalla de venta (POS)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-11, DD-12, DD-13, DD-31
  - Skills a cargar: `vitest`

---

### [C-14] `cash-sessions-schema`
- **Estado**: `[x]` completado (archivado 2026-12-15, PR #63 mergeado el 2026-12-15 con 977eec5, propuesta en el PR #55; en `openspec/changes/archive/2026-12-15-cash-sessions-schema/`) · Prioridad **D1** · ✅ PQ-05 respondida (DD-36, SU-04); supuestos SU-03 un cajón, SU-16 email por empleado. Decisiones del fundador (2026-12-11): sesión olvidada = abierta hace más de 16 h; el retiro lo registra cualquier rol
- **Scope**: Cajas, sesiones y movimientos (base de US-040, US-041)
  - Migración: `cash_registers` (trigger `AFTER INSERT` sobre `locations` crea la "Caja 1" + backfill, DD-16), `cash_sessions` (índice único parcial `(register_id) WHERE status = 'open'`; `previous_session_id`, `opening_expected`, `opening_difference`), `cash_movements` (`expense`/`supplier_payment`/`withdrawal`/`deposit`/`refund`; `CHECK` de descripción obligatoria en gasto; `purchase_id` y `sale_id` sin FK por ahora: las agregan C-31 y C-15)
  - `private.session_is_open(session)`; RLS según 04 §RLS; `cash_movements` con privilegios por columna y trigger que solo permite anular
  - RPC `open_cash_session(register_id, opening_float)` (`security invoker`): guarda lo contado en el cierre anterior como `opening_expected` y la `opening_difference`; rechaza CJ-E01 (ya hay una abierta), CJ-E02 (sesión olvidada) y CJ-E03 (monto inválido)
  - Seed: una sesión abierta y movimientos de cada tipo (las sesiones cerradas las siembra C-17)
  - Tests pgTAP: una sola sesión abierta por caja (dos aperturas simultáneas → la segunda falla), sesión olvidada → CJ-E02, movimiento solo con sesión abierta, UPDATE de columnas de monto rechazado, RLS A↔B
  - Nota de C-04 (D11): el trigger `AFTER INSERT` sobre `locations` corre con los permisos de quien llama a `create_location` (el super-admin, `security invoker`). La función del trigger debe ser `security definer` en `private` (con `search_path = ''`, sin `EXECUTE` para `anon`) **o** `cash_registers` debe tener una política de inserción para el super-admin; si no, el alta de un local fallará por RLS. Probado en C-04 con un trigger de prueba: ve el alta y el id devuelto.
  - **Notas para los que siguen (apply 2026-12-14)**: los códigos de dominio viajan en el `hint` (CJ-E01 a CJ-E04 y CJ-E08 en sesión cerrada); `has_late_sales` no existe todavía (lo trae el change de ventas tardías con su excepción a la inmutabilidad); el cierre forzado no existe (C-54). Fixtures para C-15, C-17 y C-22: `tests.cash_register_of`, `tests.open_cash_session` y `tests.close_cash_session_for_tests` (C-17 lo puede reemplazar por su RPC real). C-17: `authenticated` no tiene `UPDATE` sobre `cash_sessions`; el cierre entra con su RPC y el trigger de inmutabilidad ya deja pasar solo `open → closed` completo. C-22: el límite de 16 h se lee de `private.cash_session_forgotten_after()`; un movimiento en caja cerrada devuelve `55000` + CJ-E04 también por la API, y los CHECKs de datos por tipo tienen nombre para traducirlos a CJ-E06.
- **Dependencias**: C-04, C-08
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/04_modelo_de_datos.md` §Caja, §RLS
  - `knowledge-base/13_ventas_pagos_y_caja.md` §5, §7
  - `knowledge-base/05_reglas_de_negocio.md` §Caja (RN-CJ-01 a RN-CJ-05, RN-CJ-11 a RN-CJ-13)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-14, DD-16, DD-25
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-15] `sales-payments-schema`
- **Estado**: `[x]` completado (archivado 2026-12-15, PR #66 mergeado el 2026-12-15 con 34f30aa, propuesta en el PR #65; en `openspec/changes/archive/2026-12-15-sales-payments-schema/`; diseño aprobado el 2026-12-15 con el detalle del fiado, DD-39) · Prioridad **D1** · ✅ PQ-02 (DD-35, fiado fuera; venta fiada con el medio "Fiado (libreta)", SU-17), PQ-04 (7 medios por defecto con Fiado, DD-39), PQ-05 (DD-36). Dejar el tipo de medio de pago extensible para una futura cuenta corriente
- **Scope**: Tablas de ventas, pagos y medios con las invariantes de dinero en la base
  - Migración: `payment_methods` (trigger `AFTER INSERT` sobre `organizations` crea los 7 medios por defecto en orden, con "Fiado (libreta)" al final (DD-39) + backfill; `UNIQUE (organization_id) WHERE kind = 'cash' AND is_active`; `requires_reference`), `sales` (`id` lo genera el cliente, `sale_number`, `sold_at`, `status`, `origin` online/offline_queue, `late_sync`, `fiscal_document_id NULL`, columnas de anulación), `sale_items` (`item_type` product/manual, `list_price`, `unit_cost`, `cost_basis`, `sold_at` copiado, `UNIQUE (sale_id, line_no)`), `payments` (`method_kind`, `cash_received`, `change_given`, `reference`, `external_provider`/`external_id` NULL, índice único parcial), `fiscal_documents` (placeholder sin políticas de escritura)
  - **Constraint triggers `DEFERRABLE INITIALLY DEFERRED`**: ≥ 1 línea, Σ pagos confirmados = total, ≤ 1 pago en efectivo; CHECKs de pago y vuelto
  - Documentos inmutables: sin DELETE; `REVOKE UPDATE` + `GRANT UPDATE (status, voided_at, voided_by, void_reason, voided_in_session_id)` y trigger que rechaza cualquier otro cambio; FKs compuestas (producto, medio, sesión del mismo tenant); FK `cash_movements.sale_id`
  - Vista `product_costs` (`security_invoker = true`) con `reference_cost` y `sale_price`; C-31 le suma el costo del último ingreso
  - RLS según 04 §RLS (`employee` lee las ventas de su local salvo que PQ-05 lo restrinja); índices de 04 §Índices
  - Tests pgTAP: Σ ≠ total falla al `COMMIT`, venta sin líneas falla, dos efectivos falla; UPDATE de columnas no permitidas rechazado; DELETE imposible; RLS A↔B en cada tabla; FK compuesta contra producto, medio o sesión ajenos; un solo efectivo activo
  - Nota de C-04 (D11): igual que en C-14, el trigger `AFTER INSERT` sobre `organizations` corre con los permisos del super-admin que llama a `create_organization`: su función debe ser `security definer` en `private` o `payment_methods` debe tener política de inserción del super-admin. Recordar que toda tabla nueva necesita `organization_id`, `revoke`/`grant` explícitos (los privilegios por defecto de la Data API se retiran para todos los proyectos desde 2026-10-30), las políticas `<tabla>_<comando>` y su `tests.assert_cross_tenant_denied`; y que cada función nueva en `private` repite el `revoke`/`grant` de `EXECUTE`.
  - **Notas para los que siguen (apply 2026-12-15)**: los códigos viajan en el `hint` (VT-E02, VT-E06, VT-E07, VT-E09, VT-E10 y PA-E01). La base completa sola `sale_number`, `line_total`, `change_given` y `sale_items.sold_at`. Una venta queda sellada al confirmarse: no acepta más líneas ni pagos. Las invariantes corren al `COMMIT`; en un test se fuerzan con `SET CONSTRAINTS ALL IMMEDIATE`. Fixtures: `tests.payment_method_of` y `tests.create_sale`.
- **Dependencias**: C-14, C-08
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/04_modelo_de_datos.md` §Pagos, §Ventas, §Vistas y funciones derivadas, §RLS
  - `knowledge-base/13_ventas_pagos_y_caja.md` §2.1, §2.3, §3, §9
  - `knowledge-base/05_reglas_de_negocio.md` §Ventas, §Pagos (RN-PA-02, RN-PA-03, RN-PA-05, RN-PA-07)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-05, DD-11, DD-25
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-16] `register-sale-rpc`
- **Estado**: `[x]` completado (archivado 2026-12-19, PR #74 mergeado el 2026-12-18 con 890ef39, propuesta en el PR #68; en `openspec/changes/archive/2026-12-19-register-sale-rpc/`; migración comprobada en staging; diseño aprobado el 2026-12-16 por el Ing. Kioscos, por delegación del fundador, P1 a P3, DD-41) · Prioridad **D1**
- **Scope**: Registro atómico e idempotente de ventas (US-020 a US-022 del lado servidor, F-05)
  - RPC `register_sale(payload)` `security invoker`, una transacción (13 §2.3): **idempotente por `id`** (devuelve la existente), verifica sesión `open` del local (VT-E01, VT-E06), congela `description`, `category_id`, `list_price`, `unit_cost` y `cost_basis` desde `product_costs`, inserta `sales`, `sale_items` y `payments` copiando `cash_session_id` y `method_kind`
  - **Notas de C-15 (la base ya lo hace)**: la RPC **no numera** ni toca `locations`, y **no escribe** `sale_number`, `line_total`, `change_given` ni `sale_items.sold_at`: los completa la base. Busca el `id` **antes** de insertar; si dos reintentos chocan, atrapa la violación de clave primaria y devuelve la venta existente. Nunca `ON CONFLICT DO NOTHING`: gastaría un número. Termina con `SET CONSTRAINTS ALL IMMEDIATE` para traducir los códigos que viajan en el `hint`. Los ids demo de sesiones (`e300`) y productos (`f000`) no pasan `z.uuid()` de Zod 4: una prueba de punta a punta con el seed necesita otros ids o cambiarlos
  - **Recalcula** totales y vuelto con la misma lógica que el cliente (C-13) y rechaza diferencias (VT-E07); `sold_at` con más de 10 min de desvío respecto del servidor → usa la hora del servidor y registra el desvío (RN-OF-02)
  - Server Action `registerSale` (Zod + dominio de C-13 → RPC → `Result<T, E>` con códigos VT-E* y PA-E*)
  - **Listo para la cola** (DD-31): contrato de payload estable y reintentable; `origin = 'online'` (la columna admite `offline_queue` para la Etapa 1)
  - Tests pgTAP: dos llamadas con el mismo `id` → una venta; sesión cerrada → VT-E06; numeración correlativa sin saltos bajo concurrencia; cada PA-E*; stock negativo no bloquea; ítem manual sin producto; usuario de otro local rechazado. Vitest: mapeo de errores
- **Dependencias**: C-15, C-13
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/13_ventas_pagos_y_caja.md` §2.3, §10, §11
  - `knowledge-base/07_flujos_principales.md` F-05
  - `knowledge-base/05_reglas_de_negocio.md` RN-VT-02 a RN-VT-07, RN-VT-12, RN-OF-01, RN-OF-02
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (7)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-31
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`, `vitest`

---

### [C-17] `cash-close-rpc`
- **Estado**: `[x]` completado (archivado 2026-12-18, PR #70 mergeado el 2026-12-18 con 0bdf9e9, propuesta en el PR #69; en `openspec/changes/archive/2026-12-18-cash-close-rpc/`; diseño aprobado el 2026-12-16 por el Ing. Kioscos, por delegación del fundador: la nota se escribe antes de ver la diferencia y el empleado no ve lo vendido en efectivo hasta cerrar, DD-40) · Prioridad **D1** · ✅ PQ-15 (DD-38)
- **Scope**: Efectivo esperado y cierre con arqueo (US-042, US-043 del lado servidor, F-08)
  - Vista `cash_session_balances` (`security_invoker = true`): `opening_float` + pagos en efectivo confirmados (monto aplicado) + aportes − gastos − pagos a proveedor − retiros − devoluciones (RN-CJ-06)
  - `cash_session_method_totals` (snapshot al cerrar: `system_amount`, `payments_count`, `declared_amount` opcional, `difference`); RLS (`declared_amount` editable por O/M)
  - RPC `close_cash_session(session, counted, count_detail?, declared_by_method?, note?)`: lock de la sesión, esperado, diferencia, nota obligatoria si `|diferencia| > cash_difference_tolerance` (CJ-E05), congela `expected_cash`, `counted_cash`, `cash_difference`, `closing_snapshot` y los totales por medio; `close_kind = counted`; sesión cerrada inmutable (CJ-E04, CJ-E08); auditoría
  - **Notas de C-15**: bloquear la sesión con `FOR UPDATE` **antes** de calcular el esperado; la venta la toma con `FOR SHARE`, así una espera a la otra y ninguna queda afuera del arqueo (probado con dos conexiones). El trigger de `cash_movements` de C-14 todavía mira `session_is_open` sin bloqueo y tiene esa misma carrera: pasarlo a `FOR SHARE` en este change
  - `features/cash/domain/cash.ts` (puro) con su espejo SQL: esperado, diferencia, tolerancia, diferencia entre turnos
  - Seed: sesiones cerradas con sobrante, con faltante y sin diferencia
  - Tests: Vitest de tabla con el ejemplo de 13 §6.2 (esperado 13.000, contado 12.700, diferencia −300), ventas anuladas y cada tipo de movimiento; pgTAP: snapshot congelado, nota requerida, venta que llega después del cierre rechazada (VT-E06), sesión cerrada no admite movimientos, RLS A↔B
  - **Notas para los que siguen (apply 2026-12-17)**: el error nuevo `CJ-E09` (datos del cierre inválidos) está en `@/shared/lib/result`; `CJ-E05` viaja sin montos ni detail (no revela si falta o sobra). El cierre es `security definer` y bloquea la sesión con `FOR UPDATE`; ventas, movimientos y anulaciones la toman con `FOR SHARE` (`private.lock_open_session`). Arnés de dos conexiones en `tests/db/harness.ts` (`createCashFixture`, `beginAs`, `waitUntilBlockedBy`) y `pnpm test:db:race` en el job `db`. Helpers pgTAP nuevos: `tests.create_mixed_sale`, `tests.void_sale`, `tests.load_example_shift`. Seed: tres cajas cerradas en Almacén Demo Sur (sin diferencia, sobrante +100 y faltante −300, con nota)
  - **Notas de C-16**: `register_sale` usa el cierre tal como quedó. `tests/db/harness.ts` suma `actAs` (cambia de identidad dentro de una transacción abierta) e `insertCashSale` acepta el `id` de la venta.
- **Dependencias**: C-15
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/13_ventas_pagos_y_caja.md` §5.4, §6, §10
  - `knowledge-base/05_reglas_de_negocio.md` §Caja (RN-CJ-06 a RN-CJ-11), §Fórmulas (Efectivo esperado y arqueo)
  - `knowledge-base/04_modelo_de_datos.md` §Caja, §Vistas y funciones derivadas
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-14, DD-15
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`, `vitest`

---

### [C-18] `void-sale-rpc`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · ✅ PQ-06, PQ-07 (DD-38)
- **Scope**: Anulación de ventas (US-024 del lado servidor, F-06)
  - RPC `void_sale(id, reason)` `security invoker`: motivo obligatorio (VT-E10); venta y pagos → `voided`; guarda `voided_in_session_id`; permisos: `owner`/`manager` cualquier venta de sus locales, `employee` solo las propias, de la sesión abierta y dentro de `sale_void_window_minutes` (VT-E08); ya anulada → VT-E09; sesión de la venta cerrada → "posterior al cierre" sin tocar el arqueo congelado (RN-VT-10); evento en `audit_events`
  - `features/pos/domain/void-policy.ts` (puro) con su espejo SQL: quién anula, ventana, efectos según el estado de la sesión (13 §4.2)
  - Efectos derivados: el esperado de `cash_session_balances` baja solo con la sesión abierta; el stock deja de restar (se verifica sobre `stock_events` cuando exista C-31)
  - La devolución de efectivo posterior al cierre usa el movimiento `refund` ya soportado por C-14
  - **Notas de C-15**: este change agrega las políticas de `UPDATE` de `sales` y `payments` (hoy nadie puede anular por la API), manda `voided_in_session_id` (de una sesión del mismo local) y anula la venta y todos sus pagos en la misma transacción, o la base la rechaza al confirmar. Sembrar una devolución demo: desde C-15 `cash_movements.sale_id` exige una venta real del mismo local
  - Tests pgTAP: matriz rol × ventana × estado de la sesión; anular dos veces; UPDATE de otras columnas imposible; RLS A↔B. Vitest: tabla de `void-policy`
  - **Notas de C-17**: anular una venta con la sesión abierta cambia el esperado, así que `void_sale` debe tomar la sesión con `private.lock_open_session` (`FOR SHARE`) antes de anular, o el cierre puede congelar un número viejo. `tests/db/cash-close-race.db.test.ts` hoy prueba la anulación de un **movimiento** contra el cierre en los dos órdenes: sumar los dos casos con `void_sale`. El esperado de `cash_session_balances` y el snapshot congelado ya excluyen las ventas anuladas
  - **Notas de C-16**: un reintento de `register_sale` sobre una venta anulada devuelve la venta con `status: "voided"` y `already_registered: true`: no la revive. `device_sold_at` queda sellada por el trigger de inmutabilidad. La carrera de `void_sale` contra el cierre se puede armar con `register-sale-race.db.test.ts` como modelo.
- **Dependencias**: C-16, C-17
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/13_ventas_pagos_y_caja.md` §4
  - `knowledge-base/07_flujos_principales.md` F-06
  - `knowledge-base/05_reglas_de_negocio.md` RN-VT-09, RN-VT-10, RN-VT-14
  - `knowledge-base/03_actores_y_roles.md` §RBAC (Ventas)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-10, DD-25
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`, `vitest`

---

## FASE 4 — Pantalla de venta, cobro y caja (UI)

> C-19 abre la fase; después C-20, C-26 y la rama de caja (C-22 → C-23) corren en paralelo. C-21, C-24 y C-34 esperan a C-20.

### [C-19] `pos-sale-screen`
- **Estado**: `[x]` completado (archivado 2026-12-29 en `openspec/changes/archive/2026-12-29-pos-sale-screen/`; propuesta en el [PR 77](https://github.com/sordi005/gestion-locales/pull/77), tandas A, B y C en los PR [78](https://github.com/sordi005/gestion-locales/pull/78), [80](https://github.com/sordi005/gestion-locales/pull/80) y [82](https://github.com/sordi005/gestion-locales/pull/82), con el OK del CEO a la B y la C el 2026-12-29. Para las pruebas completas: la cámara en el mostrador y un producto desactivado por peso) · Prioridad **D1** · ✅ PQ-03 (DD-36) · ⚠ CONDICIONAL PQ-12 (por peso, parcial). **P1 a P4 decididas por el CEO (2026-12-19): A en las cuatro** (el empleado corrige una vez un precio en $ 0; aviso al cerrar sesión con una venta cargada; peso en kilos; producto desactivado como ítem manual)
- **Tandas (tres PRs)**: A, estado y carrito guardado; B, pantalla, teclado y E2E (la prueba el CEO en el celular); C, precio $ 0 en la base (**ALTO**, con el "dale" del CEO). A y B son una sesión de apply cada una; B no espera a C
- **Scope**: Pantalla de venta, layout de PC con teclado y lector (US-020, US-092, parte de US-093)
  - Ruta `/l/[locationId]/vender`; si no hay sesión de caja abierta, lleva a `/l/[id]/caja` (apertura, C-22)
  - Estado del carrito (reducer) sobre el dominio de C-13, **persistido en IndexedDB** a cada cambio y recuperado al recargar (RN-OF-03); `id` de venta UUID v7 al abrir el carrito (DD-31)
  - Layout de PC: foco permanente en el campo de escaneo, captura global del lector (`<Scanner/>`), tabla de carrito con línea seleccionada, total grande siempre visible, indicadores (usuario, caja abierta, conexión, contador de vencimientos que llena C-39)
  - Entrada: escaneo o búsqueda `F2` sobre la caché (C-11), reescaneo suma 1, `N*` + escaneo, producto por kg pide la cantidad; producto sin precio no entra (RN-PC-01); código desconocido → `<QuickCreateProduct/>` (C-12) o ítem manual `F8`
  - `shared/ui/<Hotkeys/>`: `↑`/`↓`, `+`/`-`, `Supr`, `F2`, `F4`, `F8`, `F9`, `Esc` con confirmación, `?` muestra el mapa de atajos; sin teclas reservadas del navegador
  - `Cobrar` (`F9`) navega al cobro de C-20; indicador de conexión permanente (el reintento lo completa C-34)
  - Tests: Vitest (reducer y persistencia con `fake-indexeddb`), Testing Library (atajos, foco), Playwright en viewport PC **solo teclado**; cronometraje informativo de 3 ítems + efectivo < 10 s (**Suposición**)
  - **Notas de C-05 (para este change)**: registrar la limpieza del carrito y del borrador de la venta en `src/app/logout-cleanups.tsx` (`registerLogoutCleanup`, ver la nota de C-11). Con cookies `httpOnly` no hay Supabase directo desde el navegador: el cobro y la sincronización pasan por Server Actions o Route Handlers. **Antes** de registrar una limpieza que toque ventas sin sincronizar (DD-31) hay que resolver el contrato de la nota de C-11: distinguir "no se pudo verificar la sesión" de "no hay sesión", no borrar por montar `/login` y dejar que la limpieza conserve lo pendiente.
  - **Notas de C-13 (decisión del fundador, 2026-11-18)**: un producto sin precio (`NULL` o $ 0) **no se rechaza**. `addProduct` devuelve `needs_price` y la pantalla ofrece dos caminos. (a) Ponerle el precio en el mostrador: **cualquier empleado** puede, el precio **se guarda en el catálogo** y la línea entra con `priceSource: "set_at_sale"`, así que el stock se mueve normal. (b) Venderlo como ítem manual (`F8`). Si guardar el precio falla, igual se vende con `set_at_sale` y un aviso: nunca dejar de vender. **Conflicto de permisos a resolver acá**: con precio `NULL` ya sirve `set_initial_sale_price`, pero con $ 0 chocan RN-PC-01, la matriz de KB 03 y la spec `catalog-price-editing` (el `employee` recibe CA-E04). Recomendado: tratar $ 0 igual que `NULL` y registrar el cambio en `price_changes` con origen `sale_counter`. Detalle en "Entregas a otros changes" del design de C-13.
  - **Notas de C-16**: la RPC rechaza un precio de $ 0 (VT-E04) y un producto inactivo (VT-E05), con `details.line_no` para marcar la línea. Un precio distinto al de lista y el stock negativo no frenan la venta.
  - **Notas de C-22**: el botón "Abrir la caja" de la tanda B es un enlace a `cashOpenHref(locationId, { returnTo: "vender" })` (de `@/features/cash`); después de abrir, la caja ofrece volver a Vender. La caja abierta se lee con `readOpenCashSession` de `@/features/cash/server`. Falta el test de ida y vuelta que conserve el carrito. Al construir "Vender", al dueño le aparece "Más" en la barra del celular: probarla a 360 px en Playwright. Antes de un `router.refresh()` conviene comprobar la red como en `use-cash-refresh.ts`: si falla, Next recarga la página entera.
- **Dependencias**: C-10, C-11, C-12, C-13, C-14, C-06, C-65
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/08_arquitectura_propuesta.md` §Pantalla de venta (POS)
  - `knowledge-base/06_funcionalidades.md` US-020, US-011, US-092
  - `knowledge-base/13_ventas_pagos_y_caja.md` §2.2
  - `knowledge-base/05_reglas_de_negocio.md` RN-VT-01, RN-VT-03 a RN-VT-06, RN-OF-03
  - `knowledge-base/07_flujos_principales.md` F-05
  - Skills a cargar: `shadcn`, `vitest`, `playwright-best-practices`

---

### [C-20] `pos-checkout-payments-ui`
- **Estado**: `[~]` en curso · Prioridad **D1** · ✅ PQ-04, PQ-06 (DD-38) · Diseño aprobado por el CEO (2026-12-29), con A en P1 y P2 (DD-45) · Tanda A en `main` (PR 89) · Tanda B en `main` (PR 93) · Mejoras de uso pedidas por el CEO (pago combinado a la vista y volver de a un paso, sección 9 de `tasks.md`) en curso: falta su prueba en el celular, el merge y archivar
- **Scope**: Cobro con pagos combinados, efectivo con vuelto y referencia (US-030, US-031, US-033)
  - Pantalla de cobro (PC): por defecto efectivo por el total; `1`-`9` elige el medio (por `sort_order`), dígitos para los montos, `Enter` acepta el pendiente y confirma con pendiente $0; agregar un medio propone el pendiente
  - Efectivo: monto recibido, atajos de billetes ($1.000, $2.000, $10.000, $20.000), **vuelto en grande**; el recibido es opcional si es exacto
  - Referencia del pago: campo opcional en medios no efectivo; obligatorio si el medio tiene `requires_reference` (PA-E06). Absorbe US-033, que la KB marca M1
  - Confirmar → Server Action `registerSale` (C-16) con el mismo `id`; estados confirmando / registrada (`sale_number`) / error con mensaje por código VT-E* y PA-E*; sesión cerrada durante el cobro (VT-E06) → pide abrir caja y reintenta con el mismo `id`
  - Después: vuelto + resumen y carrito nuevo con foco en el escaneo
  - Medios de pago leídos del servidor con la página, junto con la caja (diseño D3: ya no extiende la caché de C-11)
  - Tests: Vitest (reducer de cobro con las tablas de C-13), Testing Library, Playwright PC solo teclado: venta combinada MP + efectivo con vuelto, medio inválido, referencia requerida
  - **Notas de C-19 (tanda B)**: la venta se lee y se cambia con `useSale()` (`@/features/pos/components`); `startNewSale()` empieza otra con otro `id` y se llama recién cuando la venta quedó registrada. "Cobrar" controla el carrito y avisa que el cobro no está: C-20 lo reemplaza y agrega la fase `checkout` al estado. Decidir qué pasa si se cobra con un código todavía buscándose (`lookingUp`). La página no manda el `id` de la caja al cliente: sumarlo en `getSaleAvailability`.
  - **Notas de C-16**: `registerSale(locationId, payload)` está en `features/pos/actions.ts` y devuelve `RegisteredSale` (`saleNumber`, `status`, `soldAt`, `totalCents`, `changeCents`, `alreadyRegistered`). `VT-E13` = "no sé si se registró": reintentar **el mismo payload**. `VT-E06`: abrir la caja y reintentar con `withCashSession` (cambia solo la caja). `VT-E12`: mostrar la venta existente (`details.sale_number`) y ofrecer un carrito nuevo. `VT-E14`: sin permiso o cuenta suspendida. Mirar `status`: puede venir `voided`. La lectura de los medios del servidor ya está en `features/pos/queries.ts`. **Ojo con una ventana angosta: si dos envíos del mismo `id` corren a la vez y justo se desactiva el medio o el producto, el segundo puede recibir `PA-E05` o `VT-E05` aunque el primero termine registrando la venta. Si ya hubo un envío sin respuesta, un rechazo posterior NO prueba que la venta no exista: al corregir y reenviar, el carrito conserva el mismo `id`. Así, si la primera entró, responde `VT-E12` con su número y no se cobra dos veces**
  - **Notas de C-22**: si el cobro recibe `VT-E06` (no hay caja abierta), se abre con `cashOpenHref(locationId, { returnTo: "vender" })` y la caja ofrece volver.
- **Dependencias**: C-19, C-16, C-13
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/13_ventas_pagos_y_caja.md` §3, §3.4
  - `knowledge-base/06_funcionalidades.md` US-030, US-031, US-033
  - `knowledge-base/05_reglas_de_negocio.md` RN-PA-01 a RN-PA-10
  - `knowledge-base/08_arquitectura_propuesta.md` §Pantalla de venta (POS)
  - `knowledge-base/07_flujos_principales.md` F-05
  - Skills a cargar: `shadcn`, `vitest`, `playwright-best-practices`

---

### [C-21] `pos-mobile-layout`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · ✅ PQ-03 (DD-36): casi todos cobran con el celular
- **Scope**: Layout de celular de la pantalla de venta (US-021, US-095)
  - Mismo dominio y mismos componentes que C-19/C-20: cámara continua arriba (`<Scanner/>`), lista de carrito colapsable, total y botón "Cobrar" fijos abajo, botones grandes, una mano
  - Cobro en celular: botones de medios, teclado numérico propio, montos sugeridos, botones de billetes, "Confirmar"
  - Grilla de venta rápida con botones grandes (la configura C-26), ítem manual y búsqueda
  - Revisión responsive del resto de las pantallas ya construidas (caja, catálogo, ventas) a 375 px
  - Tests: Playwright mobile (375×812, cámara falsa): venta de 2 ítems con pago combinado, cronometraje informativo < 20 s (**Suposición**); Testing Library de ambos layouts
  - **Notas de C-19**: un solo árbol de componentes para los dos anchos; falta fijar la cámara arriba y ajustar su alto, colapsar la lista y el teclado numérico propio (D14 de `openspec/changes/archive/2026-12-29-pos-sale-screen/design.md`). Probar en el celular la cámara y un producto desactivado por peso.
  - **Notas de C-20**: el cobro ya se usa a 360 px con campos de 52 px y "Confirmar" fijo abajo (`checkout-panel.tsx`); falta el teclado numérico propio, con el que hay que evitar que se abra el del celular (`inputMode="none"`). La cámara queda montada y oculta durante el cobro: si se fija arriba, no desmontarla. Al elegir un medio, su monto, "Paga una parte en efectivo" y el efectivo en $ 0 tienen que verse sin deslizar a 360×640; el "atrás" del celular retrocede un paso (`use-back-steps.ts`): si el teclado propio abre un panel, "atrás" tiene que cerrarlo. "Cobrar" ya ocupa todo el ancho y la lista se desplaza hasta el último producto.
  - **Hallazgos de Impeccable** (`docs/impeccable-diagnostico.md`, los dos más importantes para la facilidad de uso, DD-44): (1) a 360×640 entran unos 3 productos y, con la cámara abierta, la lista queda tapada por el total: el cajero tiene que ver siempre lo último que escaneó, y el aviso tiene que decir el **nombre** del producto y no el código. (2) El tacho quita el producto sin vuelta atrás: ofrecer **"Deshacer"** en el aviso.
- **Dependencias**: C-19, C-20
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/08_arquitectura_propuesta.md` §Pantalla de venta (POS)
  - `knowledge-base/06_funcionalidades.md` US-021, US-095
  - `knowledge-base/13_ventas_pagos_y_caja.md` §3.4
  - `knowledge-base/05_reglas_de_negocio.md` RN-GL-07, RN-GL-08
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

### [C-22] `cash-open-movements-ui`
- **Estado**: `[x]` completado (archivado 2026-12-29, PR #79 mergeado el 2026-12-29 con adab930, propuesta en el PR #76; en `openspec/changes/archive/2026-12-29-cash-open-movements-ui/`; diseño, P1 a P3 y migración aprobados por el fundador el 2026-12-19, DD-43; probado por el fundador en su celular; migración comprobada en staging) · Prioridad **D1** · ✅ PQ-05, PQ-15 (DD-38)
- **Scope**: Apertura de caja, movimientos y caja en vivo (US-040, US-041, US-043 parcial)
  - `/l/[id]/caja`: abrir la caja proponiendo lo contado en el cierre anterior; si cambia el monto muestra la diferencia entre turnos (RN-CJ-03); sesión olvidada abierta → pide cerrarla primero (CJ-E02); aviso con una sesión abierta hace más de 16 h (RN-CJ-14)
  - Movimientos: gasto (descripción obligatoria), pago a proveedor (proveedor; la compra opcional la vincula C-33), retiro y aporte; anular un movimiento (`owner`/`manager`, sesión abierta)
  - Caja en vivo: esperado (oculto al `employee` si el arqueo es ciego, PQ-15), **ventas del turno por medio de pago** (cubre las "ventas de hoy por medio" de US-080 básico) y movimientos
  - Server Actions `openCashSession`, `registerCashMovement`, `voidCashMovement`; la pantalla de venta (C-19) deriva aquí cuando no hay sesión
  - Tests: Vitest (formularios y Zod), Playwright: abrir, gasto, aporte, sesión olvidada, dos dispositivos abren a la vez (el segundo toma la sesión ya abierta)
  - **Notas de C-17**: la caja en vivo lee `cash_session_balances` (solo sesiones abiertas; el `employee` no la ve, DD-40 P2) y la diferencia entre turnos con la misma fórmula de `openingDifferenceCents` en `@/features/cash/domain`
  - **Notas de C-19 (propuesta)**: la barra inferior del celular no entra en 360 px al sumar "Caja" para el `owner` (5 secciones y "Cuenta" piden 372 px): agregar "Más". Al marcar `caja` como construida aparece solo el botón "Abrir la caja" de la pantalla de venta. La lectura de la caja abierta es `readOpenCashSession` en `@/features/cash/server`: la crea el primero de los dos que se aplique
- **Dependencias**: C-14, C-17, C-09
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-040, US-041, US-043
  - `knowledge-base/07_flujos_principales.md` F-04, F-07
  - `knowledge-base/13_ventas_pagos_y_caja.md` §5.2, §5.3, §7
  - `knowledge-base/05_reglas_de_negocio.md` RN-CJ-02 a RN-CJ-05, RN-CJ-12 a RN-CJ-14
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

### [C-23] `cash-close-arqueo-ui`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · ✅ PQ-15 (DD-38)
- **Scope**: Cierre de caja con arqueo ciego (US-042, US-043)
  - Flujo de cierre: **arqueo ciego** (se ingresa lo contado, con ayuda por denominación de billetes, antes de ver el esperado, DD-15), luego esperado, contado y diferencia; nota obligatoria si supera la tolerancia
  - Declaración opcional por medio no efectivo (lo que dicen MP, el banco o el posnet) y su diferencia (RN-CJ-10)
  - Resumen congelado del turno, imprimible (CSS de impresión): ventas por medio, anulaciones, movimientos
  - Sugerencia de cerrar la sesión de usuario tras el cierre (cambio de turno, RN-AU-03); el `employee` ve su diferencia solo después de cerrar (PQ-15)
  - Server Action `closeCashSession` con mapeo de CJ-E*
  - Tests: Vitest (arqueo y denominaciones), Playwright PC solo teclado: cierre con diferencia −300 y nota (ejemplo de 13 §6.2), cierre sin diferencia, venta rechazada tras el cierre
  - **Notas de C-17**: el orden del cierre cambió con DD-40 P1: declarar → nota sin ver la diferencia → cerrar → recién ahí el resumen. La RPC `close_cash_session(p_session_id, p_counted_cash, p_count_detail, p_declared_by_method, p_note)` devuelve la fila cerrada con `closing_snapshot`; `CJ-E05` llega sin montos y `CJ-E09` marca datos inválidos. El detalle de billetes valida con `countDetailTotalCents`
  - **Notas de C-22**: cuando otra persona cierra la caja, la pantalla abierta en otro celular cambia sola a "cerrada". Si ahí había un movimiento sin confirmar, el aviso manda a mirar una lista que ya no está: resolver ese texto acá. El monto propuesto para abrir ya sigue al último cierre mientras nadie lo toque.
  - **Hallazgos de la prueba de C-22 (fundador, 2026-12-29; para la propuesta de C-23, todavía SIN aprobar)**:
    - "Debería haber en el cajón" quedó en −$ 11.600 y la pantalla no lo explica. Recomendación: un aviso **solo para `owner` y `manager`** que pida revisar el monto inicial o si falta cargar un aporte. El `employee` no debe verlo: le daría una pista del esperado antes de contar (DD-40).
    - La caja se abrió con el monto propuesto ($ 12.700) sin corregirlo. Observar si proponerlo invita a abrir sin contar.
- **Dependencias**: C-22, C-17
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-042, US-043
  - `knowledge-base/13_ventas_pagos_y_caja.md` §5.4, §6
  - `knowledge-base/07_flujos_principales.md` F-08
  - `knowledge-base/05_reglas_de_negocio.md` RN-CJ-07 a RN-CJ-11
  - Skills a cargar: `shadcn`, `vitest`, `playwright-best-practices`

---

### [C-24] `sale-receipt`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · ✅ PQ-03, PQ-24 (DD-38)
- **Scope**: Comprobante interno (US-023)
  - `<SaleReceipt/>`: leyenda **"Comprobante no válido como factura"**, número interno, fecha y hora, local, quién atendió, ítems, total y desglose de pagos (con recibido y vuelto) (RN-VT-08)
  - Se muestra desde el resultado del cobro (botón agregado a C-20) y desde el historial; una venta anulada se reimprime con la marca **ANULADA**, el motivo y la fecha
  - Impresión del navegador con `@page { size: 80mm auto; margin: 0 }` (y variante de 58 mm); no se asume impresora (SU-12); la impresión silenciosa queda fuera (PQ-24)
  - Tests: Testing Library y snapshots del contenido (con y sin efectivo, anulada), Playwright: abre el comprobante tras una venta
  - **Notas de C-20**: el botón va en el resumen (`sale-screen/last-sale.tsx`), que sale de `state.lastSale`: tiene número, total, medios y vuelto, pero **no** los productos ni la referencia (dato personal). El `id` de la venta no está: sumarlo a `LastSale` y leer el comprobante del servidor.
- **Dependencias**: C-16, C-20
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/13_ventas_pagos_y_caja.md` §2.4
  - `knowledge-base/06_funcionalidades.md` US-023
  - `knowledge-base/05_reglas_de_negocio.md` RN-VT-08, RN-GL-01
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (12)
  - Skills a cargar: `shadcn`, `vitest`

---

### [C-25] `sales-history-void-ui`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · ✅ PQ-06, PQ-07 (DD-38)
- **Scope**: Historial de ventas y anulación (US-024, US-025)
  - `/l/[id]/ventas`: ventas del turno y del día con su desglose de pagos; filtros por sesión, fecha, medio de pago, estado y número; reimprimir el comprobante (C-24)
  - Anular: motivo obligatorio; **"anular y rehacer"** abre un carrito nuevo con otro `id` y las mismas líneas (usa el estado de C-19); si la sesión de la venta ya cerró, informa "posterior al cierre" y ofrece registrar el movimiento `refund` en la sesión abierta (C-22)
  - Permisos en la UI espejo de `void-policy` (C-18); errores VT-E08, VT-E09 y VT-E10 con mensajes claros; el `employee` ve y anula solo lo permitido
  - Tests: Vitest, Playwright PC solo teclado: vender → anular con motivo → el esperado de caja baja; anular y rehacer; anulación posterior al cierre con devolución
  - **Notas de C-22**: `voidCashMovement` no anula devoluciones (`refund`), tampoco en el servidor: las maneja este change.
  - **Notas de C-19**: "anular y rehacer" no puede pisar una venta en curso guardada en el dispositivo.
  - **Notas de C-20**: tampoco un envío sin respuesta (`pending` o `uncertain`). El aviso de "Dejarla y empezar otra" (`ConfirmLeave` en `sale-prompts.tsx`) manda a revisar si la venta está: enlazar ahí al historial.
- **Dependencias**: C-18, C-24, C-22
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-024, US-025
  - `knowledge-base/07_flujos_principales.md` F-06
  - `knowledge-base/13_ventas_pagos_y_caja.md` §4
  - `knowledge-base/05_reglas_de_negocio.md` RN-VT-09, RN-VT-10, RN-VT-12, RN-VT-14
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

### [C-26] `pos-owner-config`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · ✅ PQ-04, PQ-06 (DD-38) · ⚠ CONDICIONAL PQ-12 (por peso, parcial)
- **Scope**: Configuración del `owner` para la venta: medios de pago y botones de venta rápida (US-032, US-015)
  - `/org/medios-de-pago`: activar, renombrar, ordenar (define la tecla `1`-`9`), agregar (por ejemplo "Cuenta DNI" como `qr_wallet`), marcar `requires_reference`; el efectivo no se puede desactivar (RN-PA-03); los desactivados se conservan en el historial (RN-PA-08); solo el `owner` configura
  - Botones de venta rápida: desde el catálogo, asignar posición y etiqueta corta y reordenar (`quick_sale_position`); en la PC, tecla de acceso por botón; grilla en la pantalla de venta (`F4` + tecla, o toque) para productos con o sin stock (RN-CA-08)
  - La caché local toma botones y medios en la siguiente sincronización
  - Tests: Vitest, Playwright: configurar un medio y verlo en el cobro, botón de venta rápida con tecla, el efectivo no se desactiva
  - **Notas de C-08**: `quick_sale_position` va de 1 a 99 y es único por organización (índice único parcial); la etiqueta (hasta 24 caracteres) es única sin distinguir mayúsculas (`products_organization_id_lower_quick_sale_label_key`) y no existe sin posición. Un producto inactivo no puede tener botón. Los índices únicos no se difieren: intercambiar dos posiciones en un solo `UPDATE` choca (`23505`), así que reordenar pasa por una posición libre o por una RPC. Escribir el botón es de `owner` y `manager`; el `employee` no puede.
  - **Notas de C-15**: el `kind` de un medio no se edita (se desactiva y se crea otro). `sort_order` no es único, así que reordenar no choca. El efectivo no se desactiva, no se duplica y no exige referencia: lo rechaza la base
  - **Notas de C-19**: `F4` se conecta sumando la acción `quick_sale` en `sale-hotkeys.tsx`; la ayuda la muestra sola. Cada botón entra por la acción `offer_product`.
- **Dependencias**: C-19, C-15, C-09
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-015, US-032
  - `knowledge-base/05_reglas_de_negocio.md` RN-CA-08, RN-CA-09, RN-PA-02, RN-PA-03, RN-PA-08, RN-PA-09
  - `knowledge-base/13_ventas_pagos_y_caja.md` §3.1
  - `knowledge-base/04_modelo_de_datos.md` §Pagos
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

## FASE 5 — Importación de catálogo

> Todo `D1` pero **degradable**: si PQ-08 responde que ningún piloto tiene lista de productos, esta fase pasa a S1 y el catálogo se arma escaneando (C-12). C-27 es puro y puede hacerse apenas termine C-03.

### [C-27] `catalog-import-engine`
- **Estado**: `[ ]` pendiente · Prioridad **S1** (DD-38: la importación pasa a la semana 1) · ⚠ CONDICIONAL PQ-08
- **Scope**: Motor puro de importación de catálogo (`features/imports/engine`, sin I/O de red ni de base)
  - `read.ts` (SheetJS `xlsx` instalado desde el CDN oficial con versión fijada, gotcha 15; celdas **crudas**; codificación de CSV configurable), `detect.ts` (firma de encabezados normalizada), `map.ts` (`column_mapping`, filas a saltar por patrón, códigos múltiples por celda), `normalize.ts` (códigos como texto, notación científica → IMP-E05, números AR/US, texto NFC), `validate.ts` (Zod + `IMP-E01` a `IMP-E11` y `IMP-W01` a `IMP-W07`), `resolve.ts` (variantes UPC-A/EAN-13, productos sin código por nombre normalizado, conflictos), `dedupe.ts`
  - Preset genérico "Genérico catálogo (Excel/CSV)" como datos
  - Fixtures en `tests/fixtures/imports/`: Excel armado a mano, CSV Windows-1252, lista de proveedor, con códigos científicos, decimales con coma y filas de totales
  - Tests: tablas por módulo (11 §9); cada código `IMP-*` con un caso positivo y uno negativo; umbral del 5 % de errores (RN-IM-09)
  - **Notas de C-08**: para la base, el UPC-A y el EAN-13 con `0` inicial son el mismo código (`barcode_key`): dentro de una organización no pueden estar en dos productos ni repetirse en el mismo (`23505` sobre `product_barcodes_organization_id_barcode_key_key`); `resolve.ts` tiene que tratar los ceros a la izquierda como equivalentes. `normalize.ts` entrega solo dígitos (1 a 14, con algún distinto de cero): lo demás lo rechaza la base con `23514`.
- **Dependencias**: C-03
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/11_importacion_de_catalogo.md` §3 Pipeline, §4 Campos, §6 Normalización, §8 Códigos, §9 Tests
  - `knowledge-base/05_reglas_de_negocio.md` §Importación de catálogo (RN-IM-01 a RN-IM-12)
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (14, 15)
  - `knowledge-base/06_funcionalidades.md` US-010
  - Skills a cargar: `vitest`

---

### [C-28] `catalog-import-schema-commit`
- **Estado**: `[ ]` pendiente · Prioridad **S1** (DD-38: la importación pasa a la semana 1) · ⚠ CONDICIONAL PQ-08
- **Scope**: Esquema de importación, Storage y confirmación atómica
  - Migración: `import_profiles` (preset global con `organization_id NULL`, seed "Genérico catálogo"), `imports` (índice único parcial `(organization_id, file_sha256) WHERE status = 'committed'`), `catalog_import_changes`, `import_row_errors`; RLS según 04
  - Bucket privado `imports` con políticas de `storage.objects` por prefijo `{organization_id}/`; subida por URL firmada (gotcha 13)
  - RPC `commit_catalog_import(import_id, update_fields)` en una sola transacción: verifica el SHA-256 (IMP-E10), *upsert* de `products` y `product_barcodes` por `barcode_norm`, crea categoría y proveedor si faltan (IMP-W06), `preferred_supplier_id` solo si estaba vacío, **nunca** pisa campos locales (`tracks_*`, botón de venta rápida, códigos manuales, stock mínimo, proveedor habitual), nunca borra ni desactiva, registra `price_changes` con `source = catalog_import` e `import_id`
  - Server Actions `createImport`, `validateImport` (lotes de 1.000-2.000 filas) y `commitImport`
  - Tests pgTAP: atómica (falla a mitad → nada cambia), hash, respeta los campos elegidos, no pisa campos locales, registra `price_changes`, RLS A↔B (la org A no confirma sobre la B), storage por prefijo
  - **Notas de C-08 (historial de precios)**: `private.record_price_change()` toma el origen de `app.price_change_source` y los ids de `app.price_import_id` / `app.price_bulk_update_id`. La RPC de confirmación los fija con `set_config(..., true)` (alcance de transacción) **antes** de escribir los precios (`catalog_import` exige `import_id`; ningún otro origen admite ids; incoherencia = `23514` y no se escribe el precio) y los vacía al terminar. Al crear `imports` hay que **agregar la FK compuesta** `(import_id, organization_id)` en `price_changes` (la columna y un índice parcial sobre `import_id` ya existen). Los costos importados llevan `reference_cost_source = 'import'`.
- **Dependencias**: C-08
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/11_importacion_de_catalogo.md` §3, §7 Resolución, §9 Tests
  - `knowledge-base/04_modelo_de_datos.md` §Importación de catálogo
  - `knowledge-base/05_reglas_de_negocio.md` RN-IM-02, RN-IM-04 a RN-IM-08, RN-IM-10, RN-IM-11
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (13)
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-29] `catalog-import-wizard-ui`
- **Estado**: `[ ]` pendiente · Prioridad **S1** (DD-38: la importación pasa a la semana 1) · ⚠ CONDICIONAL PQ-08
- **Scope**: Asistente de importación en `/org/importaciones` (US-010, F-13)
  - Subida directa a Storage con URL firmada, parseo en el navegador con el motor de C-27, plantilla autodetectada o asistente de mapeo; guardar la plantilla en la organización (clonando el preset)
  - Previsualización: altas, actualizaciones (con diff), sin cambios, conflictos (resolución manual) y errores; selección de los campos a actualizar (por defecto todo en la primera importación y solo precio y costo en las siguientes, RN-IM-06); bloqueo con más del 5 % de errores
  - Confirmar → `commitImport`; resumen; la caché de los dispositivos se actualiza en la siguiente sincronización
  - Acceso: super-admin (soporte y onboarding) y `owner`/`manager`
  - Alternativa documentada si el comercio no tiene lista: catálogo por escaneo (C-12)
  - Tests: Vitest (estado del asistente), Playwright: importar un fixture sintético completo y reimportar eligiendo campos; error IMP-E05
- **Dependencias**: C-27, C-28, C-06
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-010
  - `knowledge-base/07_flujos_principales.md` F-13
  - `knowledge-base/11_importacion_de_catalogo.md` §1, §3, §5 Plantilla, §7
  - `knowledge-base/05_reglas_de_negocio.md` RN-IM-06, RN-IM-08, RN-IM-09
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

## FASE 6 — Compras con vencimiento (captura que no se recupera)

> D1 por el hito de la KB (la captura de lotes con vencimiento es lo único que se pierde si no se hace desde el primer ingreso). Diferible a la semana 1 solo si el calendario aprieta (ver "Mínimo para el Día 1"). C-30 es puro y puede hacerse apenas termine C-03.

### [C-30] `expiry-date-input`
- **Estado**: `[ ]` pendiente · Prioridad **D1** (diferible)
- **Scope**: Entrada rápida de vencimientos (US-094)
  - `features/lots/domain/expiry-date.ts` (puro): parsea `DDMMAA`, `DDMMAAAA` y `MMAA` (→ último día del mes, RN-CO-06), valida el calendario, una fecha en el pasado o a más de 3 años exige confirmación (RN-CO-05), "vence en N días" en la zona del local
  - `shared/ui/<ExpiryDateInput/>`: teclado numérico, vista previa "vence en N días" y feedback de error
  - Tests: tablas de parseo (años bisiestos, fin de mes, `0226`, `3112`), Testing Library
- **Dependencias**: C-03
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-094
  - `knowledge-base/05_reglas_de_negocio.md` RN-CO-05, RN-CO-06, RN-VE-02
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (16)
  - Skills a cargar: `vitest`

---

### [C-31] `purchases-lots-schema`
- **Estado**: `[ ]` pendiente · Prioridad **D1** (diferible)
- **Scope**: Compras, lotes y stock calculado (base de US-052, US-060)
  - Migración: `purchases` (draft/registered/voided), `purchase_items` (`expires_on`), `lots` (`origin` purchase/opening_count; `purchase_item_id` y `count_item_id` únicos; `status`, `close_reason`), `lot_actions`; FK `cash_movements.purchase_id`; índices de 04 §Índices; RLS según 04; una compra `registered` es inmutable
  - `CREATE OR REPLACE VIEW product_costs` (C-15) para sumar el costo del último ingreso (RN-PC-07). Nota de C-15: `CREATE OR REPLACE VIEW` solo deja agregar columnas **al final**, y hay que repetir `security_invoker = true`
  - Vista `stock_events` (`security_invoker = true`): ingresos `registered` (+) y **ventas** completadas de productos con `tracks_stock` (−) en `sold_at`; C-40 y C-42 le suman mermas y observaciones
  - Seed: compras y lotes en cada estado (vencido, vence hoy, crítico, próximo, lejano)
  - Tests pgTAP: RLS A↔B en cada tabla, `stock_events` excluye anuladas y productos sin stock, el borrador no impacta el stock, FKs compuestas; con la venta anulada deja de restar stock (cierra el pendiente de C-18)
- **Dependencias**: C-08, C-15
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/04_modelo_de_datos.md` §Stock y vencimientos, §Vistas y funciones derivadas, §Índices relevantes
  - `knowledge-base/05_reglas_de_negocio.md` §Compras (RN-CO-01 a RN-CO-10), RN-VE-01, §Fórmulas (Stock teórico)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-06, DD-08, DD-25
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-32] `register-purchase-rpc`
- **Estado**: `[ ]` pendiente · Prioridad **D1** (diferible)
- **Scope**: Registro atómico de un ingreso con lotes y pago desde caja (F-09 del lado servidor)
  - RPC `register_purchase(purchase_id, paid_from_cash?)` `security invoker`: valida que cada ítem de un producto con `tracks_expiry` tenga fecha (RN-CO-02), crea **un lote por ítem** con vencimiento (RN-CO-03), completa `preferred_supplier_id` vacío con el proveedor de la primera compra (RN-CA-11), si hay `paid_from_cash` crea `cash_movements(supplier_payment)` con `purchase_id` y `supplier_id` en la sesión abierta (puede ser parcial; sin sesión abierta registra la compra sin pago y avisa, RN-CO-09) y pasa a `registered`, todo en una transacción
  - Server Actions `createPurchaseDraft`, `upsertPurchaseItem`, `registerPurchase` con mapeo de errores por ítem
  - Tests pgTAP: ítem sin fecha en producto con vencimiento → error por ítem; un lote por ítem; pago parcial; sin sesión abierta; `preferred_supplier_id`; el borrador solo lo edita su autor (RN-CO-08); RLS A↔B. Vitest: mapeo de errores
- **Dependencias**: C-31, C-14
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/07_flujos_principales.md` F-09
  - `knowledge-base/05_reglas_de_negocio.md` RN-CO-01 a RN-CO-09, RN-CA-11
  - `knowledge-base/13_ventas_pagos_y_caja.md` §7
  - `knowledge-base/04_modelo_de_datos.md` §Stock y vencimientos
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-33] `purchase-entry-flow`
- **Estado**: `[ ]` pendiente · Prioridad **D1** (diferible)
- **Scope**: Pantalla de ingreso de mercadería (US-050, US-052)
  - `/l/[id]/compras/nueva`: proveedor opcional con **alta rápida escribiendo solo el nombre** y aviso de nombre parecido (RN-PR-01, RN-PR-02); escanear (`<Scanner/>`; desconocido → `<QuickCreateProduct/>`) → cantidad → vencimiento (`<ExpiryDateInput/>`) → costo (muy recomendado, no bloquea, RN-CO-04) → siguiente; otra fecha del mismo producto = otra línea
  - Borrador persistente en la DB (un corte de conexión no pierde la carga); "Pagado desde la caja: $…" opcional (total o parcial)
  - Resumen al confirmar: N ítems, M lotes, próximos vencimientos y pago registrado; fecha sospechosa pide confirmación
  - Medición informativa: 10 ítems en < 3 min (**Suposición**)
  - Tests: Playwright (compra con vencimiento completa con pago desde caja; ítem sin fecha → error; proveedor parecido), Vitest
  - **Notas de C-22**: el pago a proveedor de la caja se guarda con el proveedor y sin compra; vincularlo a una compra es de este change. Al pagar se puede agregar un proveedor nuevo con solo el nombre.
- **Dependencias**: C-32, C-30, C-12
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-050, US-052, US-094
  - `knowledge-base/07_flujos_principales.md` F-09
  - `knowledge-base/05_reglas_de_negocio.md` §Compras, §Proveedores
  - `knowledge-base/13_ventas_pagos_y_caja.md` §7
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

## FASE 7 — Listo para el Día 1

> Cierra el hito "Listo para el Día 1" (12 §4): E2E de venta PC solo teclado, venta mobile, caja completa y compra con vencimiento en verde. C-34, C-35 y C-36 son independientes entre sí y pueden hacerse en paralelo.

### [C-34] `connection-guard-retry`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · PQ-01 decidida (DD-31); verificar internet de cada piloto (PQ-03)
- **Scope**: Comportamiento sin conexión del piloto: solo en línea, con aviso y reintento (US-093 mínimo)
  - `features/offline/connectivity.ts`: `navigator.onLine` + latido liviano; **indicador permanente** en la pantalla de venta (RN-OF-04)
  - Sin conexión: aviso claro; el carrito se conserva; el cobro **no** se da por registrado hasta que el servidor confirma; ante timeout o error de red se ofrece **reintentar con el mismo `id`** (idempotente: no duplica ni crea ventas "fantasma"); estado "pendiente de confirmar" visible; **sin cola ni modo contingencia**
  - Verificación de IndexedDB disponible y `navigator.storage.persist()`; carrito recuperado tras recargar
  - Contrato "listo para la cola" documentado en `docs/` (payload, `id`, `sold_at`, `origin`) para la Etapa 1
  - Tests: Playwright con la red cortada (`context.setOffline`): carrito conservado, sin venta registrada, reintento sin duplicar; Vitest del estado de conexión y reintento (la idempotencia en base ya está cubierta por C-16)
  - **Notas de C-16**: el reintento automático vale solo con `VT-E13` o sin respuesta, siempre con el mismo payload. Los demás códigos no se reintentan solos, pero **son definitivos únicamente si no hubo antes un envío sin respuesta**. Hay una ventana angosta: si dos envíos del mismo `id` corren a la vez y justo se desactiva el medio o el producto, el segundo puede recibir `PA-E05` o `VT-E05` aunque el primero termine registrando la venta. En ese caso la venta sigue "pendiente de confirmar" y el carrito conserva el mismo `id` al corregir y reenviar: si la primera entró, responde `VT-E12` con su número. Si la venta entra más de 10 minutos después, figura con la hora del servidor y la del celular queda en `sales.device_sold_at`. `origin = 'offline_queue'` necesita un privilegio que hoy no existe (Etapa 1).
  - **Notas de C-19**: el indicador de conexión sale de `useConnection` (`features/pos/sale-screen/connection.ts`): reemplazar su fuente sin cambiar la interfaz.
  - **Notas de C-20**: el envío, el tope de 15 segundos y el reintento manual están en `sale-screen/use-submission.ts`, sobre el `pending` guardado; al abrir se reenvía solo una vez. El reintento automático va ahí con `retry()`, nunca con otro payload. Un envío colgado frena los siguientes hasta recargar la página. Ya se prueba el servidor antes de mandar si el indicador no está en línea.
- **Dependencias**: C-20
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/09_decisiones_y_supuestos.md` RE-01, DD-31
  - `knowledge-base/05_reglas_de_negocio.md` §Venta sin conexión (RN-OF-01 a RN-OF-04)
  - `knowledge-base/13_ventas_pagos_y_caja.md` §1, §8.3
  - `knowledge-base/07_flujos_principales.md` F-05 (errores), F-16
  - Skills a cargar: `playwright-best-practices`, `vitest`

---

### [C-35] `pwa-installable`
- **Estado**: `[~]` propuesta en `openspec/changes/pwa-installable/` (2026-12-14), PR de la propuesta abierto · Prioridad **D1** · PQ-16 decidida (DD-47: "Rindo", nombre de trabajo; antes "Vendí"). Decisión del fundador (2026-12-14): debajo del ícono va el nombre del producto. Para el fundador (no frena): ¿hay logo o va el monograma "V" provisorio?
- **Scope**: PWA instalable en celular y PC (US-090)
  - `app/manifest.ts` (`display: standalone`, íconos, nombre "Rindo" desde la constante única `PRODUCT_NAME`) para Android, iOS y PC (Chrome/Edge)
  - Service worker mínimo (Serwist u otro mantenido; no `next-pwa`) solo para instalabilidad y activos estáticos; **nunca** cachea HTML ni datos autenticados; sin cola sin conexión
  - Aviso de instalación y guía para iOS ("Añadir a pantalla de inicio"); `navigator.storage.persist()`
  - Tests: Playwright (manifest válido, SW registrado, rutas autenticadas no cacheadas); Lighthouse PWA informativo
- **Dependencias**: C-06
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-090
  - `knowledge-base/02_descripcion_general.md` §Stack tecnológico (PWA)
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (10)
  - `knowledge-base/03_actores_y_roles.md` §Rutas públicas
  - Skills a cargar: `playwright-best-practices`

---

### [C-36] `production-environment-setup`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · PQ-19 decidida por el fundador (pago desde el Día 1)
- **Scope**: Entorno de producción endurecido en **planes pagos**
  - Proyecto Supabase de producción (**Pro**: backups diarios y sin pausa por inactividad; región `sa-east-1`) y el de staging separado (Free, solo desarrollo); Vercel **Pro** Production (uso comercial) con funciones en `gru1`; variables por entorno, la secret key solo en Vercel. **Los planes se contratan antes del Día 1, no antes**
  - Headers en `next.config`: CSP estricta, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`
  - SMTP propio (por ejemplo Resend) en el panel de Supabase Auth antes de la primera visita (gotcha 17); plantillas de invitación y recupero en español; redirect URLs de producción
  - Promoción de migraciones staging → producción (`supabase db push`); el workflow de producción reutiliza la guardia de destino de C-02 (`scripts/ci/assert-staging-target.ts`, parametrizada con el nombre del proyecto de producción) y su propio GitHub Environment; seed **solo** de presets globales, sin datos demo; bootstrap del `platform_admin` del fundador en producción; restauración de prueba de un backup
  - Observabilidad mínima: `SENTRY_DSN` (**Suposición**: "somos la caja")
  - Checklist de la visita de configuración (12 §6) versionada en `docs/`
  - Tests: verificación automatizada de headers y de que ningún `NEXT_PUBLIC_*` contiene secretos; smoke de login en el despliegue
  - **Notas de C-05 (para este change)**:
    - **Plantillas y SMTP:** cargar en producción las plantillas de invitación y recupero (`supabase/templates/{invite,recovery}.html`, en castellano; repiten "Rindo" a mano, ver `brand.ts`, así que un cambio de nombre las toca) junto con el SMTP propio. Con eso desaparecen las limitaciones de staging (emails en inglés con la plantilla estándar, recupero solo en el mismo navegador por PKCE, invitaciones con tokens en el fragmento).
    - **Redirect URLs exactas, sin comodines:** staging usa el patrón `https://<proyecto>-*-<equipo>.vercel.app/**` (aceptable solo porque son usuarios de prueba y el equipo de Vercel es del fundador); producción usa URLs exactas. Alta pública apagada y contraseña mínima de 8 también en el panel de producción (RN-AU-01).
    - **IP real en el ingreso:** el ingreso sale del servidor (Vercel), así que el límite por IP de Auth lo comparten todos los usuarios: reenviar la IP real con `Sb-Forwarded-For` exige la secret key en el cliente de ingreso y habilitarlo en el panel de Supabase. Evaluar.
    - **Headers de seguridad:** además de la CSP, `Referrer-Policy` y `X-Frame-Options` / `frame-ancestors` (hoy ninguna pantalla de auth los lleva; `/auth/confirm` solo declara `referrer: no-referrer` porque el token viaja en la URL).
    - **Inferencia de cuentas por la API pública de Auth:** fuera de la app todavía se puede saber si un email tiene cuenta (`/auth/v1/otp` responde `signup_disabled` para un email desconocido; `/recover` da 429 por usuario; el tiempo de respuesta de `requestPasswordReset` cambia según mande o no el email). Evaluar mitigaciones: SMTP propio, captcha y latencia constante en el recupero.
    - **Guardia contra `supabase config push`:** la configuración local sube límites de `[auth.rate_limit]` muy altos (solo para la suite E2E, que sale de una sola IP). Un `supabase config push` los llevaría a staging o producción y debilitaría el freno a la fuerza bruta: agregar una guardia (test o paso de CI) que lo impida.
    - **Pantallas de auth:** `noindex` y un título propio por página (hoy todas comparten el del layout raíz).
  - **Notas de C-07 (para este change)**:
    - **Checklist (sin código, respuesta 6 del fundador):** en producción `INVITE_DELIVERY` debe estar sin definir o en `email`; `link` es solo para staging.
    - **SMTP propio antes de invitar a usuarios reales:** sin él, las invitaciones por email no salen bien.
    - **Bootstrap del fundador en producción:** `scripts/bootstrap-platform-admin.ts` con `--confirm-host` (el host de producción) y `NEXT_PUBLIC_SITE_URL` igual al origen de producción.
    - **Confirmar el `otp_expiry` del panel de Auth de producción:** el diálogo del link dice "1 hora" (texto fijo).
    - **Rotar la secret key de staging antes del Día 1:** quedó expuesta en un chat. Rotarla en el panel de Supabase de staging y actualizarla en Vercel y en el Environment `staging` de GitHub.
    - **Production de Vercel apunta PROVISORIAMENTE a Supabase staging** (variables con target Production y `INVITE_DELIVERY=link` en Production, desde el 2026-12-10, para la cuenta de demo): antes del Día 1 hay que reemplazarlas por las de producción y dejar `INVITE_DELIVERY` sin definir o en `email`.
    - **Los deploys de Production de main fallaban** porque no había variables de Production en Vercel (visto el 2026-12-09).
    - **Supabase staging en plan Free se pausa tras 7 días sin uso;** con Pro deja de pasar.
  - **Notas de C-16 (pendiente antes del piloto)**: `authenticated` conserva el `INSERT` directo en `sales`, `sale_items` y `payments` (viene de C-15; `register_sale` lo necesita por ser `security invoker`). Alguien del propio comercio puede saltear la RPC desde la API y guardar un `list_price` o un `unit_cost` falsos. No cruza comercios. Cómo cerrarlo se decide en su propia pieza.
- **Dependencias**: C-02, C-07
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/08_arquitectura_propuesta.md` §Seguridad, §Variables de entorno, §Gotchas técnicos (17, 18, 19)
  - `knowledge-base/02_descripcion_general.md` §Entornos
  - `knowledge-base/12_piloto_y_etapas.md` §3 (G-8), §6 Visita de configuración
  - `knowledge-base/10_preguntas_abiertas.md` PQ-19
  - Skills a cargar: `supabase`, `playwright-best-practices`

---

### [C-37] `day1-e2e-readiness`
- **Estado**: `[ ]` pendiente · Prioridad **D1** · HITO "Listo para el Día 1"
- **Scope**: Suite E2E y ensayo del Día 1 (12 §2, §4, §6)
  - Playwright en CI contra staging con el seed
  - E2E PC **solo teclado**: abrir caja → escanear 3 productos → cobro combinado con vuelto → anular → gasto → cerrar con arqueo ciego con diferencia y nota (13 §11); E2E mobile: venta con cámara simulada y pago combinado; compra con vencimiento y pago desde caja; login y recupero; importación de un fixture; corte de red: la venta no figura registrada y el reintento no duplica
  - Aislamiento: E2E de que el usuario de la org A no ve ventas, pagos ni caja de la B; pgTAP completo en verde
  - Mediciones informativas: 3 ítems + efectivo < 10 s (PC), 2 ítems con pago combinado < 20 s (celular), 10 ítems de compra < 3 min
  - Ensayo de la visita de configuración (12 §6) en producción con datos de prueba y su limpieza: una venta por medio, una combinada con vuelto, una anulación, un gasto y un cierre con arqueo
  - Verificación técnica de los gates previos al piloto: G-1 (DD-31 implementado) y G-8 (C-36)
- **Dependencias**: C-21, C-23, C-25, C-26, C-33, C-34, C-35, C-36 (C-29 pasó a S1, DD-38: el E2E de importación se suma cuando llegue)
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/12_piloto_y_etapas.md` §2, §3, §4, §6
  - `knowledge-base/13_ventas_pagos_y_caja.md` §11 Tests requeridos
  - `knowledge-base/08_arquitectura_propuesta.md` §Estrategia de testing
  - `knowledge-base/01_vision_y_objetivos.md` §Métricas de éxito
  - Skills a cargar: `playwright-best-practices`

---

## FASE 8 — Semana 1: vencimientos, mermas y conteo inicial

> `S1`: la KB marca D1 a C-38 a C-43; se mueven a la semana 1 porque **consumen** lo que C-33 ya captura (decisión del lead técnico, ver "Mínimo para el Día 1"); C-44 y C-45 ya eran semana 1 / M1 en la KB. Tienen que estar listos antes del primer vencimiento real. C-38 es puro y puede adelantarse a la Fase 2.

### [C-38] `stock-fefo-domain`
- **Estado**: `[ ]` pendiente · Prioridad **S1**
- **Scope**: Dominio puro de stock teórico y FEFO
  - `features/stock/domain/stock.ts`: stock teórico `S(t)` = última observación + compras − ventas − mermas, **DESCONOCIDO** sin observación (RN-ST-04), ventas por `sold_at` (RN-ST-10), stock negativo permitido y marcado como inconsistencia (RN-ST-08)
  - `features/lots/domain/fefo.ts`: saldo estimado por lote repartiendo `S(t)` desde el lote que vence más tarde, `cap_i`, excedente "stock sin lote" y rótulo "sin descontar ventas" (RN-VE-05); niveles Vencido / Vence hoy / Crítico / Próximo con umbrales (RN-VE-02, RN-VE-03)
  - Tests de tabla: las fórmulas de 05 §Fórmulas, múltiples lotes, observación posterior, stock desconocido, ventas tardías
- **Dependencias**: C-03
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/05_reglas_de_negocio.md` §Stock y conteos, RN-VE-02 a RN-VE-05, §Fórmulas
  - `knowledge-base/08_arquitectura_propuesta.md` §Patrones aplicados (núcleo funcional)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-06, DD-09
  - Skills a cargar: `vitest`

---

### [C-39] `expiry-panel`
- **Estado**: `[ ]` pendiente · Prioridad **S1** · ⚠ CONDICIONAL PQ-20
- **Scope**: Panel de vencimientos (US-060)
  - `/l/[id]/vencimientos`: lotes `open` con `expires_on ≤ hoy + warning_days`, agrupados por nivel y por producto + fecha, con saldo "≈ N u." y detalle por lote expandible (RN-VE-08); usa `stock_events` y el dominio de C-38
  - **Contador visible en la pantalla de venta** (C-19) sin interrumpirla
  - Umbrales por defecto 7 y 3 días a nivel de organización (el override por categoría lo configura C-57)
  - Tests: Vitest (agrupación), pgTAP (consulta con RLS), Playwright (contador en la venta; lotes del seed en cada nivel)
- **Dependencias**: C-31, C-38, C-19
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-060
  - `knowledge-base/07_flujos_principales.md` F-10
  - `knowledge-base/05_reglas_de_negocio.md` RN-VE-01 a RN-VE-05, RN-VE-08
  - `knowledge-base/04_modelo_de_datos.md` §Índices relevantes (lots)
  - Skills a cargar: `shadcn`, `vitest`

---

### [C-40] `waste-schema-valuation`
- **Estado**: `[ ]` pendiente · Prioridad **S1**
- **Scope**: Esquema de mermas y valorización
  - Migración: `waste_records` (`expired`/`broken`/`other`; `other` exige `reason`; `unit_value` y `valuation_basis` congelados), RLS; `stock_events` incluye las mermas `registered` (−)
  - `features/waste/domain/valuation.ts` (puro): cascada costo del lote → último costo → `reference_cost` → precio de venta (rotulado) → sin valorizar (RN-ME-03); valor congelado al registrar (RN-ME-04)
  - Una merma de todo el saldo cierra el lote `fully_wasted` (RN-ME-06); cantidad mayor al saldo estimado → advertencia (RN-ME-05)
  - Tests: Vitest de la cascada (cada base), pgTAP (RLS A↔B y efecto en el stock)
- **Dependencias**: C-31
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/05_reglas_de_negocio.md` §Mermas (RN-ME-01 a RN-ME-06)
  - `knowledge-base/04_modelo_de_datos.md` §Stock y vencimientos (waste_records), §Vistas y funciones derivadas
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-19
  - Skills a cargar: `supabase`, `vitest`

---

### [C-41] `waste-registration-flow`
- **Estado**: `[ ]` pendiente · Prioridad **S1**
- **Scope**: Registro de mermas escaneando (US-063, F-11)
  - `/l/[id]/mermas`: escanear → tipo (vencido, rotura, otro con nota) → cantidad → lote (si es `expired`, propone el más antiguo ya vencido) → nota; `registerWaste` con valorización; ofrece cerrar el lote si agota el saldo estimado
  - Alta rápida de un producto desconocido (C-12); cantidad mayor al saldo → advertencia sin bloquear
  - Tests: Playwright (merma de vencido con lote propuesto; tipo `other` sin nota → error), Vitest
- **Dependencias**: C-40, C-12
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-063
  - `knowledge-base/07_flujos_principales.md` F-11
  - `knowledge-base/05_reglas_de_negocio.md` RN-ME-01 a RN-ME-06
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

### [C-42] `counts-schema-close-rpc`
- **Estado**: `[ ]` pendiente · Prioridad **S1**
- **Scope**: Esquema de conteos y cierre con resultado congelado
  - Migración: `stock_counts` (`opening`/`closing`/`partial`/`verification`; `results_version`, `has_late_data`), `stock_count_items` (`sector`, `expires_on`), `stock_count_results` (congelado, PK con versión); RLS (conteos cerrados sin UPDATE; abrir y cerrar solo `owner`/`manager`)
  - `stock_events` suma las observaciones (conteos `closed` agregados por conteo y producto)
  - RPC `open_count`, `record_count_line` y `close_count`: congela `stock_count_results` con el teórico en el instante de cada producto; un `opening` crea `lots(origin = opening_count)` por (producto, fecha); un solo `opening` abierto por local; una `verification` se guarda y cierra el lote si queda en 0
  - Marca `has_late_data` si llega una venta con `sold_at` anterior al cierre (RN-ST-09; hoy no hay cola, el mecanismo queda para la Etapa 1)
  - Tests pgTAP: resultado congelado, los productos no contados no se asumen en cero (RN-ST-06), conteo cerrado inmutable, la apertura crea lotes por fecha, segundo `opening` abierto rechazado, RLS A↔B
- **Dependencias**: C-31, C-40
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/04_modelo_de_datos.md` §Stock y vencimientos (stock_counts, stock_count_results), §Vistas y funciones derivadas
  - `knowledge-base/05_reglas_de_negocio.md` RN-ST-02 a RN-ST-09
  - `knowledge-base/07_flujos_principales.md` F-12
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-07
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-43] `lot-alert-actions`
- **Estado**: `[ ]` pendiente · Prioridad **S1**
- **Scope**: Acciones sobre una alerta de vencimiento (US-061)
  - **Puse en oferta** (`lot_actions.marked_on_sale`, sin efecto en el stock), **Retiré N** (merma `expired` sobre el lote, usa C-41), **No queda** (verificación = 0, cierra el lote `confirmed_empty`) y **Quedan N** (verificación con cantidad N)
  - Un lote sale de las alertas solo por un cierre explícito (RN-VE-04, DD-09); si otro usuario ya lo cerró → "ya actualizado" y la UI refresca
  - Tests: Vitest, Playwright (cada acción y la concurrencia), pgTAP (la verificación cierra el lote)
- **Dependencias**: C-39, C-41, C-42
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-061
  - `knowledge-base/07_flujos_principales.md` F-10
  - `knowledge-base/05_reglas_de_negocio.md` RN-VE-04 a RN-VE-06
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-09
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

### [C-44] `opening-count-flow`
- **Estado**: `[ ]` pendiente · Prioridad **S1** (la KB admite completarlo en la semana 1)
- **Scope**: Conteo inicial con lotes de apertura (US-071, F-12)
  - `/l/[id]/conteos`: abrir el conteo inicial (`owner`/`manager`); carga **por sectores** con varios dispositivos en paralelo; escanear → cantidad → (si `tracks_expiry`) 1..n fechas con su cantidad (`<ExpiryDateInput/>`) → `recordCountLine`; alta rápida de desconocidos (C-12)
  - Revisión del encargado: productos sin contar por categoría y duplicados; sumas de fechas que no cuadran con la cantidad → cuadrar o marcar "sin fecha"
  - `closeCount` crea los lotes de apertura; se puede contar en horario de venta, producto por producto (RN-ST-11); mientras no hay conteo el stock se muestra "sin conteo" (RN-ST-04)
  - Tests: Playwright con dos contextos (dos usuarios en paralelo), Vitest (la lógica de DB ya está en C-42)
- **Dependencias**: C-42, C-12, C-10, C-30
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-071
  - `knowledge-base/07_flujos_principales.md` F-12
  - `knowledge-base/05_reglas_de_negocio.md` RN-ST-03, RN-ST-05, RN-ST-11, RN-VE-07
  - `knowledge-base/12_piloto_y_etapas.md` §5 Cronograma
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

### [C-45] `stock-query`
- **Estado**: `[ ]` pendiente · Prioridad **S1**
- **Scope**: Consulta de stock (US-070)
  - `/l/[id]/stock`: stock calculado por producto (cantidad; el `employee` sin valorizar); filtros por categoría, **bajo mínimo** (`min_stock`), **negativos** (inconsistencia, RN-ST-08) y **sin conteo** (RN-ST-04)
  - Stock mínimo editable por `owner`/`manager`
  - Tests: Vitest (formato y orden), pgTAP/RSC con el seed
- **Dependencias**: C-42, C-38
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-070
  - `knowledge-base/05_reglas_de_negocio.md` RN-ST-01, RN-ST-04, RN-ST-08
  - `knowledge-base/03_actores_y_roles.md` §RBAC (Stock)
  - Skills a cargar: `shadcn`

---

## FASE 9 — Estadísticas y control del dueño

> `M1` (semanas 1-3). Se calculan a demanda desde los documentos (DD-28); si una consulta supera los 3 s, materializar agregados diarios. C-46 puede empezar apenas existan C-15, C-17 y C-06 (incluso antes del Día 1 si sobra capacidad).

### [C-46] `stats-sales-summary`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Resumen de ventas y horas pico (US-080, US-081)
  - RPCs `stats_*` (`security invoker`, agregados; nunca asumir que una consulta trae todo, gotcha 6): ventas por día, por turno (sesión de caja) y por medio de pago, ticket promedio, **horas pico** (cantidad y monto por hora y día de la semana en la zona del local con `AT TIME ZONE`) (RN-ES-01, RN-ES-02, RN-ES-08)
  - `features/stats/domain` (puro): ticket promedio, comparación contra el período anterior, buckets horarios por zona
  - `/org/estadisticas`: rangos hoy / ayer / semana / mes / personalizado con comparación (RN-ES-12), tarjetas y gráficos (shadcn charts), límite de 12 meses por consulta, excluye anuladas; `manager` solo sus locales; `employee` sin acceso (RN-ES-11); pasa a ser el inicio del `owner` en celular (C-06)
  - Seed: 30 días de ventas con distribución horaria realista, pagos combinados y ventas anuladas
  - Tests: Vitest de tabla (buckets en UTC−3, cruce de medianoche), pgTAP de agregados con RLS A↔B, Playwright
  - **Nota de C-07 (PQ-28)**: el dueño de una organización sin locales activos cuenta como "sin acceso"; la pantalla de inicio del `owner` debe tolerarlo (ver PQ-28).
- **Dependencias**: C-15, C-17, C-06
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-080, US-081
  - `knowledge-base/05_reglas_de_negocio.md` RN-ES-01, RN-ES-02, RN-ES-08, RN-ES-11, RN-ES-12, §Fórmulas (Estadísticas)
  - `knowledge-base/07_flujos_principales.md` F-15
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (6, 16)
  - Skills a cargar: `supabase-postgres-best-practices`, `vitest`, `shadcn`

---

### [C-47] `stats-profit-margin`
- **Estado**: `[ ]` pendiente · Prioridad **M1** · PQ-22 (método de costo) no bloquea: último costo
- **Scope**: Ganancia bruta y margen por producto (US-082)
  - RPC: ganancia bruta = Σ (total de línea − cantidad × costo congelado) solo en líneas con costo; **cobertura de costo**; margen por producto (RN-ES-03, RN-ES-04)
  - UI en `/org/estadisticas`: ganancia del período, margen por producto y cobertura con aviso si es baja
  - Tests: Vitest de tabla (líneas con y sin costo, cobertura), pgTAP con RLS A↔B
- **Dependencias**: C-46, C-31
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-082
  - `knowledge-base/05_reglas_de_negocio.md` RN-ES-03, RN-ES-04, RN-PC-07, RN-VT-07
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-19
  - Skills a cargar: `supabase-postgres-best-practices`, `vitest`

---

### [C-48] `stats-rotation-purchases`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Más vendidos, baja rotación y compras por proveedor (US-083, US-085)
  - Más vendidos (por unidades y por $) y **baja rotación**: productos activos con stock > 0 o desconocido y sin ventas en `slow_mover_days`, con los días desde la última venta y el stock inmovilizado valorizado (RN-ES-05)
  - Compras por proveedor del período: Σ cantidad × costo, "Sin proveedor" aparte e ítems sin costo contados en unidades (RN-ES-07)
  - Tests: Vitest de tabla, pgTAP con RLS A↔B
- **Dependencias**: C-46, C-31, C-42
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-083, US-085
  - `knowledge-base/05_reglas_de_negocio.md` RN-ES-05, RN-ES-07
  - `knowledge-base/04_modelo_de_datos.md` §Vistas y funciones derivadas
  - Skills a cargar: `supabase-postgres-best-practices`, `vitest`

---

### [C-49] `owner-control-panel`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Control del dueño y calidad de datos (US-086)
  - Anulaciones (cantidad, monto y usuario; las **posteriores al cierre** resaltadas), diferencias de caja por sesión y por usuario, diferencias entre turnos e ítems manuales (RN-ES-09); los cierres forzados (C-54) y los precios modificados (C-59) agregan su fila a este panel
  - Calidad de datos (RN-ES-10): % de ventas con costo, monto vendido como ítem manual, productos sin conteo inicial, productos con stock teórico negativo, % de pérdidas valorizadas a precio de venta
  - Acceso: `owner`; `manager` en sus locales
  - Tests: Vitest, pgTAP con RLS A↔B, Playwright
- **Dependencias**: C-46, C-18, C-17
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-086
  - `knowledge-base/05_reglas_de_negocio.md` RN-ES-09, RN-ES-10, RN-VT-10
  - `knowledge-base/13_ventas_pagos_y_caja.md` §6.3 Conciliación manual por medio
  - Skills a cargar: `supabase-postgres-best-practices`, `shadcn`

---

### [C-50] `owner-mobile-summary`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Resumen del dueño en el celular (US-087, parte móvil)
  - Ventas de hoy, caja abierta, ganancia del mes y vencidos de la semana; inicio sugerido del `owner` en celular (RN-ES-11)
  - Tests: Playwright mobile, Vitest
- **Dependencias**: C-46, C-47, C-39
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-087, US-002
  - `knowledge-base/05_reglas_de_negocio.md` RN-ES-11
  - `knowledge-base/03_actores_y_roles.md` §Rutas protegidas
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

### [C-51] `pilot-usage-dashboard`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Tablero de uso del piloto para el super-admin (US-088)
  - `/admin/uso`: adopción por local (días con ventas, cajas cerradas con arqueo, compras cargadas, alertas atendidas); **solo metadatos agregados, sin montos** por defecto (**Suposición**); lectura transversal exclusiva del `platform_admin` (DD-22) vía RPC o vistas con RLS de super-admin
  - Tests pgTAP: solo ADM accede, no devuelve montos, el `owner` no accede; Playwright
- **Dependencias**: C-07, C-17, C-32, C-43
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-088
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-22
  - `knowledge-base/12_piloto_y_etapas.md` §5, §7
  - `knowledge-base/03_actores_y_roles.md` §RBAC (Estadísticas: métricas de uso)
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

## FASE 10 — Operación del mes

> `M1`. Changes chicos e independientes entre sí; se toman según lo que pida el dueño durante el piloto. Si el tiempo aprieta, los prescindibles son C-58, C-57 y C-56 (BAJO).

### [C-52] `price-bulk-update`
- **Estado**: `[ ]` pendiente · Prioridad **M1** · ⚠ CONDICIONAL PQ-06 (Propuesta LT), PQ-13 (redondeo)
- **Scope**: Actualización masiva de precios por % (US-017, F-14)
  - Migración `price_bulk_updates`; RPC `apply_price_bulk_update` (una transacción: inserta el registro y actualiza `products.sale_price`; el trigger registra `price_changes` con `bulk_update_id`)
  - `features/pricing/domain` (puro): `nuevo = precio × (1 + p / 100)`, redondeo hacia arriba a $10 / $50 / $100, margen resultante, omitir productos sin precio, aviso por debajo del costo
  - UI `/org/precios`: alcance (categoría, proveedor habitual, selección o todo), porcentaje, redondeo y **previsualización obligatoria** con precio actual, nuevo y margen; excluir productos; los dispositivos toman los precios en la siguiente sincronización y los carritos abiertos conservan el precio con el que se agregó cada línea (RN-PC-06)
  - Tests: Vitest de tabla (redondeos, porcentajes negativos, −100 % rechazado), pgTAP (atómica, RLS, rol), Playwright
  - **Notas de C-08 (historial de precios)**: `apply_price_bulk_update` fija `app.price_change_source` (`bulk_update`, o `bulk_revert` para C-53) y `app.price_bulk_update_id` con `set_config(..., true)` (alcance de transacción) antes de actualizar `products.sale_price`, y los vacía al terminar; el `CHECK` de `price_changes` exige el id de lote en esos dos orígenes y lo prohíbe en los demás. Al crear `price_bulk_updates` hay que **agregar la FK compuesta** `(bulk_update_id, organization_id)` en `price_changes` (la columna y un índice parcial sobre `bulk_update_id` ya existen). Productos sin precio: el trigger no registra nada.
- **Dependencias**: C-09, C-11
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-017
  - `knowledge-base/07_flujos_principales.md` F-14
  - `knowledge-base/05_reglas_de_negocio.md` RN-PC-03 a RN-PC-06, §Fórmulas (Actualización masiva)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-17
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`, `vitest`

---

### [C-53] `price-history-revert`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Historial de precios y reversión (US-018)
  - RPC `revert_price_bulk_update` (restaura solo los productos que no cambiaron de precio después, RN-PC-05; queda como `bulk_revert` en `price_changes`); UI de historial por producto y por actualización masiva
  - Tests pgTAP: reversión parcial, rol, atómica; Playwright
- **Dependencias**: C-52
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-018
  - `knowledge-base/05_reglas_de_negocio.md` RN-PC-02, RN-PC-05
  - `knowledge-base/04_modelo_de_datos.md` §Catálogo y precios (price_changes, price_bulk_updates)
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-54] `cash-history-forced-close`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Historial de cajas y cierre forzado (US-044, US-045)
  - `/l/[id]/caja/historial`: sesiones cerradas con su diferencia, movimientos, quién abrió y cerró y el resumen congelado (RN-CJ-11)
  - RPC `force_close_cash_session` (`owner`/`manager`, `close_kind = forced`, sin arqueo, marcada y auditada, RN-CJ-12); la apertura de caja (C-22) ofrece este camino ante una sesión olvidada; agrega la fila "cierres forzados" al control del dueño (C-49)
  - Tests pgTAP: solo O/M, queda marcada, no altera sesiones cerradas; Playwright
  - **Notas de C-17**: el cierre forzado reusa el bloqueo `FOR UPDATE` de la sesión y la foto de `private.freeze_counted_close` como modelo (snapshot y `cash_session_method_totals`); los CHECKs de `cash_sessions` exigen `cash_difference` solo para `close_kind = 'counted'`
- **Dependencias**: C-23, C-17
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-044, US-045
  - `knowledge-base/13_ventas_pagos_y_caja.md` §5.1, §5.2
  - `knowledge-base/05_reglas_de_negocio.md` RN-CJ-11, RN-CJ-12, RN-ES-09
  - Skills a cargar: `supabase`, `shadcn`

---

### [C-55] `void-purchase-waste`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Anulación de ingresos y de mermas (US-053, US-064)
  - Anular un ingreso (RN-CO-07, RN-CO-10): `owner`/`manager` con motivo; cierra sus lotes con `source_voided`; exige anular antes las mermas y verificaciones de esos lotes; el pago desde caja no se anula solo (si la sesión sigue abierta, ofrece anular el movimiento)
  - Anular una merma (RN-GL-04): `owner`/`manager` con motivo; el stock se recalcula solo
  - Tests pgTAP (reglas de anulación, roles, RLS A↔B), Playwright
- **Dependencias**: C-33, C-41, C-43
- **Governance**: ALTO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-053, US-064
  - `knowledge-base/05_reglas_de_negocio.md` RN-CO-07, RN-CO-10, RN-GL-04
  - `knowledge-base/13_ventas_pagos_y_caja.md` §7
  - Skills a cargar: `supabase`, `supabase-postgres-best-practices`

---

### [C-56] `suppliers-purchases-history`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Gestión de proveedores e historial de ingresos (US-051, US-054)
  - Editar y **unificar proveedores duplicados** (reasigna compras y `preferred_supplier_id`); historial de ingresos por fecha y proveedor para controlarlos contra las facturas
  - Tests: pgTAP (unificación con RLS A↔B), Playwright
- **Dependencias**: C-33
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-051, US-054
  - `knowledge-base/05_reglas_de_negocio.md` RN-PR-01 a RN-PR-03, RN-CA-11
  - `knowledge-base/04_modelo_de_datos.md` §Catálogo y precios (suppliers), §Stock y vencimientos (purchases)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-29
  - Skills a cargar: `shadcn`, `supabase`

---

### [C-57] `expiry-thresholds-config`
- **Estado**: `[ ]` pendiente · Prioridad **M1** · ⚠ CONDICIONAL PQ-20
- **Scope**: Umbrales de alerta (US-062)
  - Configurar los días de aviso y de estado crítico por organización y por categoría (`categories.expiry_warning_days`); categorías sin vencimiento relevante (`tracks_expiry = false`, SU-15)
  - Tests: Vitest, Playwright
- **Dependencias**: C-39
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-062
  - `knowledge-base/05_reglas_de_negocio.md` RN-VE-03
  - `knowledge-base/09_decisiones_y_supuestos.md` SU-08, SU-15
  - Skills a cargar: `shadcn`

---

### [C-58] `internal-barcode-generator`
- **Estado**: `[ ]` pendiente · Prioridad **M1**
- **Scope**: Código interno para productos sin código (US-014)
  - Genera un EAN-13 con prefijo 20-29 y dígito verificador válido (RN-CA-04); imprimir o descargar el código para pegarlo
  - Tests: Vitest de tabla (dígito verificador, prefijo, unicidad)
- **Dependencias**: C-09, C-03
- **Governance**: BAJO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-014
  - `knowledge-base/05_reglas_de_negocio.md` RN-CA-04
  - `knowledge-base/08_arquitectura_propuesta.md` §Gotchas técnicos (8)
  - Skills a cargar: `vitest`

---

### [C-59] `cart-price-override`
- **Estado**: `[ ]` pendiente · Prioridad **M1** · **⛔ BLOQUEADO** por PQ-11
- **Scope**: Precio modificado en el carrito (US-026)
  - Cambiar el precio de una línea antes de cobrar (solo `owner`/`manager`, RN-VT-13); la línea queda marcada (`unit_price` ≠ `list_price`) y agrega su fila al control del dueño (C-49)
  - No proponer hasta que el fundador responda PQ-11 (si se permite, quién y si hay descuentos o redondeo del total)
  - Tests: Vitest, Playwright
- **Dependencias**: C-20, C-49
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-026
  - `knowledge-base/05_reglas_de_negocio.md` RN-VT-13, RN-VT-15, RN-PC-01
  - `knowledge-base/10_preguntas_abiertas.md` PQ-11
  - Skills a cargar: `shadcn`, `vitest`

---

## FASE 11 — Cierre del mes (Día 30)

> `D30`. Cadena lineal sobre el conteo inicial: C-60 → C-61 → C-62 → C-63. El resumen imprimible es el entregable de la reunión de cierre del piloto (12 §1).

### [C-60] `partial-final-counts`
- **Estado**: `[ ]` pendiente · Prioridad **D30**
- **Scope**: Conteos parciales y final (US-072)
  - Tipos `partial` y `closing` sobre el flujo de C-44; un conteo parcial solo afecta a los productos contados (los no contados no se asumen en cero, RN-ST-06); un conteo cerrado es inmutable: se corrige con uno parcial o, si fue un error grosero, se anula (`owner`/`manager`, RN-ST-07)
  - Tests: Playwright, pgTAP de las reglas de inmutabilidad
- **Dependencias**: C-44
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-072
  - `knowledge-base/05_reglas_de_negocio.md` RN-ST-02, RN-ST-03, RN-ST-06, RN-ST-07
  - `knowledge-base/12_piloto_y_etapas.md` §5 Cronograma (Día 30)
  - Skills a cargar: `shadcn`, `playwright-best-practices`

---

### [C-61] `count-differences`
- **Estado**: `[ ]` pendiente · Prioridad **D30**
- **Scope**: Diferencias de un conteo valorizadas (US-073)
  - Por producto: diferencia entre lo contado y el stock teórico, valorizada con la cascada de C-40; resultado congelado al cerrar; aviso `has_late_data` y recálculo versionado (el mecanismo se mantiene aunque la cola sin conexión sea de la Etapa 1); sobrantes aparte
  - Tests: Vitest de tabla, pgTAP del recálculo versionado
- **Dependencias**: C-60, C-40
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-073
  - `knowledge-base/05_reglas_de_negocio.md` RN-ST-09, RN-ES-06
  - `knowledge-base/10_preguntas_abiertas.md` IN-05
  - Skills a cargar: `vitest`, `supabase`

---

### [C-62] `losses-report`
- **Estado**: `[ ]` pendiente · Prioridad **D30**
- **Scope**: Pérdidas valorizadas (US-084)
  - Vencidos (mermas `expired`), otras mermas y faltantes de conteo, con desglose por tipo y por base de valorización; los sobrantes se listan aparte como "a revisar" y no compensan (RN-ES-06)
  - Tests: Vitest de tabla, pgTAP con RLS A↔B
- **Dependencias**: C-61, C-40, C-46
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-084
  - `knowledge-base/05_reglas_de_negocio.md` RN-ES-06, RN-ME-03, §Fórmulas (Estadísticas)
  - `knowledge-base/04_modelo_de_datos.md` §Stock y vencimientos (waste_records, stock_count_results)
  - `knowledge-base/09_decisiones_y_supuestos.md` DD-19
  - Skills a cargar: `supabase-postgres-best-practices`, `vitest`

---

### [C-63] `pilot-month-summary-print`
- **Estado**: `[ ]` pendiente · Prioridad **D30**
- **Scope**: Resumen del mes imprimible o en PDF (US-087 imprimible, RN-ES-13)
  - Ventas por día, turno y medio de pago; ganancia bruta y margen; más vendidos y baja rotación; pérdidas valorizadas; diferencias de caja; compras por proveedor; CSS de impresión
  - Tests: Playwright (impresión a PDF), Vitest
- **Dependencias**: C-62, C-47, C-48, C-54, C-50
- **Governance**: MEDIO
- **Leer antes**:
  - `knowledge-base/06_funcionalidades.md` US-087
  - `knowledge-base/12_piloto_y_etapas.md` §1 El piloto (entregable al cierre)
  - `knowledge-base/05_reglas_de_negocio.md` RN-ES-13
  - Skills a cargar: `playwright-best-practices`

---

## FASE F — Futuro (Etapas 1 y 2, fuera del alcance detallado de este roadmap)

> No se crean changes hasta cerrar la Etapa 0 y decidir pasar a la siguiente (RN-GL-06: nada de la Etapa 2 antes de validar). Criterio para pasar a la Etapa 1: al menos un piloto convertido o aprendizaje claro + precio definido (PQ-17) + mínimos legales para cobrar (PQ-18).

- **Etapa 1 — 5 a 20 locales** (alta asistida, cobro manual):
  - **Cola de ventas sin conexión** (outbox en IndexedDB + sincronizador idempotente por `id`, `late_sync` y `has_late_sales`, "ventas a revisar", refresco de sesión; 13 §8.4): el diseño "listo para la cola" ya está en C-13, C-16 y C-11 (DD-31). ALTO, se adelanta si los pilotos muestran cortes relevantes.
  - **Fiado** (cuenta corriente de clientes: `customers`, `kind = customer_account`, `customer_payment`; PQ-02) y **cuenta corriente con proveedores** (PQ-14). PQ-02 decidida (DD-35): fuera de la Etapa 0; se revisa en la Etapa 1.
  - Catálogo maestro compartido entre clientes (PQ-21), gestión de usuarios por el `owner` y cambio rápido de usuario con PIN (PQ-05), notificaciones, términos y privacidad publicados (PQ-18), importación de stock inicial desde el Excel (PQ-23), impresión silenciosa o ESC/POS (PQ-24), administración de plantillas globales de importación, cobro manual del servicio.
- **Etapa 2 — SaaS** (registro por cuenta propia): **facturación ARCA** (`fiscal_documents`, nota de crédito, 13 §9.1), **integración con Mercado Pago Point / QR dinámico / posnet** (`external_provider`/`external_id`, 13 §9.2), landing, planes y suscripciones, onboarding autoservicio.
- **Fuera de alcance en todas las etapas hasta que el uso real lo pida**: app nativa, descuentos y promociones configurables, listas de precios por cliente, transferencias entre locales, órdenes de compra, varias cajas por local.

---

## Resumen de changes

**65 changes** en **12 fases** (FASE 0 a FASE 11) más la sección de futuro. **Antes del Día 1: 36 changes** (C-01 a C-37 + C-64 + C-65, menos la importación C-27 a C-29, que pasó a la semana 1 por DD-38; núcleo irreducible de 32, con 4 de compras diferibles). **Camino crítico al Día 1: 13 changes** (`C-01 → C-02 → C-04 → C-05 → C-06 → C-09 → C-12 → C-65 → C-19 → C-20 → C-24 → C-25 → C-37`, con C-64 en paralelo a C-09); al resumen del Día 30: 14 changes. Hito "Listo para el Día 1": **C-37**. **Gates de paralelismo: 29** (GATE 0 a GATE 26, más GATE 7b y GATE 10b).

| ID | Change | Fase | Prioridad | Governance | Dependencias | Bloqueo |
|---|---|---|---|---|---|---|
| C-01 | `foundation-setup` | 0 | D1 | BAJO | — | — |
| C-02 | `ci-testing-pipeline` | 0 | D1 | MEDIO | C-01 | — |
| C-03 | `shared-domain-primitives` | 0 | D1 | MEDIO | C-01 | — |
| C-04 | `tenancy-schema-rls` | 1 | D1 | CRITICO | C-01, C-02 | — |
| C-05 | `auth-session-flows` | 1 | D1 | CRITICO | C-04 | — |
| C-06 | `tenant-context-app-shell` | 1 | D1 | ALTO | C-05 | — |
| C-07 | `platform-admin-onboarding` | 1 | D1 | CRITICO | C-05 | — |
| C-08 | `catalog-schema-rls` | 2 | D1 | MEDIO | C-04 | — |
| C-09 | `catalog-crud-pricing-ui` | 2 | D1 | BAJO | C-08, C-06, C-03 | — |
| C-10 | `scanner-component` | 2 | D1 | MEDIO | C-01, C-03 | — |
| C-11 | `catalog-local-cache` | 2 | D1 | MEDIO | C-08, C-06, C-03 | — |
| C-12 | `product-quick-create` | 2 | D1 | BAJO | C-09, C-10, C-11, C-64 | — |
| C-13 | `pos-payments-domain` | 3 | D1 | MEDIO | C-03 | — |
| C-14 | `cash-sessions-schema` | 3 | D1 | ALTO | C-04, C-08 | ✅ PQ-05 (DD-36) |
| C-15 | `sales-payments-schema` | 3 | D1 | ALTO | C-14, C-08 | ✅ PQ-02 (DD-35), PQ-04, PQ-05 (DD-36) |
| C-16 | `register-sale-rpc` | 3 | D1 | ALTO | C-15, C-13 | — |
| C-17 | `cash-close-rpc` | 3 | D1 | ALTO | C-15 | — |
| C-18 | `void-sale-rpc` | 3 | D1 | ALTO | C-16, C-17 | ✅ PQ-06, PQ-07 |
| C-19 | `pos-sale-screen` | 4 | D1 | MEDIO | C-10, C-11, C-12, C-13, C-14, C-06, C-65 | ⚠ PQ-12 (PQ-03 ✅) |
| C-20 | `pos-checkout-payments-ui` | 4 | D1 | MEDIO | C-19, C-16, C-13 | ✅ PQ-04, PQ-06 |
| C-21 | `pos-mobile-layout` | 4 | D1 | MEDIO | C-19, C-20 | ✅ PQ-03 (DD-36) |
| C-22 | `cash-open-movements-ui` | 4 | D1 | ALTO | C-14, C-17, C-09 | ✅ PQ-05, PQ-15 |
| C-23 | `cash-close-arqueo-ui` | 4 | D1 | ALTO | C-22, C-17 | ✅ PQ-15 |
| C-24 | `sale-receipt` | 4 | D1 | BAJO | C-16, C-20 | ✅ PQ-03, PQ-24 |
| C-25 | `sales-history-void-ui` | 4 | D1 | ALTO | C-18, C-24, C-22 | ✅ PQ-06, PQ-07 |
| C-26 | `pos-owner-config` | 4 | D1 | BAJO | C-19, C-15, C-09 | ⚠ PQ-12 (PQ-04, PQ-06 ✅) |
| C-27 | `catalog-import-engine` | 5 | S1 (DD-38) | MEDIO | C-03 | ⚠ PQ-08 |
| C-28 | `catalog-import-schema-commit` | 5 | S1 (DD-38) | ALTO | C-08 | ⚠ PQ-08 |
| C-29 | `catalog-import-wizard-ui` | 5 | S1 (DD-38) | MEDIO | C-27, C-28, C-06 | ⚠ PQ-08 |
| C-30 | `expiry-date-input` | 6 | D1 (diferible) | MEDIO | C-03 | — |
| C-31 | `purchases-lots-schema` | 6 | D1 (diferible) | ALTO | C-08, C-15 | — |
| C-32 | `register-purchase-rpc` | 6 | D1 (diferible) | ALTO | C-31, C-14 | — |
| C-33 | `purchase-entry-flow` | 6 | D1 (diferible) | MEDIO | C-32, C-30, C-12 | — |
| C-34 | `connection-guard-retry` | 7 | D1 | MEDIO | C-20 | ✅ PQ-01 decidida; PQ-03 |
| C-35 | `pwa-installable` | 7 | D1 | BAJO | C-06 | ⚠ PQ-16 (cosmético) |
| C-36 | `production-environment-setup` | 7 | D1 | ALTO | C-02, C-07 | ✅ PQ-19 decidida |
| C-37 | `day1-e2e-readiness` | 7 | D1 (hito) | MEDIO | C-21, C-23, C-25, C-26, C-33, C-34, C-35, C-36 | — |
| C-38 | `stock-fefo-domain` | 8 | S1 | MEDIO | C-03 | — |
| C-39 | `expiry-panel` | 8 | S1 | MEDIO | C-31, C-38, C-19 | ⚠ PQ-20 |
| C-40 | `waste-schema-valuation` | 8 | S1 | MEDIO | C-31 | — |
| C-41 | `waste-registration-flow` | 8 | S1 | MEDIO | C-40, C-12 | — |
| C-42 | `counts-schema-close-rpc` | 8 | S1 | MEDIO | C-31, C-40 | — |
| C-43 | `lot-alert-actions` | 8 | S1 | MEDIO | C-39, C-41, C-42 | — |
| C-44 | `opening-count-flow` | 8 | S1 | MEDIO | C-42, C-12, C-10, C-30 | — |
| C-45 | `stock-query` | 8 | S1 | MEDIO | C-42, C-38 | — |
| C-46 | `stats-sales-summary` | 9 | M1 | MEDIO | C-15, C-17, C-06 | — |
| C-47 | `stats-profit-margin` | 9 | M1 | MEDIO | C-46, C-31 | — |
| C-48 | `stats-rotation-purchases` | 9 | M1 | MEDIO | C-46, C-31, C-42 | — |
| C-49 | `owner-control-panel` | 9 | M1 | MEDIO | C-46, C-18, C-17 | — |
| C-50 | `owner-mobile-summary` | 9 | M1 | MEDIO | C-46, C-47, C-39 | — |
| C-51 | `pilot-usage-dashboard` | 9 | M1 | ALTO | C-07, C-17, C-32, C-43 | — |
| C-52 | `price-bulk-update` | 10 | M1 | ALTO | C-09, C-11 | ⚠ PQ-06, PQ-13 |
| C-53 | `price-history-revert` | 10 | M1 | ALTO | C-52 | — |
| C-54 | `cash-history-forced-close` | 10 | M1 | ALTO | C-23, C-17 | — |
| C-55 | `void-purchase-waste` | 10 | M1 | ALTO | C-33, C-41, C-43 | — |
| C-56 | `suppliers-purchases-history` | 10 | M1 | BAJO | C-33 | — |
| C-57 | `expiry-thresholds-config` | 10 | M1 | BAJO | C-39 | ⚠ PQ-20 |
| C-58 | `internal-barcode-generator` | 10 | M1 | BAJO | C-09, C-03 | — |
| C-59 | `cart-price-override` | 10 | M1 | MEDIO | C-20, C-49 | ⛔ PQ-11 |
| C-60 | `partial-final-counts` | 11 | D30 | MEDIO | C-44 | — |
| C-61 | `count-differences` | 11 | D30 | MEDIO | C-60, C-40 | — |
| C-62 | `losses-report` | 11 | D30 | MEDIO | C-61, C-40, C-46 | — |
| C-63 | `pilot-month-summary-print` | 11 | D30 | MEDIO | C-62, C-47, C-48, C-54, C-50 | — |
| C-64 | `shared-product-base` | 2 | D1 | ALTO | C-03, C-04, C-06, C-08 | — |
| C-65 | `tolerant-name-search` | 2 | D1 | MEDIO | C-11, C-12, C-64 | — |

**Governance**: 3 CRITICO (C-04, C-05, C-07) · 19 ALTO · 34 MEDIO · 9 BAJO.
**Bloqueado (⛔)**: C-59 (PQ-11). **Condicionales (⚠)**: ver "Bloqueos y condicionales por preguntas abiertas" (impresora PQ-24 sobre C-24; PQ-12 sobre C-19; PQ-08 sobre la importación C-27 a C-29). **PQ-01 y PQ-19: decididas** (DD-31 y decisión de infraestructura del fundador).

**Primer change recomendado**: `C-01` (`foundation-setup`).

Para arrancar: `/opsx:propose foundation-setup`
