// Entrada ANGOSTA del carrito para el cierre de sesión (C-19, design D7). La registra
// `src/app/logout-cleanups.tsx`, que se carga en TODAS las páginas: por acá no pueden
// entrar Zod, el dominio ni la pantalla de venta (lo prueba
// `__tests__/logout-cleanup.test.ts`).
export { clearSavedCarts, unpaidSaleWarning } from "./cart-storage/clear-carts";
