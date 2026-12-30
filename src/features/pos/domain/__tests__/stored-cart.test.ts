import { describe, expect, it } from "vitest";

import { addManualItem, addProduct, openCart } from "../cart";
import type { Cart } from "../cart";
import {
  CART_FORMAT_VERSION,
  STALE_CART_MS,
  buildStoredCart,
  readStoredCart,
  staleCartSince,
} from "../stored-cart";
import type { SavedSale, StoredCart } from "../stored-cart";
import type { SalePayload } from "../sale-payload";

// Spec pos-cart-storage "Carrito guardado por persona y local" y "Recuperar el
// carrito al abrir": lo que se lee del dispositivo es entrada externa.

const SCOPE = {
  userId: "0190a000-0000-4000-8000-0000000000a1",
  organizationId: "0190a000-0000-4000-8000-0000000000b1",
  locationId: "0190a000-0000-4000-8000-0000000000c1",
};
const OTHER = "0190a000-0000-4000-8000-0000000000ff";
const SALE_ID = "01a1660e-ac00-7000-8000-000000000000";
const NOW = Date.UTC(2026, 11, 28, 15, 0, 0);

function cartWithLines(): Cart {
  const kg = addProduct(
    openCart(SALE_ID),
    {
      id: "0190a000-0000-4000-8000-0000000000d1",
      name: "Queso",
      unit: "kg",
      status: "active",
      salePriceCents: 1_100_000,
    },
    250,
  );
  if (!kg.ok || kg.value.kind !== "added") throw new Error("setup");
  const manual = addManualItem(kg.value.cart, {
    description: "Fotocopias",
    unitPriceCents: 30_000,
  });
  if (!manual.ok) throw new Error("setup");
  return manual.value;
}

const unsent = (cart: Cart): SavedSale => ({
  cart,
  pending: null,
  uncertain: false,
});

const row = (overrides: Record<string, unknown> = {}): unknown => ({
  ...buildStoredCart(SCOPE, cartWithLines(), NOW, "pestaña-1"),
  ...overrides,
});

/** La fila con un cambio en su carrito. */
function withCart(change: (cart: Record<string, unknown>) => void): unknown {
  const stored = structuredClone(row()) as { cart: Record<string, unknown> };
  change(stored.cart);
  return stored;
}
/** La fila con un cambio en su línea `index` (0: por peso, 1: manual). */
const withLine = (index: number, change: Record<string, unknown>) =>
  withCart((cart) => {
    const lines = cart.lines as Record<string, unknown>[];
    lines[index] = { ...lines[index], ...change };
  });

describe("readStoredCart", () => {
  it("devuelve el mismo carrito, con su id, y la hora", () => {
    expect(readStoredCart(row(), SCOPE)).toEqual({
      ...unsent(cartWithLines()),
      updatedAt: NOW,
    });
  });

  it("acepta un carrito vaciado a mano: conserva su id", () => {
    const empty = { ...cartWithLines(), lines: [] };

    expect(readStoredCart(row({ cart: empty }), SCOPE)?.cart).toEqual(empty);
  });

  it("la fila tiene solo lo previsto: ni costos ni datos de clientes", () => {
    const stored: StoredCart = buildStoredCart(
      SCOPE,
      cartWithLines(),
      NOW,
      null,
    );

    expect(Object.keys(stored).sort()).toEqual([
      "cart",
      "holder",
      "locationId",
      "organizationId",
      "pending",
      "uncertain",
      "updatedAt",
      "userId",
      "version",
    ]);
    expect(stored.version).toBe(CART_FORMAT_VERSION);
  });

  it.each([
    ["no hay fila", undefined],
    ["no es un objeto", "carrito"],
    ["es de otro formato", row({ version: CART_FORMAT_VERSION + 1 })],
    ["es de otra persona", row({ userId: OTHER })],
    ["es de otra organización", row({ organizationId: OTHER })],
    ["es de otro local", row({ locationId: OTHER })],
    ["no tiene hora", row({ updatedAt: null })],
    ["no tiene carrito", row({ cart: null })],
    [
      "el id de la venta no es UUID v7",
      withCart((c) => void (c.saleId = OTHER)),
    ],
    ["la cantidad es negativa", withLine(0, { quantityMilli: -250 })],
    ["la cantidad es 0", withLine(0, { quantityMilli: 0 })],
    ["la cantidad tiene decimales", withLine(0, { quantityMilli: 0.5 })],
    ["un ítem manual con media unidad", withLine(1, { quantityMilli: 500 })],
    ["el precio es 0", withLine(0, { unitPriceCents: 0 })],
    ["el precio no es un número", withLine(0, { unitPriceCents: "1100" })],
    ["la descripción manual está vacía", withLine(1, { description: " " })],
    ["dos líneas con la misma clave", withLine(1, { key: 1 })],
    [
      "la próxima clave pisaría una línea",
      withCart((c) => void (c.nextKey = 2)),
    ],
    [
      "el mismo producto en dos líneas",
      withCart((c) => {
        const [first] = c.lines as Record<string, unknown>[];
        c.lines = [first, { ...first, key: 2 }];
      }),
    ],
    [
      "el total no entra en rango",
      withLine(0, {
        unitPriceCents: 99_999_999_999_999,
        quantityMilli: 999_999_999_999,
      }),
    ],
    ["trae un campo de más (un costo)", withLine(0, { costCents: 100 })],
  ])("descarta la fila si %s", (_name, stored) => {
    expect(readStoredCart(stored, SCOPE)).toBeNull();
  });
});

