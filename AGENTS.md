# Rindo — Instrucciones para Agentes

> Este archivo es lo PRIMERO que todo agente lee al entrar al repo. `CLAUDE.md` tiene una sola línea, `@AGENTS.md`, que trae este archivo: se edita **solo** `AGENTS.md` y nunca se vuelve a copiar en `CLAUDE.md` (Método Cepa, parte 6). El producto se llama **Rindo** (nombre de trabajo, no definitivo: DD-47, reemplaza a "Vendí" de DD-37); los identificadores técnicos (paquete, slugs, URLs) siguen siendo `vendi`.

Sistema simple de **ventas + stock + caja + estadísticas** para kioscos y almacenes independientes. SaaS multi-tenant (PWA para celular y PC), piloto en Mendoza con 1 a 3 kioscos. Registra ventas con pagos combinados, caja por turno con arqueo, stock calculado (no editable), vencimientos por lote y estadísticas.

---

## La empresa: Cepa Software

Este producto es de **Cepa Software**. Lo que es verdad sobre la empresa vive en su oficina central, `C:\workspace\cepa-hq` (en esta máquina; fuera de ella no existe y se sigue sin ella):

- Al empezar una sesión, leer `empresa/perfil.md` y la ficha `productos/gestion-kioscos.md`.
- Para trámites (ARCA, monotributo, Meta, dominio), la fuente es `empresa/estado-tramites.md`.
- Este agente es el **Ing. Kioscos**: su puesto está en `equipo/ingeniero-producto.md`.
- Cuando cambie algo que importa a la empresa (change cerrado, piloto conseguido, bloqueante nuevo), actualizar la ficha del producto y avisar al fundador.
- **Este proyecto sigue el [Método Cepa](file:///C:/workspace/cepa-hq/metodo-cepa.md)** (`C:\workspace\cepa-hq\metodo-cepa.md`): la forma estándar de trabajar en todos los productos de Cepa, en seis partes (especificar antes de programar, piezas chicas, reglas con control de una máquina, defensas automáticas, "terminado" = verificado, memoria y registro). Acá se cumple así: la pieza es un change de OpenSpec; la fuente de verdad es `knowledge-base/` + `openspec/specs/`; las reglas no negociables son las "Reglas Duras" de abajo. Si este archivo y el método se contradicen, se avisa al fundador; no se elige solo.
- **GitHub queda a cargo de Claude** (decisión `cepa-hq/decisiones/2026-12-12-github-a-cargo-de-claude.md`): Claude crea las ramas, las sube, abre los PRs y los mergea, con las condiciones de "Merge" en "Cómo trabajamos".

Este archivo, la KB y OpenSpec mandan sobre cómo se construye el producto; `cepa-hq` manda sobre los datos de la empresa.

---

## Cómo trabajamos

Acuerdo de trabajo entre el fundador y Claude, como en un estudio de desarrollo profesional.

- **Roles:** Santiago (fundador) es el product owner y decide. Claude es el programador líder senior: piensa, programa y le dice a Santiago qué hacer a continuación; siempre propone el próximo paso y avisa los riesgos en lenguaje simple, sin jerga.
- **Un change de OpenSpec = una sesión.** Arrancar una sesión nueva por change para mantener el contexto liviano. La sesión se abre desde la carpeta principal del proyecto, así la app le crea una carpeta propia (worktree). NUNCA reutilizar la carpeta de otro change.
- **Al empezar la sesión:** `mem_context` (proyecto engram `gestion-locales`) → **mirar qué ya está en marcha**: `git worktree list`, `git branch -a`, `gh pr list --state all` y `openspec list`. Si ya hay una rama, una carpeta o un PR de este change, se sigue desde ahí y NO se arranca de nuevo; ante la duda, preguntar al fundador → leer en `CHANGES.md` el change actual → `openspec status` → leer solo los archivos de la KB listados en "Leer antes" de ese change. Las decisiones que el fundador ya tomó (en `design.md`, `tasks.md` o engram) no se le vuelven a preguntar.
- **Compuerta de negocio (obligatoria):** antes de proponer o aplicar un change, revisar si en `CHANGES.md` está marcado `⚠ CONDICIONAL` y si alguna `PQ` que lo frena sigue abierta en `knowledge-base/10_preguntas_abiertas.md`. Si falta una respuesta clave, NO se avanza: se le dice al fundador qué falta, qué frena y si se pregunta en los kioscos o la decide él. En cada reporte de estado se muestra primero lo que falta del negocio. Solo se avanza sin la respuesta si el fundador lo decide de forma explícita, y queda anotado como supuesto (`SU-*`) en la KB.
- **Los huecos se arreglan en la spec, no en el código:** si falta una regla o la KB, la spec y el código se contradicen, se propone el cambio a la KB o a la spec del change y se espera la confirmación del fundador. Nunca se resuelve inventando la regla en el código.
- **Orden del método:** propuesta → PR de la propuesta mergeado → recién ahí `/opsx:apply`. Una sesión de propuesta no escribe código de producción, salvo que el fundador lo pida.
- **Guardar el trabajo (obligatorio):** commit local `wip(C-XX): ...` en la rama del change al terminar cada tanda de trabajo o cada sub-agente. Nunca dejar horas de trabajo sin commitear. Borrar o archivar una sesión descarta lo que su carpeta no tenga en git. Antes de cerrarla: `git status` limpio y todo commiteado.
- **Verificar antes de decir "listo":** cuando un sub-agente dice que terminó, comprobar con `git status`/`git diff` que el cambio está en los archivos y correr las pruebas. Al fundador se le informa solo lo que se verificó.
- **Base de datos local compartida:** todas las carpetas usan el mismo Supabase local (`project_id = "nombre-producto"`). Solo una sesión a la vez corre `supabase db reset` o pgTAP; avisar al fundador antes del reset. Una migración que no está commiteada se pierde con el reset. El Supabase local se arranca y se para (`supabase start` / `supabase stop`) solo desde la carpeta principal del proyecto: si se arranca desde una worktree, queda atado a esa carpeta y se rompe cuando la sesión se archiva.
- **Al cerrar la sesión:** actualizar el estado en `CHANGES.md`, `mem_session_summary`, subir la rama y abrir el PR (o dejarlo abierto con lo que falta, si la pieza no terminó).
- **Merge (lo hace Claude):** se mergea solo si se cumplen TODAS estas condiciones; si falta una, se espera:
  1. CI en verde (los cinco checks requeridos: `lint`, `typecheck`, `unit`, `db`, `e2e`) y la Definition of Done (regla 16) cumplida.
  2. **CRÍTICO/ALTO** (tenancy, RLS, auth, anulaciones, caja, datos de clientes, configuración que afecta datos): antes de mergear se le explica al fundador qué cambia y se espera su "dale" en el chat.
  3. **Lo que ve el cliente lo prueba el fundador antes de mergear** (una pantalla de venta, el arqueo de caja, un mensaje de error). Los tests comprueban que el código hace lo que escribimos; si eso es lo que necesita el kiosco, solo lo juzga el fundador. Se le dice qué probar, dónde (preview de Vercel o local) y qué tiene que ver.
  4. Nunca se desactiva ni se afloja una protección de `main` para poder mergear.
  Siguen siendo del fundador: cargar secretos, pagar, crear cuentas, publicar, enviar mensajes y cambiar la visibilidad del repo.
- **Hilo principal liviano: qué se delega y con qué modelo** ([Método Cepa, parte 6, regla 5a](file:///C:/workspace/cepa-hq/metodo-cepa.md)). Un subagente trabaja aparte y devuelve solo la conclusión; lo que devuelve se verifica con `git diff` y las pruebas antes de creerle.

  | Se delega | Subagente y modelo |
  |---|---|
  | Buscar en muchos archivos (dónde se usa algo, qué toca un change) | `Explore` · sonnet |
  | Leer documentación externa (Supabase, Next.js en `node_modules/next/dist/docs/`, Vercel) | `general-purpose` · sonnet |
  | Fases de OpenSpec: explorar · proponer · aplicar · archivar | `general-purpose` con la skill `openspec-*` · sonnet · opus · sonnet · haiku (tabla del orquestador OPSX) |
  | Implementar en varios archivos (una tanda de `tasks.md`) | `general-purpose` · sonnet, con commit `wip(C-XX)` al terminar |
  | Correr checks largos: `pnpm check`, `pnpm build`, `pnpm test:e2e`, `pnpm check:client-bundle` | `general-purpose` · haiku; devuelve solo lo que falló |
  | `pnpm test:db` (pgTAP) | `general-purpose` · haiku, y solo si ninguna otra sesión usa el Supabase local |
  | Revisar un diff largo | skill `judgment-day` (dos jueces en paralelo) |

  Queda en la sesión principal: diseño y decisiones, hablar con el fundador, cambios de 1 a 3 archivos, el ciclo de un test puntual (`pnpm test <archivo>`), git, PRs y la verificación final. Si el resultado lo necesita esta sesión para seguir, es un subagente; si es una pieza con su rama y su PR, es otra sesión.
- **Traspaso de sesión** ([Método Cepa, parte 6, regla 5b](file:///C:/workspace/cepa-hq/metodo-cepa.md)). **Cuándo se ofrece:** al terminar una tanda de `tasks.md` o una fase del change (propuesta → apply → archivo), si la sesión ya se compactó una vez, o si se nota cargada. Se le pregunta al fundador "esta sesión ya está cargada, ¿abro un Ing. Kioscos nuevo con el traspaso?" y se abre solo si acepta. **Antes de irse:** commit `wip(C-XX)` en la rama del change, `git status` limpio, rama subida y `mem_session_summary` (proyecto `gestion-locales`). **La nota de traspaso** va como pedido inicial de la sesión nueva, con cinco partes:
  1. qué se hizo y en qué rama, carpeta (worktree) o PR quedó;
  2. qué falta, en orden (las tareas sin tildar de `tasks.md`);
  3. decisiones que el fundador ya tomó (no se le vuelven a preguntar);
  4. qué leer primero: el change en `CHANGES.md`, `openspec status`, los archivos de "Leer antes" y la memoria de Engram;
  5. trampas encontradas ("ojo, esto se rompe si...": el Supabase local compartido, una migración sin commitear, un test que falla por otra cosa).

  **La sesión nueva** se abre desde la carpeta principal del proyecto, sigue en la misma rama del change (es el mismo change en otra sesión, no uno nuevo; git no deja tomar una rama que otra carpeta tiene abierta, así que primero se archiva la sesión vieja, que ya dejó todo commiteado y subido), lee el traspaso y le confirma al fundador en 3 líneas qué entendió (dónde quedó, qué sigue, qué trampa tiene en cuenta) antes de tocar nada.
- **Governance:** los changes CRITICO/ALTO (tenancy, RLS, auth, anulaciones, caja) muestran el diseño al fundador y esperan su aprobación antes de escribir código.
- **Comunicación:** español rioplatense, lenguaje llano y sin jerga, en TODO mensaje al fundador (también resúmenes, recaps y preguntas). Mensajes cortos, con 1 o 2 acciones concretas para él.
- **Reporte al fundador en 4 partes, siempre en este orden:** **qué hice**; **qué verifiqué** (y qué no se pudo comprobar, dicho con esas palabras); **qué te toca** (probar, decidir o aprobar, con el paso explicado); **qué aprender** (qué patrón o principio se usó y qué concepto conviene estudiar, en una o dos líneas).

---

## Stack Tecnológico

| Capa | Tecnología |
|------|------------|
| Lenguaje / framework | TypeScript `strict` · Next.js App Router (RSC, Server Actions, Route Handlers) · React 19 |
| Datos y auth | Supabase: PostgreSQL + Auth (`@supabase/ssr`) + RLS + Storage |
| Hosting | Vercel |
| UI | shadcn/ui + Tailwind · PWA responsive (celular y PC) |
| Validación | Zod |
| Testing | Vitest · Playwright (E2E PC y mobile) · pgTAP |

Infra: planes gratuitos mientras se desarrolla; planes pagos (Supabase Pro, Vercel Pro) desde el Día 1 del piloto. Detalle y versiones: [02_descripcion_general.md](knowledge-base/02_descripcion_general.md).

---

## Base de Conocimiento

Fuente de verdad del dominio en `knowledge-base/`. **Leer el archivo relevante ANTES de implementar.** Preguntas abiertas y su estado: [10_preguntas_abiertas.md](knowledge-base/10_preguntas_abiertas.md).

| Archivo | Leer cuando… |
|---------|--------------|
| [README.md](knowledge-base/README.md) | necesitás el índice, las convenciones (RN, US, DD, PQ) o el resumen ejecutivo |
| [01_vision_y_objetivos](knowledge-base/01_vision_y_objetivos.md) | hay que entender propósito, alcance de la Etapa 0 o qué queda fuera |
| [02_descripcion_general](knowledge-base/02_descripcion_general.md) | decidís stack, entornos, integraciones o requisitos no funcionales |
| [03_actores_y_roles](knowledge-base/03_actores_y_roles.md) | tocás auth, membresías, RBAC o rutas protegidas |
| [04_modelo_de_datos](knowledge-base/04_modelo_de_datos.md) | creás tablas, migraciones o políticas RLS |
| [05_reglas_de_negocio](knowledge-base/05_reglas_de_negocio.md) | implementás una regla `RN-*` o una fórmula (stock, FEFO, cobro, caja) |
| [06_funcionalidades](knowledge-base/06_funcionalidades.md) | necesitás historias `US-*` y criterios de aceptación |
| [07_flujos_principales](knowledge-base/07_flujos_principales.md) | armás un flujo de punta a punta (venta, anulación, caja, conteos) |
| [08_arquitectura_propuesta](knowledge-base/08_arquitectura_propuesta.md) | definís estructura, pantalla de venta, seguridad, testing, env vars |
| [09_decisiones_y_supuestos](knowledge-base/09_decisiones_y_supuestos.md) | dudás si algo está decidido (`DD-*`) o es suposición (`SU-*`) |
| [10_preguntas_abiertas](knowledge-base/10_preguntas_abiertas.md) | antes de proponer un change: ¿alguna `PQ` lo bloquea? |
| [11_importacion_de_catalogo](knowledge-base/11_importacion_de_catalogo.md) | trabajás el importador de Excel/CSV |
| [12_piloto_y_etapas](knowledge-base/12_piloto_y_etapas.md) | priorizás por hitos del piloto o etapas 0/1/2 |
| [13_ventas_pagos_y_caja](knowledge-base/13_ventas_pagos_y_caja.md) | tocás ventas, pagos combinados, anulaciones o sesión de caja |

---

## Skills Disponibles

| Rol de agente | Skills |
|---------------|--------|
| DB / Backend | `supabase`, `supabase-postgres-best-practices` |
| Frontend | `shadcn`, `vercel-react-best-practices`, `vercel-composition-patterns`, `web-design-guidelines`, `nextjs-seo` (landing) |
| Testing | `vitest`, `playwright-best-practices` |
| OPSX | `openspec-explore`, `openspec-propose`, `openspec-apply-change`, `openspec-sync-specs`, `openspec-archive-change` |
| Review / Git | `judgment-day`, `branch-pr`, `issue-creation` |
| Futuro | `mp-integrate` (solo cuando arranque cobro de suscripciones / pagos) |

> Los compact rules de cada skill los resuelve el orquestador desde `.atl/skill-registry.md` (generado por `skill-registry`; no versionado — no está en el repo).

---

## Roadmap de Changes

Plan completo en [CHANGES.md](CHANGES.md) (leerlo antes de cualquier `/opsx:propose`).

- **65 changes** (C-01 a C-65); **36** hasta el hito "Listo para el Día 1" (C-37 más C-64, la base de productos compartida que va antes de C-12, y C-65, la búsqueda por nombre tolerante que va antes de C-19; la importación C-27 a C-29 pasó a la semana 1, DD-38); C-38 a C-45 en la semana 1 y el resto durante el mes. C-59 está bloqueado por PQ-11.
- **Camino crítico al Día 1** (13): `C-01 → C-02 → C-04 → C-05 → C-06 → C-09 → C-12 → C-65 → C-19 → C-20 → C-24 → C-25 → C-37`. C-64 corre en paralelo con C-09 y frena a C-12.
- **Primer change:** `/opsx:propose foundation-setup` (C-01).
- Cada change trae su nivel de governance, dependencias y "Leer antes".

---

## Reglas Duras (específicas del proyecto)

> Reglas globales en `~/.claude/CLAUDE.md` (governance, comunicación, engram): el proyecto las hereda. El orquestador OPSX y Strict TDD son módulos que carga este proyecto:

@~/.claude/modulos/opsx-orquestador.md
@~/.claude/modulos/strict-tdd.md

> Acá viven solo las reglas **específicas de este proyecto** + las universales que el global no cubra.

**Código**
1. NUNCA `any` → usar `unknown` + narrowing; `tsconfig` en modo `strict`.
2. Server-first: Server Components por defecto, `"use client"` solo para interactividad; las mutaciones van por Server Actions / RPC.
3. Toda entrada externa (formularios, Server Actions, import de Excel) se valida con Zod antes de tocar la DB.
4. Código, tablas y columnas en inglés; textos visibles al usuario en español.

**DB y seguridad**
5. NUNCA una tabla de negocio sin `organization_id` + RLS habilitado + un test que pruebe que otro tenant no la ve.
6. NUNCA `getSession()` en el servidor → `getUser()`/`getClaims()`; NUNCA la `service_role` key en el cliente.
7. NUNCA cambiar el esquema desde el dashboard → solo migraciones versionadas en `supabase/migrations`.
8. NUNCA `float` para dinero → `numeric(14,2)` en la DB y centavos enteros en los cálculos en TS.

**Dominio**
9. NUNCA un `UPDATE` directo de stock → solo se mueve por eventos (venta, compra, merma, conteo).
10. NUNCA editar ni borrar una venta → anular con motivo y rehacer; sin hard delete de datos de negocio.
11. Los ids de venta son UUID v7 generados en el cliente + creación idempotente (`register_sale`) (DD-31).
12. NUNCA marcas de terceros ("YES", etc.): el producto es "Rindo" (nombre de trabajo, DD-47; los identificadores técnicos siguen siendo `vendi`), y el nombre vive en `src/shared/lib/brand.ts`.

**Git y flujo**
13. Conventional commits con el id del change: `feat(C-08): ...`. En la rama se permiten commits `wip(C-XX): ...`; antes de abrir el PR se juntan en commits convencionales.
14. NUNCA commitear directo a `main` → rama `feat/C-XX-nombre` por change (`docs/...` o `chore/...` para piezas fuera de OpenSpec) y merge vía PR. Los commits locales en la rama del change son obligatorios por tanda (ver "Guardar el trabajo"); el merge lo hace Claude con las condiciones de "Merge" en "Cómo trabajamos".
15. NUNCA secretos en el código, en los logs ni en lo que va al navegador (E2) → no se commitea `.env*` ni claves (solo `.env.example`; `.atl/` queda fuera del repo), y ningún `console.*`/log imprime claves, tokens, cookies, contraseñas, links de invitación o de recupero, ni datos personales de clientes (emails, teléfonos): se loguea el código de error y el id, nunca el valor.
16. Definition of Done: tests en verde + lint + typecheck + build + spec archivada en OpenSpec.

**Empresa (Método Cepa)**
17. Fechas (E4): los instantes se guardan en UTC (`timestamptz` en la DB, `Date`/ISO con `Z` en TS); la hora del local (por defecto `America/Argentina/Mendoza`) se usa **solo al mostrar y al agrupar** (día de venta, hora pico, turno). NUNCA `timestamp` sin zona ni fechas armadas con la hora local de la máquina. Las fechas de vencimiento son `date` (no son instantes).

> Los números de las reglas no se cambian: el código, los tests y la KB los citan ("regla dura 6"). Una regla nueva va al final.

**Un control no se apaga con un comentario.** Si una regla molesta, se discute con el fundador y se cambia la regla; nunca se desactiva el lint, el test o el paso del CI en una línea (`eslint-disable`, `@ts-ignore`, `@ts-expect-error` sin motivo, `.skip`, `continue-on-error`).

### Regla → por qué → quién la controla

Una regla solo escrita depende de que el agente se acuerde; una regla con control no se puede saltear porque el PR no pasa (Método Cepa, parte 3). **⚠ Sin control** = hoy solo la frena la revisión humana del PR. Estado al 2026-12-18.

| # | Regla | Por qué | Quién la controla |
|---|---|---|---|
| 1 | Sin `any`, `strict` | Un `any` apaga los tipos y los errores llegan a producción | **ESLint** `@typescript-eslint/no-explicit-any` (solo `src/`) + **tsconfig** `strict` (`pnpm typecheck`) |
| 2 | Server-first, mutaciones por Server Actions / RPC | Menos JS en el celular y la lógica sensible queda en el servidor | Parcial: **ESLint** `no-restricted-imports` prohíbe el cliente de Supabase del navegador en `src/`. El uso de `"use client"`: ⚠ sin control |
| 3 | Zod antes de tocar la DB (E5) | Lo que viene de afuera puede venir mal o con mala intención | ⚠ Sin control general (cada feature lo prueba en sus tests de Vitest) |
| 4 | Código en inglés, textos en español (E6) | Código consistente y una marca cercana | ⚠ Sin control (revisión humana) |
| 5 | `organization_id` + RLS + test entre tenants (E1) | Una filtración entre kioscos es el peor error posible | **pgTAP** `001-rls-guard.sql` (RLS en toda tabla y vista de `public`, `anon` sin acceso) + **Vitest** `tests/tooling/tenant-test-coverage` (toda tabla nueva tiene su test A↔B) + **Playwright** `tenant-isolation.spec.ts`. Que la tabla tenga `organization_id NOT NULL`: ⚠ sin control general |
| 6 | Sin `getSession()` en el servidor; secret key nunca en el cliente (E2) | `getSession()` no verifica la cookie; la secret key se saltea RLS | **ESLint** `no-restricted-syntax` (getSession) y `no-restricted-imports` (`@/shared/db/admin`) + **Vitest** `get-session-usage` y `env-example` + **`check:client-bundle`** (job `e2e`: busca la clave en el bundle del navegador) |
| 7 | Esquema solo por migraciones | Un cambio a mano en el dashboard no se puede revisar ni repetir | Parcial: job **`db`** del CI (aplica las migraciones desde cero y exige los tipos generados sin diff). Un cambio hecho a mano en el dashboard de staging: ⚠ sin control |
| 8 | Plata en `numeric(14,2)` y centavos enteros (E3) | Los flotantes redondean mal y la caja no cierra | Parcial: los **pgTAP** de modelo (`020`, `040`, `042`, `070` a `073`, `081`) verifican con `col_type_is` las columnas de plata de sus tablas; **Vitest** de `@/shared/lib/money`. Una columna nueva de plata en `float`: ⚠ sin control general |
| 9 | Stock solo por eventos, sin `UPDATE` | El stock es calculado: si se edita a mano, nadie sabe por qué cambió | ⚠ Sin control (todavía no hay tabla de stock: llega con su change) |
| 10 | Ventas: anular, nunca editar ni borrar | Trazabilidad de la caja y de quién hizo qué | **pgTAP** `071-sales` y `072-sale-payments` (la API no puede borrar; un trigger rechaza todo cambio que no sea anular con motivo, también para `postgres`). La caja cerrada tampoco cambia: **pgTAP** `081-cash-close` (el arqueo congelado no se edita) y **`test:db:race`** en el job `db` (con dos conexiones reales, ninguna venta, movimiento ni anulación queda afuera del arqueo ni entra después del cierre) |
| 11 | Id de venta UUID v7 del cliente + `register_sale` idempotente | Una venta reintentada sin conexión no se duplica | **Vitest** del dominio de venta (`sale-payload`, `ids`) + **pgTAP** `074-register-sale` (un reintento devuelve la venta registrada, sin gastar un número; otro contenido da VT-E12) + **`test:db:race`** en el job `db` (dos envíos a la vez y el reintento contra el cierre de caja) + **Playwright** `register-sale.api.spec.ts` (8 envíos en paralelo → una venta) |
| 12 | Sin marcas de terceros; el producto es "Rindo" | Riesgo legal y de marca | Parcial: el nombre sale solo de `brand.ts` y **Vitest**/**Playwright** verifican "Rindo" en la pantalla de ingreso y los emails. Marcas de terceros: ⚠ sin control (revisión humana) |
| 13 | Conventional commits con el id del change | Historia legible y PRs fáciles de revisar | ⚠ Sin control (revisión humana) |
| 14 | Nada directo a `main` | Todo cambio pasa por el CI y por un PR | **GitHub**: `main` protegida (PR obligatorio, checks `lint`, `typecheck`, `unit`, `db`, `e2e`, rama al día, también para administradores) |
| 15 | Sin secretos en el código, los logs ni el navegador (E2) | Una clave filtrada se usa en minutos | Parcial: **`.gitignore`** (`.env*`) + **Vitest** `env-example` + **`check:client-bundle`**. Secretos o datos personales en los logs: ⚠ sin control |
| 16 | Definition of Done | "Listo" quiere decir verificado | **CI**: los cinco checks requeridos (el build de producción corre en `e2e`). La spec archivada y la ficha de `cepa-hq`: revisión humana |
| 17 | Fechas en UTC, hora del local solo al mostrar (E4) | Evita turnos y cierres de caja corridos de hora | Parcial: los **pgTAP** de modelo verifican con `col_type_is` las columnas de fecha de sus tablas, y **Vitest** `@/shared/lib/dates` la conversión a la hora del local. Una columna nueva `timestamp` sin zona o una fecha armada con la hora de la máquina: ⚠ sin control general |

Qué controles conviene sumar (propuesta al fundador, sin implementar): [docs/metodo-cepa-propuestas.md](docs/metodo-cepa-propuestas.md).

---

## Flujo de Trabajo

```
KB relevante → CHANGES.md (dependencias + "Leer antes") → /opsx:propose <change>
  → PR de la propuesta (merge con las condiciones de "Merge") → /opsx:apply (Strict TDD, cargando skills, commit wip por tanda)
  → PR de la implementación (ídem; si lo ve el cliente, lo prueba el fundador) → /opsx:archive <change> → PR del archivo
```

Ante conflicto entre la KB y este archivo, las reglas duras prevalecen.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
