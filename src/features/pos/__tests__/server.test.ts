import { beforeEach, describe, expect, it, vi } from "vitest";

import { readOpenCashSession, readTimeZone } from "@/features/cash/server";
import type { PaymentMethod } from "@/features/payments";
import type { LocationContext } from "@/features/tenancy";

import { readPaymentMethods } from "../queries";
import { getSaleAvailability } from "../server";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db/server", () => ({
  createClient: vi.fn(async () => ({})),
}));
vi.mock("@/features/cash/server", () => ({
  readOpenCashSession: vi.fn(),
  readTimeZone: vi.fn(),
}));

vi.mock("../queries", () => ({ readPaymentMethods: vi.fn() }));

const cash: PaymentMethod = {
  id: "m1",
  name: "Efectivo",
  kind: "cash",
  requiresReference: false,
  sortOrder: 1,
  isActive: true,
};
const transfer: PaymentMethod = {
  ...cash,
  id: "m2",
  name: "Transferencia",
  kind: "bank_transfer",
  sortOrder: 2,
};

const context = (writable = true) =>
  ({
    organization: { id: "org-1", writable },
    location: { id: "loc-1" },
  }) as LocationContext;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readTimeZone).mockResolvedValue("America/Argentina/Mendoza");
  vi.mocked(readPaymentMethods).mockResolvedValue([cash]);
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

  it("con caja: su id y su hora, la zona del local y los medios activos en orden", async () => {
    vi.mocked(readOpenCashSession).mockResolvedValue({
      id: "s1",
      openedAt: "2026-12-28T11:15:00Z",
    });
    vi.mocked(readPaymentMethods).mockResolvedValue([
      transfer,
      { ...transfer, id: "m3", name: "Crédito", isActive: false },
      cash,
    ]);
    expect(await getSaleAvailability(context())).toEqual({
      status: "open",
      cashSessionId: "s1",
      cashOpenedAt: "2026-12-28T11:15:00Z",
      timeZone: "America/Argentina/Mendoza",
      methods: [cash, transfer],
    });
    expect(readPaymentMethods).toHaveBeenCalledWith(expect.anything(), "org-1");
  });

  it("si la lectura falla, falla: no dice que no hay caja", async () => {
    vi.mocked(readOpenCashSession).mockRejectedValue(new Error("db"));
    await expect(getSaleAvailability(context())).rejects.toThrow("db");
  });

  it("si no se leen los medios, falla: nunca un cobro sin medios", async () => {
    vi.mocked(readOpenCashSession).mockResolvedValue({
      id: "s1",
      openedAt: "2026-12-28T11:15:00Z",
    });
    vi.mocked(readPaymentMethods).mockRejectedValue(new Error("db"));
    await expect(getSaleAvailability(context())).rejects.toThrow("db");
  });
});
