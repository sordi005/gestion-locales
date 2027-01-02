import { describe, expect, it } from "vitest";

import { startCheckout } from "@/features/payments";
import type { PaymentMethod } from "@/features/payments";
import { normalizeBarcode } from "@/shared/lib/barcode";
import { domainError, err, ok } from "@/shared/lib/result";
import type { DomainErrorCode, DomainErrorDetails } from "@/shared/lib/result";
import type { Scan } from "@/shared/lib/scanner/scan-result";

import { openCart } from "../cart";
import type { CartProduct } from "../cart";
import type { RegisteredSale } from "../register-sale-result";
import { buildSalePayload } from "../sale-payload";
import type { SalePayload } from "../sale-payload";
import { createSaleState, saleReducer, saleSubmission } from "../sale-state";
import type { SaleAction, SaleState } from "../sale-state";
import type { SubmissionAnswer } from "../submission";

// Specs pos-checkout-screen (entrar, volver, lecturas, resumen), pos-sale-submission y
// pos-cart-storage ("El id de la venta se conserva"). Design D1 a D8 de C-20.

const SALE_ID = "01a1660e-ac00-7000-8000-000000000000";
const NEXT_ID = "01a1660e-ac00-7000-8000-000000000001";
const THIRD_ID = "01a1660e-ac00-7000-8000-000000000002";
const CASH_SESSION = "0190a000-0000-4000-8000-0000000000aa";
const NEW_CASH_SESSION = "0190a000-0000-4000-8000-0000000000ab";
const NOW = new Date(Date.UTC(2026, 11, 29, 15, 0, 0));

const cash: PaymentMethod = {
  id: "0190a000-0000-4000-8000-0000000000c1",
  name: "Efectivo",
  kind: "cash",
  requiresReference: false,
  sortOrder: 1,
  isActive: true,
};
const libreta: PaymentMethod = {
  ...cash,
  id: "0190a000-0000-4000-8000-0000000000c2",
  name: "Fiado",
  kind: "other",
  sortOrder: 2,
};
const METHODS = [cash, libreta];

const product = (n: number, salePriceCents = 150_000): CartProduct => ({
  id: `0190a000-0000-4000-8000-0000000000d${n}`,
  name: `Producto ${n}`,
  unit: "unit",
  status: "active",
  salePriceCents,
});
const offer = (p: CartProduct, forSale?: string): SaleAction => ({
  type: "offer_product",
  product: p,
  multiplier: null,
  scan: null,
  ...(forSale !== undefined && { forSale }),
});
function scanOf(code: string): Scan {
  const result = normalizeBarcode(code);
  if (!result.ok) throw new Error("setup");
  const { norm } = result.value;
  return {
    norm,
    key: norm,
    raw: code,
    source: "camera",
    multiplier: null,
    warnings: [],
  };
}

const run = (state: SaleState, ...actions: SaleAction[]): SaleState =>
  actions.reduce(saleReducer, state);
const CHECKOUT: SaleAction = { type: "checkout", methods: METHODS };
const PAY_LIBRETA: SaleAction = { type: "add_payment", method: libreta };

const inCart = () =>
  run(createSaleState(openCart(SALE_ID)), offer(product(1)), offer(product(2)));
const inCheckout = () => run(inCart(), CHECKOUT);

function payloadOf(state: SaleState): SalePayload {
  if (state.phase.kind !== "checkout") throw new Error(state.phase.kind);
  const built = buildSalePayload({
    cart: state.cart,
    checkout: state.phase.checkout,
    methods: METHODS,
    cashSessionId: CASH_SESSION,
    now: NOW,
  });
  if (!built.ok) throw new Error(built.error.code);
  return built.value;
}
const send = (state: SaleState) =>
  run(state, { type: "send", payload: payloadOf(state) });
const sending = () => send(inCheckout());

