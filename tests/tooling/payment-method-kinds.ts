// Extrae de las migraciones los valores del CHECK de `payment_methods.kind` (C-15, 1.3).
// Función pura sobre texto SQL, sin I/O.

const KIND_CHECK =
  /constraint\s+payment_methods_kind_check\s+check\s*\(\s*kind\s+in\s*\(([^)]*)\)/gi;

/**
 * Valores del CHECK, en el orden en que están escritos. Se espera el SQL de las
 * migraciones concatenadas por nombre: si una posterior lo redefine, vale la última.
 */
export function findPaymentMethodKinds(sql: string): string[] {
  const list = [...sql.matchAll(KIND_CHECK)].at(-1)?.[1];
  if (list === undefined) {
    throw new Error("No se encontró el CHECK payment_methods_kind_check");
  }
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1] ?? "");
}
