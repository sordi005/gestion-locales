import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  findSecretKeyLeaks,
  runBundleScan,
  scanDirectory,
} from "../../scripts/ci/scan-client-bundle";

// Buscador del bundle del navegador (C-07, D7): después de `pnpm build`, nada de
// `.next/static` puede traer el valor de la secret key, su prefijo ni el nombre de
// la variable. Los valores de abajo son inventados y armados en tiempo de ejecución
// (un literal con forma de clave dispara el push protection de GitHub).

const SECRET_VALUE = `sb_secret_${"Zq7".repeat(10)}`;
const VALUE_LABEL = "valor de la secret key";
const PREFIX_LABEL = "prefijo sb_secret_";
const NAME_LABEL = "nombre SUPABASE_SECRET_KEY";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Carpeta de ejemplo con la forma de `.next/static`: `{ "chunks/a.js": "…" }`. */
function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "scan-bundle-"));
  created.push(root);
  for (const [relative, content] of Object.entries(files)) {
    const target = join(root, ...relative.split("/"));
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

describe("findSecretKeyLeaks (función pura)", () => {
  it("un bundle limpio no reporta nada", () => {
    const leaks = findSecretKeyLeaks({
      files: [
        { path: "chunks/app.js", content: "export const a = 1;" },
        { path: "css/app.css", content: "body{margin:0}" },
      ],
      secretValue: SECRET_VALUE,
    });

    expect(leaks).toEqual([]);
  });

  it.each([
    ["el valor de la clave", `var k="${SECRET_VALUE}";`, SECRET_VALUE],
    [
      "un valor que no empieza con sb_secret_",
      "var k='abc123XYZ';",
      "abc123XYZ",
    ],
  ])("detecta %s", (_name, content, secretValue) => {
    const leaks = findSecretKeyLeaks({
      files: [{ path: "chunks/leak.js", content }],
      secretValue,
    });

    expect(leaks.map((l) => l.pattern)).toContain(VALUE_LABEL);
    expect(leaks.every((l) => l.file === "chunks/leak.js")).toBe(true);
  });

  it.each([
    [
      "el prefijo sb_secret_",
      "var k='sb_secret_otraClaveCualquiera';",
      PREFIX_LABEL,
    ],
    ["el nombre de la variable", "process.env.SUPABASE_SECRET_KEY", NAME_LABEL],
  ])("detecta %s aunque la clave no esté definida", (_name, content, label) => {
    const leaks = findSecretKeyLeaks({
      files: [{ path: "chunks/leak.js", content }],
      secretValue: undefined,
    });

    expect(leaks).toEqual([{ file: "chunks/leak.js", pattern: label }]);
  });

  it.each([undefined, "", "   "])(
    "sin clave definida (%j) no busca un valor vacío: un bundle limpio sigue limpio",
    (secretValue) => {
      const leaks = findSecretKeyLeaks({
        files: [{ path: "a.js", content: "console.log('hola')" }],
        secretValue,
      });

      expect(leaks).toEqual([]);
    },
  );

  it("el valor de la clave se busca tal cual (también sin el prefijo conocido)", () => {
    const leaks = findSecretKeyLeaks({
      files: [{ path: "a.js", content: "x=eyJhbGciOi-valor-largo-1234567890" }],
      secretValue: "eyJhbGciOi-valor-largo-1234567890",
    });

    expect(leaks.map((l) => l.pattern)).toEqual([VALUE_LABEL]);
  });

  it("reporta cada archivo y cada patrón una sola vez", () => {
    const content = `${SECRET_VALUE} ${SECRET_VALUE} SUPABASE_SECRET_KEY SUPABASE_SECRET_KEY`;

    const leaks = findSecretKeyLeaks({
      files: [
        { path: "a.js", content },
        { path: "b.js", content: "limpio" },
      ],
      secretValue: SECRET_VALUE,
    });

    expect(leaks.filter((l) => l.file === "a.js")).toHaveLength(3);
    expect(leaks.some((l) => l.file === "b.js")).toBe(false);
  });

  it("nunca incluye el valor en lo que devuelve", () => {
    const leaks = findSecretKeyLeaks({
      files: [{ path: "a.js", content: `k="${SECRET_VALUE}"` }],
      secretValue: SECRET_VALUE,
    });

    expect(JSON.stringify(leaks)).not.toContain(SECRET_VALUE);
  });
});

describe("scanDirectory (carpetas de ejemplo)", () => {
  it("recorre subcarpetas y devuelve rutas relativas con barras normales", () => {
    const dir = fixture({
      "chunks/pages/app.js": `k="${SECRET_VALUE}"`,
      "media/font.txt": "limpio",
    });

    const result = scanDirectory(dir, SECRET_VALUE);

    expect(result).toEqual({
      ok: true,
      scanned: 2,
      leaks: [
        { file: "chunks/pages/app.js", pattern: VALUE_LABEL },
        // El valor empieza con el prefijo: también salta ese patrón.
        { file: "chunks/pages/app.js", pattern: PREFIX_LABEL },
      ],
    });
  });

  it("una carpeta limpia da cero hallazgos", () => {
    const dir = fixture({ "chunks/app.js": "export {}" });

    expect(scanDirectory(dir, SECRET_VALUE)).toEqual({
      ok: true,
      scanned: 1,
      leaks: [],
    });
  });

  it("una carpeta que no existe no es un bundle limpio", () => {
    const dir = fixture({});

    expect(scanDirectory(join(dir, "no-existe"), SECRET_VALUE)).toEqual({
      ok: false,
      reason: "missing",
    });
  });

  it("una carpeta sin archivos tampoco es un bundle limpio (el build no corrió)", () => {
    const dir = fixture({});

    expect(scanDirectory(dir, SECRET_VALUE)).toEqual({
      ok: false,
      reason: "empty",
    });
  });
});

describe("runBundleScan (salida sin el valor)", () => {
  it("bundle limpio: sale con 0", () => {
    const dir = fixture({ "chunks/app.js": "export {}" });

    const outcome = runBundleScan({
      dir,
      env: { SUPABASE_SECRET_KEY: SECRET_VALUE },
    });

    expect(outcome.exitCode).toBe(0);
    expect(outcome.message).not.toContain(SECRET_VALUE);
  });

  it("clave filtrada: sale con 1 nombrando archivo y patrón, nunca el valor", () => {
    const dir = fixture({ "chunks/leak.js": `k="${SECRET_VALUE}"` });

    const outcome = runBundleScan({
      dir,
      env: { SUPABASE_SECRET_KEY: SECRET_VALUE },
    });

    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("chunks/leak.js");
    expect(outcome.message).toContain(VALUE_LABEL);
    expect(outcome.message).not.toContain(SECRET_VALUE);
  });

  it("sin SUPABASE_SECRET_KEY en el entorno igual busca el prefijo y el nombre", () => {
    const dir = fixture({
      "a.js": "x='sb_secret_algo'",
      "b.js": "SUPABASE_SECRET_KEY",
    });

    const outcome = runBundleScan({ dir, env: {} });

    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("a.js");
    expect(outcome.message).toContain(PREFIX_LABEL);
    expect(outcome.message).toContain("b.js");
    expect(outcome.message).toContain(NAME_LABEL);
  });

  it.each([
    ["missing", "no existe"],
    ["empty", "no tiene archivos"],
  ])(
    "sin bundle que revisar (%s): sale con 1 y pide correr el build",
    (_r, hint) => {
      const dir = fixture({});
      const target = _r === "missing" ? join(dir, "no-existe") : dir;

      const outcome = runBundleScan({ dir: target, env: {} });

      expect(outcome.exitCode).toBe(1);
      expect(outcome.message).toContain(hint);
      expect(outcome.message).toContain("pnpm build");
    },
  );
});

describe("punto de entrada: node scripts/ci/scan-client-bundle.ts", () => {
  // Node 24 ejecuta TypeScript directo; las versiones 22.6 a 22.17 necesitan el flag.
  const stripTypes = process.features.typescript
    ? []
    : ["--experimental-strip-types", "--disable-warning=ExperimentalWarning"];

  function runScript(dir: string, env: Record<string, string>) {
    const base = { ...process.env };
    delete base.SUPABASE_SECRET_KEY;
    return spawnSync(
      process.execPath,
      [...stripTypes, "scripts/ci/scan-client-bundle.ts", dir],
      { encoding: "utf8", env: { ...base, ...env } },
    );
  }

  it("sale con 0 sobre un bundle limpio", () => {
    const dir = fixture({ "chunks/app.js": "export {}" });

    const result = runScript(dir, { SUPABASE_SECRET_KEY: SECRET_VALUE });

    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("sale con 1 si hay una filtración y no imprime el valor", () => {
    const dir = fixture({ "chunks/leak.js": `k="${SECRET_VALUE}"` });

    const result = runScript(dir, { SUPABASE_SECRET_KEY: SECRET_VALUE });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("chunks/leak.js");
    expect(result.stdout + result.stderr).not.toContain(SECRET_VALUE);
  });
});
