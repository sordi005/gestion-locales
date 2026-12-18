// Reglas de caja PURAS y en centavos (C-17, D11): el efectivo esperado, la
// diferencia del arqueo, si la diferencia exige nota, la diferencia entre turnos
// y el total de un detalle de billetes.
//
// La que decide es la base (`private.cash_session_breakdown` y
// `close_cash_session`): esto es el espejo para que las pantallas (C-22, C-23)
// muestren y validen igual. El ejemplo de KB 13 §6.2 está en los dos lados, en
// Vitest y en pgTAP. Sin I/O: ni reloj, ni azar, ni entorno.

import type { PaymentMethodKind } from "@/features/payments";
import { MAX_CENTS, sumCents, type Cents } from "@/shared/lib/money";
import { err, ok, type Result } from "@/shared/lib/result";

export const CASH_MOVEMENT_TYPES = [
  "expense",
  "supplier_payment",
  "withdrawal",
  "deposit",
  "refund",
] as const;

export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

/** Un pago de la sesión: cuenta lo APLICADO a la venta, no lo recibido. */
export type CashPaymentInput = {
  readonly methodKind: PaymentMethodKind;
  readonly status: "confirmed" | "voided";
  readonly amountCents: Cents;
};

export type CashMovementInput = {
  readonly type: CashMovementType;
  readonly status: "registered" | "voided";
  readonly amountCents: Cents;
};

export type CashSessionActivity = {
  readonly openingFloatCents: Cents;
  readonly payments: readonly CashPaymentInput[];
  readonly movements: readonly CashMovementInput[];
};

/** Desglose del esperado: las mismas columnas que `cash_session_breakdown`. */
export type CashBreakdown = {
  readonly cashSalesCents: Cents;
  readonly depositsCents: Cents;
  readonly expensesCents: Cents;
  readonly supplierPaymentsCents: Cents;
  readonly withdrawalsCents: Cents;
  readonly refundsCents: Cents;
  readonly expectedCashCents: Cents;
};

// Un monto que no es un entero de centavos en rango es un error de programación.
function assertCents(value: Cents): void {
  if (!Number.isSafeInteger(value) || Math.abs(value) > MAX_CENTS) {
    throw new RangeError(`Centavos inválidos: ${value}`);
  }
}

function movementsOf(
  movements: readonly CashMovementInput[],
  type: CashMovementType,
): Cents {
  return sumCents(
    movements
      .filter((m) => m.status === "registered" && m.type === type)
      .map((m) => m.amountCents),
  );
}

/**
 * RN-CJ-06: monto inicial + ventas en efectivo + aportes − gastos − pagos a
 * proveedor − retiros − devoluciones. Las ventas en efectivo son los pagos
 * `cash` confirmados; los movimientos, los `registered`. Puede dar negativo.
 */
export function cashBreakdown(activity: CashSessionActivity): CashBreakdown {
  const cashSalesCents = sumCents(
    activity.payments
      .filter((p) => p.methodKind === "cash" && p.status === "confirmed")
      .map((p) => p.amountCents),
  );
  const depositsCents = movementsOf(activity.movements, "deposit");
  const expensesCents = movementsOf(activity.movements, "expense");
  const supplierPaymentsCents = movementsOf(
    activity.movements,
    "supplier_payment",
  );
  const withdrawalsCents = movementsOf(activity.movements, "withdrawal");
  const refundsCents = movementsOf(activity.movements, "refund");

  const expectedCashCents = sumCents([
    activity.openingFloatCents,
    cashSalesCents,
    depositsCents,
    -expensesCents,
    -supplierPaymentsCents,
    -withdrawalsCents,
    -refundsCents,
  ]);

  return {
    cashSalesCents,
    depositsCents,
    expensesCents,
    supplierPaymentsCents,
    withdrawalsCents,
    refundsCents,
    expectedCashCents,
  };
}

export function expectedCashCents(activity: CashSessionActivity): Cents {
  return cashBreakdown(activity).expectedCashCents;
}

/** Lo contado menos lo esperado: negativo es faltante, positivo sobrante. */
export function cashDifferenceCents(
  countedCents: Cents,
  expectedCents: Cents,
): Cents {
  return sumCents([countedCents, -expectedCents]);
}

/**
 * RN-CJ-09 y DD-38: la diferencia exige nota si supera la tolerancia del
 * comercio en valor absoluto ($0 por defecto: cualquier diferencia). El borde
 * no la exige: con tolerancia $500, −$500 cierra sin nota.
 */
export function requiresDifferenceNote(
  differenceCents: Cents,
  toleranceCents: Cents,
): boolean {
  assertCents(differenceCents);
  assertCents(toleranceCents);
  if (toleranceCents < 0) {
    throw new RangeError(`Tolerancia negativa: ${toleranceCents}`);
  }
  return Math.abs(differenceCents) > toleranceCents;
}

export type PreviousClose = {
  readonly closeKind: "counted" | "forced";
  readonly countedCashCents: Cents | null;
};

/**
 * Diferencia entre turnos (RN-CJ-03): lo abierto menos lo contado en el cierre
 * anterior de la misma caja. `null` si no hay cierre anterior o fue forzado (no
 * se contó), como `opening_difference` en la base.
 */
export function openingDifferenceCents(
  openingFloatCents: Cents,
  previousClose: PreviousClose | null,
): Cents | null {
  if (
    previousClose === null ||
    previousClose.closeKind !== "counted" ||
    previousClose.countedCashCents === null
  ) {
    return null;
  }
  return sumCents([openingFloatCents, -previousClose.countedCashCents]);
}

/** Detalle de billetes (`count_detail`, D8), en centavos. */
export type CountDetail = {
  readonly denominations: ReadonlyArray<{
    readonly valueCents: Cents;
    readonly quantity: number;
  }>;
  /** Monedas y lo suelto. */
  readonly looseCents?: Cents;
};

export type CountDetailError =
  | "invalid_denomination"
  | "invalid_quantity"
  | "invalid_loose"
  | "out_of_range";

/**
 * Total del detalle. Es una entrada del usuario: lo inválido vuelve como error
 * (la base lo rechaza con CJ-E09). Si viene, tiene que sumar exactamente lo
 * contado: esa comparación la hace quien llama.
 */
export function countDetailTotalCents(
  detail: CountDetail,
): Result<Cents, CountDetailError> {
  let total = 0;
  for (const { valueCents, quantity } of detail.denominations) {
    if (
      !Number.isSafeInteger(valueCents) ||
      valueCents <= 0 ||
      valueCents > MAX_CENTS
    ) {
      return err("invalid_denomination");
    }
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      return err("invalid_quantity");
    }
    total += valueCents * quantity;
    if (!Number.isSafeInteger(total) || total > MAX_CENTS) {
      return err("out_of_range");
    }
  }

  const loose = detail.looseCents ?? 0;
  if (!Number.isSafeInteger(loose) || loose < 0 || loose > MAX_CENTS) {
    return err("invalid_loose");
  }
  total += loose;
  return total > MAX_CENTS ? err("out_of_range") : ok(total);
}
