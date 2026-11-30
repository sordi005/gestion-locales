import { describe, expect, it } from "vitest";

import { decideInvitationPlan, decideResend } from "../domain/invitation-plan";

describe("decideInvitationPlan", () => {
  it.each([
    ["sin cuenta", null, "new"],
    ["cuenta invitada sin aceptar", { emailConfirmed: false }, "pending"],
    ["cuenta confirmada", { emailConfirmed: true }, "existing"],
  ] as const)("%s -> %s", (_label, account, expected) => {
    expect(decideInvitationPlan(account)).toBe(expected);
  });
});

describe("decideResend", () => {
  it.each([
    ["sin fila", null, "not-found"],
    [
      "deshabilitada y pendiente",
      { status: "disabled", invitationPending: true },
      "disabled",
    ],
    [
      "deshabilitada y aceptada",
      { status: "disabled", invitationPending: false },
      "disabled",
    ],
    [
      "activa y aceptada",
      { status: "active", invitationPending: false },
      "already-accepted",
    ],
    [
      "activa y pendiente",
      { status: "active", invitationPending: true },
      "resend",
    ],
  ] as const)("%s -> %s", (_label, member, expected) => {
    expect(decideResend(member)).toBe(expected);
  });
});
