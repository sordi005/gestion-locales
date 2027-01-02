// Entrada ANGOSTA del conteo de caja para el cierre de sesión (C-23, design D6). La
// registra `src/app/logout-cleanups.tsx`, que se carga en TODAS las páginas: por acá no
// pueden entrar Zod, el dominio ni la pantalla (lo prueba
// `__tests__/logout-cleanup.test.ts`).
export { clearSavedCounts } from "./count-storage/clear-counts";
