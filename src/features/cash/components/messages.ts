import type { Cents } from "@/shared/lib/money";
import { formatArs } from "@/shared/lib/money";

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

export const NOTICES = {
  movementOnClosedCash:
    "La caja se cerró mientras cargabas: el movimiento no se registró.",
  voidOnClosedCash:
    "La caja se cerró mientras anulabas: el movimiento no se anuló.",
  unconfirmed:
    "No pudimos confirmar si se guardó. Fijate en la lista antes de cargarlo otra vez.",
  unconfirmedVoid:
    "No pudimos confirmar si se anuló. Fijate en la lista si quedó anulado.",
  offline: "Sin conexión: los datos pueden estar viejos.",
  offlineUnconfirmed:
    "Sin conexión: todavía no podemos mostrarte los movimientos. Cuando vuelva, tocá Reintentar: no se va a duplicar.",
} as const;
