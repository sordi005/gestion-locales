import { describe, expect, it, vi } from "vitest";

import { runBootstrap } from "../run-bootstrap";
import type { BootstrapDeps, ExistingAccount } from "../run-bootstrap";

const URL_ = "http://127.0.0.1:54321";
const KEY = "test-secret-key";
const SITE = "https://app.ejemplo.com";
const TOKEN = "abc123tokenhash";
const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: URL_,
  SUPABASE_SECRET_KEY: KEY,
  NEXT_PUBLIC_SITE_URL: SITE,
};
const ARGV = [
  "--email",
  "boss@ejemplo.com",
  "--name",
  "Boss",
  "--confirm-host",
  "127.0.0.1:54321",
];

function makeDeps(
  account: ExistingAccount | null,
  overrides: Partial<BootstrapDeps> = {},
) {
  const logs: string[] = [];
  const errors: string[] = [];
  const findAccount = vi.fn<BootstrapDeps["findAccount"]>(() =>
    Promise.resolve(account),
  );
  const generateInviteLink = vi.fn<BootstrapDeps["generateInviteLink"]>(() =>
    Promise.resolve({ userId: "new-user", hashedToken: TOKEN }),
  );
  const addPlatformAdmin = vi.fn<BootstrapDeps["addPlatformAdmin"]>(() =>
    Promise.resolve(true),
  );
  const deps: BootstrapDeps = {
    findAccount,
    generateInviteLink,
    addPlatformAdmin,
    log: (line) => logs.push(line),
    error: (line) => errors.push(line),
    ...overrides,
  };
  return {
    deps,
    logs,
    errors,
    findAccount,
    generateInviteLink,
    addPlatformAdmin,
  };
}

describe("runBootstrap: antes de tocar nada", () => {
  it("argumentos inválidos: error con el uso y sin I/O", async () => {
    const t = makeDeps(null);
    expect(await runBootstrap(["--email", "a@b.co"], ENV, t.deps)).toBe(1);
    expect(t.errors.join("\n")).toContain("Falta --confirm-host");
    expect(t.errors.join("\n")).toContain("Uso:");
    expect(t.findAccount).not.toHaveBeenCalled();
  });

  it.each([
    ["sin URL", { ...ENV, NEXT_PUBLIC_SUPABASE_URL: undefined }],
    ["sin secret key", { ...ENV, SUPABASE_SECRET_KEY: "" }],
    ["sin site url", { ...ENV, NEXT_PUBLIC_SITE_URL: undefined }],
    ["site url no http", { ...ENV, NEXT_PUBLIC_SITE_URL: "ftp://x" }],
  ])("entorno incompleto (%s): error sin I/O", async (_label, env) => {
    const t = makeDeps(null);
    expect(await runBootstrap(ARGV, env, t.deps)).toBe(1);
    expect(t.errors).toHaveLength(1);
    expect(t.findAccount).not.toHaveBeenCalled();
    expect(t.addPlatformAdmin).not.toHaveBeenCalled();
  });

  it("host equivocado: sale con error sin tocar Auth ni la base", async () => {
    const t = makeDeps(null);
    const argv = ARGV.map((a) =>
      a === "127.0.0.1:54321" ? "otro.supabase.co" : a,
    );
    expect(await runBootstrap(argv, ENV, t.deps)).toBe(1);
    expect(t.errors.join("\n")).toContain("no coincide");
    expect(t.findAccount).not.toHaveBeenCalled();
    expect(t.generateInviteLink).not.toHaveBeenCalled();
    expect(t.addPlatformAdmin).not.toHaveBeenCalled();
  });
});

