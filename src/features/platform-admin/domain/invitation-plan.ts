// Decisiones puras del flujo de invitación (D4). Sin I/O.

export type InvitationPlan = "new" | "pending" | "existing";

/** Lo que devuelve `admin_find_user_by_email`, ya sin el id. */
export type FoundAccount = { readonly emailConfirmed: boolean };

/** Sin cuenta -> nueva; sin confirmar -> pendiente; confirmada -> existente. */
export function decideInvitationPlan(
  account: FoundAccount | null,
): InvitationPlan {
  if (account === null) return "new";
  return account.emailConfirmed ? "existing" : "pending";
}

export type ResendMember = {
  readonly status: "active" | "disabled";
  readonly invitationPending: boolean;
};

export type ResendDecision =
  "not-found" | "disabled" | "already-accepted" | "resend";

/** Si se puede reenviar la invitación de una fila de `admin_list_members`. */
export function decideResend(member: ResendMember | null): ResendDecision {
  if (member === null) return "not-found";
  if (member.status === "disabled") return "disabled";
  return member.invitationPending ? "resend" : "already-accepted";
}
