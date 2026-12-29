import type { IDBPDatabase, IDBPObjectStore } from "idb";

import type { Cart } from "../domain/cart";
import { buildStoredCart, readStoredCart } from "../domain/stored-cart";
import type { CartScope, SavedSale } from "../domain/stored-cart";
import { CART_STORE_NAME, openCartDb } from "./cart-db";

// Guardado del carrito en curso (C-19, design D5 y D6). Una fila por persona y local.
//
// Quién puede escribir se decide DENTRO de la transacción que escribe, mirando la
// fila: el aviso entre pestañas llega tarde (o nunca, si el celular congeló la
// pestaña), y en ese rato una pestaña que ya soltó la venta podría pisarla.
// - Tomar la venta (`claim`) deja siempre una fila con su dueño (`holder`).
// - Si la fila es de otro dueño, otra pestaña tomó la venta: no se escribe.
// - Si no hay fila, se borró al cerrar sesión: no se vuelve a escribir.

export type SaveOutcome =
  | "saved"
  /** Otra pestaña tomó la venta. */
  | "taken"
  /** Se cerró la sesión en este aparato y el carrito se borró. */
  | "cleared"
  /** Se soltó la venta antes de llegar a escribir. */
  | "skipped";

export type CartStore = {
  /**
   * Toma la venta de esa persona y local: devuelve lo guardado (con su hora) o, si no
   * hay nada que sirva, `fresh`. `holder` en `null`: sin control de dueño.
   */
  claim(
    scope: CartScope,
    holder: string | null,
    fresh: Cart,
    now: number,
  ): Promise<SavedSale & { readonly updatedAt: number }>;
  /** Guarda el carrito y su envío juntos: nunca queda uno sin el otro. `canWrite` se consulta justo antes de escribir. */
  save(
    scope: CartScope,
    holder: string | null,
    sale: SavedSale,
    now: number,
    canWrite?: () => boolean,
  ): Promise<SaveOutcome>;
  /** Cierra la conexión; la próxima operación la vuelve a abrir. */
  close(): void;
};

type Rows = IDBPObjectStore<
  unknown,
  string[],
  typeof CART_STORE_NAME,
  "readwrite"
>;

function holderOf(row: unknown): unknown {
  return typeof row === "object" && row !== null && "holder" in row
    ? row.holder
    : null;
}

export function createCartStore(): CartStore {
  let connection: Promise<IDBPDatabase> | null = null;

  function open(): Promise<IDBPDatabase> {
    if (connection !== null) return connection;
    const forget = () => {
      if (connection === opening) connection = null;
    };
    const opening = openCartDb({
      // Otra pestaña necesita cambiar la base: si esta no la suelta, la traba.
      blocking() {
        forget();
        void opening.then((db) => db.close());
      },
      // El navegador cerró la conexión por su cuenta.
      terminated: forget,
    });
    connection = opening;
    // Si no se pudo abrir, la próxima operación vuelve a intentar.
    opening.catch(forget);
    return opening;
  }

  /** Corre `work` en una transacción: o queda todo, o nada. */
  async function inTransaction<T>(work: (rows: Rows) => Promise<T>) {
    const db = await open();
    const tx = db.transaction([CART_STORE_NAME], "readwrite");
    // Sin esto, un aborto que nadie espera sería un rechazo sin manejar.
    tx.done.catch(() => {});
    try {
      const result = await work(tx.objectStore(CART_STORE_NAME));
      await tx.done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Ya había terminado o abortado.
      }
      throw error;
    }
  }

  return {
    claim(scope, holder, fresh, now) {
      const key = [scope.userId, scope.locationId];
      return inTransaction(async (rows) => {
        const opened = readStoredCart(await rows.get(key), scope) ?? {
          cart: fresh,
          pending: null,
          uncertain: false,
          updatedAt: now,
        };
        // Conserva la hora del último cambio: abrir la pantalla no es un cambio.
        await rows.put(
          buildStoredCart(scope, opened.cart, opened.updatedAt, holder, opened),
          key,
        );
        return opened;
      });
    },

    save(scope, holder, sale, now, canWrite = () => true) {
      const key = [scope.userId, scope.locationId];
      return inTransaction<SaveOutcome>(async (rows) => {
        const row: unknown = await rows.get(key);
        if (row === undefined) return "cleared";
        if (holder !== null && holderOf(row) !== holder) return "taken";
        if (!canWrite()) return "skipped";
        await rows.put(
          buildStoredCart(scope, sale.cart, now, holder, sale),
          key,
        );
        return "saved";
      });
    },

    close() {
      const closing = connection;
      connection = null;
      void closing?.then((db) => db.close()).catch(() => {});
    },
  };
}
