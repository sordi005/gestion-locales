import { describe, expect, it } from "vitest";

import {
  cashAmountCents,
  changeCents,
  pendingCents,
} from "@/features/payments";
import type { PaymentMethod } from "@/features/payments";
import { MAX_CENTS } from "@/shared/lib/money";
import { domainError } from "@/shared/lib/result";

import {
  changePayments,
  checkoutFromPayload,
  openCheckout,
} from "../checkout-phase";
import type { CheckoutPhase, PaymentAction } from "../checkout-phase";
import type { SalePayload } from "../sale-payload";

// Spec pos-checkout-screen "Medios de pago del cobro", "Efectivo entregado y vuelto" y
// "Referencia del pago"; tabla de KB 13 §3.3.

const method = (
  id: string,
  kind: PaymentMethod["kind"],
  overrides: Partial<PaymentMethod> = {},
): PaymentMethod => ({
  id,
  name: id,
  kind,
  requiresReference: false,
  sortOrder: 1,
  isActive: true,
  ...overrides,
});
const cash = method("Efectivo", "cash");
const qr = method("Mercado Pago", "qr_wallet");
const debit = method("Débito", "debit_card");
const alias = method("Alias", "bank_transfer");
const METHODS = [cash, qr, debit, alias];

const run = (phase: CheckoutPhase, ...actions: PaymentAction[]) =>
  actions.reduce(changePayments, phase);
const open = (totalCents: number, methods = METHODS) =>
  openCheckout(totalCents, methods);
const add = (m: PaymentMethod): PaymentAction => ({
  type: "add_payment",
  method: m,
});
const amount = (index: number, amountCents: number): PaymentAction => ({
  type: "set_payment_amount",
  index,
  amountCents,
});
const received = (receivedCents: number | null): PaymentAction => ({
  type: "set_cash_received",
  receivedCents,
});
const bill = (amountCents: number): PaymentAction => ({
  type: "add_bill",
  amountCents,
});

describe("ejemplos de KB 13 §3.3", () => {
  it.each<[string, number, PaymentAction[], number, number]>([
    ["todo en efectivo", 350_000, [received(500_000)], 350_000, 150_000],
    [
      "mitad Mercado Pago y mitad efectivo",
      800_000,
      [add(qr), amount(0, 400_000), received(500_000)],
      400_000,
      100_000,
    ],
    [
      "tres medios",
      1_200_000,
      [add(debit), amount(0, 500_000), add(alias), amount(1, 500_000)],
      200_000,
      0,
    ],
  ])("%s", (_name, total, actions, inCash, change) => {
    const { checkout, error } = run(open(total), ...actions);
    expect(error).toBeNull();
    expect(cashAmountCents(checkout)).toBe(inCash);
    expect(changeCents(checkout)).toBe(change);
    expect(pendingCents(checkout)).toBe(0);
  });

  it("un medio no puede superar lo pendiente: PA-E02 y el pago no cambia", () => {
    const before = run(open(200_000), add(alias));
    const after = run(before, amount(0, 250_000));
    expect(after.checkout).toBe(before.checkout);
    expect(after.error).toMatchObject({
      code: "PA-E02",
      details: { index: 0 },
    });
  });
});

describe("medios", () => {
  it("arranca todo en efectivo; un medio nuevo toma lo que falta", () => {
    const phase = open(800_000);
    expect(cashAmountCents(phase.checkout)).toBe(800_000);
    const added = run(phase, add(qr));
    expect(added.checkout.nonCash[0]?.amountCents).toBe(800_000);
    expect(cashAmountCents(added.checkout)).toBe(0);
  });

  it("sin efectivo activo arranca todo pendiente", () => {
    const phase = open(800_000, [qr, { ...cash, isActive: false }]);
    expect(phase.checkout.cash).toBeNull();
    expect(pendingCents(phase.checkout)).toBe(800_000);
  });

  it("elegir efectivo cuando ya está no es un error", () => {
    const phase = open(800_000);
    expect(run(phase, add(cash))).toBe(phase);
  });

  it("si el efectivo se activó con el cobro abierto, se puede sumar", () => {
    const phase = run(open(800_000, [qr]), add(cash));
    expect(cashAmountCents(phase.checkout)).toBe(800_000);
  });

  it("con todo cubierto, otro medio no entra: PA-E07", () => {
    const phase = run(open(800_000), add(qr), add(debit));
    expect(phase.checkout.nonCash).toHaveLength(1);
    expect(phase.error?.code).toBe("PA-E07");
  });

  it("quitar un medio devuelve su parte al efectivo", () => {
    const phase = run(open(800_000), add(qr), {
      type: "remove_payment",
      index: 0,
    });
    expect(cashAmountCents(phase.checkout)).toBe(800_000);
  });

  it("un cambio que entra borra el error anterior", () => {
    const phase = run(
      open(200_000),
      add(alias),
      amount(0, 250_000),
      amount(0, 100_000),
    );
    expect(phase.error).toBeNull();
  });

  it("un toque repetido sobre un pago que ya no está no hace nada", () => {
    const phase = run(open(800_000), add(qr), {
      type: "remove_payment",
      index: 0,
    });
    for (const action of [
      { type: "remove_payment", index: 0 },
      amount(0, 100),
      { type: "set_payment_reference", index: 0, reference: "1" },
    ] as const) {
      expect(run(phase, action)).toBe(phase);
    }
  });
});

