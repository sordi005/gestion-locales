import "server-only";

// Entrada del lado servidor de la feature `cash`. `readOpenCashSession` y
// `readTimeZone` son las lecturas compartidas con la pantalla de venta (C-19).

export { getCashScreen, readOpenCashSession, readTimeZone } from "./queries";
export type { CashScreen } from "./queries";
