import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUDIT_NOT_RECORDED_MESSAGE,
  INVALID_DELIVERY_CONFIG_MESSAGE,
  PREVIOUS_LINK_INVALID_MESSAGE,
  mapAuthFailure,
  pendingDeliveryFailureMessage,
  resendDecisionMessage,
} from "../domain/errors";
import type { InviteMemberInput } from "../domain/schemas";
import {
  runInvitation,
  runResendInvitation,
  type AuthAdminPort,
  type InvitationDb,
} from "../invitations/run-invitation";

const ORIGIN = "https://app.example.com";
const ORG = "11111111-1111-4111-8111-111111111111";
const LOCATION = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBERSHIP_ID = "44444444-4444-4444-8444-444444444444";
const HASHED_TOKEN = "hashed-token-DO_NOT_LEAK-0123456789abcdef";
const LINK = `${ORIGIN}/auth/confirm?token_hash=${HASHED_TOKEN}&type=invite`;
const REDIRECT_TO = `${ORIGIN}/auth/callback`;

const INPUT: InviteMemberInput = {
  organizationId: ORG,
  email: "ana@example.com",
  fullName: "Ana Pérez",
  role: "employee",
  locationIds: [LOCATION],
};

const authFailure = (
  reason: "email_exists" | "rate_limited" | "failed",
  code: string | null = null,
) => ({ ok: false as const, reason, code, status: null });

const pg = (code: string) => ({ code, message: "texto interno SECRETO" });

type Harness = {
  db: { [K in keyof InvitationDb]: ReturnType<typeof vi.fn> };
  auth: { [K in keyof AuthAdminPort]: ReturnType<typeof vi.fn> };
};

function harness(): Harness {
  return {
    db: {
      checkTarget: vi.fn().mockResolvedValue({
        data: { organizationStatus: "active", activeLocationIds: [LOCATION] },
        error: null,
      }),
      findUserByEmail: vi.fn().mockResolvedValue({ data: [], error: null }),
      addMembership: vi
        .fn()
        .mockResolvedValue({ data: { id: MEMBERSHIP_ID }, error: null }),
      listMembers: vi.fn().mockResolvedValue({ data: [], error: null }),
      recordInvitation: vi.fn().mockResolvedValue({ error: null }),
    },
    auth: {
      inviteByEmail: vi.fn().mockResolvedValue({ ok: true, userId: USER_ID }),
      generateInviteLink: vi.fn().mockResolvedValue({
        ok: true,
        userId: USER_ID,
        hashedToken: HASHED_TOKEN,
      }),
      deleteUser: vi.fn().mockResolvedValue({ ok: true }),
    },
  };
}

function deps(h: Harness, inviteDelivery: string | undefined = "email") {
  return {
    db: h.db as unknown as InvitationDb,
    auth: h.auth as unknown as AuthAdminPort,
    origin: ORIGIN,
    inviteDelivery,
  };
}

const account = (emailConfirmed: boolean) => ({
  data: [{ user_id: USER_ID, email_confirmed: emailConfirmed }],
  error: null,
});

/** Primera búsqueda: no hay cuenta. Las siguientes (la de la compensación): la recién creada. */
function afterCreateSeesUnconfirmedAccount(h: Harness) {
  h.db.findUserByEmail
    .mockResolvedValueOnce({ data: [], error: null })
    .mockResolvedValue({
      data: [{ user_id: USER_ID, email_confirmed: false }],
      error: null,
    });
}

let spies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  spies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

function loggedText(): string {
  return JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
}

/** Nada de lo que se loguea puede traer el token, el link ni el texto de la base. */
function expectNothingSensitiveLogged() {
  const logged = loggedText();
  expect(logged).not.toContain(HASHED_TOKEN);
  expect(logged).not.toContain("token_hash");
  expect(logged).not.toContain("SECRETO");
  expect(logged).not.toContain("ana@example.com");
}

