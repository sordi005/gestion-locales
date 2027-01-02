import { fileURLToPath } from "node:url";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const cwd = fileURLToPath(new URL("../..", import.meta.url));
const eslint = new ESLint({ cwd });

// El primer lint (arranque en frío de ESLint con la config de Next) medido solo
// en este archivo: ~16 s. Con la suite completa en paralelo superó 30 s.
const LINT_TIMEOUT_MS = 60_000;

async function lintImport(filePath: string, specifier: string) {
  const code = `import * as dep from "${specifier}";\nexport const value = dep;\n`;
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter(
    (m) => m.ruleId === "no-restricted-imports",
  );
}

describe("regla de capas: src/shared", () => {
  it(
    "prohibe importar de features desde shared (alias y ruta relativa)",
    async () => {
      const viaAlias = await lintImport(
        "src/shared/lib/__virtual__.ts",
        "@/features/pos",
      );
      const viaRelative = await lintImport(
        "src/shared/lib/__virtual__.ts",
        "../../features/pos",
      );

      expect(viaAlias).toHaveLength(1);
      expect(viaAlias[0]?.message).toContain("08_arquitectura_propuesta");
      expect(viaRelative).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "prohibe importar de app desde shared",
    async () => {
      const messages = await lintImport(
        "src/shared/ui/__virtual__.tsx",
        "@/app/layout",
      );

      expect(messages).toHaveLength(1);
      expect(messages[0]?.message).toContain("shared/");
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "permite importar otros módulos de shared y librerías externas",
    async () => {
      expect(
        await lintImport("src/shared/ui/__virtual__.tsx", "@/shared/lib/utils"),
      ).toEqual([]);
      expect(await lintImport("src/shared/db/__virtual__.ts", "zod")).toEqual(
        [],
      );
    },
    LINT_TIMEOUT_MS,
  );
});

describe("regla de capas: src/features", () => {
  it(
    "prohibe importar de app desde features",
    async () => {
      const viaAlias = await lintImport(
        "src/features/pos/__virtual__.ts",
        "@/app/page",
      );
      const viaRelative = await lintImport(
        "src/features/pos/__virtual__.ts",
        "../../app/page",
      );

      expect(viaAlias).toHaveLength(1);
      expect(viaAlias[0]?.message).toContain("08_arquitectura_propuesta");
      expect(viaRelative).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "prohibe importar el interior de otra feature pero permite su API pública",
    async () => {
      const inner = await lintImport(
        "src/features/pos/__virtual__.ts",
        "@/features/payments/domain/change",
      );
      const publicApi = await lintImport(
        "src/features/pos/__virtual__.ts",
        "@/features/payments",
      );

      expect(inner).toHaveLength(1);
      expect(inner[0]?.message).toContain("index.ts");
      expect(publicApi).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  // D14: una feature puede usar las entradas públicas de otra (`server`,
  // `components`, `routing`), nunca su interior.
  it.each([
    "@/features/auth/session",
    "@/features/auth/domain/safe-next-path",
    "@/features/auth/actions",
    "@/features/auth/schemas",
    "@/features/auth/components/login-form",
    "@/features/auth/server/internal",
  ])(
    "prohíbe importar %s desde otra feature",
    async (specifier) => {
      const messages = await lintImport(
        "src/features/tenancy/__virtual__.ts",
        specifier,
      );

      expect(messages).toHaveLength(1);
      expect(messages[0]?.message).toContain("API pública");
    },
    LINT_TIMEOUT_MS,
  );

  it.each([
    "@/features/auth/server",
    "@/features/auth/components",
    "@/features/auth/routing",
    "@/features/auth",
  ])(
    "permite importar la entrada pública %s desde otra feature",
    async (specifier) => {
      expect(
        await lintImport("src/features/tenancy/__virtual__.ts", specifier),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "las entradas públicas también valen desde archivos de otra feature fuera de la raíz (components/, domain/)",
    async () => {
      expect(
        await lintImport(
          "src/features/tenancy/components/__virtual__.tsx",
          "@/features/auth/components",
        ),
      ).toEqual([]);
      expect(
        await lintImport(
          "src/features/tenancy/components/__virtual__.tsx",
          "@/features/auth/session",
        ),
      ).toHaveLength(1);
      // `domain/` sigue puro: no importa I/O aunque la entrada sea pública.
      expect(
        await lintImport(
          "src/features/tenancy/domain/__virtual__.ts",
          "@/features/auth/domain/safe-next-path",
        ),
      ).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "permite usar shared y rutas relativas dentro de la misma feature",
    async () => {
      expect(
        await lintImport(
          "src/features/pos/__virtual__.ts",
          "@/shared/lib/utils",
        ),
      ).toEqual([]);
      expect(
        await lintImport(
          "src/features/pos/__virtual__.ts",
          "./components/cart",
        ),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );
});

describe("regla de capas: src/features/*/domain (sin I/O)", () => {
  it.each([
    "@supabase/supabase-js",
    "@supabase/ssr",
    "next/headers",
    "next",
    "react",
    "react-dom",
  ])(
    "prohibe importar %s desde domain",
    async (specifier) => {
      const messages = await lintImport(
        "src/features/pos/domain/__virtual__.ts",
        specifier,
      );

      expect(messages).toHaveLength(1);
      expect(messages[0]?.message).toContain("domain/");
    },
    LINT_TIMEOUT_MS,
  );

  // El `domain/` de una subcarpeta de la feature (`catalog/cache/domain`) es igual de
  // puro: la regla cubre cualquier `domain/` dentro de `src/features/`.
  it.each([
    "idb",
    "dexie",
    "react",
    "next/headers",
    "@supabase/ssr",
    "server-only",
    "@/shared/db/server",
  ])(
    "prohibe importar %s desde un domain anidado (catalog/cache/domain)",
    async (specifier) => {
      const messages = await lintImport(
        "src/features/catalog/cache/domain/__virtual__.ts",
        specifier,
      );

      expect(messages).toHaveLength(1);
      expect(messages[0]?.message).toContain("domain/");
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "prohibe idb también en el domain de primer nivel, pero no fuera de domain",
    async () => {
      const inDomain = await lintImport(
        "src/features/pos/domain/__virtual__.ts",
        "idb",
      );
      const outside = await lintImport(
        "src/features/catalog/cache/__virtual__.ts",
        "idb",
      );

      expect(inDomain).toHaveLength(1);
      expect(inDomain[0]?.message).toContain("domain/");
      expect(outside).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "el domain anidado conserva las reglas de features (no importa de app)",
    async () => {
      const messages = await lintImport(
        "src/features/catalog/cache/domain/__virtual__.ts",
        "@/app/layout",
      );

      expect(messages).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  // `server-only` no es de I/O pero ata el módulo al servidor: `domain/` tiene que
  // poder importarse desde componentes cliente (index.ts) y desde Vitest sin él.
  it(
    "prohibe importar server-only desde domain (pero no desde el resto de la feature)",
    async () => {
      const inDomain = await lintImport(
        "src/features/pos/domain/__virtual__.ts",
        "server-only",
      );
      const inFeature = await lintImport(
        "src/features/pos/__virtual__.ts",
        "server-only",
      );

      expect(inDomain).toHaveLength(1);
      expect(inDomain[0]?.message).toContain("domain/");
      expect(inFeature).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "prohibe importar shared/db desde domain",
    async () => {
      const messages = await lintImport(
        "src/features/pos/domain/__virtual__.ts",
        "@/shared/db/server",
      );

      expect(messages).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "mantiene las reglas de features dentro de domain (no importa de app ni del interior de otra feature)",
    async () => {
      const app = await lintImport(
        "src/features/pos/domain/__virtual__.ts",
        "@/app/page",
      );
      const inner = await lintImport(
        "src/features/pos/domain/__virtual__.ts",
        "@/features/payments/domain/change",
      );

      expect(app).toHaveLength(1);
      expect(inner).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "permite en domain librerías puras, shared/lib y rutas relativas",
    async () => {
      expect(
        await lintImport("src/features/pos/domain/__virtual__.ts", "zod"),
      ).toEqual([]);
      expect(
        await lintImport(
          "src/features/pos/domain/__virtual__.ts",
          "@/shared/lib/utils",
        ),
      ).toEqual([]);
      expect(
        await lintImport("src/features/pos/domain/__virtual__.ts", "./cart"),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );
});

describe("regla de capas: src/app", () => {
  it(
    "permite a app importar de features y de shared",
    async () => {
      expect(
        await lintImport("src/app/__virtual__.tsx", "@/features/pos"),
      ).toEqual([]);
      expect(
        await lintImport("src/app/__virtual__.tsx", "@/shared/lib/brand"),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  // Igual que entre features: app consume cada feature por su API pública
  // (`index.ts`, `server`, `components`, `routing`), nunca por su interior.
  it.each([
    "@/features/auth/actions",
    "@/features/auth/session",
    "@/features/auth/domain/safe-next-path",
    "@/features/auth/components/login-form",
    "@/features/tenancy/queries",
    "@/features/tenancy/domain/home-route",
    "@/features/tenancy/components/app-shell",
    "@/features/auth/server/internal",
  ])(
    "prohíbe importar %s desde app",
    async (specifier) => {
      for (const filePath of [
        "src/app/__virtual__.tsx",
        "src/app/(app)/l/[locationId]/__virtual__.tsx",
        "src/app/auth/sin-acceso/__virtual__.ts",
      ]) {
        const messages = await lintImport(filePath, specifier);

        expect(messages).toHaveLength(1);
        expect(messages[0]?.message).toContain("API pública");
      }
    },
    LINT_TIMEOUT_MS,
  );

  it.each([
    "@/features/auth/server",
    "@/features/auth/components",
    "@/features/auth/routing",
    // El punto único de registro de la limpieza al cerrar sesión (`src/app/logout-cleanups.tsx`)
    // importa `registerLogoutCleanup`: módulo de cliente sin dependencias de Next ni Supabase.
    "@/features/auth/logout-cleanup",
    "@/features/catalog/cache",
    // La entrada angosta de la limpieza de la caché del catálogo (no arrastra el provider).
    "@/features/catalog/logout-cleanup",
    // La del conteo de la caja (C-23): sin imports.
    "@/features/cash/logout-cleanup",
    // La del carrito de la venta (C-19): tampoco arrastra Zod ni la pantalla.
    "@/features/pos/logout-cleanup",
    "@/features/tenancy",
    "@/features/tenancy/server",
    "@/features/tenancy/components",
    "@/features/tenancy/routing",
  ])(
    "permite importar la entrada pública %s desde app",
    async (specifier) => {
      expect(
        await lintImport("src/app/(app)/__virtual__.tsx", specifier),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it.each([
    "../../features/tenancy/queries",
    "../features/auth/actions",
    "../../features/tenancy/server",
  ])(
    "prohíbe cruzar a features con la ruta relativa %s (se usa el alias @/features/...)",
    async (specifier) => {
      const messages = await lintImport("src/app/__virtual__.tsx", specifier);

      expect(messages).toHaveLength(1);
      expect(messages[0]?.message).toContain("alias");
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "los tests de app pueden importar el interior de una feature (simulan módulos y usan fixtures)",
    async () => {
      expect(
        await lintImport(
          "src/app/__tests__/__virtual__.test.tsx",
          "@/features/auth/actions",
        ),
      ).toEqual([]);
      expect(
        await lintImport(
          "src/app/auth/sin-acceso/__tests__/__virtual__.test.tsx",
          "@/features/tenancy/domain/__tests__/fixtures",
        ),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "mantiene en app lo heredado: el cliente de navegador sigue prohibido y shared/db/server permitido",
    async () => {
      const browser = await lintImport(
        "src/app/__virtual__.tsx",
        "@/shared/db/browser",
      );

      expect(browser).toHaveLength(1);
      expect(browser[0]?.message).toContain("httpOnly");
      expect(
        await lintImport("src/app/__virtual__.tsx", "@/shared/db/server"),
      ).toEqual([]);
      // Ni siquiera un test de app puede traerse el cliente de navegador.
      expect(
        await lintImport(
          "src/app/__tests__/__virtual__.test.tsx",
          "@/shared/db/browser",
        ),
      ).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );
});

// La caché local del catálogo (C-11) tiene su propia entrada pública cliente
// (`@/features/catalog/cache`, que el layout del local y los registros de limpieza
// importan); su interior (el servidor, el store, el orquestador) sigue prohibido.
describe("regla de capas: entrada pública de la caché local (`cache`)", () => {
  it.each([
    "src/app/(app)/l/[locationId]/__virtual__.tsx",
    "src/app/__virtual__.tsx",
    "src/features/pos/__virtual__.ts",
  ])(
    "permite importar @/features/catalog/cache desde %s",
    async (filePath) => {
      expect(await lintImport(filePath, "@/features/catalog/cache")).toEqual(
        [],
      );
    },
    LINT_TIMEOUT_MS,
  );

  it.each([
    "@/features/catalog/cache/server",
    "@/features/catalog/cache/store",
    "@/features/catalog/cache/sync",
    "@/features/catalog/cache/domain/catalog-index",
  ])(
    "prohíbe importar el interior %s desde app y desde otra feature",
    async (specifier) => {
      for (const filePath of [
        "src/app/(app)/l/[locationId]/__virtual__.tsx",
        "src/features/pos/__virtual__.ts",
      ]) {
        const messages = await lintImport(filePath, specifier);

        expect(messages).toHaveLength(1);
        expect(messages[0]?.message).toContain("API pública");
      }
    },
    LINT_TIMEOUT_MS,
  );
});

// Las excepciones del ESLint son entradas puntuales, no comodines por nombre: que
// `catalog` tenga `cache` y `logout-cleanup` (y `pos` y `cash` la suya) no le abre esas puertas a las demás
// features (un `@/features/*/cache` suelto dejaría importar el interior de cualquiera).
describe("regla de capas: las entradas `cache` y `logout-cleanup` no son comodines", () => {
  it.each([
    "@/features/tenancy/cache",
    "@/features/auth/cache",
    "@/features/pos/cache",
    "@/features/tenancy/logout-cleanup",
    "@/features/payments/logout-cleanup",
    "@/features/auth/cache/sync",
    "@/features/catalog/logout-cleanup/internal",
    "@/features/cash/logout-cleanup/internal",
    "@/features/cash/count-storage/saved-count",
    "@/features/pos/logout-cleanup/internal",
    "@/features/pos/cart-storage/cart-session",
  ])(
    "prohíbe importar %s desde app y desde otra feature",
    async (specifier) => {
      for (const filePath of [
        "src/app/(app)/l/[locationId]/__virtual__.tsx",
        "src/features/pos/__virtual__.ts",
      ]) {
        const messages = await lintImport(filePath, specifier);

        expect(messages).toHaveLength(1);
        expect(messages[0]?.message).toContain("API pública");
      }
    },
    LINT_TIMEOUT_MS,
  );

  // Las entradas de limpieza al cerrar sesión son SOLO de la capa `app`
  // (`src/app/logout-cleanups.tsx` las registra): una feature no las consume.
  it.each([
    "@/features/auth/logout-cleanup",
    "@/features/cash/logout-cleanup",
    "@/features/catalog/logout-cleanup",
    "@/features/pos/logout-cleanup",
  ])(
    "prohíbe importar %s desde una feature (solo vale en la capa app)",
    async (specifier) => {
      for (const filePath of [
        "src/features/pos/__virtual__.ts",
        "src/features/tenancy/components/__virtual__.tsx",
      ]) {
        const messages = await lintImport(filePath, specifier);

        expect(messages).toHaveLength(1);
        expect(messages[0]?.message).toContain("API pública");
      }
    },
    LINT_TIMEOUT_MS,
  );

  it.each([
    "@/features/auth/logout-cleanup",
    "@/features/catalog/logout-cleanup",
    "@/features/pos/logout-cleanup",
  ])(
    "los TESTS de una feature sí pueden ejercitar el contrato %s, pero sus archivos de producción no",
    async (specifier) => {
      expect(
        await lintImport(
          "src/features/catalog/cache/__tests__/__virtual__.ts",
          specifier,
        ),
      ).toEqual([]);
      expect(
        await lintImport(
          "src/features/catalog/cache/__virtual__.ts",
          specifier,
        ),
      ).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "los tests de una feature siguen sin poder importar el interior de otra",
    async () => {
      const messages = await lintImport(
        "src/features/catalog/cache/__tests__/__virtual__.ts",
        "@/features/auth/session",
      );

      expect(messages).toHaveLength(1);
      expect(messages[0]?.message).toContain("API pública");
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "la entrada de la caché (`@/features/catalog/cache`) sí la pueden usar otras features (el hook lo usa la venta)",
    async () => {
      expect(
        await lintImport(
          "src/features/pos/components/__virtual__.tsx",
          "@/features/catalog/cache",
        ),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it.each([
    "@/features/auth/logout-cleanup",
    "@/features/catalog/logout-cleanup",
    "@/features/pos/logout-cleanup",
    "@/features/catalog/cache",
  ])(
    "las entradas puntuales %s siguen permitidas",
    async (specifier) => {
      expect(await lintImport("src/app/__virtual__.tsx", specifier)).toEqual(
        [],
      );
    },
    LINT_TIMEOUT_MS,
  );
});

describe("regla de capas: rutas relativas hacia features", () => {
  it(
    "una feature no cruza a otra con una ruta relativa que pase por features/",
    async () => {
      const messages = await lintImport(
        "src/features/tenancy/__virtual__.ts",
        "../../features/auth/session",
      );

      expect(messages).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );
});

describe("tipado estricto", () => {
  it(
    "reporta como error un any explícito en src/",
    async () => {
      const [result] = await eslint.lintText("export const value: any = 1;\n", {
        filePath: "src/shared/lib/__virtual__.ts",
      });
      const anyMessages = (result?.messages ?? []).filter(
        (m) => m.ruleId === "@typescript-eslint/no-explicit-any",
      );

      expect(anyMessages).toHaveLength(1);
      expect(anyMessages[0]?.severity).toBe(2);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "no reporta unknown",
    async () => {
      const [result] = await eslint.lintText(
        "export const value: unknown = 1;\n",
        {
          filePath: "src/shared/lib/__virtual__.ts",
        },
      );

      expect(
        (result?.messages ?? []).filter(
          (m) => m.ruleId === "@typescript-eslint/no-explicit-any",
        ),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );
});

async function lintCode(filePath: string, code: string, ruleId: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.ruleId === ruleId);
}

// Spec auth-session "Identidad verificada en el servidor": `getSession()` lee la
// cookie sin verificarla (regla dura 6). El test de texto de C-05 cubre las
// llamadas directas; ESLint cubre además el acceso como propiedad y la
// desestructuración, que el test de texto no ve.
describe("getSession prohibido (no-restricted-syntax)", () => {
  const FILE = "src/features/pos/__virtual__.ts";

  it.each([
    [
      "llamada como propiedad",
      "export const run = (supabase: { auth: { getSession: () => unknown } }) => supabase.auth.getSession();\n",
    ],
    [
      "referencia sin llamar",
      "export const run = (auth: { getSession: () => unknown }) => auth.getSession;\n",
    ],
    [
      "propiedad entre corchetes",
      'export const run = (auth: Record<string, () => unknown>) => auth["getSession"]();\n',
    ],
    [
      "desestructurado",
      "export const run = (auth: { getSession: () => unknown }) => { const { getSession } = auth; return getSession(); };\n",
    ],
    [
      "desestructurado con otro nombre",
      "export const run = (auth: { getSession: () => unknown }) => { const { getSession: read } = auth; return read(); };\n",
    ],
    [
      "desestructurado en el parámetro",
      "export const run = ({ getSession }: { getSession: () => unknown }) => getSession();\n",
    ],
  ])(
    "reporta getSession %s",
    async (_label, code) => {
      const messages = await lintCode(FILE, code, "no-restricted-syntax");

      expect(messages).toHaveLength(1);
      expect(messages[0]?.severity).toBe(2);
      expect(messages[0]?.message).toContain("getSession");
    },
    LINT_TIMEOUT_MS,
  );

  it.each([
    "src/app/__virtual__.tsx",
    "src/shared/db/__virtual__.ts",
    "src/features/auth/domain/__virtual__.ts",
  ])(
    "vale en todo src/ (%s)",
    async (filePath) => {
      const messages = await lintCode(
        filePath,
        "export const run = (s: { auth: { getSession: () => unknown } }) => s.auth.getSession();\n",
        "no-restricted-syntax",
      );

      expect(messages).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "no reporta getClaims, getUser ni nombres que solo empiezan parecido",
    async () => {
      const code = [
        "export const run = (auth: { getClaims: () => unknown; getUser: () => unknown; getSessionToken: () => unknown }) => {",
        "  const { getClaims } = auth;",
        "  return [getClaims(), auth.getUser(), auth.getSessionToken()];",
        "};",
        "",
      ].join("\n");

      expect(await lintCode(FILE, code, "no-restricted-syntax")).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "no molesta a los tests que simulan el cliente con un getSession que no debe usarse",
    async () => {
      const code = [
        "const getSession = () => undefined;",
        "export const client = { auth: { getSession } };",
        "export const { getSession: unused } = client.auth;",
        "",
      ].join("\n");

      expect(
        await lintCode(
          "src/features/auth/__tests__/__virtual__.test.ts",
          code,
          "no-restricted-syntax",
        ),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );
});

// Las cookies de sesión son `httpOnly`: el cliente de navegador no las ve.
describe("cliente de Supabase del navegador prohibido en src/", () => {
  it.each([
    "src/app/__virtual__.tsx",
    "src/features/pos/components/__virtual__.tsx",
    "src/features/pos/domain/__virtual__.ts",
    "src/shared/lib/__virtual__.ts",
    "src/proxy.ts",
  ])(
    "reporta @/shared/db/browser en %s",
    async (filePath) => {
      const messages = await lintImport(filePath, "@/shared/db/browser");

      // En `domain/` además salta la regla de "sin I/O": alcanza con que una
      // de las reglas sea la del cliente de navegador.
      expect(messages.some((m) => m.message.includes("httpOnly"))).toBe(true);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "también por ruta relativa a shared/db/browser",
    async () => {
      const messages = await lintImport(
        "src/features/pos/__virtual__.ts",
        "../../shared/db/browser",
      );

      expect(messages).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "el resto de shared/db sigue permitido donde corresponde",
    async () => {
      expect(
        await lintImport("src/app/__virtual__.tsx", "@/shared/db/server"),
      ).toEqual([]);
      expect(
        await lintImport("src/shared/db/__virtual__.ts", "./server"),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "las reglas de capas de cada bloque siguen valiendo junto a esta",
    async () => {
      // `shared` no importa de `features`, aunque ahora el bloque también
      // prohíbe el cliente de navegador.
      expect(
        await lintImport("src/shared/lib/__virtual__.ts", "@/features/pos"),
      ).toHaveLength(1);
      expect(
        await lintImport("src/features/pos/__virtual__.ts", "@/app/page"),
      ).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "el test del propio cliente puede importarlo (el archivo y su test quedan)",
    async () => {
      expect(
        await lintImport(
          "src/shared/db/__tests__/browser.test.ts",
          "@/shared/db/browser",
        ),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );
});

// La secret key se saltea RLS: el cliente con esa clave (`@/shared/db/admin`) lo
// importa solo el adaptador de Auth del super-admin (C-07, D7).
describe("cliente con la secret key (@/shared/db/admin) acotado a un importador", () => {
  const ADAPTER = "src/features/platform-admin/invitations/auth-admin.ts";

  it.each([
    "src/features/catalog/__virtual__.ts",
    "src/features/catalog/components/__virtual__.tsx",
    "src/features/catalog/__tests__/__virtual__.test.ts",
    "src/features/platform-admin/__virtual__.ts",
    "src/features/platform-admin/domain/__virtual__.ts",
    "src/app/__virtual__.tsx",
    "src/app/(app)/admin/__tests__/__virtual__.test.tsx",
    "src/shared/lib/__virtual__.ts",
    "src/shared/db/__virtual__.ts",
    "src/proxy.ts",
  ])(
    "reporta @/shared/db/admin en %s",
    async (filePath) => {
      const messages = await lintImport(filePath, "@/shared/db/admin");

      expect(messages.some((m) => m.message.includes("secret key"))).toBe(true);
    },
    LINT_TIMEOUT_MS,
  );

  it.each([
    ["src/features/catalog/__virtual__.ts", "../../shared/db/admin"],
    ["src/app/__virtual__.tsx", "../shared/db/admin"],
    ["src/shared/lib/__virtual__.ts", "../db/admin"],
    ["src/shared/db/__virtual__.ts", "./admin"],
  ])(
    "también por ruta relativa: %s importa %s",
    async (filePath, specifier) => {
      const messages = await lintImport(filePath, specifier);

      expect(messages.some((m) => m.message.includes("secret key"))).toBe(true);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "el adaptador de Auth del super-admin puede importarlo",
    async () => {
      expect(await lintImport(ADAPTER, "@/shared/db/admin")).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "el test propio de admin.ts puede importarlo",
    async () => {
      expect(
        await lintImport(
          "src/shared/db/__tests__/admin.test.ts",
          "@/shared/db/admin",
        ),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "el adaptador sigue sujeto a las demás reglas (no importa de app ni del interior de otra feature)",
    async () => {
      expect(await lintImport(ADAPTER, "@/app/page")).toHaveLength(1);
      expect(
        await lintImport(ADAPTER, "@/features/payments/domain/change"),
      ).toHaveLength(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "el resto de shared/db sigue permitido donde corresponde",
    async () => {
      expect(
        await lintImport(
          "src/features/catalog/__virtual__.ts",
          "@/shared/db/server",
        ),
      ).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );
});
