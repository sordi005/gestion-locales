import type { ActionResult, DomainError } from "@/shared/lib/result";

import type { RegisteredSale } from "./register-sale-result";
import type { SalePayload } from "./sale-payload";

// El envío de la venta (C-20, design D5 y D6). Puro: qué quiere decir cada respuesta y
// en qué está el envío. Quién manda, guarda y espera es la pantalla.

/** `no_answer`: se cortó la red o pasó el tope de tiempo sin respuesta. */
export type SubmissionAnswer = ActionResult<RegisteredSale> | "no_answer";

export type AnswerOutcome =
  | { readonly kind: "registered"; readonly sale: RegisteredSale }
  /** No se sabe si la venta se registró: solo se puede reenviar lo mismo. */
  | { readonly kind: "unknown" }
  | {
      readonly kind:
        | "cash_closed"
        /** El `id` ya está registrado con otros datos (`VT-E12`). */
        | "already_registered"
        | "fix_payments"
        | "fix_cart"
        | "not_allowed";
      readonly error: DomainError;
    };

/** Tabla de D5. Un código que esta acción no devuelve cuenta como "no se sabe". */
export function answerOutcome(answer: SubmissionAnswer): AnswerOutcome {
  if (answer === "no_answer") return { kind: "unknown" };
  if (answer.ok) return { kind: "registered", sale: answer.value };
  const { error } = answer;
  switch (error.code) {
    case "VT-E01":
    case "VT-E06":
      return { kind: "cash_closed", error };
    case "VT-E12":
      return { kind: "already_registered", error };
    case "PA-E01":
    case "PA-E02":
    case "PA-E03":
    case "PA-E04":
    case "PA-E05":
    case "PA-E06":
    case "PA-E07":
      return { kind: "fix_payments", error };
    case "VT-E02":
    case "VT-E03":
    case "VT-E04":
    case "VT-E05":
    case "VT-E07":
      return { kind: "fix_cart", error };
    case "VT-E14":
      return { kind: "not_allowed", error };
    default:
      return { kind: "unknown" };
  }
}

export type SubmissionStatus =
  | "sending"
  | "unknown"
  /** Rechazada porque su caja se cerró: se puede registrar en otra. */
  | "cash_closed"
  | "already_registered";

export type Submission = {
  /** Lo que se manda: un reintento reenvía exactamente esto (DD-31). */
  readonly payload: SalePayload;
  /** Número de envío; crece en toda la pantalla, no por venta. */
  readonly attempt: number;
  readonly status: SubmissionStatus;
  /** Cuántos envíos de este payload quedaron sin respuesta. */
  readonly unanswered: number;
  /** El de la venta que ya estaba (`VT-E12`), si vino. */
  readonly saleNumber: number | null;
};

/** "Dejarla y empezar otra" aparece recién si un reintento tampoco tuvo respuesta (P1). */
export function canLeaveUnconfirmed(submission: Submission): boolean {
  return submission.status === "unknown" && submission.unanswered >= 2;
}

/** Lo que se guarda del envío junto al carrito (D4 y D11). */
export type SaleSubmission = {
  /** El envío sin respuesta definitiva. */
  readonly pending: SalePayload | null;
  /** La venta puede estar registrada: hubo un envío sin respuesta. */
  readonly uncertain: boolean;
};
