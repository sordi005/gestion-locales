/**
 * Nombre del producto en un único lugar (DD-37). Si cambia, se cambia esta
 * línea.
 *
 * Ojo: las plantillas de email de Supabase (`supabase/templates/invite.html` y
 * `recovery.html`) y los asuntos de `supabase/config.toml` son texto fijo, no
 * pueden importar esta constante: repiten el nombre a mano. Al cambiarlo hay que
 * actualizar esos archivos también.
 */
export const PRODUCT_NAME = "Vendí";

/** Bajada del producto (DD-37). Va en el manifest de la app instalable. */
export const PRODUCT_TAGLINE = "Ventas, caja y stock para tu kiosco";

/**
 * Colores de la marca (logo "la caja", decisión del fundador del 2026-12-16;
 * guía en `cepa-hq/marca/vendi/uso.md`). El manifest no entiende variables CSS.
 */
export const BRAND_COLORS = {
  /** Verde Vendí. */
  theme: "#2f6b45",
  /** Blanco verdoso. */
  background: "#f2f7f3",
} as const;
