/**
 * Nombre del producto en un único lugar (DD-47). Si cambia, se cambia esta
 * línea.
 *
 * Ojo: las plantillas de email de Supabase (`supabase/templates/invite.html` y
 * `recovery.html`) y los asuntos de `supabase/config.toml` son texto fijo, no
 * pueden importar esta constante: repiten el nombre a mano. El logo
 * (`src/shared/ui/brand-logo.tsx`) lo lleva dibujado. Al cambiarlo hay que actualizar
 * esos archivos también.
 */
export const PRODUCT_NAME = "Rindo";
