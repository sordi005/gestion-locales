import type { Cents } from "@/shared/lib/money";
import { formatArs } from "@/shared/lib/money";

import { MOVEMENT_LABELS } from "../domain/movements";
import type { ManualMovementType } from "../domain/movements";

/** Quien no se puede nombrar: su perfil no es visible para esta persona. */
export const personName = (name: string | null) => name ?? "otra persona";

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** "Hay $ 2.000,00 más que en el último cierre". `null` si no hay diferencia. */
export function openingDifferenceText(cents: Cents | null): string | null {
  if (cents === null || cents === 0) return null;
  return `${formatArs(Math.abs(cents))} ${cents > 0 ? "más" : "menos"} que en el último cierre`;
}

export function alreadyOpenNotice(
  openedByName: string | null,
  openingFloatCents: Cents,
): string {
  return `${capitalize(personName(openedByName))} ya abrió la caja con ${formatArs(openingFloatCents)}. Seguís en esa misma caja: el monto que escribiste no se guardó.`;
}

export function alreadyClosedNotice(
  closedByYou: boolean,
  closedByName: string | null,
): string {
  return closedByYou
    ? "Ya habías cerrado esta caja. Este conteo no se guardó."
    : `${capitalize(personName(closedByName))} ya cerró esta caja. Tu conteo no se guardó.`;
}

/** Un movimiento que el servidor confirmó (D14). */
export type SavedMovement = {
  readonly type: ManualMovementType;
  readonly amountCents: Cents;
  readonly sessionId: string;
};

export function savedNotice(
  { type, amountCents }: SavedMovement,
  stillOpen: boolean,
): string {
  const saved = `${MOVEMENT_LABELS[type]} de ${formatArs(amountCents)} guardado`;
  return stillOpen ? saved : `${saved}. Quedó en la caja que se cerró.`;
}

export const NOTICES = {
  movementOnClosedCash:
    "La caja se cerró mientras cargabas: el movimiento no se registró.",
  voidOnClosedCash:
    "La caja se cerró mientras anulabas: el movimiento no se anuló.",
  unconfirmed:
    "No pudimos confirmar si se guardó. Fijate en la lista antes de cargarlo otra vez.",
  unconfirmedVoid:
    "No pudimos confirmar si se anuló. Fijate en la lista si quedó anulado.",
  unconfirmedClosed:
    "No pudimos confirmar si se guardó, y la caja ya se cerró. Si no llegó a entrar, no quedó en ese cierre.",
  unconfirmedVoidClosed:
    "No pudimos confirmar si se anuló, y la caja ya se cerró. Si no llegó a anularse, quedó cargado en ese cierre.",
  askForSummary: "Pedile al dueño o al encargado que lo mire en el resumen.",
  offline: "Sin conexión: los datos pueden estar viejos.",
  offlineUnconfirmed:
    "Sin conexión: todavía no podemos mostrarte los movimientos. Cuando vuelva, tocá Reintentar: no se va a duplicar.",
} as const;
