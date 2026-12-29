import { describe, expect, it } from "vitest";

import { mapCashError } from "../cash-errors";

// Errores copiados de la base local (2026-12-28), como los entrega PostgREST.
const SESSION_ID = "00000000-0000-4000-e300-000000000101";
const error = (
  code: string,
  message: string,
  hint: string | null = null,
  details: string | null = null,
) => ({ code, message, hint, details });

const check = (table: string, name: string) =>
  error(
    "23514",
    `new row for relation "${table}" violates check constraint "${name}"`,
  );

const ALREADY_OPEN = error(
  "55000",
  "Ya hay una caja abierta: seguí vendiendo en esa",
  "CJ-E01",
  SESSION_ID,
);

describe("mapCashError", () => {
  it.each([
    ["caja abierta", ALREADY_OPEN, "CJ-E01"],
    [
      "caja olvidada",
      error("55000", "Hay una caja abierta desde…", "CJ-E02", SESSION_ID),
      "CJ-E02",
    ],
    [
      "monto inicial",
      error("22023", "El monto inicial no es válido…", "CJ-E03"),
      "CJ-E03",
    ],
    [
      "caja cerrada",
      error("55000", "La caja no está abierta…", "CJ-E04"),
      "CJ-E04",
    ],
    [
      "RLS",
      error(
        "42501",
        'new row violates row-level security policy for table "cash_movements"',
      ),
      "CJ-E07",
    ],
    ["caja que no se ve", error("P0002", "La caja no existe"), "CJ-E07"],
    [
      "proveedor de otro comercio",
      error(
        "23503",
        'insert or update on table "cash_movements" violates foreign key constraint "cash_movements_supplier_fkey"',
        null,
        'Key is not present in table "suppliers".',
      ),
      "CJ-E06",
    ],
    [
      "id de otro comercio",
      error(
        "23505",
        'duplicate key value violates unique constraint "cash_movements_pkey"',
      ),
      "CJ-E06",
    ],
    [
      "monto inicial (CHECK)",
      check("cash_sessions", "cash_sessions_opening_float_check"),
      "CJ-E03",
    ],
  ])("%s", (_label, input, code) => {
    expect(mapCashError(input).code).toBe(code);
  });

  it.each([
    "cash_movements_expense_description_check",
    "cash_movements_supplier_payment_supplier_check",
    "cash_movements_amount_check",
    "cash_movements_description_length_check",
    "cash_movements_refund_sale_check",
    "cash_movements_type_check",
    "cash_movements_supplier_only_in_payment_check",
    "cash_movements_void_reason_length_check",
  ])("%s → CJ-E06", (name) => {
    expect(mapCashError(check("cash_movements", name)).code).toBe("CJ-E06");
  });

  it.each([
    ["timeout", error("57014", "canceling statement due to statement timeout")],
    ["CHECK de otra tabla", check("sales", "sales_total_check")],
    ["hint de otra área", error("55000", "x", "VT-E06")],
    ["caja desactivada", error("55000", "La caja está desactivada")],
    ["fetch failed", new TypeError("fetch failed")],
    ["null", null],
    ["undefined", undefined],
    ["texto", "CJ-E04"],
    ["número", 42501],
    ["código no textual", { code: 42501, hint: 7 }],
  ])("lo desconocido es 'no sé si se guardó': %s", (_label, input) => {
    expect(mapCashError(input).code).toBe("CJ-E10");
  });

  it("no deja pasar texto de la base", () => {
    expect(JSON.stringify(mapCashError(ALREADY_OPEN))).not.toContain(
      SESSION_ID,
    );
  });
});
