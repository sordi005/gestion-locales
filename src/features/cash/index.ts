// Entrada pública y PURA de la feature `cash`: reglas de caja sin I/O, en
// centavos, para las pantallas de caja (C-22, C-23). La base decide; esto es su
// espejo (C-17, D11).

export {
  CASH_MOVEMENT_TYPES,
  cashBreakdown,
  cashDifferenceCents,
  countDetailTotalCents,
  expectedCashCents,
  openingDifferenceCents,
  requiresDifferenceNote,
} from "./domain/cash";
export type {
  CashBreakdown,
  CashMovementInput,
  CashMovementType,
  CashPaymentInput,
  CashSessionActivity,
  CountDetail,
  CountDetailError,
  PreviousClose,
} from "./domain/cash";
export { cashOpenHref, parseReturnTo } from "./domain/open-href";
export type { CashReturnTo } from "./domain/open-href";
