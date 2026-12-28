import { openDB } from "idb";
import type { IDBPDatabase, OpenDBCallbacks } from "idb";

// Base local del carrito en curso (C-19, design D5), aparte de la del catálogo, que
// se vacía al cambiar de formato. La usan el guardado y la limpieza al cerrar sesión;
// esta última se carga en TODAS las páginas: acá solo puede entrar `idb`.

export const CART_DB_NAME = "pos-cart";
/** Una fila por persona y local, con la clave `[userId, locationId]`. */
export const CART_STORE_NAME = "carts";

/**
 * Versión de la BASE (sus almacenes). El formato de cada fila es otro número
 * (`CART_FORMAT_VERSION`): cambiarlo no toca la base.
 */
const CART_DB_VERSION = 1;

export function openCartDb(
  callbacks: Pick<OpenDBCallbacks<unknown>, "blocking" | "terminated"> = {},
): Promise<IDBPDatabase> {
  if (typeof indexedDB === "undefined" || indexedDB === null) {
    return Promise.reject(new Error("IndexedDB no está disponible."));
  }
  return openDB(CART_DB_NAME, CART_DB_VERSION, {
    ...callbacks,
    upgrade(db) {
      db.createObjectStore(CART_STORE_NAME);
    },
  });
}
