import { describe, expect, it } from "vitest";

import { isErr, isOk } from "@/shared/lib/result";

import {
  cashBreakdown,
  cashDifferenceCents,
  countDetailTotalCents,
  expectedCashCents,
  openingDifferenceCents,
  requiresDifferenceNote,
  type CashMovementInput,
  type CashPaymentInput,
} from "../cash";

// Turno de ejemplo de KB 13 §6.2 (el mismo que prueba pgTAP en 080 y 081).
const exampleShift = {
  openingFloatCents: 2_000_000,
  payments: [
    // $3.500 en efectivo (recibidos $5.000: cuenta lo aplicado, no lo recibido).
    { methodKind: "cash", status: "confirmed", amountCents: 350_000 },
    // Venta combinada: $4.000 en efectivo y $4.000 por Mercado Pago.
    { methodKind: "cash", status: "confirmed", amountCents: 400_000 },
    { methodKind: "qr_wallet", status: "confirmed", amountCents: 400_000 },
    // Venta en efectivo anulada: no cuenta.
    { methodKind: "cash", status: "voided", amountCents: 180_000 },
    { methodKind: "debit_card", status: "confirmed", amountCents: 220_000 },
    { methodKind: "bank_transfer", status: "confirmed", amountCents: 600_000 },
  ] satisfies CashPaymentInput[],
  movements: [
    { type: "deposit", status: "registered", amountCents: 200_000 },
    { type: "expense", status: "registered", amountCents: 150_000 },
    { type: "supplier_payment", status: "registered", amountCents: 1_000_000 },
    { type: "withdrawal", status: "registered", amountCents: 500_000 },
  ] satisfies CashMovementInput[],
};

describe("cashBreakdown y expectedCashCents (RN-CJ-06)", () => {
  it("el turno de KB 13 §6.2 da esperado $13.000 y, contando $12.700, diferencia −$300", () => {
    const breakdown = cashBreakdown(exampleShift);

    expect(breakdown).toStrictEqual({
      cashSalesCents: 750_000,
      depositsCents: 200_000,
      expensesCents: 150_000,
      supplierPaymentsCents: 1_000_000,
      withdrawalsCents: 500_000,
      refundsCents: 0,
      expectedCashCents: 1_300_000,
    });
    expect(expectedCashCents(exampleShift)).toBe(1_300_000);
    expect(cashDifferenceCents(1_270_000, 1_300_000)).toBe(-30_000);
  });

  it("solo suman los pagos en efectivo confirmados", () => {
    const payments: CashPaymentInput[] = [
      { methodKind: "cash", status: "voided", amountCents: 1_000 },
      { methodKind: "debit_card", status: "confirmed", amountCents: 2_000 },
      { methodKind: "credit_card", status: "confirmed", amountCents: 3_000 },
      { methodKind: "other", status: "confirmed", amountCents: 4_000 },
      { methodKind: "cash", status: "confirmed", amountCents: 500 },
    ];

    expect(
      cashBreakdown({ openingFloatCents: 0, payments, movements: [] })
        .cashSalesCents,
    ).toBe(500);
  });

  it.each<[CashMovementInput["type"], number]>([
    ["deposit", 10_000 + 1_000],
    ["expense", 10_000 - 1_000],
    ["supplier_payment", 10_000 - 1_000],
    ["withdrawal", 10_000 - 1_000],
    ["refund", 10_000 - 1_000],
  ])(
    "un movimiento %s registrado mueve el esperado con su signo",
    (type, expected) => {
      expect(
        expectedCashCents({
          openingFloatCents: 10_000,
          payments: [],
          movements: [{ type, status: "registered", amountCents: 1_000 }],
        }),
      ).toBe(expected);
    },
  );

  it("un movimiento anulado no cuenta", () => {
    const movements: CashMovementInput[] = exampleShift.movements.map((m) =>
      m.type === "expense" ? { ...m, status: "voided" } : m,
    );

    const breakdown = cashBreakdown({ ...exampleShift, movements });

    expect(breakdown.expensesCents).toBe(0);
    expect(breakdown.expectedCashCents).toBe(1_450_000);
  });

  it("una sesión sin actividad espera el monto inicial", () => {
    expect(
      cashBreakdown({
        openingFloatCents: 500_000,
        payments: [],
        movements: [],
      }),
    ).toStrictEqual({
      cashSalesCents: 0,
      depositsCents: 0,
      expensesCents: 0,
      supplierPaymentsCents: 0,
      withdrawalsCents: 0,
      refundsCents: 0,
      expectedCashCents: 500_000,
    });
  });

  it("el esperado puede ser negativo (un retiro mayor que lo registrado)", () => {
    const expected = expectedCashCents({
      openingFloatCents: 100_000,
      payments: [],
      movements: [
        { type: "withdrawal", status: "registered", amountCents: 150_000 },
      ],
    });

    expect(expected).toBe(-50_000);
    expect(cashDifferenceCents(0, expected)).toBe(50_000);
  });

  it("un monto que no es un entero de centavos es un error de programación", () => {
    expect(() =>
      expectedCashCents({
        openingFloatCents: 0.5,
        payments: [],
        movements: [],
      }),
    ).toThrow(RangeError);
  });
});