describe("efectivo", () => {
  it("los billetes suman (P2)", () => {
    const { checkout } = run(open(1_150_000), bill(1_000_000), bill(200_000));
    expect(checkout.cash?.receivedCents).toBe(1_200_000);
    expect(changeCents(checkout)).toBe(50_000);
  });

  it("un billete suma a lo escrito y 'Borrar' vuelve a justo", () => {
    const phase = run(open(350_000), received(100_000), bill(200_000));
    expect(phase.checkout.cash?.receivedCents).toBe(300_000);
    expect(changeCents(phase.checkout)).toBeNull();
    expect(changeCents(run(phase, received(null)).checkout)).toBe(0);
  });

  it("sin efectivo, o si la suma no entra en rango, no cambia nada", () => {
    const noCash = open(350_000, [qr]);
    expect(run(noCash, bill(100_000))).toBe(noCash);
    expect(run(noCash, received(100_000))).toBe(noCash);
    const full = run(open(350_000), received(MAX_CENTS));
    expect(run(full, bill(100_000))).toBe(full);
  });
});

describe("referencia y errores de confirmar", () => {
  it("se guarda recortada; una de más de 100 caracteres no entra", () => {
    const phase = run(open(800_000), add(qr), {
      type: "set_payment_reference",
      index: 0,
      reference: " 123 ",
    });
    expect(phase.checkout.nonCash[0]?.reference).toBe("123");
    expect(
      run(phase, {
        type: "set_payment_reference",
        index: 0,
        reference: "x".repeat(101),
      }),
    ).toBe(phase);
  });

  it("un rechazo al confirmar deja los pagos y señala cuál", () => {
    const phase = run(open(800_000), add(qr));
    const error = domainError("PA-E06", { index: 0 });
    const after = run(phase, { type: "confirm_rejected", error });
    expect(after.checkout).toBe(phase.checkout);
    expect(after.error).toBe(error);
  });
});

describe("checkoutFromPayload (retomar después de recargar)", () => {
  const payload: SalePayload = {
    version: 1,
    id: "01a1660e-ac00-7000-8000-000000000000",
    cash_session_id: "0190a000-0000-4000-8000-0000000000aa",
    sold_at: "2026-12-29T15:00:00.000Z",
    total_cents: 800_000,
    items: [],
    payments: [
      {
        payment_method_id: "Mercado Pago",
        method_kind: "qr_wallet",
        amount_cents: 400_000,
        reference: "77",
      },
      {
        payment_method_id: "Efectivo",
        method_kind: "cash",
        amount_cents: 400_000,
        cash_received_cents: 500_000,
      },
    ],
  };

  it("arma los mismos pagos, en el mismo orden", () => {
    const checkout = checkoutFromPayload(payload, METHODS);
    expect(checkout.nonCash).toEqual([
      {
        methodId: "Mercado Pago",
        methodName: "Mercado Pago",
        kind: "qr_wallet",
        requiresReference: false,
        amountCents: 400_000,
        reference: "77",
      },
    ]);
    expect(changeCents(checkout)).toBe(100_000);
  });

  it("un medio que ya no está activo sigue en su lugar, sin nombre que mostrar", () => {
    const checkout = checkoutFromPayload(payload, [cash]);
    expect(checkout.nonCash).toHaveLength(1);
    expect(checkout.nonCash[0]).toMatchObject({
      methodId: "Mercado Pago",
      methodName: "",
    });
  });

  it("sin pago en efectivo, el efectivo activo queda disponible por el resto", () => {
    const [first] = payload.payments;
    if (first === undefined) throw new Error("setup");
    const onlyQr = {
      ...payload,
      total_cents: 400_000,
      payments: [first],
    };
    const { cash: inCash } = checkoutFromPayload(onlyQr, METHODS);
    expect(inCash).toEqual({
      methodId: "Efectivo",
      methodName: "Efectivo",
      receivedCents: null,
    });
  });
});
