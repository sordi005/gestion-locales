import "fake-indexeddb/auto";

import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

import { openCart } from "../../domain/cart";
import { buildStoredCart } from "../../domain/stored-cart";
import { openCartDb } from "../cart-db";
import { createCartStore } from "../cart-store";
import {
  ANA,
  ANA_OTRO_LOCAL,
  BETO,
  cartOf,
  payloadFor,
  putRaw,
  rawRows,
  saleId,
  unsent,
} from "./support";

// Spec pos-cart-storage "Carrito guardado por persona y local" (tareas 2.1 y 2.2) y
// la mitad de "Una sola pestaña" que depende de la base: quién puede escribir.

const T0 = 1_000_000;
const fresh = () => openCart(saleId(9));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("guardar y leer", () => {
  it("la primera vez no hay nada: queda el carrito nuevo", async () => {
    const store = createCartStore();

    expect(await store.claim(ANA, "p1", fresh(), T0)).toEqual({
      ...unsent(fresh()),
      updatedAt: T0,
    });
    expect(await rawRows()).toHaveLength(1);
  });

  it("al volver a abrir está el mismo carrito, con el mismo id y la hora del último cambio", async () => {
    const before = createCartStore();
    const { cart } = await before.claim(ANA, "p1", openCart(saleId(1)), T0);
    expect(cart.saleId).toBe(saleId(1));
    expect(await before.save(ANA, "p1", unsent(cartOf(1, 3)), T0 + 5)).toBe(
      "saved",
    );
    before.close();

    expect(await createCartStore().claim(ANA, "p2", fresh(), T0 + 100)).toEqual(
      { ...unsent(cartOf(1, 3)), updatedAt: T0 + 5 },
    );
  });

  it("muchos cambios seguidos sin esperar quedan en orden: gana el último", async () => {
    const store = createCartStore();
    await store.claim(ANA, "p1", openCart(saleId(1)), T0);

    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        store.save(ANA, "p1", unsent(cartOf(1, i + 1)), T0 + i),
      ),
    );

    const { cart } = await store.claim(ANA, "p1", fresh(), T0);
    expect(cart).toEqual(cartOf(1, 20));
  });

  it("otra persona y otro local no lo ven, y no lo pisan", async () => {
    const store = createCartStore();
    await store.claim(ANA, "p1", openCart(saleId(1)), T0);
    await store.save(ANA, "p1", unsent(cartOf(1, 2)), T0);

    for (const scope of [BETO, ANA_OTRO_LOCAL]) {
      expect((await store.claim(scope, "p1", fresh(), T0)).cart).toEqual(
        fresh(),
      );
    }

    expect((await store.claim(ANA, "p1", fresh(), T0)).cart).toEqual(
      cartOf(1, 2),
    );
  });
});

describe("el envío sin respuesta (C-20)", () => {
  it("al volver a abrir está, tal cual, y la fila de la versión 1 sigue sirviendo", async () => {
    const store = createCartStore();
    const cart = cartOf(1, 1);
    const pending = payloadFor(cart);
    await store.claim(ANA, "p1", openCart(saleId(1)), T0);
    await store.save(ANA, "p1", { cart, pending, uncertain: true }, T0);
    expect(await store.claim(ANA, "p2", fresh(), T0)).toEqual({
      cart,
      pending,
      uncertain: true,
      updatedAt: T0,
    });

    await putRaw(BETO, {
      ...BETO,
      version: 1,
      cart,
      updatedAt: T0,
      holder: null,
    });
    expect(await store.claim(BETO, "p1", fresh(), T0 + 9)).toEqual({
      ...unsent(cart),
      updatedAt: T0,
    });
  });

  it("un envío dañado se guarda como incierto: volver a abrir no lo olvida", async () => {
    const store = createCartStore();
    const cart = cartOf(1, 1);
    await putRawRow(store, { ...unsent(cart), pending: null });
    const [row] = await rawRows();
    await putRaw(ANA, { ...(row as object), pending: { roto: true } });

    for (const holder of ["p2", "p3"]) {
      expect(await store.claim(ANA, holder, fresh(), T0)).toMatchObject({
        cart,
        pending: null,
        uncertain: true,
      });
    }
  });
});

async function putRawRow(
  store: ReturnType<typeof createCartStore>,
  sale: ReturnType<typeof unsent>,
) {
  await store.claim(ANA, "p1", sale.cart, T0);
  await store.save(ANA, "p1", sale, T0);
}

describe("filas que no sirven", () => {
  it.each([
    ["dañada", { version: 1, cart: "?" }],
    [
      "de otro formato",
      { ...buildStoredCart(ANA, cartOf(1, 2), T0, null), version: 99 },
    ],
    [
      "de otra persona guardada con mi clave",
      buildStoredCart(BETO, cartOf(1, 2), T0, null),
    ],
  ])("una fila %s se descarta y se empieza de cero", async (_name, raw) => {
    const store = createCartStore();
    await store.claim(ANA, "p1", openCart(saleId(1)), T0);
    await putRaw(ANA, raw);

    expect((await store.claim(ANA, "p1", fresh(), T0)).cart).toEqual(fresh());
    expect(await rawRows()).toEqual([buildStoredCart(ANA, fresh(), T0, "p1")]);
  });
});

describe("quién puede escribir", () => {
  it("la pestaña que perdió la venta no la pisa, aunque todavía no se haya enterado", async () => {
    const vieja = createCartStore();
    const nueva = createCartStore();
    await vieja.claim(ANA, "p1", openCart(saleId(1)), T0);
    await vieja.save(ANA, "p1", unsent(cartOf(1, 2)), T0);
    await nueva.claim(ANA, "p2", fresh(), T0);

    expect(await vieja.save(ANA, "p1", unsent(cartOf(1, 5)), T0)).toBe("taken");
    expect((await nueva.claim(ANA, "p2", fresh(), T0)).cart).toEqual(
      cartOf(1, 2),
    );
  });

  it("si se borró al cerrar sesión, no la vuelve a escribir", async () => {
    const store = createCartStore();
    await store.claim(ANA, "p1", openCart(saleId(1)), T0);
    const db = await openCartDb();
    await db.clear("carts");
    db.close();

    expect(await store.save(ANA, "p1", unsent(cartOf(1, 2)), T0)).toBe(
      "cleared",
    );
    expect(await rawRows()).toEqual([]);
  });

  it("no escribe si la venta se soltó mientras el guardado esperaba a la base", async () => {
    const store = createCartStore();
    await store.claim(ANA, "p1", openCart(saleId(1)), T0);

    await store.save(ANA, "p1", unsent(cartOf(1, 2)), T0, () => false);

    expect((await store.claim(ANA, "p1", fresh(), T0)).cart.lines).toEqual([]);
  });

  it("sin Web Locks (sin dueño) las dos pestañas pueden escribir", async () => {
    const a = createCartStore();
    const b = createCartStore();
    await a.claim(ANA, null, openCart(saleId(1)), T0);
    await b.claim(ANA, null, fresh(), T0);

    expect(await a.save(ANA, null, unsent(cartOf(1, 1)), T0)).toBe("saved");
    expect(await b.save(ANA, null, unsent(cartOf(1, 2)), T0)).toBe("saved");
  });
});

it("sin IndexedDB rechaza: quien llama sigue en memoria", async () => {
  Reflect.deleteProperty(globalThis, "indexedDB");

  await expect(
    createCartStore().claim(ANA, "p1", fresh(), T0),
  ).rejects.toThrow();
});
