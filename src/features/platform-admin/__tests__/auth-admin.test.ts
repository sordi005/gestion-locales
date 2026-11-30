import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const inviteUserByEmail = vi.fn();
const generateLink = vi.fn();
const deleteUser = vi.fn();
const createAdminClient = vi.fn();

vi.mock("@/shared/db/admin", () => ({
  createAdminClient: () => createAdminClient(),
}));

import {
  deleteUser as deleteAuthUser,
  generateInviteLink,
  inviteByEmail,
} from "../invitations/auth-admin";

const USER_ID = "0b1b3a52-0d6e-4f3d-9a0e-111111111111";
const HASHED_TOKEN = "hashed-token-DO_NOT_LEAK-0123456789abcdef";
const INPUT = {
  email: "ana@example.com",
  fullName: "Ana Pérez",
  redirectTo: "https://app.example.com/auth/callback",
} as const;

const FAILED = {
  ok: false,
  reason: "failed",
  code: null,
  status: null,
} as const;

beforeEach(() => {
  inviteUserByEmail.mockReset();
  generateLink.mockReset();
  deleteUser.mockReset();
  createAdminClient.mockReset();
  createAdminClient.mockReturnValue({
    auth: { admin: { inviteUserByEmail, generateLink, deleteUser } },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function authError(code: string | undefined, status: number | undefined) {
  return Object.assign(new Error("texto original de GoTrue"), {
    name: "AuthApiError",
    code,
    status,
  });
}

describe("inviteByEmail", () => {
  it("pasa email, data.full_name y redirectTo y devuelve el userId", async () => {
    inviteUserByEmail.mockResolvedValue({
      data: { user: { id: USER_ID } },
      error: null,
    });

    const result = await inviteByEmail(INPUT);

    expect(result).toEqual({ ok: true, userId: USER_ID });
    expect(inviteUserByEmail).toHaveBeenCalledExactlyOnceWith(INPUT.email, {
      data: { full_name: INPUT.fullName },
      redirectTo: INPUT.redirectTo,
    });
  });

  it.each([[""], [undefined]])(
    "sin nombre (%j) no manda data.full_name: no pisa el guardado",
    async (fullName) => {
      inviteUserByEmail.mockResolvedValue({
        data: { user: { id: USER_ID } },
        error: null,
      });

      await inviteByEmail({
        email: INPUT.email,
        redirectTo: INPUT.redirectTo,
        ...(fullName === undefined ? {} : { fullName }),
      });

      expect(inviteUserByEmail).toHaveBeenCalledExactlyOnceWith(INPUT.email, {
        redirectTo: INPUT.redirectTo,
      });
    },
  );

  it.each([
    ["email_exists", 422, "email_exists"],
    ["user_already_exists", 422, "email_exists"],
    ["over_email_send_rate_limit", 429, "rate_limited"],
    ["over_request_rate_limit", 429, "rate_limited"],
    [undefined, 429, "rate_limited"],
    ["unexpected_failure", 500, "failed"],
    [undefined, undefined, "failed"],
  ])(
    "traduce el error de Auth (code %s, status %s) a la razón %s",
    async (code, status, reason) => {
      inviteUserByEmail.mockResolvedValue({
        data: { user: null },
        error: authError(code, status),
      });

      const result = await inviteByEmail(INPUT);

      expect(result).toEqual({
        ok: false,
        reason,
        code: code ?? null,
        status: status ?? null,
      });
    },
  );

  it("no devuelve el texto original del error de Auth", async () => {
    inviteUserByEmail.mockResolvedValue({
      data: { user: null },
      error: authError("email_exists", 422),
    });

    const result = await inviteByEmail(INPUT);

    expect(JSON.stringify(result)).not.toContain("texto original");
  });

  it("sin usuario en la respuesta falla sin inventar un id", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: null });

    expect(await inviteByEmail(INPUT)).toEqual(FAILED);
  });

  it("si la llamada lanza (red, entorno inválido) devuelve `failed` sin propagar el texto", async () => {
    createAdminClient.mockImplementation(() => {
      throw new Error("Variables de entorno inválidas: SUPABASE_SECRET_KEY");
    });

    const result = await inviteByEmail(INPUT);

    expect(result).toEqual(FAILED);
  });
});

describe("generateInviteLink", () => {
  const okResponse = {
    data: {
      user: { id: USER_ID },
      properties: {
        hashed_token: HASHED_TOKEN,
        action_link: "http://127.0.0.1:54321/auth/v1/verify?token=ignored",
      },
    },
    error: null,
  };

  it("sin nombre no manda options.data: no pisa el guardado", async () => {
    generateLink.mockResolvedValue(okResponse);

    await generateInviteLink({
      email: INPUT.email,
      redirectTo: INPUT.redirectTo,
      fullName: "",
    });

    expect(generateLink).toHaveBeenCalledExactlyOnceWith({
      type: "invite",
      email: INPUT.email,
      options: { redirectTo: INPUT.redirectTo },
    });
  });

  it("pide un link de tipo invite con data.full_name y redirectTo, y devuelve userId y hashedToken", async () => {
    generateLink.mockResolvedValue(okResponse);

    const result = await generateInviteLink(INPUT);

    expect(result).toEqual({
      ok: true,
      userId: USER_ID,
      hashedToken: HASHED_TOKEN,
    });
    expect(generateLink).toHaveBeenCalledExactlyOnceWith({
      type: "invite",
      email: INPUT.email,
      options: {
        data: { full_name: INPUT.fullName },
        redirectTo: INPUT.redirectTo,
      },
    });
  });

  it("no expone el action_link de Supabase", async () => {
    generateLink.mockResolvedValue(okResponse);

    const result = await generateInviteLink(INPUT);

    expect(JSON.stringify(result)).not.toContain("verify");
  });

  it.each([
    ["email_exists", 422, "email_exists"],
    ["over_email_send_rate_limit", 429, "rate_limited"],
    ["unexpected_failure", 500, "failed"],
  ])(
    "traduce el error de Auth (code %s, status %s) a la razón %s",
    async (code, status, reason) => {
      generateLink.mockResolvedValue({
        data: { user: null, properties: null },
        error: authError(code, status),
      });

      expect(await generateInviteLink(INPUT)).toEqual({
        ok: false,
        reason,
        code,
        status,
      });
    },
  );

  it.each([
    ["sin properties", { user: { id: USER_ID }, properties: null }],
    [
      "sin hashed_token",
      { user: { id: USER_ID }, properties: { action_link: "x" } },
    ],
    [
      "hashed_token vacío",
      { user: { id: USER_ID }, properties: { hashed_token: "" } },
    ],
    ["sin usuario", { user: null, properties: { hashed_token: HASHED_TOKEN } }],
  ])("respuesta incompleta (%s) → `failed`", async (_name, data) => {
    generateLink.mockResolvedValue({ data, error: null });

    expect(await generateInviteLink(INPUT)).toEqual(FAILED);
  });

  it("si la llamada lanza devuelve `failed`", async () => {
    generateLink.mockRejectedValue(new TypeError("fetch failed"));

    expect(await generateInviteLink(INPUT)).toEqual(FAILED);
  });
});

describe("deleteUser", () => {
  it("borra por id y devuelve ok", async () => {
    deleteUser.mockResolvedValue({ data: { user: null }, error: null });

    expect(await deleteAuthUser(USER_ID)).toEqual({ ok: true });
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith(USER_ID);
  });

  it("traduce la falla de Auth", async () => {
    deleteUser.mockResolvedValue({
      data: { user: null },
      error: authError("user_not_found", 404),
    });

    expect(await deleteAuthUser(USER_ID)).toEqual({
      ok: false,
      reason: "failed",
      code: "user_not_found",
      status: 404,
    });
  });

  it("si la llamada lanza devuelve `failed`", async () => {
    deleteUser.mockRejectedValue(new Error("boom"));

    expect(await deleteAuthUser(USER_ID)).toEqual(FAILED);
  });
});

describe("frontera de la secret key", () => {
  it("el módulo solo exporta las tres operaciones del puerto (nunca el cliente)", async () => {
    const adapter = await import("../invitations/auth-admin");

    expect(Object.keys(adapter).sort()).toEqual([
      "deleteUser",
      "generateInviteLink",
      "inviteByEmail",
    ]);
  });

  it("los resultados son datos planos y serializables", async () => {
    inviteUserByEmail.mockResolvedValue({
      data: { user: { id: USER_ID } },
      error: null,
    });
    generateLink.mockResolvedValue({
      data: {
        user: { id: USER_ID },
        properties: { hashed_token: HASHED_TOKEN },
      },
      error: null,
    });
    deleteUser.mockResolvedValue({ data: { user: null }, error: null });

    const results = [
      await inviteByEmail(INPUT),
      await generateInviteLink(INPUT),
      await deleteAuthUser(USER_ID),
    ];

    for (const result of results) {
      expect(structuredClone(result)).toEqual(result);
    }
  });

  it("nunca loguea el token ni el link, ni en éxito ni en falla", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map(
      (method) => vi.spyOn(console, method).mockImplementation(() => {}),
    );
    generateLink.mockResolvedValueOnce(okLinkResponse()).mockResolvedValueOnce({
      data: { user: null, properties: null },
      error: authError("email_exists", 422),
    });
    inviteUserByEmail.mockRejectedValue(new Error(HASHED_TOKEN));

    await generateInviteLink(INPUT);
    await generateInviteLink(INPUT);
    await inviteByEmail(INPUT);

    const logged = spies.flatMap((spy) => spy.mock.calls);
    expect(JSON.stringify(logged)).not.toContain(HASHED_TOKEN);
  });
});

function okLinkResponse() {
  return {
    data: {
      user: { id: USER_ID },
      properties: { hashed_token: HASHED_TOKEN },
    },
    error: null,
  };
}
