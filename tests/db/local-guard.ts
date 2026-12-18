// Guardia del arnés de carreras (C-17, D10): las pruebas de tests/db/ confirman
// datos de verdad y los borran como superusuario. Solo pueden correr contra el
// Supabase local (host local y puerto de `[db]` en supabase/config.toml, sin
// `?host=` que lo pise), nunca contra
// staging ni producción. Se verifica ANTES de abrir cualquier conexión.

export const DEFAULT_LOCAL_DB_URL =
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

// El puerto de `[db]` en supabase/config.toml. Otro puerto local puede ser un
// túnel (`ssh -L`, proxy) a staging o a producción.
const LOCAL_PORT = "54322";

// `pg` deja que estos parámetros de la query pisen el host de la dirección.
const HOST_OVERRIDE_PARAMS = new Set(["host", "hostaddr"]);

// El mensaje no repite la dirección: podría traer una contraseña (regla dura 15).
const REMOTE_ERROR =
  "test:db:race solo corre contra la base local (127.0.0.1 o localhost, puerto 54322)";

export function assertLocalDatabaseUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(REMOTE_ERROR);
  }
  if (!LOCAL_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(REMOTE_ERROR);
  }
  if (parsed.port !== LOCAL_PORT) {
    throw new Error(REMOTE_ERROR);
  }
  for (const key of parsed.searchParams.keys()) {
    if (HOST_OVERRIDE_PARAMS.has(key.toLowerCase())) {
      throw new Error(REMOTE_ERROR);
    }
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
