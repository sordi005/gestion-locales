import {
  formatQuantityText,
  lineTotalCents,
  parseArQuantity,
} from "@/shared/lib/money";
import type {
  Cents,
  QuantityInputError,
  QuantityMilli,
} from "@/shared/lib/money";
import { err, ok } from "@/shared/lib/result";
import type { Result } from "@/shared/lib/result";

import { UNIT_MILLI } from "./cart";

// La cantidad o el peso como los escribe el cajero (C-19, design D11). Módulo puro.

export type QuantityUnit = "unit" | "kg";

const WEIGHT_FORMAT = "Escribí el peso en kilos, por ejemplo 0,250.";

const WEIGHT_ERRORS: Readonly<Record<QuantityInputError, string>> = {
  empty: WEIGHT_FORMAT,
  invalid_format: WEIGHT_FORMAT,
  too_many_decimals: "Usá hasta 3 decimales.",
  negative: "El peso tiene que ser mayor a 0.",
  out_of_range: "El peso es demasiado grande.",
};

const UNIT_ERRORS: Readonly<Record<QuantityInputError, string>> = {
  empty: "Escribí la cantidad.",
  invalid_format: "La cantidad tiene que ser un número entero.",
  too_many_decimals: "La cantidad tiene que ser un número entero.",
  negative: "La cantidad tiene que ser mayor a 0.",
  out_of_range: "La cantidad es demasiado grande.",
};

/** Lee lo escrito; si no sirve, el error es el texto que dice qué corregir. */
export function readQuantity(
  text: string,
  unit: QuantityUnit,
): Result<QuantityMilli, string> {
  const errors = unit === "kg" ? WEIGHT_ERRORS : UNIT_ERRORS;
  const parsed = parseArQuantity(text);
  if (!parsed.ok) return err(errors[parsed.error]);
  if (parsed.value === 0) return err(errors.negative);
  if (unit === "unit" && parsed.value % UNIT_MILLI !== 0) {
    return err(errors.invalid_format);
  }
  return ok(parsed.value);
}

/** Desde este peso se pregunta: suele ser que escribieron los gramos (P3). */
const CONFIRM_FROM_MILLI = 20 * UNIT_MILLI;

export function needsWeightConfirmation(quantityMilli: QuantityMilli): boolean {
  return quantityMilli >= CONFIRM_FROM_MILLI;
}

/** Una milésima de kilo es un gramo: `250` → "250 g", `1250` → "1.250 g". */
export function weightInWords(quantityMilli: QuantityMilli): string {
  const grams = String(quantityMilli).replace(/\B(?=(\d{3})+$)/g, ".");
  return `${grams} g`;
}

/** Cantidad de una línea para mostrar: "3" o "0,25 kg". */
export function quantityLabel(
  quantityMilli: QuantityMilli,
  unit: QuantityUnit,
): string {
  const text = formatQuantityText(quantityMilli);
  return unit === "kg" ? `${text} kg` : text;
}

/** El total mientras se escribe; `null` si no entra en un monto posible. */
export function previewTotalCents(
  unitPriceCents: Cents,
  quantityMilli: QuantityMilli,
): Cents | null {
  try {
    return lineTotalCents(unitPriceCents, quantityMilli);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