function submissionOf(state: SaleState) {
  if (state.phase.kind !== "submitting") throw new Error(state.phase.kind);
  return state.phase.submission;
}
/** Contesta el envío en curso, o el que se diga. */
function answer(
  state: SaleState,
  result: SubmissionAnswer,
  sent: {
    readonly attempt: number;
    readonly payload: SalePayload;
  } = submissionOf(state),
): SaleState {
  return run(state, {
    type: "submission_answered",
    attempt: sent.attempt,
    payload: sent.payload,
    answer: result,
    methods: METHODS,
    nextSaleId: NEXT_ID,
  });
}
const rejection = (code: DomainErrorCode, details?: DomainErrorDetails) =>
  err(domainError(code, details));
const registered = (overrides: Partial<RegisteredSale> = {}) =>
  ok<RegisteredSale>({
    id: SALE_ID,
    saleNumber: 123,
    status: "completed",
    soldAt: "2026-12-29T15:00:00+00:00",
    totalCents: 300_000,
    changeCents: 0,
    alreadyRegistered: false,
    ...overrides,
  });

describe("entrar al cobro y volver", () => {
  it("abre el cobro con todo en efectivo y sin tocar el carrito", () => {
    const before = inCart();
    const state = run(before, CHECKOUT);
    expect(state.phase).toMatchObject({
      kind: "checkout",
      checkout: startCheckout(300_000, METHODS),
      error: null,
    });
    expect(state.cart).toBe(before.cart);
  });

  it("volver descarta los pagos y deja las líneas y el id", () => {
    const paying = run(inCheckout(), PAY_LIBRETA);
    const back = run(paying, { type: "back_to_cart" });
    expect(back.phase).toEqual({ kind: "cart" });
    expect(back.cart).toBe(paying.cart);
    const again = run(back, CHECKOUT);
    expect(again.phase).toMatchObject({ checkout: { nonCash: [] } });
  });

  it("un paso atrás quita el último pago, y sin pagos vuelve al carrito", () => {
    const paying = run(inCheckout(), PAY_LIBRETA);
    const once = run(paying, { type: "step_back" });
    expect(once.phase).toMatchObject({
      kind: "checkout",
      checkout: { nonCash: [] },
    });
    const twice = run(once, { type: "step_back" });
    expect(twice.phase).toEqual({ kind: "cart" });
    expect(twice.cart).toBe(paying.cart);
    expect(run(twice, { type: "step_back" })).toBe(twice);
  });

  it("un paso atrás con la ayuda abierta solo la cierra", () => {
    const asking = run(inCheckout(), { type: "ask", what: "help" });
    expect(asking.prompt).not.toBeNull();
    const back = run(asking, { type: "step_back" });
    expect(back.prompt).toBeNull();
    expect(back.phase.kind).toBe("checkout");
  });

  it("no entra sin productos ni con un código buscándose", () => {
    const empty = run(createSaleState(openCart(SALE_ID)), CHECKOUT);
    expect(empty.phase.kind).toBe("cart");
    expect(empty.notice).toEqual({ kind: "checkout_blocked", reason: "empty" });

    const looking = run(inCart(), {
      type: "checkout",
      methods: METHODS,
      lookingUp: true,
    });
    expect(looking.phase.kind).toBe("cart");
    expect(looking.notice).toEqual({
      kind: "checkout_blocked",
      reason: "looking_up",
    });
  });

  it("con una pregunta abierta no entra", () => {
    const asked = run(inCart(), { type: "ask", what: "search" });
    expect(run(asked, CHECKOUT).phase.kind).toBe("cart");
  });

  it("los medios se cambian solo en el cobro", () => {
    const cart = inCart();
    expect(run(cart, PAY_LIBRETA)).toBe(cart);
    const paying = run(inCheckout(), PAY_LIBRETA);
    expect(paying.phase).toMatchObject({
      checkout: { nonCash: [{ methodName: "Fiado", amountCents: 300_000 }] },
    });
  });
});

