import { z } from "zod";

import { MAX_CENTS, MAX_QUANTITY_MILLI } from "@/shared/lib/money";

import { MAX_MANUAL_DESCRIPTION_LENGTH, isConsistentCart } from "./cart";
import type { Cart } from "./cart";
import { salePayloadSchema } from "./sale-payload";
import type { SaleSubmission } from "./submission";

// Formato del carrito guardado en el dispositivo (C-19, design D5). Lo que se lee de
// IndexedDB es entrada externa: puede ser de otra versión de la app, estar dañado o
// ser de otra persona. Se controla la forma (Zod), de quién es y las reglas del
// carrito; si algo no da, se descarta entero y se empieza uno vacío.
//
// Junto al carrito va el envío de la venta que no tuvo respuesta (C-20, D11). Trae la
// referencia del pago, que puede nombrar a un cliente: vive solo mientras el envío está
// pendiente, porque reintentar exige mandar exactamente lo mismo.

/** La versión 2 suma el envío. Cualquier otra que no sea la 1 se descarta. */
export const CART_FORMAT_VERSION = 2;
/** Sin envío: se lee como un carrito que todavía no se mandó. */
const VERSION_WITHOUT_SUBMISSION = 1;

/** Un carrito recuperado con más de este tiempo sin cambios pregunta antes de seguir. */
export const STALE_CART_MS = 30 * 60 * 1000;

/** De quién y de dónde es un carrito. */
export type CartScope = {
  readonly userId: string;
  readonly organizationId: string;
  readonly locationId: string;
};

/** Una venta en curso como se guarda: el carrito y su envío, si lo hay. */
export type SavedSale = SaleSubmission & { readonly cart: Cart };

/** Un carrito que todavía no se mandó. */
const NOT_SENT: SaleSubmission = { pending: null, uncertain: false };

export type StoredCart = CartScope &
  SavedSale & {
    readonly version: number;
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

const cartRowFields = {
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
};

const storedCartSchema = z.discriminatedUnion("version", [
  z.strictObject({
    version: z.literal(VERSION_WITHOUT_SUBMISSION),
    ...cartRowFields,
  }),
  z.strictObject({
    version: z.literal(CART_FORMAT_VERSION),
    ...cartRowFields,
    // Se controlan aparte: un envío dañado no puede tirar el carrito.
    pending: z.unknown(),
    uncertain: z.unknown(),
  }),
]);

/**
 * El envío de la fila. Uno guardado cuenta siempre como incierto: no hay forma de saber
 * si llegó a mandarse. Uno dañado, o de otra venta, también: descartarlo sin decirlo
 * escondería una venta que pudo registrarse.
 */
function readSubmission(
  row: { readonly pending?: unknown; readonly uncertain?: unknown },
  saleId: string,
): SaleSubmission {
  if (row.pending === null && typeof row.uncertain === "boolean") {
    return { pending: null, uncertain: row.uncertain };
  }
  const parsed = salePayloadSchema.safeParse(row.pending);
  const isUsable =
    parsed.success &&
    parsed.data.id === saleId &&
    typeof row.uncertain === "boolean";
  return { pending: isUsable ? parsed.data : null, uncertain: true };
}

export function buildStoredCart(
  scope: CartScope,
  cart: Cart,
  updatedAt: number,
  holder: string | null,
  submission: SaleSubmission = NOT_SENT,
): StoredCart {
  return {
    version: CART_FORMAT_VERSION,
    userId: scope.userId,
    organizationId: scope.organizationId,
    locationId: scope.locationId,
    cart,
    pending: submission.pending,
    uncertain: submission.uncertain,
    updatedAt,
    holder,
  };
}

/** La venta de la fila, o `null` si no sirve para esta persona y este local. */
export function readStoredCart(
  raw: unknown,
  scope: CartScope,
): (SavedSale & { readonly updatedAt: number }) | null {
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
  const submission =
    parsed.data.version === VERSION_WITHOUT_SUBMISSION
      ? NOT_SENT
      : readSubmission(parsed.data, cart.saleId);
  return { cart, ...submission, updatedAt };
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
