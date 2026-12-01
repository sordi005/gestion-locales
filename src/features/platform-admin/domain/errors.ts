import type { AdminError, FieldErrors } from "./results";
import type { ResendDecision } from "./invitation-plan";

// Traducción de lo que falla (SQLSTATE de las RPCs y razones de Auth) a mensajes en
// castellano. Nunca viaja el texto, el detalle ni la pista de Postgres ni de Auth.
// Módulo puro: nada de I/O.

const GENERIC = "No se pudo completar. Probá de nuevo en un momento.";
const NO_PERMISSION = "No tenés permiso para hacer esto.";
const RATE_LIMITED =
  "Se mandaron demasiados emails: probá de nuevo en un rato.";

export const MEMBERSHIP_ALREADY_ACTIVE_MESSAGE =
  "La membresía no existe o ya estaba activa.";
export const MEMBERSHIP_ALREADY_DISABLED_MESSAGE =
  "La membresía no existe o ya estaba deshabilitada.";
export const INVALID_DELIVERY_CONFIG_MESSAGE =
  "La configuración de invitaciones es inválida.";
export const AUDIT_NOT_RECORDED_MESSAGE =
  "La invitación salió pero no quedó registrada en la auditoría.";

export const ORGANIZATION_MISSING_MESSAGE = "El comercio no existe.";
export const ORGANIZATION_NOT_ACTIVE_MESSAGE =
  "El comercio no está activo: no se puede sumar gente.";
const MEMBER_ALREADY_MESSAGE =
  "Esa persona ya es parte de este comercio. Si está deshabilitada, reactivala desde el equipo.";

/**
 * Qué escritura falló: el mismo SQLSTATE significa otra cosa en cada una. `invitation`
 * es el alta de una membresía al invitar: suma a `membership` los errores de la
 * organización (inexistente o no activa).
 */
export type DbOperation =
  "organization" | "location" | "membership" | "invitation";

function sqlState(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code = (error as Readonly<Record<string, unknown>>).code;
  return typeof code === "string" ? code : null;
}

function withField(field: string, message: string): AdminError {
  const fieldErrors: FieldErrors = { [field]: message };
  return { message, fieldErrors };
}

/** Traduce el error de una RPC o `update` del admin según el SQLSTATE. */
export function mapAdminDbError(
  error: unknown,
  dbOperation: DbOperation,
): AdminError {
  const code = sqlState(error);
  if (dbOperation === "invitation") {
    if (code === "P0002") return { message: ORGANIZATION_MISSING_MESSAGE };
    if (code === "55000") return { message: ORGANIZATION_NOT_ACTIVE_MESSAGE };
  }
  const operation = dbOperation === "invitation" ? "membership" : dbOperation;
  switch (code) {
    case "42501":
      return { message: NO_PERMISSION };
    case "23505":
      if (operation === "organization") {
        return withField("slug", "Ese slug ya está en uso.");
      }
      if (operation === "location") {
        return withField(
          "name",
          "Ya existe un local con ese nombre en este comercio.",
        );
      }
      return { message: MEMBER_ALREADY_MESSAGE };
    case "23503":
      return operation === "membership"
        ? {
            message:
              "Alguno de los locales no es de este comercio o no está activo.",
          }
        : { message: GENERIC };
    case "22023":
      if (operation === "organization") {
        return withField("timezone", "La zona horaria no es válida.");
      }
      return {
        message:
          operation === "membership"
            ? "Revisá el rol y los locales elegidos."
            : "Revisá los datos marcados.",
      };
    case "23514":
      return { message: "Revisá los datos marcados: alguno supera su límite." };
    case "P0002":
      return { message: "No se encontró la membresía." };
    default:
      return { message: GENERIC };
  }
}

export type AuthFailureReason = "email_exists" | "rate_limited" | "failed";

/** Mensaje de una falla de Auth al invitar o al reenviar. */
export function mapAuthFailure(
  reason: AuthFailureReason,
  operation: "invite" | "resend",
): string {
  switch (reason) {
    case "email_exists":
      return operation === "resend"
        ? resendDecisionMessage("already-accepted")
        : "Esa persona ya tiene cuenta. Probá de nuevo para sumarla al comercio.";
    case "rate_limited":
      return RATE_LIMITED;
    case "failed":
      return "No se pudo mandar la invitación. Probá de nuevo en un momento.";
  }
}

/** Por qué no se reenvía (todo menos `resend`). */
export function resendDecisionMessage(
  decision: Exclude<ResendDecision, "resend">,
): string {
  switch (decision) {
    case "not-found":
      return "La membresía no existe.";
    case "disabled":
      return "Esta membresía está deshabilitada: reactivala antes de reenviar la invitación.";
    case "already-accepted":
      return "Esa persona ya aceptó la invitación y entra con su contraseña. Si se la olvidó, que use “¿Olvidaste tu contraseña?”.";
  }
}

/** El SQLSTATE de un error de Postgres, o `null`. */
export function errorSqlState(error: unknown): string | null {
  return sqlState(error);
}

/** Lo único que se loguea de un error: su tipo y su SQLSTATE. */
export function errorLogFields(error: unknown): {
  readonly type: string;
  readonly code: string | null;
} {
  return {
    type: error instanceof Error ? error.name : typeof error,
    code: sqlState(error),
  };
}

export const PREVIOUS_LINK_INVALID_MESSAGE = "El link anterior ya no sirve.";

/** Falla de la entrega a una cuenta pendiente: la membresía ya quedó creada. */
export function pendingDeliveryFailureMessage(
  reason: Exclude<AuthFailureReason, "email_exists">,
): string {
  return `${mapAuthFailure(reason, "invite")} La persona ya quedó en el equipo: usá “Reenviar invitación”.`;
}