describe("runBootstrap: cuenta nueva", () => {
  it("crea con link, da de alta el admin e imprime el link UNA sola vez", async () => {
    const t = makeDeps(null);
    expect(await runBootstrap(ARGV, ENV, t.deps)).toBe(0);
    expect(t.generateInviteLink).toHaveBeenCalledWith({
      email: "boss@ejemplo.com",
      name: "Boss",
      redirectTo: `${SITE}/auth/callback`,
    });
    expect(t.addPlatformAdmin).toHaveBeenCalledWith("new-user");
    const expectedLink = `${SITE}/auth/confirm?token_hash=${TOKEN}&type=invite`;
    const withLink = [...t.logs, ...t.errors].filter((l) => l.includes(TOKEN));
    expect(withLink).toHaveLength(1);
    expect(withLink[0]).toContain(expectedLink);
    expect(t.logs.join("\n")).toMatch(/llave/i);
    expect(t.errors).toEqual([]);
  });

  it("sin --name usa el email como nombre", async () => {
    const t = makeDeps(null);
    await runBootstrap(ARGV.slice(0, 2).concat(ARGV.slice(4)), ENV, t.deps);
    expect(t.generateInviteLink.mock.calls[0]?.[0].name).toBe(
      "boss@ejemplo.com",
    );
  });

  it("si el alta del admin falla, no imprime el link y avisa que se puede reintentar", async () => {
    const t = makeDeps(null, {
      addPlatformAdmin: () => Promise.reject(new Error("42501: permiso")),
    });
    expect(await runBootstrap(ARGV, ENV, t.deps)).toBe(1);
    expect([...t.logs, ...t.errors].some((l) => l.includes(TOKEN))).toBe(false);
    expect(t.errors.join("\n")).toContain("42501");
    expect(t.errors.join("\n")).toMatch(/de nuevo/);
  });

  it("si generateLink falla: error sin alta ni link", async () => {
    const t = makeDeps(null, {
      generateInviteLink: () => Promise.reject(new Error("rate limit")),
    });
    expect(await runBootstrap(ARGV, ENV, t.deps)).toBe(1);
    expect(t.addPlatformAdmin).not.toHaveBeenCalled();
    expect(t.errors.join("\n")).toContain("rate limit");
  });
});

describe("runBootstrap: cuenta existente", () => {
  it("confirmada: no toca Auth, da de alta el admin y no imprime ningún link", async () => {
    const t = makeDeps({ id: "u-exist", confirmed: true });
    expect(await runBootstrap(ARGV, ENV, t.deps)).toBe(0);
    expect(t.generateInviteLink).not.toHaveBeenCalled();
    expect(t.addPlatformAdmin).toHaveBeenCalledWith("u-exist");
    expect(t.logs.join("\n")).not.toContain("token_hash");
    expect(t.logs.join("\n")).toContain("ahora es super-admin");
  });

  it("confirmada y ya admin: no duplica y lo dice (corrida repetida sin efecto)", async () => {
    const t = makeDeps(
      { id: "u-exist", confirmed: true },
      { addPlatformAdmin: () => Promise.resolve(false) },
    );
    expect(await runBootstrap(ARGV, ENV, t.deps)).toBe(0);
    expect(t.generateInviteLink).not.toHaveBeenCalled();
    expect(t.logs.join("\n")).toContain("ya era super-admin");
  });

  it("pendiente (nunca confirmó): link nuevo para esa cuenta", async () => {
    const addPlatformAdmin = vi.fn<BootstrapDeps["addPlatformAdmin"]>(() =>
      Promise.resolve(false),
    );
    const t = makeDeps(
      { id: "u-pend", confirmed: false },
      {
        generateInviteLink: () =>
          Promise.resolve({ userId: "u-pend", hashedToken: TOKEN }),
        addPlatformAdmin,
      },
    );
    expect(await runBootstrap(ARGV, ENV, t.deps)).toBe(0);
    expect(addPlatformAdmin).toHaveBeenCalledWith("u-pend");
    expect(t.logs.filter((l) => l.includes(TOKEN))).toHaveLength(1);
  });

  it("falla la búsqueda de la cuenta: error sin tocar nada más", async () => {
    const t = makeDeps(null, {
      findAccount: () => Promise.reject(new Error("boom")),
    });
    expect(await runBootstrap(ARGV, ENV, t.deps)).toBe(1);
    expect(t.generateInviteLink).not.toHaveBeenCalled();
    expect(t.addPlatformAdmin).not.toHaveBeenCalled();
  });

  it("un token que no pasa el esquema no se imprime y no queda alta a medias", async () => {
    const t = makeDeps(null, {
      generateInviteLink: () =>
        Promise.resolve({ userId: "new-user", hashedToken: "tok en raro&" }),
    });
    expect(await runBootstrap(ARGV, ENV, t.deps)).toBe(1);
    expect(t.addPlatformAdmin).not.toHaveBeenCalled();
    expect([...t.logs, ...t.errors].some((l) => l.includes("raro"))).toBe(
      false,
    );
  });
});
