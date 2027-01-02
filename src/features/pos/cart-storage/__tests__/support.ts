import { openDB } from "idb";

import { addProduct, openCart } from "../../domain/cart";
import type { Cart } from "../../domain/cart";
import type { SalePayload } from "../../domain/sale-payload";
import type { SavedSale } from "../../domain/stored-cart";
import type { CartScope } from "../../domain/stored-cart";
import { CART_DB_NAME, CART_STORE_NAME } from "../cart-db";
import type { CartLocks } from "../cart-lock";

// Datos y dobles para los tests del carrito guardado.

const uuid = (tail: string) =>
  `0190a000-0000-4000-8000-${tail.padStart(12, "0")}`;

export const ANA: CartScope = {
  userId: uuid("a1"),
  organizationId: uuid("b1"),
  locationId: uuid("c1"),
};
export const ANA_OTRO_LOCAL: CartScope = { ...ANA, locationId: uuid("c2") };
export const BETO: CartScope = { ...ANA, userId: uuid("a2") };

export const saleId = (n: number) =>
  `01a1660e-ac00-7000-8000-${String(n).padStart(12, "0")}`;

/** Suma `count` productos distintos al carrito, uno por línea. */
export function withProducts(cart: Cart, count: number): Cart {
  let current = cart;
  for (let i = 0; i < count; i++) {
    const n = current.nextKey;
    const added = addProduct(current, {
      id: uuid(`d${n}`),
      name: `Producto ${n}`,
      unit: "unit",
      status: "active",
      salePriceCents: 1_000 * n,
    });
    if (!added.ok || added.value.kind !== "added") throw new Error("setup");
    current = added.value.cart;
  }
  return current;
}
export const cartOf = (id: number, count: number) =>
  withProducts(openCart(saleId(id)), count);

/** Un carrito sin ningún envío. */
export const unsent = (cart: Cart): SavedSale => ({
  cart,
  pending: null,
  uncertain: false,
});

/** Un envío de ese carrito, fiado a nombre de un cliente. */
export const payloadFor = (cart: Cart): SalePayload => ({
  version: 1,
  id: cart.saleId,
  cash_session_id: uuid("e1"),
  sold_at: "2026-12-29T15:00:00.000Z",
  total_cents: 1_000,
  items: [
    {
      line_no: 1,
      item_type: "product",
      product_id: uuid("d1"),
      quantity_milli: 1_000,
      unit_price_cents: 1_000,
      price_source: "catalog",
    },
  ],
  payments: [
    {
      payment_method_id: uuid("f1"),
      method_kind: "other",
      amount_cents: 1_000,
      reference: "Marta",
    },
  ],
});

/** Las filas tal como quedaron en la base, sin pasar por el código a probar. */
export async function rawRows(): Promise<unknown[]> {
  const db = await openDB(CART_DB_NAME);
  try {
    return db.objectStoreNames.contains(CART_STORE_NAME)
      ? await db.getAll(CART_STORE_NAME)
      : [];
  } finally {
    db.close();
  }
}

/** Pisa la fila de una persona y un local con lo que sea. */
export async function putRaw(scope: CartScope, value: unknown): Promise<void> {
  const db = await openDB(CART_DB_NAME);
  await db.put(CART_STORE_NAME, value, [scope.userId, scope.locationId]);
  db.close();
}

type Holder = { reject: (error: Error) => void };

/**
 * Doble de `navigator.locks` con lo que usa el carrito: exclusivo por nombre, cola,
 * `signal` y `steal`. Como el real, soltar el lock NO es inmediato.
 */
export function createFakeLocks(): CartLocks {
  const held = new Map<string, Holder>();
  const waiting = new Map<string, (() => void)[]>();

  function next(name: string) {
    waiting.get(name)?.shift()?.();
  }

  return {
    request(name, options, callback) {
      return new Promise<void>((resolve, reject) => {
        const grant = () => {
          const me: Holder = { reject };
          held.set(name, me);
          void Promise.resolve()
            .then(callback)
            .then(resolve, reject)
            .finally(() => {
              setTimeout(() => {
                if (held.get(name) !== me) return;
                held.delete(name);
                next(name);
              }, 1);
            });
        };
        if (options.steal === true) {
          held.get(name)?.reject(new DOMException("robado", "AbortError"));
          grant();
          return;
        }
        if (!held.has(name)) {
          grant();
          return;
        }
        const queue = waiting.get(name) ?? [];
        waiting.set(name, queue);
        queue.push(grant);
        options.signal?.addEventListener("abort", () => {
          const index = queue.indexOf(grant);
          if (index < 0) return;
          queue.splice(index, 1);
          reject(new DOMException("tope", "AbortError"));
        });
      });
    },
  };
}
