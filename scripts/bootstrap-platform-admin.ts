import { createClient } from "@supabase/supabase-js";

import type { Database } from "../src/shared/db/types";

import {
  findUserByEmail,
  runBootstrap,
} from "./bootstrap-platform-admin/run-bootstrap";
import type {
  AuthUserSummary,
  BootstrapDeps,
  ListUsersPage,
} from "./bootstrap-platform-admin/run-bootstrap";

// Bootstrap del PRIMER super-admin de la plataforma (C-07, D8). Fuera de las migraciones
// versionadas: es un paso de una sola vez por proyecto de Supabase (local, staging, producción).
//
//   NEXT_PUBLIC_SUPABASE_URL=<url> SUPABASE_SECRET_KEY=<secret key> NEXT_PUBLIC_SITE_URL=<origen de la app> \
//     node_modules/.bin/tsx scripts/bootstrap-platform-admin.ts \
//       --email <email> [--name <nombre>] --confirm-host <host de NEXT_PUBLIC_SUPABASE_URL>
//
// - `--confirm-host` tiene que ser EXACTAMENTE el host (con puerto, si lo hay) de
//   NEXT_PUBLIC_SUPABASE_URL: es la guardia contra correrlo en el proyecto equivocado.
//   Sin coincidencia sale con error sin tocar nada. Ej.: abcdefgh.supabase.co o 127.0.0.1:54321.
// - Si la cuenta no existe, la crea con `generateLink({ type: "invite" })` (sin mandar email) e
//   imprime UNA sola vez el link a `/auth/confirm` (con NEXT_PUBLIC_SITE_URL). Es una llave:
//   no se guarda en ningún archivo ni se loguea fuera de esa salida. Si la cuenta existe y ya
//   está confirmada no toca Auth; si existe pero nunca aceptó, genera un link nuevo.
// - Inserta en `platform_admins` con `upsert … ignoreDuplicates`: correrlo de nuevo no duplica nada
//   (el trigger de auditoría deja `platform_admins.insert` solo la primera vez).
// - Pasá las variables en el mismo comando; nunca las escribas en un archivo versionado ni en un
//   chat. La secret key se saltea RLS: este script solo la usa para Auth admin y para esa fila.
//   Lo corre SOLO el fundador, desde su máquina. Nada de esto corre en Vercel ni en el CI.
// La lógica (argumentos, guardia, plan) vive en `bootstrap-platform-admin/run-bootstrap.ts`
// (probada con dependencias inyectadas).

const env = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
};

let client: ReturnType<typeof createClient<Database>> | null = null;

/** Un solo cliente con la secret key (se arma recién cuando hay algo que hacer). */
function getClient() {
  client ??= createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    env.SUPABASE_SECRET_KEY ?? "",
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
  return client;
}

const PER_PAGE = 200;

const listPage: ListUsersPage = async (page) => {
  const { data, error } = await getClient().auth.admin.listUsers({
    page,
    perPage: PER_PAGE,
  });
  if (error !== null) throw new Error(error.message);
  // Sin email se guarda con "" (nunca coincide con un email validado) para que el largo de la
  // página siga siendo el crudo y el recorrido sepa cuándo terminó.
  const users: AuthUserSummary[] = data.users.map((user) => ({
    id: user.id,
    email: user.email ?? "",
    confirmed: user.email_confirmed_at != null,
  }));
  return { users, perPage: PER_PAGE };
};

const deps: BootstrapDeps = {
  findAccount: (email) => findUserByEmail(email, listPage),

  async generateInviteLink({ email, name, redirectTo }) {
    const { data, error } = await getClient().auth.admin.generateLink({
      type: "invite",
      email,
      options: { data: { full_name: name }, redirectTo },
    });
    if (error !== null) throw new Error(error.message);
    const userId = data.user?.id;
    const hashedToken = data.properties?.hashed_token;
    if (!userId || !hashedToken) {
      throw new Error("Auth no devolvió la cuenta o el token.");
    }
    return { userId, hashedToken };
  },

  async addPlatformAdmin(userId) {
    // Con `ignoreDuplicates` el `select` devuelve solo las filas realmente insertadas.
    const { data, error } = await getClient()
      .from("platform_admins")
      .upsert(
        { user_id: userId },
        { onConflict: "user_id", ignoreDuplicates: true },
      )
      .select("user_id");
    if (error !== null) {
      throw new Error(`${error.code}: ${error.message}`);
    }
    return data.length > 0;
  },

  log: (line) => console.log(line),
  error: (line) => console.error(line),
};

process.exitCode = await runBootstrap(process.argv.slice(2), env, deps);
