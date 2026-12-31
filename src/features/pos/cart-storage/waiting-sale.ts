import { readStoredCart } from "../domain/stored-cart";
import type { CartScope } from "../domain/stored-cart";
import { CART_STORE_NAME, openCartDb } from "./cart-db";

/**
 * ¿Quedó en este aparato una venta que se mandó y no se sabe si se registró (C-20, D7)?
 * Solo mira: no toma la venta, así que sirve con la pantalla de venta cerrada. Si no se
 * puede leer, `false`: es un aviso, y la venta se retoma igual al abrir la caja.
 */
export async function hasWaitingSale(scope: CartScope): Promise<boolean> {
  try {
    const db = await openCartDb();
    try {
      const row: unknown = await db.get(CART_STORE_NAME, [
        scope.userId,
        scope.locationId,
      ]);
      const sale = readStoredCart(row, scope);
      return sale !== null && (sale.pending !== null || sale.uncertain);
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}