describe("el carrito no cambia durante el cobro ni el envío", () => {
  const blocked: [string, SaleAction][] = [
    ["sumar", { type: "step_line", key: 1, step: "increment" }],
    ["quitar", { type: "remove_line", key: 1 }],
    ["pedir cantidad", { type: "ask_quantity", key: 1 }],
    ["buscar", { type: "ask", what: "search" }],
    ["ítem manual", { type: "ask", what: "manual_item" }],
    ["cancelar", { type: "ask", what: "cancel" }],
    ["empezar otra", { type: "start_new_sale", saleId: NEXT_ID }],
  ];
  it.each(blocked)("%s no hace nada", (_name, action) => {
    for (const state of [inCheckout(), sending()]) {
      expect(run(state, action)).toBe(state);
    }
  });

  it.each<[string, SaleAction]>([
    ["un producto", offer(product(3), SALE_ID)],
    [
      "un código desconocido",
      { type: "unknown_code", scan: scanOf("7790001000019") },
    ],
  ])("la lectura de %s avisa y no entra", (_name, action) => {
    for (const state of [inCheckout(), sending()]) {
      const after = run(state, action);
      expect(after.cart).toBe(state.cart);
      expect(after.prompt).toBeNull();
      expect(after.phase).toEqual({ ...state.phase, readingIgnored: true });
      expect(run(after, { type: "dismiss_notice" }).phase).toEqual(state.phase);
    }
  });

  it("una lectura que era de otra venta ni siquiera avisa", () => {
    const state = inCheckout();
    expect(run(state, offer(product(3), NEXT_ID))).toBe(state);
  });

  it("la ayuda se puede abrir y cerrar", () => {
    const asked = run(inCheckout(), { type: "ask", what: "help" });
    expect(asked.prompt?.kind).toBe("help");
    const closed = run(asked, {
      type: "dismiss_prompt",
      promptId: asked.prompt?.id ?? 0,
    });
    expect(closed.prompt).toBeNull();
    expect(closed.phase.kind).toBe("checkout");
  });
});

describe("mandar", () => {
  it("queda mandando, con el payload que se armó", () => {
    const checkout = inCheckout();
    const payload = payloadOf(checkout);
    const state = run(checkout, { type: "send", payload });
    expect(submissionOf(state)).toEqual({
      payload,
      attempt: 1,
      status: "sending",
      unanswered: 0,
      saleNumber: null,
    });
    expect(state.uncertain).toBe(false);
  });

  it("un segundo toque no manda otra vez", () => {
    const state = sending();
    const { payload } = submissionOf(state);
    expect(run(state, { type: "send", payload })).toBe(state);
    expect(run(state, { type: "resend" })).toBe(state);
  });

  it("no manda el payload de otra venta", () => {
    const state = inCheckout();
    const payload = { ...payloadOf(state), id: NEXT_ID };
    expect(run(state, { type: "send", payload })).toBe(state);
  });
});

describe("registrada", () => {
  it("en el mismo paso hay resumen y una venta nueva, vacía y con otro id", () => {
    const paid = send(
      run(inCheckout(), PAY_LIBRETA, {
        type: "set_payment_reference",
        index: 0,
        reference: "Marta",
      }),
    );
    const state = answer(paid, registered({ changeCents: 700 }));
    expect(state).toMatchObject({
      cart: openCart(NEXT_ID),
      phase: { kind: "cart" },
      uncertain: false,
      lastSale: {
        saleNumber: 123,
        status: "completed",
        totalCents: 300_000,
        changeCents: 700,
        payments: [
          { methodName: "Fiado", kind: "other", amountCents: 300_000 },
        ],
      },
    });
    expect(JSON.stringify(state)).not.toContain("Marta");
  });

  it("anulada: lo dice y no hay vuelto", () => {
    const state = answer(
      sending(),
      registered({ status: "voided", changeCents: 700 }),
    );
    expect(state.lastSale).toMatchObject({ status: "voided", changeCents: 0 });
    expect(state.cart.saleId).toBe(NEXT_ID);
  });

  it("el resumen se cierra con 'Listo' o con la primera lectura, que entra en la nueva", () => {
    const state = answer(sending(), registered());
    expect(run(state, { type: "dismiss_last_sale" }).lastSale).toBeNull();

    const next = run(state, offer(product(3), NEXT_ID));
    expect(next.lastSale).toBeNull();
    expect(next.cart.lines).toHaveLength(1);

    const unknown = run(state, {
      type: "unknown_code",
      scan: scanOf("7790001000019"),
      forSale: NEXT_ID,
    });
    expect(unknown.lastSale).toBeNull();
    // Abrir la ayuda no lo cierra.
    expect(run(state, { type: "ask", what: "help" }).lastSale).not.toBeNull();
    // Una lectura atrasada de la venta anterior no cierra el resumen.
    expect(run(state, offer(product(3), SALE_ID))).toBe(state);
  });
});

