import { parseArQuantity } from "@/shared/lib/money";
import type { QuantityInputError, QuantityMilli } from "@/shared/lib/money";
import { ok } from "@/shared/lib/result";
import type { Result } from "@/shared/lib/result";

export { formatQuantityText } from "@/shared/lib/money";

// Una cantidad (el stock mínimo) como la escribe la persona: `6`, `1,5`. Viaja en
// milésimas enteras; el parseo es de `parseArQuantity` (no se reimplementa).

/** Vacío es "sin mínimo" (`null`); lo demás pasa por `parseArQuantity`. */
export function parseMinStockText(
  text: string,
): Result<QuantityMilli | null, QuantityInputError> {
  if (text.trim() === "") return ok(null);
  return parseArQuantity(text);
}