describe("runInvitation: cuenta nueva", () => {
  it("por email: invita, crea la membresía y registra la entrega", async () => {
    const h = harness();

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({ ok: true, value: { kind: "email" } });
    expect(h.db.findUserByEmail).toHaveBeenCalledWith("ana@example.com");
    expect(h.auth.inviteByEmail).toHaveBeenCalledWith({
      email: "ana@example.com",
      fullName: "Ana Pérez",
      redirectTo: REDIRECT_TO,
    });
    expect(h.db.addMembership).toHaveBeenCalledWith({
      organizationId: ORG,
      userId: USER_ID,
      role: "employee",
      locationIds: [LOCATION],
    });
    expect(h.db.recordInvitation).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP_ID,
      delivery: "email",
      account: "new",
    });
    expect(h.auth.generateInviteLink).not.toHaveBeenCalled();
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expectNothingSensitiveLogged();
  });

  it("por link: genera el link, lo devuelve y no manda email", async () => {
    const h = harness();

    const result = await runInvitation(deps(h, "link"), INPUT);

    expect(result).toEqual({ ok: true, value: { kind: "link", url: LINK } });
    expect(h.auth.generateInviteLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      fullName: "Ana Pérez",
      redirectTo: REDIRECT_TO,
    });
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expect(h.db.recordInvitation).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP_ID,
      delivery: "link",
      account: "new",
    });
    expectNothingSensitiveLogged();
  });

  it("el dueño se invita sin locales", async () => {
    const h = harness();

    await runInvitation(deps(h), { ...INPUT, role: "owner", locationIds: [] });

    expect(h.db.addMembership).toHaveBeenCalledWith(
      expect.objectContaining({ role: "owner", locationIds: [] }),
    );
  });

  it.each([
    ["rate_limited" as const],
    ["failed" as const],
    ["email_exists" as const],
  ])(
    "si Auth falla (%s) no crea la membresía ni borra nada",
    async (reason) => {
      const h = harness();
      h.auth.inviteByEmail.mockResolvedValue(authFailure(reason));

      const result = await runInvitation(deps(h), INPUT);

      expect(result).toEqual({
        ok: false,
        error: { message: mapAuthFailure(reason, "invite") },
      });
      expect(h.db.addMembership).not.toHaveBeenCalled();
      expect(h.auth.deleteUser).not.toHaveBeenCalled();
      expect(h.db.recordInvitation).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["23503", "Alguno de los locales no es de este comercio o no está activo."],
    ["22023", "Revisá el rol y los locales elegidos."],
    ["42501", "No tenés permiso para hacer esto."],
    ["XX000", "No se pudo completar. Probá de nuevo en un momento."],
  ])(
    "compensación: si la membresía falla (%s) borra la cuenta recién creada",
    async (code, message) => {
      const h = harness();
      afterCreateSeesUnconfirmedAccount(h);
      h.db.addMembership.mockResolvedValue({ data: null, error: pg(code) });

      const result = await runInvitation(deps(h), INPUT);

      expect(result).toEqual({ ok: false, error: { message } });
      expect(h.auth.deleteUser).toHaveBeenCalledExactlyOnceWith(USER_ID);
      expect(h.db.recordInvitation).not.toHaveBeenCalled();
      expectNothingSensitiveLogged();
    },
  );

  it("compensación: si la RPC lanza, igual borra la cuenta y no filtra el texto", async () => {
    const h = harness();
    afterCreateSeesUnconfirmedAccount(h);
    h.db.addMembership.mockRejectedValue(new Error("texto interno SECRETO"));

    const result = await runInvitation(deps(h), INPUT);

    expect(result.ok).toBe(false);
    expect(h.auth.deleteUser).toHaveBeenCalledWith(USER_ID);
    expectNothingSensitiveLogged();
  });

  it("compensación: si la membresía no devuelve id, borra la cuenta", async () => {
    const h = harness();
    afterCreateSeesUnconfirmedAccount(h);
    h.db.addMembership.mockResolvedValue({ data: null, error: null });

    const result = await runInvitation(deps(h), INPUT);

    expect(result.ok).toBe(false);
    expect(h.auth.deleteUser).toHaveBeenCalledWith(USER_ID);
  });

  it("compensación: si el borrado también falla, se devuelve el error de la membresía y se loguea solo código y estado", async () => {
    const h = harness();
    afterCreateSeesUnconfirmedAccount(h);
    h.db.addMembership.mockResolvedValue({ data: null, error: pg("23503") });
    h.auth.deleteUser.mockResolvedValue({
      ok: false,
      reason: "failed",
      code: "unexpected_failure",
      status: 500,
    });

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: {
        message:
          "Alguno de los locales no es de este comercio o no está activo.",
      },
    });
    expect(loggedText()).toContain("unexpected_failure");
    expectNothingSensitiveLogged();
  });

  it("por link con un token que no pasa el esquema: borra la cuenta y no muestra nada", async () => {
    const h = harness();
    afterCreateSeesUnconfirmedAccount(h);
    h.auth.generateInviteLink.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      hashedToken: "token con espacios y ñ",
    });

    const result = await runInvitation(deps(h, "link"), INPUT);

    expect(result).toEqual({
      ok: false,
      error: { message: mapAuthFailure("failed", "invite") },
    });
    expect(h.auth.deleteUser).toHaveBeenCalledWith(USER_ID);
    expect(h.db.addMembership).not.toHaveBeenCalled();
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
    expect(loggedText()).not.toContain("token con espacios");
  });
});

