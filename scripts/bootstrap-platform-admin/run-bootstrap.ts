import { CALLBACK_PATH } from "../../src/features/auth/routing";
import { buildInviteLink } from "../../src/features/platform-admin/domain/invite-link";

// Lógica del bootstrap del primer super-admin (C-07, D8), con las dependencias inyectadas
// (Auth y `platform_admins`) para probarla sin red. El punto de entrada real es
// `scripts/bootstrap-platform-admin.ts`.

export type BootstrapArgs = {
  readonly email: string;
  readonly name: string | null;
  readonly confirmHost: string;
};

type ArgsResult =
  | { readonly ok: true; readonly value: BootstrapArgs }
  | { readonly ok: false; readonly message: string };

type GuardResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

export const USAGE =
  "Uso: --email <email> [--name <nombre>] --confirm-host <host de NEXT_PUBLIC_SUPABASE_URL>";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseArgs(argv: readonly string[]): ArgsResult {
  let email: string | null = null;
  let name: string | null = null;
  let confirmHost: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--email" || arg === "--name" || arg === "--confirm-host") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        return { ok: false, message: `${arg} necesita un valor.` };
      }
      i += 1;
      if (arg === "--email") email = value;
      else if (arg === "--name") name = value;
      else confirmHost = value;
    } else {
      return { ok: false, message: `Argumento desconocido: ${String(arg)}.` };
    }
  }

  if (email === null) return { ok: false, message: "Falta --email." };
  if (confirmHost === null) {
    return { ok: false, message: "Falta --confirm-host." };
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    return { ok: false, message: "El email no es válido." };
  }
  return {
    ok: true,
    value: { email: normalizedEmail, name, confirmHost },
  };
}

/**
 * Guardia contra correr el script en el proyecto equivocado: `--confirm-host` tiene que ser
 * EXACTAMENTE el host (con puerto, si lo hay) de `NEXT_PUBLIC_SUPABASE_URL`.
 */
export function checkHostGuard(input: {
  readonly supabaseUrl: string;
  readonly confirmHost: string;
}): GuardResult {
  let host: string;
  try {
    host = new URL(input.supabaseUrl).host;
  } catch {
    return {
      ok: false,
      message: "NEXT_PUBLIC_SUPABASE_URL no es una URL válida.",
    };
  }
  if (host === "" || input.confirmHost !== host) {
    return {
      ok: false,
      message:
        `--confirm-host (${input.confirmHost}) no coincide con el host de NEXT_PUBLIC_SUPABASE_URL (${host}). ` +
        "No se tocó nada.",
    };
  }
  return { ok: true };
}

export type AuthUserSummary = {
  readonly id: string;
  readonly email: string;
  readonly confirmed: boolean;
};

export type ExistingAccount = {
  readonly id: string;
  readonly confirmed: boolean;
};

/** create: no hay cuenta · refresh: cuenta pendiente (link nuevo) · keep: ya confirmada (no se toca Auth). */
export type AccountPlan = "create" | "refresh" | "keep";

export function decidePlan(account: ExistingAccount | null): AccountPlan {
  if (account === null) return "create";
  return account.confirmed ? "keep" : "refresh";
}

export type ListUsersPage = (page: number) => Promise<{
  readonly users: readonly AuthUserSummary[];
  readonly perPage: number;
}>;

const MAX_PAGES = 200;

/** Busca la cuenta por email recorriendo `listUsers` página por página. */
export async function findUserByEmail(
  email: string,
  listPage: ListUsersPage,
): Promise<ExistingAccount | null> {
  const wanted = email.toLowerCase();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { users, perPage } = await listPage(page);
    const match = users.find((user) => user.email.toLowerCase() === wanted);
    if (match !== undefined) {
      return { id: match.id, confirmed: match.confirmed };
    }
    if (users.length < perPage) return null;
  }
  throw new Error(`La lista de cuentas supera las ${MAX_PAGES} páginas.`);
}