describe("no se sabe si se registró", () => {
  it.each<[string, SubmissionAnswer]>([
    ["sin respuesta", "no_answer"],
    ["VT-E13", rejection("VT-E13")],
  ])("%s: bloquea y reenvía el mismo payload", (_name, result) => {
    const sent = sending();
    const lost = answer(sent, result);
    expect(submissionOf(lost)).toMatchObject({
      status: "unknown",
      unanswered: 1,
    });
    expect(lost.uncertain).toBe(true);
    expect(run(lost, { type: "back_to_cart" })).toBe(lost);
    expect(run(lost, { type: "step_back" })).toBe(lost);

    const again = run(lost, { type: "resend" });
    expect(submissionOf(again)).toMatchObject({
      status: "sending",
      attempt: 2,
    });
    expect(submissionOf(again).payload).toBe(submissionOf(sent).payload);
  });

  it("el tope de tiempo y después el error del mismo envío cuentan una vez", () => {
    const lost = answer(sending(), "no_answer");
    expect(answer(lost, rejection("VT-E13"))).toBe(lost);
  });

  it("la confirmación tardía de un envío viejo vale, aunque ya se haya reintentado", () => {
    const first = submissionOf(sending());
    const retrying = run(answer(sending(), "no_answer"), { type: "resend" });
    const state = answer(retrying, registered(), first);
    expect(state.lastSale?.saleNumber).toBe(123);
    expect(state.cart.saleId).toBe(NEXT_ID);

    // La respuesta del reintento ya no encuentra su venta.
    const late = answer(
      state,
      registered({ alreadyRegistered: true }),
      submissionOf(retrying),
    );
    expect(late).toBe(state);
  });

  it("el rechazo tardío de un envío viejo se ignora", () => {
    const first = submissionOf(sending());
    const retrying = run(answer(sending(), "no_answer"), { type: "resend" });
    expect(answer(retrying, rejection("PA-E05"), first)).toBe(retrying);
    expect(answer(retrying, "no_answer", first)).toBe(retrying);
  });

  it("un rechazo viejo tampoco pisa un envío corregido", () => {
    const first = submissionOf(sending());
    const rejected = answer(
      run(answer(sending(), "no_answer"), { type: "resend" }),
      rejection("PA-E05", { index: 0 }),
    );
    const corrected = send(rejected);
    expect(submissionOf(corrected).attempt).toBe(3);
    expect(answer(corrected, rejection("VT-E05"), first)).toBe(corrected);
  });

  it("la confirmación que llega con el carrito ya corregido también vale", () => {
    const first = submissionOf(sending());
    const back = answer(
      run(answer(sending(), "no_answer"), { type: "resend" }),
      rejection("VT-E05", { line_no: 2 }),
    );
    const state = answer(back, registered(), first);
    expect(state.lastSale?.saleNumber).toBe(123);
  });
});

