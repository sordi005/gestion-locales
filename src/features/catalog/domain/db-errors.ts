import { extractConstraintName, readDbError } from "@/shared/lib/db-errors";

import { catalogError } from "./errors";
import type { CatalogError } from "./errors";

// Traducción de los errores de PostgREST a `CatalogError` (design D3). Pura y
// tabulada: NUNCA devuelve el `message`, `details` ni `hint` de Postgres.
// Formas verificadas en la tarea 0.3(b) de C-09 (supabase-js 2.117.2): el nombre
// de la restricción viaja solo en `message`; leer también `details` es inofensivo.

/** Restricciones únicas de los códigos de barras → `CA-E02`. */
const BARCODE_CONSTRAINTS: readonly string[] = [
  "product_barcodes_organization_id_barcode_norm_key",
  "product_barcodes_organization_id_barcode_key_key",
];

/** Índice único del nombre de categoría (sin distinguir mayúsculas) → `CA-E03`. */
const CATEGORY_NAME_CONSTRAINT = "categories_organization_id_lower_name_key";

/**
 * El trigger `stamp_product_price_dates` lanza un `23514` con este texto cuando
 * un producto con precio queda sin precio (y `set_initial_sale_price`, con el
 * otro). Un `23514` de cualquier CHECK de columna dice `violates check
 * constraint`, así que no se confunden.
 */
const PRICE_CLEARED_TEXT =
  /quedar sin precio|el precio no puede estar vac[ií]o/i;

/**
 * Traduce un error de la base a un `CatalogError` con mensaje en castellano.
 * Lo que no se reconoce da `CA-E10`.
 */
export function mapCatalogDbError(error: unknown): CatalogError {
  const shape = readDbError(error);
  switch (shape.code) {
    case "23505": {
      const constraint = extractConstraintName(shape);
      if (constraint !== null && BARCODE_CONSTRAINTS.includes(constraint)) {
        return catalogError("CA-E02");
      }
      if (constraint === CATEGORY_NAME_CONSTRAINT) {
        return catalogError("CA-E03");
      }
      return catalogError("CA-E10");
    }
    case "42501":
      return catalogError("CA-E04");
    case "23514":
      return PRICE_CLEARED_TEXT.test(shape.message)
        ? catalogError("CA-E07")
        : catalogError("CA-E01");
    case "23503":
    case "22003":
      return catalogError("CA-E01");
    // `set_initial_sale_price` (C-12): el producto ya tenía precio / no existe.
    case "55000":
      return catalogError("CA-E08");
    case "P0002":
      return catalogError("CA-E06");
    default:
      return catalogError("CA-E10");
  }
}
