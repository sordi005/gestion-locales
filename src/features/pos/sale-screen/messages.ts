import type { DomainError } from "@/shared/lib/result";

import type { SaleNotice } from "../domain/sale-state";

// Textos de los avisos de la venta (C-19), en castellano (voseo). Módulo puro.

export function rejectionText(error: DomainError): string {
  return error.details?.reason === "out_of_range"
    ? "Es demasiado para una sola venta. Revisá la cantidad."
    : error.message;
}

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
      return notice.reason === "empty"
        ? "La venta no tiene productos."
        : "El total es $ 0: no hay nada para cobrar.";
    case "checkout_unavailable":
      return "El cobro todavía no está disponible.";
    case "rejected":
      return rejectionText(notice.error);
  }
}