describe("rechazos", () => {
  it.each(["PA-E05", "PA-E06"] as const)(
    "%s deja en el cobro, con los mismos pagos y el error en el suyo",
    (code) => {
      const paying = run(inCheckout(), PAY_LIBRETA);
      const state = answer(send(paying), rejection(code, { index: 0 }));
      expect(state.phase).toMatchObject({
        kind: "checkout",
        error: { code, details: { index: 0 } },
      });
      expect(state.phase).toHaveProperty(
        "checkout",
        paying.phase.kind === "checkout" && paying.phase.checkout,
      );
      expect(state.uncertain).toBe(false);
      expect(saleSubmission(state)).toEqual({
        pending: null,
        uncertain: false,
      });
    },
  );

  it.each(["VT-E02", "VT-E03", "VT-E04", "VT-E05", "VT-E07"] as const)(
    "%s vuelve al carrito con la línea elegida",
    (code) => {
      const state = answer(sending(), rejection(code, { line_no: 1 }));
      expect(state).toMatchObject({
        phase: { kind: "cart" },
        selectedKey: 1,
        notice: { kind: "rejected", error: { code } },
        cart: { saleId: SALE_ID },
      });
      expect(state.cart.lines).toHaveLength(2);
    },
  );

  it("sin número de línea, la elegida no cambia", () => {
    expect(answer(sending(), rejection("VT-E07")).selectedKey).toBe(2);
  });

  it("VT-E14 conserva la venta", () => {
    const state = answer(sending(), rejection("VT-E14"));
    expect(state.cart).toEqual(inCart().cart);
    expect(state.phase).toMatchObject({
      kind: "checkout",
      error: { code: "VT-E14" },
    });
  });

  it("después de un envío sin respuesta, el rechazo no prueba que no exista: sigue incierta y con el mismo id", () => {
    const retry = run(answer(sending(), "no_answer"), { type: "resend" });
    const rejected = answer(retry, rejection("PA-E05", { index: 0 }));
    expect(rejected.uncertain).toBe(true);
    expect(saleSubmission(rejected)).toEqual({
      pending: null,
      uncertain: true,
    });

    const corrected = send(rejected);
    expect(submissionOf(corrected).payload.id).toBe(SALE_ID);
    expect(corrected.uncertain).toBe(true);
    // Con respuesta definitiva deja de serlo.
    expect(answer(corrected, registered()).uncertain).toBe(false);
  });
});

describe("VT-E12: ya estaba registrada con otros datos", () => {
  it("muestra su número y solo se puede empezar otra, con otro id", () => {
    const lost = answer(sending(), "no_answer");
    const state = answer(
      run(lost, { type: "resend" }),
      rejection("VT-E12", { sale_number: 57 }),
    );
    expect(submissionOf(state)).toMatchObject({
      status: "already_registered",
      saleNumber: 57,
    });
    expect(state.uncertain).toBe(false);
    expect(run(state, { type: "resend" })).toBe(state);
    expect(run(state, { type: "back_to_cart" })).toBe(state);

    const next = run(state, { type: "start_new_sale", saleId: NEXT_ID });
    expect(next.cart).toEqual(openCart(NEXT_ID));
    expect(saleSubmission(next)).toEqual({ pending: null, uncertain: false });
  });

  it("sin número también", () => {
    const state = answer(sending(), rejection("VT-E12"));
    expect(submissionOf(state).saleNumber).toBeNull();
  });
});

