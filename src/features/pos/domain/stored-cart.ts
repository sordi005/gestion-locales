import { z } from "zod";

import { MAX_CENTS, MAX_QUANTITY_MILLI } from "@/shared/lib/money";

import { MAX_MANUAL_DESCRIPTION_LENGTH, isConsistentCart } from "./cart";
import type { Cart } from "./cart";

// Formato del carrito guardado en el dispositivo (C-19, design D5). Lo que se lee de
// IndexedDB es entrada externa: puede ser de otra versión de la app, estar dañado o
// ser de otra persona. Se controla la forma (Zod), de quién es y las reglas del
// carrito; si algo no da, se descarta entero y se empieza uno vacío.

/** Subirla descarta los carritos en curso guardados con el formato anterior. */
export const CART_FORMAT_VERSION = 1;

/** Un carrito recuperado con más de este tiempo sin cambios pregunta antes de seguir. */
export const STALE_CART_MS = 30 * 60 * 1000;

/** De quién y de dónde es un carrito. */
export type CartScope = {
  readonly userId: string;
  readonly organizationId: string;
  readonly locationId: string;
};

export type StoredCart = CartScope & {
  readonly version: number;
  readonly cart: Cart;
  /** Instante del último cambio (ms Unix, UTC). */
  readonly updatedAt: number;
  /** La pestaña que tiene la venta; `null` sin Web Locks (no se controla). */
  readonly holder: string | null;
};

const lineBase = {
  key: z.number().int(),
  unitPriceCents: z.number().int().max(MAX_CENTS),
  quantityMilli: z.number().int().max(MAX_QUANTITY_MILLI),
};

const storedCartSchema = z.strictObject({
  version: z.literal(CART_FORMAT_VERSION),
  userId: z.string(),
  organizationId: z.string(),
  locationId: z.string(),
  updatedAt: z.number(),
  holder: z.string().nullable(),
  cart: z.strictObject({
    saleId: z.string(),
    nextKey: z.number().int().min(1),
    lines: z.array(
      z.discriminatedUnion("itemType", [
        z.strictObject({
          ...lineBase,
          itemType: z.literal("product"),
          productId: z.guid(),
          description: z.string(),
          unit: z.enum(["unit", "kg"]),
          priceSource: z.enum(["catalog", "set_at_sale"]),
        }),
        z.strictObject({
          ...lineBase,
          itemType: z.literal("manual"),
          description: z.string().max(MAX_MANUAL_DESCRIPTION_LENGTH),
        }),
      ]),
    ),
  }),
});

export function buildStoredCart(
  scope: CartScope,
  cart: Cart,
  updatedAt: number,
  holder: string | null,
): StoredCart {
  return {
    version: CART_FORMAT_VERSION,
    userId: scope.userId,
    organizationId: scope.organizationId,
    locationId: scope.locationId,
    cart,
    updatedAt,
    holder,
  };
}

/** El carrito de la fila, o `null` si no sirve para esta persona y este local. */
export function readStoredCart(
  raw: unknown,
  scope: CartScope,
): { readonly cart: Cart; readonly updatedAt: number } | null {
  const parsed = storedCartSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { cart, updatedAt, userId, organizationId, locationId } = parsed.data;
  if (
    userId !== scope.userId ||
    organizationId !== scope.organizationId ||
    locationId !== scope.locationId ||
    !isConsistentCart(cart)
  ) {
    return null;
  }
  return { cart, updatedAt };
}

/**
 * Desde cuándo está quieto un carrito recuperado, si hay que preguntar "¿seguís con
 * esta venta?" (`null` si no). Nunca se borra solo por su antigüedad.
 */
export function staleCartSince(
  cart: Cart,
  updatedAt: number,
  now: number,
): number | null {
  return cart.lines.length > 0 && now - updatedAt > STALE_CART_MS
    ? updatedAt
    : null;
}
