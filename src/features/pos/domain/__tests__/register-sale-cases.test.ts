import { describe, expect, it } from "vitest";

import type { PaymentMethod } from "@/features/payments";

import { parseRegisterSaleCases } from "../../../../../tests/tooling/register-sale-cases";
import { checkSalePayload } from "../sale-payload";
import type { SalePayload } from "../sale-payload";

// C-16, D1: la misma tabla corre acá contra `checkSalePayload` y en el pgTAP 074 contra
// `register_sale`. Las filas son copia literal (mismo formato que el SQL); la igualdad la
// controla `tests/tooling/register-sale-cases.test.ts`. Un caso nuevo va en los dos.
const CASES = parseRegisterSaleCases(`
-- register-sale-cases:start
  ('venta combinada', 330000, 'unit 2000 150000; manual 1000 30000', 'qr 165000 123456789; cash 165000 200000', 'ok', ''),
  ('kilo y medio con redondeo', 2999, 'kg 1500 1999', 'cash 2999 3000', 'ok', ''),
  ('fiado sin referencia', 150000, 'unit 1000 150000', 'other 150000 -', 'ok', ''),
  ('sin líneas', 0, '', 'cash 100 100', 'VT-E02', ''),
  ('cantidad cero', 0, 'unit 0 150000', 'cash 100 100', 'VT-E03', 'line_no=1'),
  ('cantidad negativa en la segunda línea', 120000, 'unit 1000 150000; manual -1000 30000', 'cash 120000 120000', 'VT-E03', 'line_no=2'),
  ('ítem manual fraccionado', 45000, 'manual 1500 30000', 'cash 45000 45000', 'VT-E03', 'line_no=1'),
  ('producto a precio cero', 30000, 'unit 1000 0; manual 1000 30000', 'cash 30000 30000', 'VT-E04', 'line_no=1'),
  ('ítem manual a precio cero', 150000, 'unit 1000 150000; manual 1000 0', 'cash 150000 150000', 'VT-E04', 'line_no=2'),
  ('ítem manual sin descripción', 30000, 'blank 1000 30000', 'cash 30000 30000', 'VT-E04', 'line_no=1'),
  ('línea fuera de rango', 100, 'manual 1000 30000; kg 999999999999 99999999999999', 'cash 100 100', 'VT-E03', 'line_no=2'),
  ('suma fuera de rango', 100, 'unit 1000 99999999999999; manual 1000 1', 'cash 100 100', 'VT-E03', ''),
  ('total que redondea a cero', 0, 'kg 4 100', 'cash 100 100', 'VT-E03', ''),
  ('total manipulado con sus pagos', 300000, 'unit 2000 150000; manual 1000 30000', 'cash 300000 300000', 'VT-E07', ''),
  ('total con un centavo de más', 150001, 'unit 1000 150000', 'cash 150001 150001', 'VT-E07', ''),
  ('sin pagos', 150000, 'unit 1000 150000', '', 'PA-E01', ''),
  ('pagos que no alcanzan', 150000, 'unit 1000 150000', 'debit 100000 -; cash 40000 40000', 'PA-E01', ''),
  ('efectivo aplicado de más', 150000, 'unit 1000 150000', 'cash 200000 200000', 'PA-E01', ''),
  ('débito mayor que el total', 150000, 'unit 1000 150000', 'debit 200000 -', 'PA-E02', ''),
  ('recibido menor que el efectivo', 150000, 'unit 1000 150000', 'debit 50000 -; cash 100000 90000', 'PA-E03', 'index=1'),
  ('dos pagos en efectivo', 150000, 'unit 1000 150000', 'cash 100000 100000; cash 50000 50000', 'PA-E04', ''),
  ('medio inactivo', 150000, 'unit 1000 150000', 'off 150000 -', 'PA-E05', 'index=0'),
  ('medio de otro comercio', 150000, 'unit 1000 150000', 'cash 100000 100000; foreign 50000 -', 'PA-E05', 'index=1'),
  ('medio declarado con otro tipo', 150000, 'unit 1000 150000', 'badkind 150000 1', 'PA-E05', 'index=0'),
  ('falta la referencia', 150000, 'unit 1000 150000', 'cash 100000 100000; qr 50000 -', 'PA-E06', 'index=1'),
  ('pago en cero', 150000, 'unit 1000 150000', 'debit 0 -; cash 150000 150000', 'PA-E07', 'index=0'),
  ('pago negativo', 150000, 'unit 1000 150000', 'cash 200000 200000; debit -50000 -', 'PA-E07', 'index=1'),
  ('dos problemas: total y medio', 100, 'unit 1000 150000', 'off 100 -', 'VT-E07', ''),
  ('dos problemas: precio en la 1 y cantidad en la 2', 100, 'unit 1000 0; manual 0 30000', 'cash 100 100', 'VT-E03', 'line_no=2'),
  ('dos problemas: monto en el 0 y medio en el 1', 150000, 'unit 1000 150000', 'debit 0 -; off 150000 -', 'PA-E05', 'index=1'),
  ('dos problemas: dos efectivos y débito de más', 150000, 'unit 1000 150000', 'cash 100 100; cash 100 100; debit 200000 -', 'PA-E04', ''),
  ('dos problemas: referencia y suma', 150000, 'unit 1000 150000', 'qr 100000 -', 'PA-E01', ''),
  ('dos problemas: recibido y referencia', 150000, 'unit 1000 150000', 'cash 50000 100; qr 100000 -', 'PA-E06', 'index=1');
-- register-sale-cases:end
`);