describe("runInvitation: cuenta pendiente", () => {
  it.each([
    ["email" as const, { kind: "email" }, "inviteByEmail"],
    ["link" as const, { kind: "link", url: LINK }, "generateInviteLink"],
  ])(
    "crea la membresía y vuelve a entregar la invitación (%s)",
    async (delivery, value, authCall) => {
      const h = harness();
      h.db.findUserByEmail.mockResolvedValue(account(false));

      const result = await runInvitation(deps(h, delivery), INPUT);

      expect(result).toEqual({ ok: true, value });
      expect(h.db.addMembership).toHaveBeenCalledWith({
        organizationId: ORG,
        userId: USER_ID,
        role: "employee",
        locationIds: [LOCATION],
      });
      expect(h.auth[authCall as keyof AuthAdminPort]).toHaveBeenCalledOnce();
      expect(h.db.recordInvitation).toHaveBeenCalledWith({
        membershipId: MEMBERSHIP_ID,
        delivery,
        account: "pending",
      });
      expect(h.auth.deleteUser).not.toHaveBeenCalled();
      expectNothingSensitiveLogged();
    },
  );

  it("si la membresía falla no entrega nada y NO borra la cuenta", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue(account(false));
    h.db.addMembership.mockResolvedValue({ data: null, error: pg("23503") });

    const result = await runInvitation(deps(h), INPUT);

    expect(result.ok).toBe(false);
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expect(h.auth.generateInviteLink).not.toHaveBeenCalled();
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
  });

  it("ya es parte del comercio: error claro, sin entrega ni borrado", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue(account(false));
    h.db.addMembership.mockResolvedValue({ data: null, error: pg("23505") });

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: {
        message:
          "Esa persona ya es parte de este comercio. Si está deshabilitada, reactivala desde el equipo.",
      },
    });
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
  });

  it.each([["rate_limited" as const], ["failed" as const]])(
    "si la entrega falla (%s) la membresía queda y se avisa cómo reenviar",
    async (reason) => {
      const h = harness();
      h.db.findUserByEmail.mockResolvedValue(account(false));
      h.auth.inviteByEmail.mockResolvedValue(authFailure(reason));

      const result = await runInvitation(deps(h), INPUT);

      expect(result).toEqual({
        ok: false,
        error: {
          message: pendingDeliveryFailureMessage(reason),
          membershipCreated: true,
        },
      });
      expect(h.auth.deleteUser).not.toHaveBeenCalled();
      expect(h.db.recordInvitation).not.toHaveBeenCalled();
    },
  );

  it("carrera: si Auth responde email_exists (aceptó en el medio) queda como cuenta existente", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue(account(false));
    h.auth.inviteByEmail.mockResolvedValue(authFailure("email_exists"));

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({ ok: true, value: { kind: "added-existing" } });
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
  });
});