describe("requiresDifferenceNote (RN-CJ-09, DD-38)", () => {
  it.each<[number, number, boolean]>([
    [0, 0, false],
    [-1, 0, true],
    [1, 0, true],
    [-50_000, 50_000, false],
    [50_000, 50_000, false],
    [-50_001, 50_000, true],
    [50_001, 50_000, true],
  ])(
    "diferencia %i con tolerancia %i → nota: %s",
    (difference, tolerance, expected) => {
      expect(requiresDifferenceNote(difference, tolerance)).toBe(expected);
    },
  );

  it("una tolerancia negativa es un error de programación", () => {
    expect(() => requiresDifferenceNote(0, -1)).toThrow(RangeError);
  });
});

describe("openingDifferenceCents (diferencia entre turnos, RN-CJ-03)", () => {
  it("con un cierre contado anterior, es lo abierto menos lo contado", () => {
    expect(
      openingDifferenceCents(1_250_000, {
        closeKind: "counted",
        countedCashCents: 1_270_000,
      }),
    ).toBe(-20_000);
  });

  it("sin cierre anterior, o si fue forzado, no hay diferencia (null)", () => {
    expect(openingDifferenceCents(1_000_000, null)).toBeNull();
    expect(
      openingDifferenceCents(1_000_000, {
        closeKind: "forced",
        countedCashCents: null,
      }),
    ).toBeNull();
  });
});

describe("countDetailTotalCents (detalle de billetes, D8)", () => {
  it("suma billetes y lo suelto: 12 de $1.000 + $700 = $12.700", () => {
    const total = countDetailTotalCents({
      denominations: [{ valueCents: 100_000, quantity: 12 }],
      looseCents: 70_000,
    });

    expect(isOk(total) && total.value).toBe(1_270_000);
  });

  it("sin billetes ni suelto da 0", () => {
    const total = countDetailTotalCents({ denominations: [] });

    expect(isOk(total) && total.value).toBe(0);
  });

  it.each([
    [
      "una cantidad negativa",
      { denominations: [{ valueCents: 100_000, quantity: -1 }] },
      "invalid_quantity",
    ],
    [
      "una cantidad fraccionaria",
      { denominations: [{ valueCents: 100_000, quantity: 1.5 }] },
      "invalid_quantity",
    ],
    [
      "un billete de $0",
      { denominations: [{ valueCents: 0, quantity: 1 }] },
      "invalid_denomination",
    ],
    [
      "un suelto negativo",
      { denominations: [], looseCents: -1 },
      "invalid_loose",
    ],
  ] as const)("rechaza %s", (_label, detail, reason) => {
    const total = countDetailTotalCents(detail);

    expect(isErr(total) && total.error).toBe(reason);
  });

  it("rechaza un total fuera de numeric(14,2)", () => {
    const total = countDetailTotalCents({
      denominations: [{ valueCents: 99_999_999_999_999, quantity: 2 }],
    });

    expect(isErr(total) && total.error).toBe("out_of_range");
  });
});
