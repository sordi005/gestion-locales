# Método Cepa · Propuestas para el fundador (2026-12-12)

> Dos propuestas que pidió el Ingeniero Jefe en el brief de adopción del Método Cepa
> (`cepa-hq/briefs/2026-12-11-ing-kioscos-metodo-cepa.md`). **Nada de esto está
> implementado:** cada parte, si el fundador la aprueba, se hace en su propia pieza (rama y PR).

---

## A. Marcar qué tan segura es cada regla de negocio: [D] / [S] / [?]

### Qué pide el método (parte 1, regla 2)

| Marca | Quiere decir | Qué hace el agente |
|---|---|---|
| **[D] Decidida** | El fundador la decidió | La programa tal cual |
| **[S] Supuesta** | Se avanza con un supuesto que el fundador aceptó | La programa, pero el valor queda configurable |
| **[?] Abierta** | Nadie la decidió todavía | No la programa: frena y pregunta |

### Qué hay hoy en la KB

Las 155 reglas de `knowledge-base/05_reglas_de_negocio.md` ya tienen una marca, pero es de
**origen** (de dónde salió la regla), no de **certeza** (cuánto podemos confiar en ella):

| Origen | Qué es | Reglas |
|---|---|---|
| `[R]` | Relevamiento: la decidió el fundador | 35 |
| `[K]` | Propuesta de la KB: "se valida en el primer change que la toque" | 93 |
| `[S]` | Suposición explícita | 15 |
| `[P]` | Propuesta del lead en el relevamiento, la valida el fundador (PQ-06) | 4 |
| mixtas (`[R/K]`, `[R/S]`, `[P/S]`, `[K/S]`) | Parte decidida, parte supuesta | 8 |

El problema: un agente que lee `[K]` no sabe si puede programar la regla o tiene que frenar. 93
reglas están en ese limbo, aunque muchas ya se validaron en un change mergeado (por ejemplo
RN-TE-02 con C-04).

### Propuesta

**1. Dos marcas por regla: primero la certeza, después el origen.** El origen se conserva porque
explica de dónde salió la regla; la certeza es lo que mira el agente.

```
- **RN-TE-02** [D] (R) El aislamiento entre organizaciones se garantiza con RLS ...
- **RN-AU-02** [S → SU-16] (S) Cada persona tiene su usuario individual ...
- **RN-CA-10** [D] (K) Unidad de venta: `unit` o `kg` ... **[? → PQ-12]** Qué productos son y las etiquetas de balanza.
```

**2. Cómo se decide cada marca:**

| Si la regla… | Marca |
|---|---|
| es `[R]`, o es `[K]`/`[P]` y ya entró en un change que el fundador aprobó y se mergeó | **[D]** (se anota el change: `[D] (K, C-04)`) |
| es `[S]`, o es `[K]`/`[P]` y se programó con un supuesto | **[S → SU-xx]**: SIEMPRE apunta a un supuesto de `09_decisiones_y_supuestos.md`. Si no existe, se crea el `SU-*` |
| depende de una `PQ` que sigue abierta en `10_preguntas_abiertas.md` y nadie decidió cómo avanzar | **[? → PQ-xx]**: SIEMPRE apunta a la pregunta |
| es `[K]` y ningún change la tocó todavía | **[S → SU-xx]** si el fundador acepta avanzar con ella, o **[?]** si no; se decide de a un dominio, no regla por regla |

**3. Reglas mixtas:** se marca cada parte en su lugar (como el ejemplo de RN-CA-10), no la regla
entera por su parte más débil. Así no se frena lo que ya está decidido.

**4. Cómo se conectan con lo que ya tenemos:**
- Cuando una `PQ` se responde: sus reglas `[? → PQ-xx]` pasan a `[D]` (y se anota la `DD-*`) o a
  `[S → SU-xx]`. La tabla de `PQ` ya tiene la columna "Afecta a": de ahí sale la lista.
- Cuando un `SU-*` se confirma en el piloto: sus reglas pasan a `[D]`.
- La compuerta de negocio de `AGENTS.md` ya frena ante una `PQ` abierta; con las marcas, frena
  también ante una regla `[?]` aunque el change no esté marcado `⚠ CONDICIONAL` en `CHANGES.md`.

