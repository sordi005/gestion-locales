// Entrada pública de los componentes de la feature `pos` (C-19): la pantalla de venta
// y el hook que usan las piezas que se suman adentro (el cobro de C-20).

export { SaleScreen } from "./sale-screen/sale-screen";
export type { SaleScreenProps } from "./sale-screen/sale-screen";
export { useSale } from "./sale-screen/sale-context";
export type { SaleContextValue } from "./sale-screen/sale-context";
