import {
  MAX_PAYMENT_REFERENCE_LENGTH,
  addPayment,
  removePayment,
  setCashReceived,
  setPaymentAmount,
  setPaymentReference,
  startCheckout,
} from "@/features/payments";
import type {
  Checkout,
  NonCashPayment,
  PaymentMethod,
} from "@/features/payments";
import { MAX_CENTS } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";
import type { DomainError } from "@/shared/lib/result";

import type { SalePayload } from "./sale-payload";

// El cobro dentro de la venta (C-20, design D1 y D10). Puro. La regla de cobro es de
// `features/payments`: acá solo se decide qué hace cada acción de la pantalla.

export type CheckoutPhase = {
  readonly kind: "checkout";
  readonly checkout: Checkout;
  /** Por qué no se pudo; `details.index` dice en qué pago, si es de uno. */
  readonly error: DomainError | null;
  /** Se leyó un producto durante el cobro: no entró. */
  readonly readingIgnored: boolean;
};

export type PaymentAction =
  | { readonly type: "add_payment"; readonly method: PaymentMethod }
  | {
      readonly type: "set_payment_amount";
      readonly index: number;
      readonly amountCents: Cents;
    }
  | {
      readonly type: "set_payment_reference";
      readonly index: number;
      readonly reference: string;
    }
  | { readonly type: "remove_payment"; readonly index: number }
  /** `null`: paga justo ("Borrar"). */
  | {
      readonly type: "set_cash_received";
      readonly receivedCents: Cents | null;
    }
  /** Botón de un billete: suma a lo entregado (P2). */
  | { readonly type: "add_bill"; readonly amountCents: Cents }
  /** `buildSalePayload` no dejó armar la venta. */
  | { readonly type: "confirm_rejected"; readonly error: DomainError };

export function checkoutPhase(
  checkout: Checkout,
  error: DomainError | null = null,
): CheckoutPhase {
  return { kind: "checkout", checkout, error, readingIgnored: false };
}

export function openCheckout(
  totalCents: Cents,
  methods: readonly PaymentMethod[],
): CheckoutPhase {
  return checkoutPhase(startCheckout(totalCents, methods));
}

export function changePayments(
  phase: CheckoutPhase,
  action: PaymentAction,
): CheckoutPhase {
  const { checkout } = phase;
  // Un doble toque puede llegar cuando ese pago ya no está.
  if ("index" in action && checkout.nonCash[action.index] === undefined) {
    return phase;
  }

  switch (action.type) {
    case "add_payment": {
      // El efectivo ya está siempre por el resto: elegirlo solo lleva a "Entregó".
      if (action.method.kind === "cash" && checkout.cash !== null) return phase;
      const added = addPayment(checkout, action.method);
      return added.ok
        ? checkoutPhase(added.value)
        : { ...phase, error: added.error };
    }

    case "set_payment_amount": {
      const changed = setPaymentAmount(
        checkout,
        action.index,
        action.amountCents,
      );
      return changed.ok
        ? checkoutPhase(changed.value)
        : { ...phase, error: changed.error };
    }

    case "set_payment_reference":
      return action.reference.trim().length > MAX_PAYMENT_REFERENCE_LENGTH
        ? phase
        : checkoutPhase(
            setPaymentReference(checkout, action.index, action.reference),
          );

    case "remove_payment":
      return checkoutPhase(removePayment(checkout, action.index));

    case "set_cash_received":
      return checkout.cash === null
        ? phase
        : checkoutPhase(setCashReceived(checkout, action.receivedCents));

    case "add_bill": {
      if (checkout.cash === null) return phase;
      const total = (checkout.cash.receivedCents ?? 0) + action.amountCents;
      return total > MAX_CENTS
        ? phase
        : checkoutPhase(setCashReceived(checkout, total));
    }

    case "confirm_rejected":
      return { ...phase, error: action.error };
  }
}

/**
 * El cobro de un envío que se retomó después de recargar: el cobro a medio cargar no se
 * guarda, pero un rechazo del pago tiene que mostrarse sobre él. Los pagos quedan en su
 * orden, porque el error los señala por posición. Un medio que ya no está activo queda
 * con el nombre vacío.
 */
export function checkoutFromPayload(
  payload: SalePayload,
  methods: readonly PaymentMethod[],
): Checkout {
  const start = startCheckout(payload.total_cents, methods);
  const nonCash: NonCashPayment[] = [];
  let { cash } = start;
  for (const payment of payload.payments) {
    const methodId = payment.payment_method_id;
    const method = methods.find((m) => m.id === methodId);
    const methodName = method?.name ?? "";
    if (payment.method_kind === "cash") {
      const received = payment.cash_received_cents;
      cash = {
        methodId,
        methodName,
        receivedCents: received === payment.amount_cents ? null : received,
      };
    } else {
      nonCash.push({
        methodId,
        methodName,
        kind: payment.method_kind,
        requiresReference: method?.requiresReference ?? false,
        amountCents: payment.amount_cents,
        reference: payment.reference,
      });
    }
  }
  return { ...start, cash, nonCash };
}