describe("runInvitation: cuenta existente", () => {
  it("solo crea la membresía: sin Auth ni registro de entrega", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue(account(true));

    const result = await runInvitation(deps(h, "link"), INPUT);

    expect(result).toEqual({ ok: true, value: { kind: "added-existing" } });
    expect(h.db.addMembership).toHaveBeenCalledWith({
      organizationId: ORG,
      userId: USER_ID,
      role: "employee",
      locationIds: [LOCATION],
    });
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expect(h.auth.generateInviteLink).not.toHaveBeenCalled();
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
  });

  it("ya es parte del comercio: error claro y nada más", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue(account(true));
    h.db.addMembership.mockResolvedValue({ data: null, error: pg("23505") });

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: {
        message:
          "Esa persona ya es parte de este comercio. Si está deshabilitada, reactivala desde el equipo.",
      },
    });
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
  });
});

describe("runInvitation: carrera email_exists al invitar una cuenta nueva", () => {
  it.each([
    ["confirmada", true, { kind: "added-existing" }, 1],
    ["pendiente", false, { kind: "email" }, 2],
  ])(
    "vuelve a buscar y sigue como cuenta %s",
    async (_label, confirmed, value, inviteCalls) => {
      const h = harness();
      h.db.findUserByEmail
        .mockResolvedValueOnce({ data: [], error: null })
        .mockResolvedValueOnce(account(confirmed));
      h.auth.inviteByEmail
        .mockResolvedValueOnce(authFailure("email_exists"))
        .mockResolvedValueOnce({ ok: true, userId: USER_ID });

      const result = await runInvitation(deps(h), INPUT);

      expect(result).toEqual({ ok: true, value });
      expect(h.db.findUserByEmail).toHaveBeenCalledTimes(2);
      expect(h.db.addMembership).toHaveBeenCalledOnce();
      expect(h.auth.inviteByEmail).toHaveBeenCalledTimes(inviteCalls);
      expect(h.auth.deleteUser).not.toHaveBeenCalled();
    },
  );

  it("si la segunda búsqueda sigue sin cuenta, devuelve el mensaje de email_exists", async () => {
    const h = harness();
    h.auth.inviteByEmail.mockResolvedValue(authFailure("email_exists"));

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: { message: mapAuthFailure("email_exists", "invite") },
    });
    expect(h.db.findUserByEmail).toHaveBeenCalledTimes(2);
    expect(h.db.addMembership).not.toHaveBeenCalled();
  });
});

describe("runInvitation: registro de la entrega", () => {
  it("si falla, la invitación igual salió: se avisa, no se deshace y se loguea solo código", async () => {
    const h = harness();
    h.db.recordInvitation.mockResolvedValue({ error: pg("42501") });

    const result = await runInvitation(deps(h, "link"), INPUT);

    expect(result).toEqual({
      ok: true,
      value: { kind: "link", url: LINK, warning: AUDIT_NOT_RECORDED_MESSAGE },
    });
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expect(loggedText()).toContain("42501");
    expectNothingSensitiveLogged();
  });

  it("si la RPC lanza, también se avisa", async () => {
    const h = harness();
    h.db.recordInvitation.mockRejectedValue(new Error("SECRETO"));

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: true,
      value: { kind: "email", warning: AUDIT_NOT_RECORDED_MESSAGE },
    });
    expectNothingSensitiveLogged();
  });
});

