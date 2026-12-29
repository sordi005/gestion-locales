import { describe, expect, it } from "vitest";

import { MAX_CENTS } from "@/shared/lib/money";

import {
  cashFieldError,
  createSupplierSchema,
  openCashSessionSchema,
  registerMovementSchema,
  voidMovementSchema,
} from "../schemas";

const ID = "01a1660e-ac00-7000-8000-000000000000";
const SESSION_ID = "00000000-0000-4000-e300-000000000101";
const SUPPLIER_ID = "00000000-0000-4000-e100-000000000001";

const EXPENSE = {
  id: ID,
  sessionId: SESSION_ID,
  type: "expense",
  amountCents: 150000,
  description: "Artículos de limpieza",
  supplierId: null,
};

/** El campo que se marca en el formulario, o `null` si la entrada es válida. */
function movementField(overrides: object): string | null {
  const parsed = registerMovementSchema.safeParse({ ...EXPENSE, ...overrides });
  return parsed.success ? null : cashFieldError(parsed.error);
}

describe("openCashSessionSchema", () => {
  it.each([0, 1, 2_000_000, MAX_CENTS])("acepta %i centavos", (cents) => {
    expect(
      openCashSessionSchema.safeParse({ openingFloatCents: cents }).success,
    ).toBe(true);
  });

  it.each([-1, 0.5, 1.01, MAX_CENTS + 1, Number.NaN, Infinity, "2000", null])(
    "rechaza %s",
    (cents) => {
      expect(
        openCashSessionSchema.safeParse({ openingFloatCents: cents }).success,
      ).toBe(false);
    },
  );

  it("rechaza lo que no es un objeto y no deja pasar la caja que mande el navegador", () => {
    expect(openCashSessionSchema.safeParse(undefined).success).toBe(false);
    expect(
      openCashSessionSchema.parse({ openingFloatCents: 1, registerId: ID }),
    ).toStrictEqual({ openingFloatCents: 1 });
  });
});

describe("registerMovementSchema", () => {
  it("acepta un gasto y normaliza la descripción como la base", () => {
    expect(
      registerMovementSchema.parse({
        ...EXPENSE,
        description: "  Artículos \n de\u00a0 limpieza\u200b ",
      }),
    ).toStrictEqual(EXPENSE);
  });

  it.each([
    ["withdrawal", null],
    ["deposit", ""],
    ["deposit", "   "],
  ])("%s con descripción %j: es opcional y queda null", (type, description) => {
    expect(
      registerMovementSchema.parse({ ...EXPENSE, type, description }),
    ).toMatchObject({ type, description: null });
  });

  it.each([null, "", "   ", "\u200b"])(
    "un gasto con descripción %j marca la descripción",
    (description) => {
      expect(movementField({ description })).toBe("description");
    },
  );

  it.each([
    ["x".repeat(200), null],
    ["x".repeat(201), "description"],
    [` ${"x".repeat(200)} `, null],
  ])("hasta 200 caracteres ya normalizados (%#)", (description, field) => {
    expect(movementField({ description })).toBe(field);
  });

  it.each([
    [1, null],
    [MAX_CENTS, null],
    [0, "amount"],
    [-1, "amount"],
    [1.5, "amount"],
    [MAX_CENTS + 1, "amount"],
    ["100", "amount"],
  ])("monto %j → %j", (amountCents, field) => {
    expect(movementField({ amountCents })).toBe(field);
  });

  it("el pago a proveedor exige proveedor y los demás no lo admiten", () => {
    const payment = { type: "supplier_payment", description: null };
    expect(movementField({ ...payment, supplierId: SUPPLIER_ID })).toBeNull();
    expect(movementField({ ...payment, supplierId: null })).toBe("supplier");
    expect(movementField({ ...payment, supplierId: "x" })).toBe("supplier");
    expect(movementField({ supplierId: SUPPLIER_ID })).toBe("supplier");
  });

  it.each(["refund", "sale", "", null])("rechaza el tipo %j", (type) => {
    expect(movementField({ type })).toBe("type");
  });

  it("exige el id del cliente (UUID v7) y el de la sesión", () => {
    expect(movementField({ id: SESSION_ID })).toBe("id");
    expect(movementField({ id: undefined })).toBe("id");
    expect(movementField({ sessionId: "no-es-un-id" })).toBe("session");
  });
});

describe("voidMovementSchema", () => {
  it("normaliza el motivo", () => {
    expect(
      voidMovementSchema.parse({
        movementId: SESSION_ID,
        reason: " Dos  veces ",
      }),
    ).toStrictEqual({ movementId: SESSION_ID, reason: "Dos veces" });
  });

  it.each(["", "  ", "x".repeat(201), null])(
    "motivo inválido (%#)",
    (reason) => {
      const parsed = voidMovementSchema.safeParse({
        movementId: SESSION_ID,
        reason,
      });
      expect(parsed.success).toBe(false);
      if (!parsed.success) expect(cashFieldError(parsed.error)).toBe("reason");
    },
  );
});

describe("createSupplierSchema", () => {
  it("normaliza el nombre y descarta lo que no se pide", () => {
    expect(
      createSupplierSchema.parse({ name: " Distribuidora  Sur ", phone: "1" }),
    ).toStrictEqual({ name: "Distribuidora Sur" });
  });

  it.each([
    ["", false],
    [" ", false],
    ["x".repeat(120), true],
    ["x".repeat(121), false],
  ])("nombre %# → %s", (name, valid) => {
    expect(createSupplierSchema.safeParse({ name }).success).toBe(valid);
  });
});
