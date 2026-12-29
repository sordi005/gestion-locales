import { describe, expect, it } from "vitest";

import { CASH_MOVEMENT_TYPES } from "../cash";
import { MOVEMENT_LABELS, isCashIn, isSameMovement } from "../movements";

const MOVEMENT = {
  sessionId: "s1",
  type: "expense",
  amountCents: 500_000,
  description: "Pan",
  supplierId: null,
} as const;

describe("movimientos", () => {
  it("solo el aporte suma", () => {
    expect(CASH_MOVEMENT_TYPES.filter(isCashIn)).toEqual(["deposit"]);
  });

  it("todos los tipos tienen nombre", () => {
    expect(CASH_MOVEMENT_TYPES.map((type) => MOVEMENT_LABELS[type])).toEqual([
      "Gasto",
      "Pago a proveedor",
      "Retiro",
      "Aporte",
      "Devolución",
    ]);
  });
});

describe("isSameMovement: ¿el id guardado es un reintento de lo mismo?", () => {
  it("con los mismos datos, sí", () => {
    expect(isSameMovement(MOVEMENT, { ...MOVEMENT })).toBe(true);
  });

  it.each([
    { amountCents: 600_000 },
    { sessionId: "s2" },
    { type: "withdrawal" as const },
    { description: "Leche" },
    { description: null },
    { supplierId: "p1" },
  ])("con otro dato, no: %j", (change) => {
    expect(isSameMovement(MOVEMENT, { ...MOVEMENT, ...change })).toBe(false);
  });
});