describe("la caja se cerró durante el cobro", () => {
  it.each(["VT-E01", "VT-E06"] as const)(
    "%s: la misma venta entra en la caja nueva, cambiando solo la caja",
    (code) => {
      const sent = sending();
      const closed = answer(sent, rejection(code));
      expect(submissionOf(closed).status).toBe("cash_closed");
      expect(saleSubmission(closed).pending).toBe(submissionOf(sent).payload);
      // Reenviar a la misma caja cerrada no sirve.
      expect(run(closed, { type: "resend" })).toBe(closed);
      expect(
        run(closed, { type: "resend_in_session", cashSessionId: CASH_SESSION }),
      ).toBe(closed);

      const moved = run(closed, {
        type: "resend_in_session",
        cashSessionId: NEW_CASH_SESSION,
      });
      expect(submissionOf(moved)).toMatchObject({
        status: "sending",
        attempt: 2,
        payload: {
          ...submissionOf(sent).payload,
          cash_session_id: NEW_CASH_SESSION,
        },
      });
    },
  );

  it("solo se cambia de caja después de ese rechazo", () => {
    const lost = answer(sending(), "no_answer");
    expect(
      run(lost, {
        type: "resend_in_session",
        cashSessionId: NEW_CASH_SESSION,
      }),
    ).toBe(lost);
  });

  it("un paso atrás no la deja: se elige en la pantalla", () => {
    const closed = answer(sending(), rejection("VT-E06"));
    expect(run(closed, { type: "step_back" })).toBe(closed);
  });

  it("también se puede volver al carrito, con el mismo id", () => {
    const back = run(answer(sending(), rejection("VT-E06")), {
      type: "back_to_cart",
    });
    expect(back.phase.kind).toBe("cart");
    expect(back.cart.saleId).toBe(SALE_ID);
  });
});

describe("dejar una venta sin confirmar (P1)", () => {
  const ASK: SaleAction = { type: "ask_leave" };
  const twice = () =>
    answer(
      run(answer(sending(), "no_answer"), { type: "resend" }),
      "no_answer",
    );

  it("no se ofrece al primer intento sin respuesta", () => {
    const lost = answer(sending(), "no_answer");
    expect(run(lost, ASK)).toBe(lost);
    expect(run(sending(), ASK).prompt).toBeNull();
  });

  it("tras un reintento sin respuesta, pregunta con hora y total; confirmar cambia el id", () => {
    const asked = run(twice(), ASK);
    expect(asked.prompt).toMatchObject({
      kind: "confirm_leave",
      soldAt: NOW.toISOString(),
      totalCents: 300_000,
    });
    const promptId = asked.prompt?.id ?? 0;

    const wait = run(asked, { type: "dismiss_prompt", promptId });
    expect(submissionOf(wait).status).toBe("unknown");

    const left = run(asked, {
      type: "leave_unconfirmed",
      promptId,
      saleId: NEXT_ID,
    });
    expect(left.cart).toEqual(openCart(NEXT_ID));
    expect(left.lastSale).toBeNull();
    expect(saleSubmission(left)).toEqual({ pending: null, uncertain: false });
  });

  it("sin la confirmación abierta no deja nada", () => {
    const lost = twice();
    expect(
      run(lost, { type: "leave_unconfirmed", promptId: 1, saleId: NEXT_ID }),
    ).toBe(lost);
  });

  it("si la respuesta llega con la pregunta abierta, la pregunta se cierra", () => {
    const asked = run(twice(), ASK);
    const promptId = asked.prompt?.id ?? 0;
    const rejected = answer(asked, rejection("PA-E05"));
    expect(rejected.prompt).toBeNull();
    const late: SaleAction = {
      type: "leave_unconfirmed",
      promptId,
      saleId: THIRD_ID,
    };
    expect(run(rejected, late)).toBe(rejected);
    const done = answer(asked, registered());
    expect(run(done, late)).toBe(done);
  });

  it("la respuesta de una venta que se dejó no toca la nueva", () => {
    const asked = run(twice(), ASK);
    const left = run(asked, {
      type: "leave_unconfirmed",
      promptId: asked.prompt?.id ?? 0,
      saleId: NEXT_ID,
    });
    expect(answer(left, registered(), submissionOf(asked))).toBe(left);
  });
});

