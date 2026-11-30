// Buscador de la secret key en el bundle del navegador (C-07, D7).
//
// Después de `pnpm build`, nada de `.next/static` (lo que se sirve al navegador)
// puede traer el valor de `SUPABASE_SECRET_KEY`, el prefijo `sb_secret_` ni el
// nombre de la variable. Si el build la filtró, el job de E2E falla.
//
// Uso (Node 24 ejecuta TypeScript directo, sin compilar):
//   pnpm check:client-bundle            # revisa .next/static
//   node scripts/ci/scan-client-bundle.ts <carpeta>
//
// Nunca imprime el valor de la clave: solo el archivo y el patrón encontrado.
// Se mantiene sin imports relativos y solo con anotaciones de tipos (sin enums ni
// parámetros-propiedad) para que la eliminación de tipos de Node lo pueda correr.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_DIR = ".next/static";
const KEY_ENV_NAME = "SUPABASE_SECRET_KEY";
const KEY_PREFIX = "sb_secret_";

const VALUE_LABEL = "valor de la secret key";
const PREFIX_LABEL = `prefijo ${KEY_PREFIX}`;
const NAME_LABEL = `nombre ${KEY_ENV_NAME}`;

export type BundleFile = { path: string; content: string };
export type Leak = { file: string; pattern: string };

/**
 * Función pura: qué archivos traen la clave. Busca su valor (si está definido y no
 * está vacío), el prefijo `sb_secret_` y el nombre de la variable; cada archivo
 * reporta cada patrón una sola vez y nunca se devuelve el valor.
 */
export function findSecretKeyLeaks(input: {
  files: readonly BundleFile[];
  secretValue: string | undefined;
}): Leak[] {
  const value = input.secretValue?.trim() ?? "";
  const checks: Array<{ pattern: string; needle: string }> = [];
  if (value !== "") checks.push({ pattern: VALUE_LABEL, needle: value });
  checks.push({ pattern: PREFIX_LABEL, needle: KEY_PREFIX });
  checks.push({ pattern: NAME_LABEL, needle: KEY_ENV_NAME });

  const leaks: Leak[] = [];
  for (const file of input.files) {
    for (const check of checks) {
      if (file.content.includes(check.needle)) {
        leaks.push({ file: file.path, pattern: check.pattern });
      }
    }
  }
  return leaks;
}

export type ScanResult =
  | { ok: true; scanned: number; leaks: Leak[] }
  | { ok: false; reason: "missing" | "empty" };

function collectFiles(root: string, relative: string, out: BundleFile[]): void {
  const absolute = relative === "" ? root : join(root, relative);
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    const entryRelative =
      relative === "" ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      collectFiles(root, entryRelative, out);
    } else if (entry.isFile()) {
      out.push({
        path: entryRelative,
        content: readFileSync(join(root, entryRelative), "utf8"),
      });
    }
  }
}

/** Lee todos los archivos de `dir` (rutas relativas con `/`) y busca la clave. */
export function scanDirectory(
  dir: string,
  secretValue: string | undefined,
): ScanResult {
  try {
    if (!statSync(dir).isDirectory()) return { ok: false, reason: "missing" };
  } catch {
    return { ok: false, reason: "missing" };
  }

  const files: BundleFile[] = [];
  collectFiles(dir, "", files);
  // Sin archivos no hay nada que revisar: el build no corrió (no es "limpio").
  if (files.length === 0) return { ok: false, reason: "empty" };

  return {
    ok: true,
    scanned: files.length,
    leaks: findSecretKeyLeaks({ files, secretValue }),
  };
}

export type ScanOutcome = { exitCode: 0 | 1; message: string };

/** Lógica del punto de entrada sin `process`: carpeta y entorno ya leídos. */
export function runBundleScan(input: {
  dir: string;
  env: Readonly<Record<string, string | undefined>>;
}): ScanOutcome {
  const result = scanDirectory(input.dir, input.env[KEY_ENV_NAME]);

  if (!result.ok) {
    const problem =
      result.reason === "missing" ? "no existe" : "no tiene archivos";
    return {
      exitCode: 1,
      message: `No hay bundle que revisar: "${input.dir}" ${problem}. Corré pnpm build antes.`,
    };
  }

  if (result.leaks.length > 0) {
    const lines = result.leaks.map((l) => `  - ${l.file}: ${l.pattern}`);
    return {
      exitCode: 1,
      message: [
        "La secret key de Supabase llegó al bundle del navegador. Archivos y patrones (sin el valor):",
        ...lines,
        "Revisá quién importa @/shared/db/admin o @/shared/lib/env desde un componente cliente.",
      ].join("\n"),
    };
  }

  return {
    exitCode: 0,
    message: `Bundle del navegador limpio: ${result.scanned} archivos revisados sin rastros de la secret key.`,
  };
}

function main(): void {
  const outcome = runBundleScan({
    dir: process.argv[2] ?? DEFAULT_DIR,
    env: process.env,
  });

  if (outcome.exitCode === 0) {
    console.log(outcome.message);
  } else {
    const prefix = process.env.GITHUB_ACTIONS === "true" ? "::error::" : "";
    console.error(`${prefix}${outcome.message}`);
  }
  process.exitCode = outcome.exitCode;
}

// Se ejecuta solo como script, no al importarlo desde los tests.
const entryPoint = process.argv[1];
if (entryPoint !== undefined && fileURLToPath(import.meta.url) === entryPoint) {
  main();
}
