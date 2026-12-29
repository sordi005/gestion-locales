// Entrada pública de los componentes de la feature `pos` (C-19): la pantalla de venta
// y el hook que usan las piezas que se suman adentro (el cobro de C-20).

export { SaleEntry } from "./sale-screen/sale-entry";
export type { SaleAvailability } from "./sale-screen/sale-entry";
export { useSale } from "./sale-screen/sale-context";
export type { SaleContextValue } from "./sale-screen/sale-context";