const method = (
  n: number,
  kind: PaymentMethod["kind"],
  overrides: Partial<PaymentMethod> = {},
): PaymentMethod => ({
  id: `0190a000-0000-4000-8000-0000000000c${n}`,
  name: `Medio ${n}`,
  kind,
  requiresReference: false,
  sortOrder: n,
  isActive: true,
  ...overrides,
});

const CASH = method(1, "cash");
const QR = method(2, "qr_wallet", { requiresReference: true });
const DEBIT = method(3, "debit_card");
const OTHER = method(4, "other");
const OFF = method(5, "other", { isActive: false });
const FOREIGN = method(6, "debit_card");
/** Los del comercio: el ajeno no está, como tampoco lo ve la RPC. */
const METHODS = [CASH, QR, DEBIT, OTHER, OFF];

const NON_CASH: Readonly<
  Record<string, { id: string; kind: Exclude<PaymentMethod["kind"], "cash"> }>
> = {
  qr: { id: QR.id, kind: "qr_wallet" },
  debit: { id: DEBIT.id, kind: "debit_card" },
  other: { id: OTHER.id, kind: "other" },
  off: { id: OFF.id, kind: "other" },
  foreign: { id: FOREIGN.id, kind: "debit_card" },
  badkind: { id: DEBIT.id, kind: "qr_wallet" },
};

function words(text: string): string[][] {
  if (text === "") return [];
  return text.split(";").map((part) => part.trim().split(/\s+/));
}

function toItem(
  [ref = "", quantity, price]: string[],
  index: number,
): SalePayload["items"][number] {
  const base = {
    line_no: index + 1,
    quantity_milli: Number(quantity),
    unit_price_cents: Number(price),
  };
  return ref === "manual" || ref === "blank"
    ? {
        ...base,
        item_type: "manual",
        description: ref === "manual" ? "Fotocopias" : "   ",
      }
    : {
        ...base,
        item_type: "product",
        product_id: "0190a000-0000-4000-8000-0000000000b1",
        price_source: "catalog",
      };
}

function toPayment([
  ref = "",
  amount,
  extra = "-",
]: string[]): SalePayload["payments"][number] {
  if (ref === "cash") {
    return {
      payment_method_id: CASH.id,
      method_kind: "cash",
      amount_cents: Number(amount),
      cash_received_cents: Number(extra),
    };
  }
  const found = NON_CASH[ref];
  if (found === undefined) throw new Error(`Medio desconocido: ${ref}`);
  return {
    payment_method_id: found.id,
    method_kind: found.kind,
    amount_cents: Number(amount),
    reference: extra === "-" ? null : extra,
  };
}

describe("checkSalePayload con la tabla que comparte con register_sale", () => {
  it.each(CASES)("$label → $code", (row) => {
    const result = checkSalePayload(
      {
        version: 1,
        id: "01a1660e-ac00-7000-8000-000000000000",
        cash_session_id: "0190a000-0000-4000-8000-0000000000aa",
        sold_at: "2026-12-18T15:00:00.000Z",
        total_cents: row.totalCents,
        items: words(row.items).map(toItem),
        payments: words(row.payments).map(toPayment),
      },
      METHODS,
    );

    const details = result.ok ? {} : (result.error.details ?? {});
    const detail =
      details.line_no !== undefined
        ? `line_no=${details.line_no}`
        : details.index !== undefined
          ? `index=${details.index}`
          : "";
    expect({ code: result.ok ? "ok" : result.error.code, detail }).toEqual({
      code: row.code,
      detail: row.detail,
    });
  });
});
