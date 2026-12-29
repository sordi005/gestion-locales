import { beforeEach, describe, expect, it, vi } from "vitest";

import { readOpenCashSession, readTimeZone } from "@/features/cash/server";
import type { LocationContext } from "@/features/tenancy";

import { getSaleAvailability } from "../server";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db/server", () => ({
  createClient: vi.fn(async () => ({})),
}));
vi.mock("@/features/cash/server", () => ({
  readOpenCashSession: vi.fn(),
  readTimeZone: vi.fn(),
}));

const context = (writable = true) =>
  ({
    organization: { id: "org-1", writable },
    location: { id: "loc-1" },
  }) as LocationContext;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readTimeZone).mockResolvedValue("America/Argentina/Mendoza");
});

describe("getSaleAvailability", () => {
  it("suspendida: no se vende y ni se lee la caja", async () => {
    expect(await getSaleAvailability(context(false))).toEqual({
      status: "suspended",
    });
    expect(readOpenCashSession).not.toHaveBeenCalled();
  });

  it("sin caja abierta", async () => {
    vi.mocked(readOpenCashSession).mockResolvedValue(null);
    expect(await getSaleAvailability(context())).toEqual({ status: "no_cash" });
    expect(readOpenCashSession).toHaveBeenCalledWith(expect.anything(), {
      organizationId: "org-1",
      locationId: "loc-1",
    });
  });

  it("con caja: solo la hora de apertura y la zona del local", async () => {
    vi.mocked(readOpenCashSession).mockResolvedValue({
      id: "s1",
      openedAt: "2026-12-28T11:15:00Z",
    });
    expect(await getSaleAvailability(context())).toEqual({
      status: "open",
      cashOpenedAt: "2026-12-28T11:15:00Z",
      timeZone: "America/Argentina/Mendoza",
    });
  });

  it("si la lectura falla, falla: no dice que no hay caja", async () => {
    vi.mocked(readOpenCashSession).mockRejectedValue(new Error("db"));
    await expect(getSaleAvailability(context())).rejects.toThrow("db");
  });
});
