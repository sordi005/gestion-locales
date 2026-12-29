import "server-only";

// Entrada del lado servidor de la feature `cash`. `readOpenCashSession` es la lectura
// compartida con la pantalla de venta (C-19).

export { getCashScreen, readOpenCashSession } from "./queries";
export type { CashScreen } from "./queries";
