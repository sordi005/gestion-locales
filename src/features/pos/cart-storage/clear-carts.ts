import { announceCartsCleared } from "./cart-channel";
import { CART_STORE_NAME, openCartDb } from "./cart-db";
import { unsavedSale } from "./unsaved-sale";

// El carrito frente al cierre de sesión (C-19, design D7). Se carga en TODAS las
// páginas por `../logout-cleanup.ts`: nada de Zod, del dominio ni de la pantalla.

const UNPAID_SALE_WARNING =
  "Hay una venta sin cobrar en este dispositivo. Si cerrás sesión, se pierde.";
const UNCONFIRMED_SALE_WARNING =
  "Hay una venta que puede no haberse registrado. Si cerrás sesión, no se puede volver a mandar desde este dispositivo.";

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

/** Tiene un envío sin respuesta definitiva (C-20): pendiente o incierto. */
function isUnconfirmed(row: unknown): boolean {
  if (typeof row !== "object" || row === null) return false;
  return (
    ("pending" in row && row.pending !== null) ||
    ("uncertain" in row && row.uncertain !== false)
  );
}

async function savedRows(): Promise<unknown[]> {
  const db = await openCartDb();
  try {
    return await db.getAll(CART_STORE_NAME);
  } finally {
    db.close();
  }
}

/**
 * Qué avisar antes de cerrar sesión, sin decir qué productos hay ni de quién son. Una
 * venta sin confirmar pesa más que una sin cobrar: puede haber plata de por medio.
 */
export async function unpaidSaleWarning(): Promise<string | null> {
  const unsaved = unsavedSale();
  if (unsaved === "unconfirmed") return UNCONFIRMED_SALE_WARNING;
  let rows: unknown[];
  try {
    rows = await savedRows();
  } catch (error) {
    // Sin la base se avisa igual por lo que hay en memoria.
    if (unsaved !== null) return UNPAID_SALE_WARNING;
    throw error;
  }
  if (rows.some(isUnconfirmed)) return UNCONFIRMED_SALE_WARNING;
  return unsaved !== null || rows.some(hasLines) ? UNPAID_SALE_WARNING : null;
}
