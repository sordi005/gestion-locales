import type { PaymentMethodKind } from "@/features/payments";
import type { Role } from "@/features/tenancy";
import { formatLocalDateTime } from "@/shared/lib/dates";
import { sumCents } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";

import type { CashBreakdown, CashMovementType } from "./cash";

// Lo que viaja al navegador de una caja abierta (C-22, D3). Para el `employee` el
// efectivo no se esconde: no está. Tampoco el total vendido ni la cantidad de ventas,
// porque con el total y los otros medios el efectivo sale de una resta. Puro.

export type LiveCashInput = {
  readonly role: Role;
  readonly writable: boolean;
  readonly timeZone: string;
  readonly now: Date;
  readonly forgotten: boolean;
  readonly session: {
    readonly id: string;
    readonly openedAt: string;
    readonly openedByName: string | null;
    readonly openingFloatCents: Cents;
    readonly openingDifferenceCents: Cents | null;
  };
  readonly methodTotals: ReadonlyArray<{
    readonly id: string;
    readonly kind: PaymentMethodKind;
    readonly name: string;
    readonly amountCents: Cents;
  }>;
  /** `null` si no se consultó (el `employee`). */
  readonly breakdown: CashBreakdown | null;
  readonly movements: ReadonlyArray<{
    readonly id: string;
    readonly type: CashMovementType;
    readonly status: "registered" | "voided";
    readonly amountCents: Cents;
    readonly description: string | null;
    readonly supplierName: string | null;
    readonly occurredAt: string;
    readonly authorName: string | null;
    readonly voidReason: string | null;
    readonly voidedByName: string | null;
  }>;
};

export type MovementView = Omit<
  LiveCashInput["movements"][number],
  "occurredAt"
> & { readonly occurredAtLabel: string };

type LiveCashForEveryone = {
  readonly sessionId: string;
  readonly openedAtLabel: string;
  /** `null`: la persona no puede ver ese perfil. */
  readonly openedByName: string | null;
  readonly openingFloatCents: Cents;
  readonly openingDifferenceCents: Cents | null;
  readonly forgotten: boolean;
  /** Lo cobrado con cada medio que NO es efectivo. */
  readonly otherMethods: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly amountCents: Cents;
  }>;
  readonly movements: readonly MovementView[];
  readonly canVoid: boolean;
};

export type LiveCash = LiveCashForEveryone &
  (
    | { readonly cash: "hidden" }
    | {
        readonly cash: "visible";
        readonly breakdown: CashBreakdown;
        readonly totalSoldCents: Cents;
      }
  );

/** ¿El rol ve el efectivo del turno antes del cierre (DD-40, RN-ES-11)? */
export function canSeeCash(role: Role): boolean {
  return role === "owner" || role === "manager";
}

/** "hoy 08:10", "18/12 08:10" o, de otro año, "18/12/2025 08:10". */
export function cashMomentLabel(
  instant: Date,
  now: Date,
  timeZone: string,
): string {
  const [date = "", time = ""] = formatLocalDateTime(instant, timeZone).split(
    " ",
  );
  const [today = ""] = formatLocalDateTime(now, timeZone).split(" ");
  if (date === today) return `hoy ${time}`;
  const sameYear = date.slice(6) === today.slice(6);
  return `${sameYear ? date.slice(0, 5) : date} ${time}`;
}

export function movementViews(
  movements: LiveCashInput["movements"],
  now: Date,
  timeZone: string,
): readonly MovementView[] {
  return movements.map(({ occurredAt, ...movement }) => ({
    ...movement,
    occurredAtLabel: cashMomentLabel(new Date(occurredAt), now, timeZone),
  }));
}

export function buildLiveCash(input: LiveCashInput): LiveCash {
  const { role, session, methodTotals, breakdown, now, timeZone } = input;
  const otherMethods = methodTotals
    .filter((method) => method.kind !== "cash")
    .map(({ id, name, amountCents }) => ({ id, name, amountCents }));

  const forEveryone: LiveCashForEveryone = {
    sessionId: session.id,
    openedAtLabel: cashMomentLabel(new Date(session.openedAt), now, timeZone),
    openedByName: session.openedByName,
    openingFloatCents: session.openingFloatCents,
    openingDifferenceCents: session.openingDifferenceCents,
    forgotten: input.forgotten,
    otherMethods,
    movements: movementViews(input.movements, now, timeZone),
    canVoid: input.writable && canSeeCash(role),
  };

  if (!canSeeCash(role)) return { ...forEveryone, cash: "hidden" };
  // Sin desglose no se sabe cuánto debería haber: mostrar $ 0 sería mentir.
  if (breakdown === null) throw new Error("Missing cash breakdown");
  return {
    ...forEveryone,
    cash: "visible",
    breakdown,
    totalSoldCents: sumCents([
      breakdown.cashSalesCents,
      ...otherMethods.map((method) => method.amountCents),
    ]),
  };
}