describe("el envío guardado (C-20, D11)", () => {
  const PAYLOAD: SalePayload = {
    version: 1,
    id: SALE_ID,
    cash_session_id: "0190a000-0000-4000-8000-0000000000aa",
    sold_at: "2026-12-29T15:00:00.000Z",
    total_cents: 305_000,
    items: [
      {
        line_no: 1,
        item_type: "manual",
        description: "Fotocopias",
        quantity_milli: 1_000,
        unit_price_cents: 305_000,
      },
    ],
    payments: [
      {
        payment_method_id: "0190a000-0000-4000-8000-0000000000c1",
        method_kind: "cash",
        amount_cents: 305_000,
        cash_received_cents: 400_000,
      },
    ],
  };

  it("vuelve el mismo payload, y siempre como incierto: pudo haberse mandado", () => {
    for (const uncertain of [false, true]) {
      expect(
        readStoredCart(row({ pending: PAYLOAD, uncertain }), SCOPE),
      ).toEqual({
        cart: cartWithLines(),
        pending: PAYLOAD,
        uncertain: true,
        updatedAt: NOW,
      });
    }
  });

  it("sin envío, conserva si la venta es incierta", () => {
    const saved = readStoredCart(row({ uncertain: true }), SCOPE);
    expect(saved).toMatchObject({ pending: null, uncertain: true });
  });

  it("una fila de la versión 1 es un carrito sin envío", () => {
    const { pending, uncertain, ...old } = row({
      version: 1,
    }) as Record<string, unknown>;
    expect([pending, uncertain]).toEqual([null, false]);
    expect(readStoredCart(old, SCOPE)).toEqual({
      ...unsent(cartWithLines()),
      updatedAt: NOW,
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ["no tiene la forma", { pending: { version: 1 } }],
    [
      "es de otra venta",
      {
        pending: { ...PAYLOAD, id: "01a1660e-ac00-7000-8000-000000000001" },
      },
    ],
    ["tiene un campo de más", { pending: { ...PAYLOAD, discount: 1 } }],
    ["falta", { pending: undefined }],
    ["la marca de incierta no es válida", { uncertain: "no" }],
  ])(
    "si el envío %s, conserva el carrito con su id como incierto",
    (_n, change) => {
      expect(readStoredCart(row(change), SCOPE)).toEqual({
        cart: cartWithLines(),
        pending: null,
        uncertain: true,
        updatedAt: NOW,
      });
    },
  );

  it("con el carrito dañado no se conserva nada", () => {
    expect(
      readStoredCart(row({ cart: null, pending: PAYLOAD }), SCOPE),
    ).toBeNull();
  });
});

describe("staleCartSince", () => {
  const cart = cartWithLines();

  it("son 30 minutos", () => {
    expect(STALE_CART_MS).toBe(30 * 60 * 1000);
  });

  it.each([
    ["30 minutos justos", cart, STALE_CART_MS, null],
    ["más de 30 minutos", cart, STALE_CART_MS + 1, NOW],
    ["2 horas, pero vacío", { ...cart, lines: [] }, 7_200_000, null],
    ["el reloj del aparato fue para atrás", cart, -7_200_000, null],
  ])("%s", (_name, saved, elapsed, expected) => {
    expect(staleCartSince(saved, NOW, NOW + elapsed)).toBe(expected);
  });
});