describe("runInvitation: configuración y búsqueda", () => {
  it.each([["sms"], ["LINK"], ["  mail "]])(
    "INVITE_DELIVERY inválida (%s): no toca la base ni Auth y no loguea el valor",
    async (value) => {
      const h = harness();

      const result = await runInvitation(deps(h, value), INPUT);

      expect(result).toEqual({
        ok: false,
        error: { message: INVALID_DELIVERY_CONFIG_MESSAGE },
      });
      for (const fn of [...Object.values(h.db), ...Object.values(h.auth)]) {
        expect(fn).not.toHaveBeenCalled();
      }
      expect(loggedText()).toContain("INVITE_DELIVERY");
      expect(loggedText()).not.toContain(value.trim());
    },
  );

  it.each([[undefined], [""]])(
    "INVITE_DELIVERY ausente (%j) equivale a email",
    async (value) => {
      const h = harness();

      const result = await runInvitation(deps(h, value), INPUT);

      expect(result).toEqual({ ok: true, value: { kind: "email" } });
      expect(h.auth.inviteByEmail).toHaveBeenCalled();
    },
  );

  it("si la búsqueda falla, devuelve el error traducido y no toca Auth", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue({ data: null, error: pg("42501") });

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: { message: "No tenés permiso para hacer esto." },
    });
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expect(h.db.addMembership).not.toHaveBeenCalled();
  });

  it("si la búsqueda lanza, devuelve el error genérico", async () => {
    const h = harness();
    h.db.findUserByEmail.mockRejectedValue(new Error("SECRETO"));

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: { message: "No se pudo completar. Probá de nuevo en un momento." },
    });
    expectNothingSensitiveLogged();
  });
});

const MEMBER = {
  membership_id: MEMBERSHIP_ID,
  user_id: USER_ID,
  full_name: "Ana Pérez",
  email: "ana@example.com",
  role: "employee",
  status: "active",
  location_ids: [LOCATION],
  invitation_pending: true,
  created_at: "2026-11-25T00:00:00Z",
};

const RESEND = { organizationId: ORG, membershipId: MEMBERSHIP_ID };

function withMembers(h: Harness, ...rows: Array<Record<string, unknown>>) {
  h.db.listMembers.mockResolvedValue({ data: rows, error: null });
}

