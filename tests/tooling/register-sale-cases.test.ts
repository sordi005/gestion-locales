import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseRegisterSaleCases } from "./register-sale-cases";

// C-16, tarea 3.4: las reglas de la venta están escritas en TypeScript
// (`checkSalePayload`) y en SQL (`register_sale`). La tabla de casos está copiada
// literal en los dos tests: si difieren, una de las dos dejó de probar lo mismo.

const VITEST_FILE = new URL(
  "../../src/features/pos/domain/__tests__/register-sale-cases.test.ts",
  import.meta.url,
);
const PGTAP_FILE = new URL(
  "../../supabase/tests/074-register-sale.test.sql",
  import.meta.url,
);

describe("parser de la tabla de casos", () => {
  it("lee filas con coma o punto y coma final, y con CRLF", () => {
    const text = [
      "-- register-sale-cases:start",
      "  ('a b', 100, 'unit 1000 100', 'cash 100 100', 'ok', ''),",
      "  ('c', 0, '', '', 'VT-E02', 'line_no=1');",
      "-- register-sale-cases:end",
    ].join("\r\n");
    expect(parseRegisterSaleCases(text)).toEqual([
      {
        label: "a b",
        totalCents: 100,
        items: "unit 1000 100",
        payments: "cash 100 100",
        code: "ok",
        detail: "",
      },
      {
        label: "c",
        totalCents: 0,
        items: "",
        payments: "",
        code: "VT-E02",
        detail: "line_no=1",
      },
    ]);
  });

  it("falla sin marcas o con una fila rara", () => {
    expect(() => parseRegisterSaleCases("nada")).toThrow(/marcas/);
    expect(() =>
      parseRegisterSaleCases(
        "-- register-sale-cases:start\nbasura\n-- register-sale-cases:end",
      ),
    ).toThrow(/formato/);
  });
});

describe("tabla de casos de la venta: Vitest y pgTAP son idénticas", () => {
  const vitestRows = parseRegisterSaleCases(readFileSync(VITEST_FILE, "utf8"));
  const sqlRows = parseRegisterSaleCases(readFileSync(PGTAP_FILE, "utf8"));

  it("coinciden fila por fila (orden y contenido)", () => {
    expect(vitestRows).toEqual(sqlRows);
  });

  it("cubren cada código que se puede decidir con el payload y los medios", () => {
    expect([...new Set(sqlRows.map((row) => row.code))].sort()).toEqual([
      "PA-E01",
      "PA-E02",
      "PA-E03",
      "PA-E04",
      "PA-E05",
      "PA-E06",
      "PA-E07",
      "VT-E02",
      "VT-E03",
      "VT-E04",
      "VT-E07",
      "ok",
    ]);
  });
});
