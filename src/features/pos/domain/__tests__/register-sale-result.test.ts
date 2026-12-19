import { describe, expect, it } from "vitest";

import { DOMAIN_ERROR_MESSAGES } from "@/shared/lib/result";

import {
  mapRegisterSaleError,
  parseRegisteredSale,
} from "../register-sale-result";

const ID = "01a1660e-ac00-7000-8000-000000000000";

/** Forma de un error de PostgREST: `details` es el DETAIL de Postgres. */
const dbError = (
  code: string,
  hint: string | null,
  details: string | null = null,
) => ({ code, hint, details, message: 'texto de la base con "Marta"' });

describe("mapRegisterSaleError", () => {
  it.each([
    ["22023", "VT-E05", '{"line_no": 2}', "VT-E05", { line_no: 2 }],
    ["22023", "PA-E06", '{"index": 0}', "PA-E06", { index: 0 }],
    ["55000", "VT-E12", '{"sale_number": 41}', "VT-E12", { sale_number: 41 }],
    [
      "22023",
      "VT-E03",
      '{"reason": "invalid_shape", "field": "quantity_milli", "line_no": 3}',
      "VT-E03",
      { reason: "invalid_shape", field: "quantity_milli", line_no: 3 },
    ],
  ] as const)(
    "%s con hint %s y detalle %s",
    (code, hint, detail, expected, details) => {
      expect(mapRegisterSaleError(dbError(code, hint, detail))).toEqual({
        code: expected,
        message: DOMAIN_ERROR_MESSAGES[expected],
        details,
      });
    },
  );

  it.each([
    ["sin detalle", null],
    ["detalle vacío", ""],
    ["detalle que no es JSON", "Key (id)=(Marta) already exists."],
    ["detalle que es una lista", "[1]"],
    ["detalle nulo en JSON", "null"],
    ["clave no permitida", '{"reference": "Marta"}'],
    ["texto libre en una clave permitida", '{"field": "Marta"}'],
    ["motivo desconocido", '{"reason": "Marta"}'],
    ["número con texto", '{"line_no": "Marta"}'],
    ["número con decimales", '{"line_no": 1.5}'],
    ["clave heredada", '{"constructor": 1, "__proto__": 2}'],
  ])("%s: el código, sin details", (_label, detail) => {
    expect(mapRegisterSaleError(dbError("22023", "VT-E04", detail))).toEqual({
      code: "VT-E04",
      message: DOMAIN_ERROR_MESSAGES["VT-E04"],
    });
  });

  it("de un detalle mezclado deja solo lo permitido", () => {
    expect(
      mapRegisterSaleError(
        dbError("22023", "PA-E07", '{"index": 1, "reference": "Marta"}'),
      ).details,
    ).toEqual({ index: 1 });
  });

  it("42501 sin código (RLS o privilegios) es VT-E14", () => {
    expect(mapRegisterSaleError(dbError("42501", null)).code).toBe("VT-E14");
  });

  it.each<[string, unknown]>([
    ["hint que no es un código", dbError("XX000", "Marta")],
    ["código de otra área", dbError("55000", "CJ-E04")],
    ["hint con espacios", dbError("22023", " VT-E05 ")],
    ["tiempo agotado", dbError("57014", null)],
    ["choque de clave", dbError("23505", null)],
    ["función inexistente", dbError("PGRST202", "Perhaps you meant Marta")],
    ["red caída", new TypeError("fetch failed: Marta")],
    ["null", null],
    ["un texto", "Marta"],
  ])("%s es VT-E13 sin details", (_label, error) => {
    expect(mapRegisterSaleError(error)).toEqual({
      code: "VT-E13",
      message: DOMAIN_ERROR_MESSAGES["VT-E13"],
    });
  });
});

describe("parseRegisteredSale", () => {
  const row = {
    id: ID,
    sale_number: 7,
    status: "completed",
    sold_at: "2026-12-18T18:57:48.192013+00:00",
    cash_session_id: "0190a000-0000-4000-8000-0000000000aa",
    total_cents: 330000,
    change_cents: 35000,
    already_registered: false,
  };

  it("arma la venta registrada", () => {
    expect(parseRegisteredSale(row, ID)).toEqual({
      id: ID,
      saleNumber: 7,
      status: "completed",
      soldAt: "2026-12-18T18:57:48.192013+00:00",
      totalCents: 330000,
      changeCents: 35000,
      alreadyRegistered: false,
    });
  });

  it("un reintento puede traer la venta ya anulada", () => {
    expect(
      parseRegisteredSale(
        { ...row, status: "voided", already_registered: true },
        ID,
      ),
    ).toMatchObject({ status: "voided", alreadyRegistered: true });
  });

  it.each<[string, unknown]>([
    ["nada", null],
    ["un texto", "ok"],
    ["sin número", { ...row, sale_number: undefined }],
    ["número cero", { ...row, sale_number: 0 }],
    ["estado desconocido", { ...row, status: "draft" }],
    ["total con decimales", { ...row, total_cents: 10.5 }],
    ["vuelto negativo", { ...row, change_cents: -1 }],
    ["hora sin zona", { ...row, sold_at: "2026-12-18T18:57:48" }],
    ["otra venta", { ...row, id: "01a1660e-ac00-7000-8000-000000000001" }],
  ])("%s no vale: null", (_label, data) => {
    expect(parseRegisteredSale(data, ID)).toBeNull();
  });
});