describe("runResendInvitation", () => {
  it("por email: reenvía con el email y el nombre leídos de la base y registra invitations.resent", async () => {
    const h = harness();
    withMembers(
      h,
      { ...MEMBER, membership_id: "otra", email: "otra@example.com" },
      MEMBER,
    );

    const result = await runResendInvitation(deps(h), RESEND);

    expect(result).toEqual({
      ok: true,
      value: {
        kind: "email",
        email: "ana@example.com",
        notice: PREVIOUS_LINK_INVALID_MESSAGE,
      },
    });
    expect(h.db.listMembers).toHaveBeenCalledWith(ORG);
    expect(h.auth.inviteByEmail).toHaveBeenCalledWith({
      email: "ana@example.com",
      fullName: "Ana Pérez",
      redirectTo: REDIRECT_TO,
    });
    expect(h.db.recordInvitation).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP_ID,
      delivery: "email",
      account: "pending",
      resend: true,
    });
    expect(h.db.addMembership).not.toHaveBeenCalled();
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expect(h.db.findUserByEmail).not.toHaveBeenCalled();
    expectNothingSensitiveLogged();
  });

  it("por link: devuelve el link nuevo y no manda email", async () => {
    const h = harness();
    withMembers(h, MEMBER);

    const result = await runResendInvitation(deps(h, "link"), RESEND);

    expect(result).toEqual({
      ok: true,
      value: { kind: "link", url: LINK, notice: PREVIOUS_LINK_INVALID_MESSAGE },
    });
    expect(h.auth.generateInviteLink).toHaveBeenCalledWith({
      email: "ana@example.com",
      fullName: "Ana Pérez",
      redirectTo: REDIRECT_TO,
    });
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expect(h.db.recordInvitation).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP_ID,
      delivery: "link",
      account: "pending",
      resend: true,
    });
    expectNothingSensitiveLogged();
  });

  it.each([
    ["sin fila", [], "not-found"],
    [
      "deshabilitada y pendiente",
      [{ ...MEMBER, status: "disabled" }],
      "disabled",
    ],
    [
      "deshabilitada y aceptada",
      [{ ...MEMBER, status: "disabled", invitation_pending: false }],
      "disabled",
    ],
    [
      "activa y aceptada",
      [{ ...MEMBER, invitation_pending: false }],
      "already-accepted",
    ],
  ] as const)(
    "%s: no llama a Auth ni registra nada",
    async (_label, rows, decision) => {
      const h = harness();
      withMembers(h, ...rows);

      const result = await runResendInvitation(deps(h), RESEND);

      expect(result).toEqual({
        ok: false,
        error: { message: resendDecisionMessage(decision) },
      });
      expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
      expect(h.auth.generateInviteLink).not.toHaveBeenCalled();
      expect(h.db.recordInvitation).not.toHaveBeenCalled();
      expect(h.auth.deleteUser).not.toHaveBeenCalled();
    },
  );

  it("carrera: Auth responde email_exists -> already-accepted, sin evento", async () => {
    const h = harness();
    withMembers(h, MEMBER);
    h.auth.inviteByEmail.mockResolvedValue(authFailure("email_exists"));

    const result = await runResendInvitation(deps(h), RESEND);

    expect(result).toEqual({
      ok: false,
      error: { message: resendDecisionMessage("already-accepted") },
    });
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
  });

  it.each([
    ["rate_limited" as const, "email" as const],
    ["failed" as const, "link" as const],
  ])("%s en modo %s: su mensaje y sin evento", async (reason, delivery) => {
    const h = harness();
    withMembers(h, MEMBER);
    h.auth.inviteByEmail.mockResolvedValue(authFailure(reason));
    h.auth.generateInviteLink.mockResolvedValue(authFailure(reason));

    const result = await runResendInvitation(deps(h, delivery), RESEND);

    expect(result).toEqual({
      ok: false,
      error: { message: mapAuthFailure(reason, "resend") },
    });
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
  });

  it("por link con un token inválido: error y no muestra nada", async () => {
    const h = harness();
    withMembers(h, MEMBER);
    h.auth.generateInviteLink.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      hashedToken: "con espacios",
    });

    const result = await runResendInvitation(deps(h, "link"), RESEND);

    expect(result).toEqual({
      ok: false,
      error: { message: mapAuthFailure("failed", "resend") },
    });
    expect(h.db.recordInvitation).not.toHaveBeenCalled();
  });

  it("si el registro falla, el reenvío igual salió: se avisa y no se deshace", async () => {
    const h = harness();
    withMembers(h, MEMBER);
    h.db.recordInvitation.mockResolvedValue({ error: pg("P0002") });

    const result = await runResendInvitation(deps(h, "link"), RESEND);

    expect(result).toEqual({
      ok: true,
      value: {
        kind: "link",
        url: LINK,
        notice: PREVIOUS_LINK_INVALID_MESSAGE,
        warning: AUDIT_NOT_RECORDED_MESSAGE,
      },
    });
    expectNothingSensitiveLogged();
  });

  it("configuración inválida: no toca la base ni Auth", async () => {
    const h = harness();

    const result = await runResendInvitation(deps(h, "sms"), RESEND);

    expect(result).toEqual({
      ok: false,
      error: { message: INVALID_DELIVERY_CONFIG_MESSAGE },
    });
    expect(h.db.listMembers).not.toHaveBeenCalled();
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
  });

  it("lectura del equipo: error de la RPC traducido y sin tocar Auth", async () => {
    const h = harness();
    h.db.listMembers.mockResolvedValue({ data: null, error: pg("42501") });

    const result = await runResendInvitation(deps(h), RESEND);

    expect(result).toEqual({
      ok: false,
      error: { message: "No tenés permiso para hacer esto." },
    });
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
  });

  it("lectura del equipo: si lanza, error genérico y nada sensible en el log", async () => {
    const h = harness();
    h.db.listMembers.mockRejectedValue(new Error("SECRETO"));

    const result = await runResendInvitation(deps(h), RESEND);

    expect(result.ok).toBe(false);
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expectNothingSensitiveLogged();
  });
});

