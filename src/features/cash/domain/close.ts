import type { Role } from "@/features/tenancy";
import { formatArs, fromCents } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";
import { err, isErr, ok } from "@/shared/lib/result";
import type { Result } from "@/shared/lib/result";

import { countDetailTotalCents } from "./cash";
import type { CountDetail } from "./cash";
import { canSeeCash } from "./live-cash";
import { numericText } from "./numeric";

// Cerrar la caja (C-23): el conteo, lo que viaja a la base y quién ve el resumen. Puro.

/** Los billetes para contar. Uno nuevo es una línea. */
export const BILL_VALUES_CENTS: readonly Cents[] = [
  2_000_000, 1_000_000, 200_000, 100_000, 50_000, 20_000, 10_000,
];

/** "$ 10.000": un billete no tiene centavos. */
export const billLabel = (valueCents: Cents) =>
  formatArs(valueCents).replace(/,00$/, "");

/** El conteo a medio hacer. Las cantidades van como las escribió la persona. */
export type CountDraft = {
  readonly mode: "total" | "bills";
  readonly totalCents: Cents | null;
  /** Por valor del billete, en centavos. */
  readonly quantities: Readonly<Record<string, string>>;
  readonly looseCents: Cents | null;
  /** Lo que informa cada plataforma, por id del medio. Sin clave: no se miró. */
  readonly declared: Readonly<Record<string, Cents>>;
};

export const EMPTY_COUNT_DRAFT: CountDraft = {
  mode: "total",
  totalCents: null,
  quantities: {},
  looseCents: null,
  declared: {},
};

export type Count = {
  readonly countedCents: Cents;
  /** Solo si se contó por billetes. */
  readonly countDetail: CountDetail | null;
};

export type CountError = "empty" | "invalid_quantity" | "out_of_range";

// La base acepta menos de mil millones de billetes de cada uno.
const QUANTITY = /^\d{1,9}$/;

/** `null` si está vacía. */
export function parseBillQuantity(
  text: string,
): Result<number | null, "invalid_quantity"> {
  const trimmed = text.trim();
  if (trimmed === "") return ok(null);
  return QUANTITY.test(trimmed) ? ok(Number(trimmed)) : err("invalid_quantity");
}

/** Lo contado, o qué falta. $ 0 vale, pero hay que escribirlo. */
export function countOf(draft: CountDraft): Result<Count, CountError> {
  if (draft.mode === "total") {
    return draft.totalCents === null
      ? err("empty")
      : ok({ countedCents: draft.totalCents, countDetail: null });
  }

  let typed = draft.looseCents !== null;
  const denominations: { valueCents: Cents; quantity: number }[] = [];
  for (const valueCents of BILL_VALUES_CENTS) {
    const quantity = parseBillQuantity(draft.quantities[valueCents] ?? "");
    if (isErr(quantity)) return quantity;
    if (quantity.value === null) continue;
    typed = true;
    if (quantity.value > 0) {
      denominations.push({ valueCents, quantity: quantity.value });
    }
  }
  if (!typed) return err("empty");

  const countDetail: CountDetail = {
    denominations,
    ...(draft.looseCents !== null && { looseCents: draft.looseCents }),
  };
  const total = countDetailTotalCents(countDetail);
  return isErr(total)
    ? err("out_of_range")
    : ok({ countedCents: total.value, countDetail });
}

export type CloseContent = Count & {
  readonly sessionId: string;
  readonly declaredByMethod: Readonly<Record<string, Cents>>;
  readonly note: string | null;
};

// Adentro del JSON la base exige números. Con 14 cifras, el decimal más corto que
// escribe JavaScript es el mismo que se convirtió: no se pierde ningún centavo.
const jsonAmount = (cents: Cents) => Number(fromCents(cents));

/** Los argumentos de `close_cash_session`, en pesos. Lo que no se cargó no viaja. */
export function closeSessionArgs(close: CloseContent) {
  const { countDetail, note } = close;
  const declared = Object.entries(close.declaredByMethod);
  return {
    p_session_id: close.sessionId,
    p_counted_cash: numericText(fromCents(close.countedCents)),
    ...(countDetail !== null && {
      p_count_detail: {
        denominations: countDetail.denominations.map((bill) => ({
          value: jsonAmount(bill.valueCents),
          quantity: bill.quantity,
        })),
        ...(countDetail.looseCents !== undefined && {
          loose: jsonAmount(countDetail.looseCents),
        }),
      },
    }),
    ...(declared.length > 0 && {
      p_declared_by_method: Object.fromEntries(
        declared.map(([id, cents]) => [id, jsonAmount(cents)]),
      ),
    }),
    ...(note !== null && { p_note: note }),
  };
}

/**
 * ¿Ve el resumen de esa caja (RN-ES-11, DD-46)? Es una regla de la pantalla: por la API,
 * quien trabaja en el local ya puede leer una caja cerrada.
 */
export function canSeeCloseSummary({
  role,
  userId,
  closedBy,
}: {
  readonly role: Role;
  readonly userId: string;
  readonly closedBy: string | null;
}): boolean {
  return canSeeCash(role) || closedBy === userId;
}

/** El resultado del arqueo, para leer primero. */
export function closeResultText(differenceCents: Cents): string {
  if (differenceCents === 0) return "La caja cerró justa";
  return `${differenceCents < 0 ? "Faltan" : "Sobran"} ${formatArs(Math.abs(differenceCents))}`;
}

/** Cómo terminó "Cerrar la caja" (D4). Las dos dejan la caja cerrada. */
export type CloseCashResult =
  | { readonly status: "closed"; readonly sessionId: string }
  | {
      /** La cerró otra persona, o la misma con otro conteo: este no se guardó. */
      readonly status: "already_closed";
      readonly sessionId: string;
      readonly closedByYou: boolean;
      /** `null`: la persona no puede ver ese perfil, o fue ella misma. */
      readonly closedByName: string | null;
      readonly canSeeSummary: boolean;
    };
