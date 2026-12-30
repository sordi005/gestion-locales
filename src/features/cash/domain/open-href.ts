import { locationHomePath } from "@/features/tenancy";

// Ida a la caja y vuelta a la venta (C-22, D5). `volver` no es una URL sino una palabra
// de una lista de una sola: nadie puede armar un enlace que lleve a otro sitio.

export type CashReturnTo = "vender";

export function parseReturnTo(value: unknown): CashReturnTo | null {
  return value === "vender" ? value : null;
}

/** El enlace a la caja; con `returnTo`, al abrirla vuelve a esa pantalla. */
export function cashOpenHref(
  locationId: string,
  options: { readonly returnTo?: CashReturnTo } = {},
): string {
  const path = `${locationHomePath(locationId)}/caja`;
  return options.returnTo === undefined
    ? path
    : `${path}?volver=${options.returnTo}`;
}

/** Contar y cerrar la caja abierta (C-23). */
export const cashCloseHref = (locationId: string) =>
  `${cashOpenHref(locationId)}/cerrar`;

/** El resumen de una caja cerrada (C-23). */
export const cashSummaryHref = (locationId: string, sessionId: string) =>
  `${cashOpenHref(locationId)}/cierre/${sessionId}`;