describe("runResendInvitation: chequeo previo del comercio", () => {
  it.each([
    ["no existe", null, "El comercio no existe."],
    [
      "está suspendido",
      "suspended",
      "El comercio no está activo: no se puede sumar gente.",
    ],
  ])(
    "si el comercio %s, frena antes de cualquier llamada a Auth",
    async (_label, organizationStatus, message) => {
      const h = harness();
      withMembers(h, MEMBER);
      h.db.checkTarget.mockResolvedValue({
        data: { organizationStatus, activeLocationIds: [] },
        error: null,
      });

      const result = await runResendInvitation(deps(h, "link"), RESEND);

      expect(result).toEqual({ ok: false, error: { message } });
      expect(h.db.checkTarget).toHaveBeenCalledWith({
        organizationId: ORG,
        locationIds: [],
      });
      expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
      expect(h.auth.generateInviteLink).not.toHaveBeenCalled();
      expect(h.db.recordInvitation).not.toHaveBeenCalled();
    },
  );
});

describe("runInvitation: chequeo previo (antes de cualquier llamada a Auth)", () => {
  it("sin Auth ni membresía si la organización no existe", async () => {
    const h = harness();
    h.db.checkTarget.mockResolvedValue({
      data: { organizationStatus: null, activeLocationIds: [] },
      error: null,
    });

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: { message: "El comercio no existe." },
    });
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expect(h.db.findUserByEmail).not.toHaveBeenCalled();
    expect(h.db.addMembership).not.toHaveBeenCalled();
  });

  it("sin Auth ni membresía si la organización está suspendida", async () => {
    const h = harness();
    h.db.checkTarget.mockResolvedValue({
      data: { organizationStatus: "suspended", activeLocationIds: [LOCATION] },
      error: null,
    });

    const result = await runInvitation(deps(h, "link"), INPUT);

    expect(result).toEqual({
      ok: false,
      error: {
        message: "El comercio no está activo: no se puede sumar gente.",
      },
    });
    expect(h.auth.generateInviteLink).not.toHaveBeenCalled();
    expect(h.db.addMembership).not.toHaveBeenCalled();
  });

  it("sin Auth si algún local ya no está activo o no es del comercio", async () => {
    const h = harness();
    h.db.checkTarget.mockResolvedValue({
      data: { organizationStatus: "active", activeLocationIds: [] },
      error: null,
    });

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: {
        message:
          "Alguno de los locales no es de este comercio o no está activo.",
      },
    });
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
  });

  it("el dueño (sin locales) pasa con la organización activa", async () => {
    const h = harness();
    h.db.checkTarget.mockResolvedValue({
      data: { organizationStatus: "active", activeLocationIds: [] },
      error: null,
    });

    const result = await runInvitation(deps(h), {
      ...INPUT,
      role: "owner",
      locationIds: [],
    });

    expect(result.ok).toBe(true);
    expect(h.db.checkTarget).toHaveBeenCalledWith({
      organizationId: ORG,
      locationIds: [],
    });
  });

  it.each([
    [
      "error de la lectura",
      () => Promise.resolve({ data: null, error: pg("42501") }),
    ],
    [
      "lectura que lanza",
      () => Promise.reject(new Error("texto interno SECRETO")),
    ],
  ])("%s: frena antes de Auth y no filtra el texto", async (_label, reply) => {
    const h = harness();
    h.db.checkTarget.mockImplementation(reply);

    const result = await runInvitation(deps(h), INPUT);

    expect(result.ok).toBe(false);
    expect(h.auth.inviteByEmail).not.toHaveBeenCalled();
    expectNothingSensitiveLogged();
  });
});