export type BootstrapDeps = {
  /** Busca la cuenta de Auth por email (`listUsers` paginado); null si no existe. */
  readonly findAccount: (email: string) => Promise<ExistingAccount | null>;
  /** `generateLink({ type: "invite" })`: crea la cuenta si no existe; no manda email. */
  readonly generateInviteLink: (input: {
    readonly email: string;
    readonly name: string;
    readonly redirectTo: string;
  }) => Promise<{ readonly userId: string; readonly hashedToken: string }>;
  /** `upsert … ignoreDuplicates` en `platform_admins`; true si insertó, false si ya estaba. */
  readonly addPlatformAdmin: (userId: string) => Promise<boolean>;
  readonly log: (line: string) => void;
  readonly error: (line: string) => void;
};

export type BootstrapEnv = {
  readonly NEXT_PUBLIC_SUPABASE_URL?: string | undefined;
  readonly SUPABASE_SECRET_KEY?: string | undefined;
  readonly NEXT_PUBLIC_SITE_URL?: string | undefined;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "error desconocido";
}

function parseHttpOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

/** Corre el bootstrap. Devuelve el código de salida (0 bien, 1 error). */
export async function runBootstrap(
  argv: readonly string[],
  env: BootstrapEnv,
  deps: BootstrapDeps,
): Promise<number> {
  const args = parseArgs(argv);
  if (!args.ok) {
    deps.error(`${args.message}\n${USAGE}`);
    return 1;
  }
  const { email, name, confirmHost } = args.value;

  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = env.SUPABASE_SECRET_KEY ?? "";
  if (url === "" || key === "") {
    deps.error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SECRET_KEY en el entorno.",
    );
    return 1;
  }
  const origin = parseHttpOrigin(env.NEXT_PUBLIC_SITE_URL ?? "");
  if (origin === null) {
    deps.error("NEXT_PUBLIC_SITE_URL falta o no es una URL http(s).");
    return 1;
  }

  // La guardia va ANTES de tocar Auth o la base.
  const guard = checkHostGuard({ supabaseUrl: url, confirmHost });
  if (!guard.ok) {
    deps.error(guard.message);
    return 1;
  }

  let account: ExistingAccount | null;
  try {
    account = await deps.findAccount(email);
  } catch (error) {
    deps.error(`No se pudo buscar la cuenta: ${messageOf(error)}`);
    return 1;
  }

  const plan = decidePlan(account);
  let userId: string;
  let link: string | null = null;

  if (plan === "keep" && account !== null) {
    userId = account.id;
  } else {
    let generated: Awaited<ReturnType<BootstrapDeps["generateInviteLink"]>>;
    try {
      generated = await deps.generateInviteLink({
        email,
        name: name ?? email,
        redirectTo: `${origin}${CALLBACK_PATH}`,
      });
    } catch (error) {
      deps.error(`No se pudo generar el link: ${messageOf(error)}`);
      return 1;
    }
    const built = buildInviteLink(origin, generated.hashedToken);
    if (!built.ok) {
      deps.error(
        "Auth devolvió un token que no se puede armar como link. Volvé a correr el script.",
      );
      return 1;
    }
    userId = generated.userId;
    link = built.value;
  }

  let inserted: boolean;
  try {
    inserted = await deps.addPlatformAdmin(userId);
  } catch (error) {
    deps.error(
      `No se pudo dar de alta el super-admin: ${messageOf(error)}. ` +
        "El link no se muestra; corré el script de nuevo para obtener uno nuevo.",
    );
    return 1;
  }

  deps.log(
    inserted
      ? `${email} ahora es super-admin.`
      : `${email} ya era super-admin: no se duplicó nada.`,
  );
  if (link !== null) {
    deps.log(
      [
        "Link de invitación (se muestra UNA sola vez; es una llave: quien lo abra entra como esa cuenta,",
        "no lo compartas ni lo guardes):",
        link,
      ].join("\n"),
    );
  }
  return 0;
}
