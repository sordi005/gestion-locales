import { describe, expect, expectTypeOf, it } from "vitest";

import { buildLiveCash } from "../live-cash";
import type { LiveCash, LiveCashInput } from "../live-cash";

const INPUT: LiveCashInput = {
  role: "owner",
  writable: true,
  timeZone: "America/Argentina/Mendoza",
  now: new Date("2026-12-28T14:32:00Z"),
  forgotten: false,
  session: {
    id: "s1",
    openedAt: "2026-12-28T11:10:00Z",
    openedByName: "Ana",
    openingFloatCents: 2_000_000,
    openingDifferenceCents: 200_000,
  },
  methodTotals: [
    { id: "m1", kind: "cash", name: "Efectivo", amountCents: 750_000 },
    { id: "m2", kind: "qr_wallet", name: "Mercado Pago", amountCents: 400_000 },
    { id: "m3", kind: "debit_card", name: "Débito", amountCents: 220_000 },
  ],
  breakdown: {
    cashSalesCents: 750_000,
    depositsCents: 200_000,
    expensesCents: 150_000,
    supplierPaymentsCents: 1_000_000,
    withdrawalsCents: 500_000,
    refundsCents: 0,
    expectedCashCents: 1_300_000,
  },
  movements: [
    {
      id: "v1",
      type: "expense",
      status: "registered",
      amountCents: 150_000,
      description: "Limpieza",
      supplierName: null,
      occurredAt: "2026-12-28T12:00:00Z",
      authorName: null,
      voidReason: null,
      voidedByName: null,
    },
  ],
};

describe("buildLiveCash", () => {
  it("al owner y al manager les da el esperado, su desglose y el total vendido", () => {
    for (const role of ["owner", "manager"] as const) {
      const live = buildLiveCash({ ...INPUT, role });
      expect(live).toMatchObject({
        cash: "visible",
        breakdown: INPUT.breakdown,
        totalSoldCents: 1_370_000,
        canVoid: true,
      });
    }
  });

  it("al employee no le llega nada del efectivo, aunque la lectura lo traiga", () => {
    const live = buildLiveCash({ ...INPUT, role: "employee" });

    expect(live.cash).toBe("hidden");
    expect(live.canVoid).toBe(false);
    expect(live.otherMethods).toEqual([
      { id: "m2", name: "Mercado Pago", amountCents: 400_000 },
      { id: "m3", name: "Débito", amountCents: 220_000 },
    ]);
    const sent = JSON.stringify(live);
    for (const secret of [750_000, 1_300_000, 1_370_000]) {
      expect(sent).not.toContain(String(secret));
    }
    expect(Object.keys(live)).not.toContain("breakdown");
    expect(Object.keys(live)).not.toContain("totalSoldCents");
  });

  it("si falta el desglose, el owner no ve una caja en cero: es una falla de lectura", () => {
    expect(() => buildLiveCash({ ...INPUT, breakdown: null })).toThrow();
    expect(() =>
      buildLiveCash({ ...INPUT, role: "employee", breakdown: null }),
    ).not.toThrow();
  });

  it("muestra las horas en la zona del local: 'hoy' o el día", () => {
    const live = buildLiveCash({
      ...INPUT,
      // 23:30 del 27 en Mendoza: en UTC ya es 28.
      session: { ...INPUT.session, openedAt: "2026-12-28T02:30:00Z" },
    });
    expect(live.openedAtLabel).toBe("27/12 23:30");
    expect(live.movements[0]?.occurredAtLabel).toBe("hoy 09:00");
  });

  it("otro año lleva el año", () => {
    const live = buildLiveCash({
      ...INPUT,
      session: { ...INPUT.session, openedAt: "2025-12-28T11:10:00Z" },
    });
    expect(live.openedAtLabel).toBe("28/12/2025 08:10");
  });

  it("en un comercio suspendido nadie anula", () => {
    expect(buildLiveCash({ ...INPUT, writable: false }).canVoid).toBe(false);
  });

  it("los tipos impiden leer el esperado sin mirar antes `cash`", () => {
    type Hidden = Extract<LiveCash, { cash: "hidden" }>;
    expectTypeOf<Hidden>().not.toHaveProperty("breakdown");
    expectTypeOf<Hidden>().not.toHaveProperty("totalSoldCents");
    const read = (live: LiveCash) =>
      // @ts-expect-error sin comprobar `cash`, el desglose puede no estar
      live.breakdown;
    expect(read).toBeTypeOf("function");
  });
});
