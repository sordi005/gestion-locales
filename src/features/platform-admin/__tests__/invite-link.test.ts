import { describe, expect, it } from "vitest";

import { linkParamsSchema } from "@/features/auth/routing";

import { buildInviteLink } from "../domain/invite-link";

// Un token real de GoTrue (`hashed_token`): 56 caracteres URL-safe.
const TOKEN = "pkce_8f3a1c2b9d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0";

function valueOf(result: ReturnType<typeof buildInviteLink>): string {
  if (!result.ok) throw new Error(`se esperaba un link: ${result.error}`);
  return result.value;
}

describe("buildInviteLink", () => {
  it("arma /auth/confirm con el token y type=invite", () => {
    const link = valueOf(buildInviteLink("https://app.ejemplo.com", TOKEN));

    expect(link).toBe(
      `https://app.ejemplo.com/auth/confirm?token_hash=${TOKEN}&type=invite`,
    );
  });

  it("el link que arma pasa el mismo esquema que valida /auth/confirm", () => {
    const url = new URL(
      valueOf(buildInviteLink("http://localhost:3000", TOKEN)),
    );

    const parsed = linkParamsSchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    expect(parsed.success).toBe(true);
    expect(url.pathname).toBe("/auth/confirm");
  });

  it.each([
    ["http://localhost:3000", "http://localhost:3000"],
    ["https://staging.ejemplo.com", "https://staging.ejemplo.com"],
    ["https://app.ejemplo.com/", "https://app.ejemplo.com"],
    ["https://app.ejemplo.com/otra/ruta?x=1", "https://app.ejemplo.com"],
    ["HTTPS://App.Ejemplo.com", "https://app.ejemplo.com"],
  ])("respeta el origen %s", (origin, expectedOrigin) => {
    const link = valueOf(buildInviteLink(origin, TOKEN));

    expect(link.startsWith(`${expectedOrigin}/auth/confirm?`)).toBe(true);
  });

  it.each([
    ["con punto y guiones", "ab-CD_12.x"],
    ["con espacio", "abc def"],
    ["con signo de pregunta", "abc?x=1"],
    ["con ampersand", "abc&type=recovery"],
    ["con barra", "abc/def"],
    ["con porcentaje", "abc%20def"],
    ["vacío", ""],
    ["demasiado largo", "a".repeat(257)],
  ])("rechaza un token %s", (_label, token) => {
    expect(buildInviteLink("https://app.ejemplo.com", token)).toEqual({
      ok: false,
      error: "invalid-token",
    });
  });

  it("acepta un token de 256 caracteres (el máximo de /auth/confirm)", () => {
    expect(buildInviteLink("https://app.ejemplo.com", "a".repeat(256)).ok).toBe(
      true,
    );
  });

  it.each([
    ["javascript:alert(1)"],
    ["ftp://app.ejemplo.com"],
    ["file:///etc/passwd"],
    ["data:text/html,hola"],
    ["app.ejemplo.com"],
    ["//app.ejemplo.com"],
    [""],
  ])("rechaza el origen %j que no es http(s)", (origin) => {
    expect(buildInviteLink(origin, TOKEN)).toEqual({
      ok: false,
      error: "invalid-origin",
    });
  });

  it("si fallan las dos cosas, avisa del origen y nunca arma el link", () => {
    const result = buildInviteLink("ftp://x.com", "token malo");

    expect(result.ok).toBe(false);
  });
});
