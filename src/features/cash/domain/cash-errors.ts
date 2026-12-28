import { extractConstraintName, readDbError } from "@/shared/lib/db-errors";
import { domainError, isDomainErrorCode } from "@/shared/lib/result";
import type { DomainError } from "@/shared/lib/result";

// Errores de la base → catálogo `CJ-*` (C-22, D12). Puro. Nunca deja pasar texto de la
// base: una descripción ("Pago de fiado de…") es un dato personal.

function hintOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "hint" in error
    ? error.hint
    : undefined;
}

/**
 * El código del `hint` o el del rechazo reconocido. Todo lo demás es `CJ-E10`, "no sé
 * si se guardó": es lo único que se reintenta tal cual. No lanza con ninguna entrada.
 */
export function mapCashError(error: unknown): DomainError {
  const hint = hintOf(error);
  if (isDomainErrorCode(hint) && hint.startsWith("CJ-")) {
    return domainError(hint);
  }

  const shape = readDbError(error);
  const constraint = extractConstraintName(shape) ?? "";
  switch (shape.code) {
    // RLS, o una caja que la persona no ve.
    case "42501":
    case "P0002":
      return domainError("CJ-E07");
    case "23514":
      if (constraint === "cash_sessions_opening_float_check") {
        return domainError("CJ-E03");
      }
      if (constraint.startsWith("cash_movements_")) {
        return domainError("CJ-E06");
      }
      break;
    case "23503":
    case "23505":
      if (constraint.startsWith("cash_movements_")) {
        return domainError("CJ-E06");
      }
      break;
  }
  return domainError("CJ-E10");
}
