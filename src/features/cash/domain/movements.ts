import type { Cents } from "@/shared/lib/money";

import type { CashMovementType } from "./cash";

/** Los que se cargan desde la pantalla de caja. `refund` lo registra la venta (C-25). */
export const MANUAL_MOVEMENT_TYPES = [
  "expense",
  "supplier_payment",
  "withdrawal",
  "deposit",
] as const satisfies readonly CashMovementType[];

export type ManualMovementType = (typeof MANUAL_MOVEMENT_TYPES)[number];

export const MOVEMENT_LABELS: Readonly<Record<CashMovementType, string>> = {
  expense: "Gasto",
  supplier_payment: "Pago a proveedor",
  withdrawal: "Retiro",
  deposit: "Aporte",
  refund: "Devolución",
};

/** El signo lo da el tipo: solo el aporte entra (RN-CJ-05). */
export function isCashIn(type: CashMovementType): boolean {
  return type === "deposit";
}

/** Lo que identifica a un movimiento; la descripción, ya normalizada. */
export type MovementContent = {
  readonly sessionId: string;
  readonly type: CashMovementType;
  readonly amountCents: Cents;
  readonly description: string | null;
  readonly supplierId: string | null;
};

/** ¿El movimiento guardado con ese id es el mismo que se está enviando (D7)? */
export function isSameMovement(
  saved: MovementContent,
  sent: MovementContent,
): boolean {
  return (
    saved.sessionId === sent.sessionId &&
    saved.type === sent.type &&
    saved.amountCents === sent.amountCents &&
    saved.description === sent.description &&
    saved.supplierId === sent.supplierId
  );
}
