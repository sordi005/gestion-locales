import { describe, expect, it, vi } from "vitest";

import {
  checkHostGuard,
  decidePlan,
  findUserByEmail,
  parseArgs,
} from "../run-bootstrap";
import type { AuthUserSummary, ListUsersPage } from "../run-bootstrap";

describe("parseArgs", () => {
  it("lee email, nombre y host confirmado", () => {
    expect(
      parseArgs([
        "--email",
        "Fundador@Ejemplo.com",
        "--name",
        "Santi",
        "--confirm-host",
        "127.0.0.1:54321",
      ]),
    ).toEqual({
      ok: true,
      value: {
        email: "fundador@ejemplo.com",
        name: "Santi",
        confirmHost: "127.0.0.1:54321",
      },
    });
  });

  it("el nombre es opcional", () => {
    const result = parseArgs(["--email", "a@b.co", "--confirm-host", "h"]);
    expect(result).toEqual({
      ok: true,
      value: { email: "a@b.co", name: null, confirmHost: "h" },
    });
  });

  it.each([
    [["--confirm-host", "h"], "Falta --email."],
    [["--email", "a@b.co"], "Falta --confirm-host."],
    [["--email", "no-es-un-mail", "--confirm-host", "h"], "email"],
    [["--email", "--confirm-host", "h"], "--email necesita un valor."],
    [["--email", "a@b.co", "--confirm-host"], "--confirm-host necesita"],
    [
      ["--email", "a@b.co", "--confirm-host", "h", "--x"],
      "Argumento desconocido",
    ],
  ])("rechaza %j", (argv, fragment) => {
    const result = parseArgs(argv);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(fragment);
  });
});

describe("checkHostGuard", () => {
  it("acepta cuando el host confirmado es el de la URL (con puerto)", () => {
    expect(
      checkHostGuard({
        supabaseUrl: "http://127.0.0.1:54321",
        confirmHost: "127.0.0.1:54321",
      }),
    ).toEqual({ ok: true });
    expect(
      checkHostGuard({
        supabaseUrl: "https://abcdefgh.supabase.co",
        confirmHost: "abcdefgh.supabase.co",
      }),
    ).toEqual({ ok: true });
  });

  it("rechaza un host distinto, uno parecido o sin puerto, y nombra los dos hosts", () => {
    for (const confirmHost of [
      "otro.supabase.co",
      "abcdefgh.supabase.co.evil.com",
      "ABCDEFGH.supabase.co.",
      "",
    ]) {
      const result = checkHostGuard({
        supabaseUrl: "https://abcdefgh.supabase.co",
        confirmHost,
      });
      expect(result.ok).toBe(false);
    }
    const wrong = checkHostGuard({
      supabaseUrl: "https://abcdefgh.supabase.co",
      confirmHost: "otro.supabase.co",
    });
    if (!wrong.ok) {
      expect(wrong.message).toContain("abcdefgh.supabase.co");
      expect(wrong.message).toContain("otro.supabase.co");
    }
    expect(
      checkHostGuard({
        supabaseUrl: "http://127.0.0.1:54321",
        confirmHost: "127.0.0.1",
      }).ok,
    ).toBe(false);
  });

  it("rechaza una URL que no se puede leer", () => {
    expect(
      checkHostGuard({ supabaseUrl: "no-url", confirmHost: "no-url" }).ok,
    ).toBe(false);
  });
});

describe("decidePlan", () => {
  it("sin cuenta: crearla con link", () => {
    expect(decidePlan(null)).toBe("create");
  });
  it("cuenta pendiente (nunca confirmó): link nuevo", () => {
    expect(decidePlan({ id: "u1", confirmed: false })).toBe("refresh");
  });
  it("cuenta confirmada: no se toca Auth", () => {
    expect(decidePlan({ id: "u1", confirmed: true })).toBe("keep");
  });
});

describe("findUserByEmail", () => {
  const user = (
    id: string,
    email: string,
    confirmed = true,
  ): AuthUserSummary => ({
    id,
    email,
    confirmed,
  });

  it("recorre las páginas hasta encontrar el email (sin distinguir mayúsculas)", async () => {
    const pages: AuthUserSummary[][] = [
      [user("1", "a@x.co"), user("2", "b@x.co")],
      [user("3", "Buscado@X.co", false)],
    ];
    const listPage = vi.fn<ListUsersPage>((page) =>
      Promise.resolve({ users: pages[page - 1] ?? [], perPage: 2 }),
    );
    const found = await findUserByEmail("buscado@x.co", listPage);
    expect(found).toEqual({ id: "3", confirmed: false });
    expect(listPage.mock.calls.map((c) => c[0])).toEqual([1, 2]);
  });

  it("se detiene en la primera página que lo contiene", async () => {
    const listPage = vi.fn<ListUsersPage>(() =>
      Promise.resolve({
        users: [user("1", "a@x.co"), user("2", "b@x.co")],
        perPage: 2,
      }),
    );
    expect(await findUserByEmail("a@x.co", listPage)).toEqual({
      id: "1",
      confirmed: true,
    });
    expect(listPage).toHaveBeenCalledTimes(1);
  });

  it("devuelve null cuando una página incompleta cierra la lista", async () => {
    const listPage = vi.fn<ListUsersPage>((page) =>
      Promise.resolve({
        users:
          page === 1
            ? [user("1", "a@x.co"), user("2", "b@x.co")]
            : [user("3", "c@x.co")],
        perPage: 2,
      }),
    );
    expect(await findUserByEmail("nadie@x.co", listPage)).toBeNull();
    expect(listPage).toHaveBeenCalledTimes(2);
  });

  it("corta con error si la lista no termina (tope de páginas)", async () => {
    const listPage = vi.fn<ListUsersPage>(() =>
      Promise.resolve({ users: [user("1", "a@x.co")], perPage: 1 }),
    );
    await expect(findUserByEmail("nadie@x.co", listPage)).rejects.toThrow(
      /páginas/,
    );
  });
});
