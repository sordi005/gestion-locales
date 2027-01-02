import type { DomainError } from "@/shared/lib/result";

import type { SaleNotice } from "../domain/sale-state";

// Textos de los avisos de la venta (C-19), en castellano (voseo). Módulo puro.

export function rejectionText(error: DomainError): string {
  return error.details?.reason === "out_of_range"
    ? "Es demasiado para una sola venta. Revisá la cantidad."
    : error.message;
}

/** Se escaneó con el cobro abierto. */
export const READING_IGNORED_TEXT =
  "Ese producto no se agregó. Para sumarlo, volvé al carrito.";

const CHECKOUT_BLOCKED = {
  empty: "La venta no tiene productos.",
  zero_total: "El total es $ 0: no hay nada para cobrar.",
  looking_up: "Todavía se está buscando un código. Probá en un momento.",
} as const;

export function noticeText(notice: SaleNotice): string {
  switch (notice.kind) {
    case "line_removed":
      return `Se quitó ${notice.description}.`;
    case "price_taken":
      return `Otra persona ya le había puesto precio a ${notice.description}.`;
    case "price_not_saved":
      return `${notice.description} se vende a ese precio, pero no quedó guardado.`;
    case "note":
      return notice.text;
    case "checkout_blocked":
      return CHECKOUT_BLOCKED[notice.reason];
    case "rejected":
      return rejectionText(notice.error);
  }
}
