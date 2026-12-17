// Guardia del arnés de carreras (C-17, D10): las pruebas de tests/db/ confirman
// datos de verdad y los borran como superusuario. Solo pueden correr contra el
// Supabase local (puerto de `[db]` en supabase/config.toml), nunca contra
// staging ni producción. Se verifica ANTES de abrir cualquier conexión.

export const DEFAULT_LOCAL_DB_URL =
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

// El mensaje no repite la dirección: podría traer una contraseña (regla dura 15).
const REMOTE_ERROR =
  "test:db:race solo corre contra la base local (127.0.0.1 o localhost)";

export function assertLocalDatabaseUrl(url: string): void {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new Error(REMOTE_ERROR);
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(REMOTE_ERROR);
  }
}

/** Dirección de la base: `RACE_DB_URL` si está, o el Supabase local. */
export function localDatabaseUrl(
  env: Readonly<Record<string, string | undefined>>,
): string {
  const url = env.RACE_DB_URL ?? DEFAULT_LOCAL_DB_URL;
  assertLocalDatabaseUrl(url);
  return url;
}

/** La misma base con otro usuario (el superusuario local para limpiar). */
export function withUser(url: string, user: string, password: string): string {
  assertLocalDatabaseUrl(url);
  const parsed = new URL(url);
  parsed.username = user;
  parsed.password = password;
  return parsed.toString();
}
