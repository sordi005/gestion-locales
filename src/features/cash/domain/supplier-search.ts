import { foldText, stripAccents } from "@/shared/lib/product-text";

import { normalizeText } from "./text";

type Supplier = { readonly id: string; readonly name: string };

const words = (text: string) => foldText(text).split(" ").filter(Boolean);

/** Cada palabra de `a` empieza alguna de `b`. */
const contains = (b: readonly string[], a: readonly string[]) =>
  a.length > 0 && a.every((word) => b.some((other) => other.startsWith(word)));

/**
 * Los proveedores que coinciden o se parecen a lo escrito, sin acentos ni mayúsculas
 * (RN-PR-01), y si tiene sentido ofrecer "Agregar". Un nombre que solo cambia en acentos
 * o mayúsculas es el mismo proveedor: se ofrece el que está.
 */
export function searchSuppliers<T extends Supplier>(
  suppliers: readonly T[],
  query: string,
): { readonly matches: readonly T[]; readonly canAdd: boolean } {
  const wanted = stripAccents(normalizeText(query));
  if (wanted === "") return { matches: suppliers, canAdd: false };

  const queryWords = words(query);
  const isSame = ({ name }: T) => stripAccents(name) === wanted;
  const same = suppliers.filter(isSame);
  const similar = suppliers.filter((supplier) => {
    const nameWords = words(supplier.name);
    return (
      !isSame(supplier) &&
      (contains(nameWords, queryWords) || contains(queryWords, nameWords))
    );
  });
  // El que se llama exactamente así va primero: la lista en pantalla se corta.
  return { matches: [...same, ...similar], canAdd: same.length === 0 };
}
