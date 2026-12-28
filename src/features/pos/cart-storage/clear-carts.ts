import { announceCartsCleared } from "./cart-channel";
import { CART_STORE_NAME, openCartDb } from "./cart-db";
import { hasUnsavedSale } from "./unsaved-sale";

// El carrito frente al cierre de sesión (C-19, design D7). Se carga en TODAS las
// páginas por `../logout-cleanup.ts`: nada de Zod, del dominio ni de la pantalla.

const UNPAID_SALE_WARNING =
  "Hay una venta sin cobrar en este dispositivo. Si cerrás sesión, se pierde.";

/**
 * `logout`: la persona tocó "Cerrar sesión". Se borran TODOS los carritos del aparato
 * (acá no se sabe de quién es la sesión) y se avisa a las otras pestañas.
 * `login-screen`: se abrió `/login`; la sesión pudo vencer o no poder verificarse. No se
 * toca nada: el carrito no se puede reconstruir, y nadie ve el de otra persona porque
 * se guarda por persona.
 */
export async function clearSavedCarts(
  reason: "logout" | "login-screen",
): Promise<void> {
  if (reason !== "logout") return;
  announceCartsCleared();
  const db = await openCartDb();
  try {
    await db.clear(CART_STORE_NAME);
  } finally {
    db.close();
  }
}

function hasLines(row: unknown): boolean {
  if (typeof row !== "object" || row === null || !("cart" in row)) return false;
  const { cart } = row;
  return (
    typeof cart === "object" &&
    cart !== null &&
    "lines" in cart &&
    Array.isArray(cart.lines) &&
    cart.lines.length > 0
  );
}

/** Qué avisar antes de cerrar sesión, sin decir qué productos hay ni de quién son. */
export async function unpaidSaleWarning(): Promise<string | null> {
  if (hasUnsavedSale()) return UNPAID_SALE_WARNING;
  const db = await openCartDb();
  try {
    const rows: unknown[] = await db.getAll(CART_STORE_NAME);
    return rows.some(hasLines) ? UNPAID_SALE_WARNING : null;
  } finally {
    db.close();
  }
}
