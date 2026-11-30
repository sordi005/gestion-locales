import "server-only";

import { createAdminClient } from "@/shared/db/admin";

import type { AuthFailureReason } from "../domain/errors";

// Puerto angosto de Auth admin (D7). ÚNICO importador de `@/shared/db/admin`: el
// cliente con la secret key vive y muere dentro de cada llamada; nunca se devuelve
// ni se exporta. Los resultados son datos planos y serializables. Nada de lo que
// pasa por acá (token, link) se loguea; el texto original de Auth tampoco viaja.

export type AuthAdminFailure = {
  readonly ok: false;
  readonly reason: AuthFailureReason;
  /** Código de GoTrue (`email_exists`, …) o null; nunca el texto del error. */
  readonly code: string | null;
  readonly status: number | null;
};

export type InviteDeliveryInput = {
  readonly email: string;
  /** Sin nombre (o vacío) no se manda `data.full_name`: no pisa el que ya tiene la cuenta. */
  readonly fullName?: string;
  readonly redirectTo: string;
};

export type InviteByEmailResult =
  { readonly ok: true; readonly userId: string } | AuthAdminFailure;

export type GenerateInviteLinkResult =
  | {
      readonly ok: true;
      readonly userId: string;
      readonly hashedToken: string;
    }
  | AuthAdminFailure;

export type DeleteUserResult = { readonly ok: true } | AuthAdminFailure;

const UNKNOWN_FAILURE: AuthAdminFailure = {
  ok: false,
  reason: "failed",
  code: null,
  status: null,
};

const EMAIL_EXISTS_CODES: readonly string[] = [
  "email_exists",
  "user_already_exists",
];

function readField(error: unknown, field: string): unknown {
  if (typeof error !== "object" || error === null) return undefined;
  return (error as Readonly<Record<string, unknown>>)[field];
}

function classifyFailure(error: unknown): AuthAdminFailure {
  const rawCode = readField(error, "code");
  const rawStatus = readField(error, "status");
  const code = typeof rawCode === "string" ? rawCode : null;
  const status = typeof rawStatus === "number" ? rawStatus : null;

  let reason: AuthFailureReason = "failed";
  if (code !== null && EMAIL_EXISTS_CODES.includes(code)) {
    reason = "email_exists";
  } else if (status === 429 || (code !== null && code.includes("rate_limit"))) {
    reason = "rate_limited";
  }
  return { ok: false, reason, code, status };
}

function nameData(input: InviteDeliveryInput): {
  readonly data?: { readonly full_name: string };
} {
  return input.fullName === undefined || input.fullName === ""
    ? {}
    : { data: { full_name: input.fullName } };
}

/** Manda el email de invitación (modo `email`). También reenvía a una cuenta pendiente. */
export async function inviteByEmail(
  input: InviteDeliveryInput,
): Promise<InviteByEmailResult> {
  try {
    const { data, error } =
      await createAdminClient().auth.admin.inviteUserByEmail(input.email, {
        ...nameData(input),
        redirectTo: input.redirectTo,
      });
    if (error) return classifyFailure(error);
    const userId = data.user?.id;
    if (!userId) return UNKNOWN_FAILURE;
    return { ok: true, userId };
  } catch {
    return UNKNOWN_FAILURE;
  }
}

/** Genera el `hashed_token` de una invitación sin mandar email (modo `link`). */
export async function generateInviteLink(
  input: InviteDeliveryInput,
): Promise<GenerateInviteLinkResult> {
  try {
    const { data, error } = await createAdminClient().auth.admin.generateLink({
      type: "invite",
      email: input.email,
      options: {
        ...nameData(input),
        redirectTo: input.redirectTo,
      },
    });
    if (error) return classifyFailure(error);
    const userId = data.user?.id;
    const hashedToken = data.properties?.hashed_token;
    if (!userId || !hashedToken) return UNKNOWN_FAILURE;
    return { ok: true, userId, hashedToken };
  } catch {
    return UNKNOWN_FAILURE;
  }
}

/** Borra la cuenta de Auth (compensación de una cuenta nueva sin membresía). */
export async function deleteUser(userId: string): Promise<DeleteUserResult> {
  try {
    const { error } = await createAdminClient().auth.admin.deleteUser(userId);
    if (error) return classifyFailure(error);
    return { ok: true };
  } catch {
    return UNKNOWN_FAILURE;
  }
}