**5. Control de máquina (barato):** un test de Vitest en `tests/tooling/` que lea `05` y falle si
una regla no tiene marca de certeza, si una `[?]` no nombra una `PQ` abierta, o si una `[S]` no
nombra un `SU-*` que exista. Es el mismo estilo que `tenant-test-coverage`.

### Cómo se haría (pieza aparte, si se aprueba)

Una pieza `docs/kb-marcas-certeza`: 1) cambiar la explicación de la cabecera de `05`;
2) marcar por dominio, empezando por los que ya tienen changes (TE, AU, CA, PC); 3) mostrarle al
fundador la lista de `[K]` que quedan sin decidir, para que diga `[S]` o `[?]` por dominio; 4) el
test de Vitest. Estimación: una sesión.

**Lo que tiene que decidir el fundador:** si le sirve el formato `[D] (R)` y si las reglas `[K]`
que ningún change tocó se tratan como `[S]` (se avanza) o como `[?]` (se frena) por defecto.
Recomendación: **[S]**, porque la KB la escribimos pensando en los kioscos y frenar 93 reglas
pararía todo; las que de verdad dependen de los pilotos ya tienen su `PQ`.

---

## B. Qué reglas duras conviene cubrir con un control

La tabla "Regla → por qué → quién la controla" de `AGENTS.md` muestra qué reglas dependen solo
de la revisión humana. Propuesta, ordenada por valor (lo que más daño evita por lo que cuesta):

| Prioridad | Regla | Control propuesto | Costo | Riesgo |
|---|---|---|---|---|
| 1 | **5** (E1) `organization_id NOT NULL` en toda tabla de negocio | **pgTAP**: un guard en `001-rls-guard.sql` que liste las tablas de `public` sin `organization_id NOT NULL`, con una lista explícita y comentada de excepciones (`organizations`, `profiles`, `platform_admins`, `shared_products`, …) | Bajo (mismo patrón que el guard de RLS) | CRÍTICO (tenancy): diseño al fundador antes |
| 2 | **8** (E3) y **17** (E4) tipos de plata y fecha | **pgTAP**: guard que falle si alguna columna de `public` es `real`, `double precision`, `money` o `timestamp without time zone` | Bajo | ALTO (DB) |
| 3 | **15** (E2) secretos y datos personales en los logs | Un logger único (`@/shared/lib/log`) que nunca recibe objetos crudos (solo código de error e ids) + **ESLint** `no-console` en `src/` con excepción solo para ese archivo | Medio (hay unos 10 archivos con `console.*` para migrar) | ALTO (seguridad) |
| 4 | "Un control no se apaga con un comentario" | **ESLint**: `--report-unused-disable-directives` + exigir motivo en cada `eslint-disable` (`eslint-comments/require-description`) y en `@ts-expect-error` (`@typescript-eslint/ban-ts-comment` con descripción) | Bajo | BAJO |
| 5 | **9** y **10** stock y ventas sin `UPDATE`/`DELETE` | **pgTAP** en los changes que crean esas tablas: probar que `authenticated` no puede hacer `UPDATE` de stock ni `UPDATE`/`DELETE` de ventas. No es una pieza aparte: se suma a las tareas de C-19/C-20 y de stock cuando se propongan | Bajo | CRÍTICO (ventas) |
| 6 | **13** conventional commits | **CI**: validar el título del PR (los merges usan el título) | Bajo | BAJO |
| — | **7** cambios a mano en el dashboard de staging | `supabase db diff` contra staging en `deploy-staging.yml` | Medio, necesita secretos | ALTO: se deja para después del piloto |
| — | **3** (Zod), **4** (idioma), **12** (marcas) | Quedan en revisión humana: un control automático daría muchas falsas alarmas | — | — |

**Recomendación:** hacer 1, 2 y 4 juntos en una pieza `chore/guards-reglas-duras` (son guards
chicos, del mismo estilo de los que ya existen), y 3 en otra aparte porque toca código de varias
features. La 5 se anota en `CHANGES.md` para los changes de ventas y stock.

**Lo que tiene que decidir el fundador:** si se hacen y en qué orden respecto del camino crítico
al Día 1 (C-14 en adelante). Ninguno frena el camino crítico; la 1 y la 2 conviene tenerlas antes
de C-19 (la venta), que es cuando entran las tablas con plata y fechas más importantes.