describe("runInvitation: la membresía quedó aunque la entrega falló", () => {
  it("cuenta pendiente: el error lleva membershipCreated para que se refresque el equipo", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue(account(false));
    h.auth.inviteByEmail.mockResolvedValue(authFailure("failed"));

    const result = await runInvitation(deps(h), INPUT);

    expect(result).toEqual({
      ok: false,
      error: {
        message: pendingDeliveryFailureMessage("failed"),
        membershipCreated: true,
      },
    });
  });

  it("si la membresía falla, no lleva la marca", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue(account(false));
    h.db.addMembership.mockResolvedValue({ data: null, error: pg("23503") });

    const result = await runInvitation(deps(h), INPUT);

    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty("error.membershipCreated");
  });
});

describe("runInvitation: compensación prudente de la cuenta nueva", () => {
  it("ya era parte del comercio (23505): no borra ni consulta", async () => {
    const h = harness();
    h.db.addMembership.mockResolvedValue({ data: null, error: pg("23505") });

    await runInvitation(deps(h), INPUT);

    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expect(h.db.findUserByEmail).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["la cuenta ya está confirmada", account(true).data],
    ["ya es otra cuenta", [{ user_id: "otra", email_confirmed: false }]],
    ["ya no se encuentra", []],
  ])("%s: no se borra", async (_label, rows) => {
    const h = harness();
    h.db.findUserByEmail
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: rows, error: null });
    h.db.addMembership.mockResolvedValue({ data: null, error: pg("23503") });

    const result = await runInvitation(deps(h), INPUT);

    expect(result.ok).toBe(false);
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    expectNothingSensitiveLogged();
  });

  it("si la nueva búsqueda falla, no se borra", async () => {
    const h = harness();
    h.db.findUserByEmail
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: null, error: pg("42501") });
    h.db.addMembership.mockResolvedValue({ data: null, error: pg("23503") });

    await runInvitation(deps(h), INPUT);

    expect(h.auth.deleteUser).not.toHaveBeenCalled();
  });
});

describe("runInvitation y reenvío: el nombre guardado no se pisa", () => {
  it("cuenta pendiente: se entrega con el nombre guardado, no con el escrito", async () => {
    const h = harness();
    h.db.findUserByEmail.mockResolvedValue(account(false));
    h.db.listMembers.mockResolvedValue({
      data: [{ ...MEMBER, full_name: "Nombre Guardado" }],
      error: null,
    });

    await runInvitation(deps(h), INPUT);

    expect(h.db.listMembers).toHaveBeenCalledWith(ORG);
    expect(h.auth.inviteByEmail).toHaveBeenCalledWith({
      email: "ana@example.com",
      fullName: "Nombre Guardado",
      redirectTo: REDIRECT_TO,
    });
  });

  it.each([
    [
      "sin nombre guardado",
      { data: [{ ...MEMBER, full_name: "" }], error: null },
    ],
    ["sin fila", { data: [], error: null }],
    ["lectura con error", { data: null, error: pg("42501") }],
  ])(
    "cuenta pendiente, %s: se entrega con el nombre que escribió el admin",
    async (_label, response) => {
      const h = harness();
      h.db.findUserByEmail.mockResolvedValue(account(false));
      h.db.listMembers.mockResolvedValue(response);

      await runInvitation(deps(h), INPUT);

      expect(h.auth.inviteByEmail).toHaveBeenCalledWith({
        email: "ana@example.com",
        fullName: "Ana Pérez",
        redirectTo: REDIRECT_TO,
      });
    },
  );

  it("reenvío de un perfil sin nombre: no manda data.full_name", async () => {
    const h = harness();
    withMembers(h, { ...MEMBER, full_name: "" });

    await runResendInvitation(deps(h), RESEND);

    expect(h.auth.inviteByEmail).toHaveBeenCalledWith({
      email: "ana@example.com",
      redirectTo: REDIRECT_TO,
    });
  });
});