describe("carrito con un envío incierto (3.4)", () => {
  const uncertainCart = () =>
    answer(
      run(answer(sending(), "no_answer"), { type: "resend" }),
      rejection("VT-E05", { line_no: 1 }),
    );

  it("cancelar pregunta por dejarla, no por borrarla, y empezar de nuevo no cambia el id", () => {
    const state = uncertainCart();
    const asked = run(state, { type: "ask", what: "cancel" });
    expect(asked.prompt).toMatchObject({
      kind: "confirm_leave",
      soldAt: null,
      totalCents: 300_000,
    });
    expect(run(state, { type: "start_new_sale", saleId: NEXT_ID })).toBe(state);

    const left = run(asked, {
      type: "leave_unconfirmed",
      promptId: asked.prompt?.id ?? 0,
      saleId: NEXT_ID,
    });
    expect(left.cart.saleId).toBe(NEXT_ID);
    expect(left.uncertain).toBe(false);
  });

  it("aunque se quiten todas las líneas sigue incierta y se puede dejar", () => {
    const empty = run(
      uncertainCart(),
      { type: "remove_line", key: 1 },
      { type: "remove_line", key: 2 },
    );
    expect(empty.uncertain).toBe(true);
    expect(run(empty, { type: "ask", what: "cancel" }).prompt?.kind).toBe(
      "confirm_leave",
    );
  });

  it("al abrir no ofrece empezar de nuevo por antigüedad", () => {
    const { cart } = inCart();
    const payload = submissionOf(sending()).payload;
    for (const saved of [
      { pending: null, uncertain: true },
      { pending: payload, uncertain: true },
    ]) {
      const state = createSaleState(cart, { staleSince: 1_000, ...saved });
      expect(state.prompt).toBeNull();
      expect(state.uncertain).toBe(true);
    }
  });
});

describe("retomar un envío al abrir", () => {
  const reopened = () =>
    createSaleState(inCart().cart, saleSubmission(sending()));

  it("se ve el envío, incierto, y se reenvía con su caja original", () => {
    const state = reopened();
    expect(submissionOf(state)).toMatchObject({ status: "unknown" });
    expect(state.uncertain).toBe(true);

    const again = run(state, { type: "resend" });
    expect(submissionOf(again).payload.cash_session_id).toBe(CASH_SESSION);
    expect(answer(again, registered()).lastSale?.payments).toEqual([
      {
        methodId: cash.id,
        methodName: "Efectivo",
        kind: "cash",
        amountCents: 300_000,
      },
    ]);
  });

  it("si ese reenvío tampoco tiene respuesta, ya se puede dejar", () => {
    const state = answer(run(reopened(), { type: "resend" }), "no_answer");
    expect(run(state, { type: "ask_leave" }).prompt?.kind).toBe(
      "confirm_leave",
    );
  });

  it("un rechazo del pago vuelve al cobro con los pagos que se habían mandado", () => {
    const sent = send(run(inCheckout(), PAY_LIBRETA));
    const state = answer(
      run(createSaleState(sent.cart, saleSubmission(sent)), { type: "resend" }),
      rejection("PA-E05", { index: 0 }),
    );
    expect(state.phase).toMatchObject({
      kind: "checkout",
      checkout: { nonCash: [{ methodName: "Fiado", amountCents: 300_000 }] },
      error: { code: "PA-E05" },
    });
    expect(state.uncertain).toBe(true);
  });
});

it("correr dos veces la misma acción da lo mismo (StrictMode)", () => {
  const state = sending();
  const { attempt, payload } = submissionOf(state);
  const action: SaleAction = {
    type: "submission_answered",
    attempt,
    payload,
    answer: registered(),
    methods: METHODS,
    nextSaleId: NEXT_ID,
  };
  const before = structuredClone(state);
  expect(saleReducer(state, action)).toEqual(saleReducer(state, action));
  expect(state).toEqual(before);
});

describe("lectura del lector durante el cobro", () => {
  it("avisa sin cambiar los pagos; en el carrito no hace nada", () => {
    const cart = inCart();
    expect(run(cart, { type: "ignore_reading" })).toBe(cart);
    const open = run(cart, CHECKOUT, PAY_LIBRETA);
    const read = run(open, { type: "ignore_reading" });
    expect(read.phase).toEqual({ ...open.phase, readingIgnored: true });
  });
});
