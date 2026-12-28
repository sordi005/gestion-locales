import "fake-indexeddb/auto";

import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearSavedCarts, unpaidSaleWarning } from "../../logout-cleanup";
import { createCartSession } from "../cart-session";
import type { CartSessionOptions } from "../cart-session";
import { createCartStore } from "../cart-store";
import {
  ANA,
  BETO,
  cartOf,
  createFakeLocks,
  rawRows,
  saleId,
  withProducts,
} from "./support";

// Spec pos-cart-storage "Limpieza del carrito al cerrar sesión" (3.3 y 3.4). Las
// "pestañas" se avisan por un BroadcastChannel de verdad (el de Node).

type Session = ReturnType<typeof createCartSession>;

const WARNING =
  "Hay una venta sin cobrar en este dispositivo. Si cerrás sesión, se pierde.";
let locks = createFakeLocks();
let ids = 0;
const sessions: Session[] = [];

async function open(scope = ANA, options: CartSessionOptions = {}) {
  const session = createCartSession(scope, {
    locks,
    newId: () => saleId(++ids),
    lockWaitMs: 20,
    ...options,
  });
  sessions.push(session);
  session.start();
  await vi.waitFor(() =>
    expect(session.getSnapshot().status).not.toBe("loading"),
  );
  return session;
}

function cartIn(session: Session) {
  const snapshot = session.getSnapshot();
  if (snapshot.status !== "ready") throw new Error(snapshot.status);
  return snapshot.cart;
}

async function sell(session: Session, count: number) {
  const cart = withProducts(cartIn(session), count);
  session.save(cart);
  await vi.waitFor(async () =>
    expect(await rawRows()).toContainEqual(expect.objectContaining({ cart })),
  );
  return cart;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  locks = createFakeLocks();
  ids = 0;
});

afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  vi.unstubAllGlobals();
});

describe("clearSavedCarts", () => {
  it("al cerrar sesión vacía todos los carritos del aparato, de cualquier persona", async () => {
    await sell(await open(), 2);
    await sell(await open(BETO), 1);

    await clearSavedCarts("logout");

    expect(await rawRows()).toEqual([]);
  });

  it("al abrir /login por una sesión vencida no borra nada ni molesta a otra pestaña", async () => {
    const session = await open();
    const cart = await sell(session, 2);

    await clearSavedCarts("login-screen");
    await settle();

    expect(await rawRows()).toEqual([expect.objectContaining({ cart })]);
    expect(session.getSnapshot().status).toBe("ready");
  });

  it("sin nada guardado termina bien, y falla si no hay IndexedDB (lo registra quien la corre)", async () => {
    await clearSavedCarts("logout");
    expect(await rawRows()).toEqual([]);

    Reflect.deleteProperty(globalThis, "indexedDB");
    await expect(clearSavedCarts("logout")).rejects.toThrow();
    await expect(clearSavedCarts("login-screen")).resolves.toBeUndefined();
  });
});

describe("otra pestaña abierta (3.4)", () => {
  it("suelta el carrito de la memoria y no lo vuelve a guardar", async () => {
    const session = await open();
    const cart = await sell(session, 2);

    await clearSavedCarts("logout");
    await vi.waitFor(() =>
      expect(session.getSnapshot()).toEqual({ status: "signed_out" }),
    );
    session.save(withProducts(cart, 1));
    await settle();

    expect(await rawRows()).toEqual([]);
  });

  it("un cambio que se cruza con el cierre tampoco queda guardado", async () => {
    const session = await open();
    const cart = await sell(session, 1);

    const clearing = clearSavedCarts("logout");
    for (let i = 1; i <= 5; i++) {
      session.save(withProducts(cart, i));
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await clearing;
    await settle();

    expect(await rawRows()).toEqual([]);
    expect(session.getSnapshot()).toEqual({ status: "signed_out" });
  });

  it("aunque el aviso no llegue nunca (pestaña congelada), no reescribe la venta", async () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const session = await open();
    const cart = await sell(session, 1);

    await clearSavedCarts("logout");
    expect(session.getSnapshot().status).toBe("ready");
    session.save(withProducts(cart, 1));

    await vi.waitFor(() =>
      expect(session.getSnapshot()).toEqual({ status: "signed_out" }),
    );
    expect(await rawRows()).toEqual([]);
  });

  it("la que decía 'abierta en otra pestaña' también se entera", async () => {
    await sell(await open(), 1);
    const second = await open();
    expect(second.getSnapshot().status).toBe("elsewhere");

    await clearSavedCarts("logout");

    await vi.waitFor(() =>
      expect(second.getSnapshot().status).toBe("signed_out"),
    );
  });

  it("después de volver a ingresar, empieza una venta nueva y vacía", async () => {
    const session = await open();
    const { saleId: before } = await sell(session, 1);
    await clearSavedCarts("logout");
    await vi.waitFor(() =>
      expect(session.getSnapshot().status).toBe("signed_out"),
    );

    session.start();

    await vi.waitFor(() => expect(cartIn(session).lines).toEqual([]));
    expect(cartIn(session).saleId).not.toBe(before);
  });

  it("un mensaje ajeno en el canal no suelta la venta", async () => {
    const session = await open();
    const channel = new BroadcastChannel("pos-cart");
    for (const message of ["cleared", null, { type: "otro" }]) {
      channel.postMessage(message);
    }
    await settle();
    channel.close();

    expect(session.getSnapshot().status).toBe("ready");
  });
});

describe("unpaidSaleWarning", () => {
  it("sin ventas, o con una vacía, no hay nada que avisar", async () => {
    expect(await unpaidSaleWarning()).toBeNull();

    await open();
    expect(await unpaidSaleWarning()).toBeNull();
  });

  it("con una venta cargada avisa, sin decir qué tiene ni de quién es", async () => {
    await sell(await open(BETO), 2);

    expect(await unpaidSaleWarning()).toBe(WARNING);
  });

  it("también avisa si la venta sigue solo en memoria porque no se pudo guardar", async () => {
    const real = createCartStore();
    const session = await open(ANA, {
      store: { ...real, save: () => Promise.reject(new Error("sin lugar")) },
    });
    session.save(cartOf(1, 1));
    await settle();
    expect(await unpaidSaleWarning()).toBe(WARNING);

    session.dispose();
    expect(await unpaidSaleWarning()).toBeNull();
  });

  it("si no se puede leer la base, avisa solo por lo que hay en memoria", async () => {
    Reflect.deleteProperty(globalThis, "indexedDB");
    const session = await open();
    session.save(withProducts(cartIn(session), 1));

    expect(await unpaidSaleWarning()).toBe(WARNING);
  });
});
