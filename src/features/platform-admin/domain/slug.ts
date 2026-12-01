// Sugerencia de slug desde el nombre del comercio. Módulo puro: el formulario la
// muestra editable y la acción vuelve a validar el patrón (`organizationSlugSchema`).

export const MAX_SLUG_LENGTH = 63;

/**
 * Minúsculas, sin acentos (la ñ pasa a n), todo lo que no es letra o número
 * pasa a un solo guion, sin guiones en los bordes y hasta 63 caracteres.
 * Devuelve "" si el nombre no tiene ninguna letra ni número.
 */
export function suggestSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, MAX_SLUG_LENGTH).replace(/-+$/, "");
}
