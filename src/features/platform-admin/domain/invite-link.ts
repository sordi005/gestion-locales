import { CONFIRM_PATH, linkParamsSchema } from "@/features/auth/routing";
import { err, ok, type Result } from "@/shared/lib/result";

// Arma el link de invitación que se copia y se manda por WhatsApp (modo `link`).
// Apunta a `/auth/confirm`, igual que la plantilla de email, con el `hashed_token`
// de `generateLink`. Módulo puro: nunca loguea ni guarda el token.

export type InviteLinkError = "invalid-token" | "invalid-origin";

/** Devuelve el origen normalizado si es http(s), o null. */
function parseHttpOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    const isHttp = url.protocol === "http:" || url.protocol === "https:";
    return isHttp ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * `<origen>/auth/confirm?token_hash=<hashed_token>&type=invite`. El token tiene
 * que pasar el mismo esquema que valida `/auth/confirm` y el origen ser http(s).
 */
export function buildInviteLink(
  origin: string,
  hashedToken: string,
): Result<string, InviteLinkError> {
  const safeOrigin = parseHttpOrigin(origin);
  if (safeOrigin === null) return err("invalid-origin");

  const params = linkParamsSchema.safeParse({
    token_hash: hashedToken,
    type: "invite",
  });
  if (!params.success) return err("invalid-token");

  const query = new URLSearchParams({
    token_hash: params.data.token_hash,
    type: params.data.type,
  });
  return ok(`${safeOrigin}${CONFIRM_PATH}?${query.toString()}`);
}
