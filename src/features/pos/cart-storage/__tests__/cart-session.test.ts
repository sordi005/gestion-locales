import "fake-indexeddb/auto";

import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openCart } from "../../domain/cart";
import { STALE_CART_MS } from "../../domain/stored-cart";
import { CART_STORE_NAME, openCartDb } from "../cart-db";
import { createCartSession } from "../cart-session";
import type { CartSessionOptions, CartSessionSnapshot } from "../cart-session";
import { createCartStore } from "../cart-store";
import type { CartStore } from "../cart-store";
import {
  ANA,
  ANA_OTRO_LOCAL,
  BETO,
  createFakeLocks,
  payloadFor,
  rawRows,
  saleId,
  unsent,
  withProducts,
} from "./support";

// Spec pos-cart-storage "Recuperar el carrito al abrir" (2.3) y "Una sola pestaña con
// la venta" (2.4). Cada `open()` hace de una pestaña: comparten la base y los locks.

type Session = ReturnType<typeof createCartSession>;
type Ready = Extract<CartSessionSnapshot, { status: "ready" }>;

const LOCK_WAIT_MS = 20;
let locks = createFakeLocks();
let ids = 0;
const sessions: Session[] = [];

function open(scope = ANA, options: CartSessionOptions = {}): Session {
  const session = createCartSession(scope, {
    locks,
    newId: () => saleId(++ids),
    lockWaitMs: LOCK_WAIT_MS,
    ...options,
  });
  sessions.push(session);
  session.start();
  return session;
}

const until = <S extends CartSessionSnapshot["status"]>(
  session: Session,
  status: S,
) =>
  vi.waitFor(() => {
    const snapshot = session.getSnapshot();
    if (snapshot.status !== status) {
      throw new Error(`Está en ${snapshot.status}, se esperaba ${status}`);
    }
    return snapshot as Extract<CartSessionSnapshot, { status: S }>;
  });
const ready = (session: Session): Promise<Ready> => until(session, "ready");

/** Agrega productos al carrito de la pestaña y espera que quede guardado. */
async function sell(session: Session, count: number) {
  const { cart } = await ready(session);
  const next = withProducts(cart, count);
  session.save(next);
  await vi.waitFor(async () =>
    expect(await rawRows()).toContainEqual(
      expect.objectContaining({ cart: next }),
    ),
  );
  return next;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

/** Una base que falla en lo que se le pida. */
function storeWith(overrides: Partial<CartStore>): CartStore {
  return { ...createCartStore(), ...overrides };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  locks = createFakeLocks();
  ids = 0;
});

afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
});

describe("abrir y recuperar", () => {
  it("mientras lee está cargando; después entrega un carrito vacío con id nuevo", async () => {
    const session = open();
    expect(session.getSnapshot()).toEqual({ status: "loading" });

    expect(await ready(session)).toMatchObject({
      cart: { saleId: saleId(1), lines: [] },
      staleSince: null,
      saved: true,
    });
  });

  it("al recargar está la misma venta, con el mismo id", async () => {
    const first = open();
    const cart = await sell(first, 3);
    first.dispose();

    expect((await ready(open())).cart).toEqual(cart);
  });

  it("el último cambio se guarda aunque la pantalla se cierre enseguida", async () => {
    const first = open();
    const { cart } = await ready(first);
    const next = withProducts(cart, 2);
    first.save(next);
    first.dispose();

    expect((await ready(open())).cart).toEqual(next);
  });

  it("otra persona y otro local empiezan vacíos", async () => {
    await sell(open(), 2);

    expect((await ready(open(BETO))).cart.lines).toEqual([]);
    expect((await ready(open(ANA_OTRO_LOCAL))).cart.lines).toEqual([]);
  });

  it("montar dos veces seguidas (StrictMode) no se bloquea a sí misma", async () => {
    const session = open();
    session.dispose();
    session.start();
    await ready(session);
    session.dispose();
    session.start();

    expect((await ready(session)).cart.lines).toEqual([]);
  });

  it("avisa a quien escucha en cada cambio, y deja de avisar", async () => {
    const session = open();
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    await ready(session);
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    listener.mockClear();
    session.dispose();
    session.start();
    await ready(session);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("carrito de más de 30 minutos (2.3)", () => {
  it.each([
    ["a los 30 minutos justos no pregunta", STALE_CART_MS, false],
    ["pasados los 30 minutos dice desde cuándo", STALE_CART_MS + 1, true],
  ])("%s, y no lo borra", async (_name, elapsed, stale) => {
    let clock = 5_000_000;
    const now = () => clock;
    const first = open(ANA, { now });
    const cart = await sell(first, 2);
    const savedAt = clock;
    first.dispose();
    clock += elapsed;

    const snapshot = await ready(open(ANA, { now }));

    expect(snapshot.staleSince).toBe(stale ? savedAt : null);
    expect(snapshot.cart).toEqual(cart);
  });

  it("abrir sin cambiar nada no lo rejuvenece", async () => {
    let clock = 5_000_000;
    const now = () => clock;
    const first = open(ANA, { now });
    await sell(first, 1);
    first.dispose();

    clock += STALE_CART_MS - 1;
    const second = open(ANA, { now });
    second.save((await ready(second)).cart);
    second.dispose();
    clock += 2;

    expect((await ready(open(ANA, { now }))).staleSince).toBe(5_000_000);
  });
});

describe("si IndexedDB falla (2.2)", () => {
  it("si no se puede leer, se vende en memoria con aviso y no se pisa lo que no se pudo leer", async () => {
    const save = vi.fn<CartStore["save"]>();
    const session = open(ANA, {
      store: storeWith({ claim: () => Promise.reject(new Error("x")), save }),
    });

    const snapshot = await ready(session);
    expect(snapshot).toMatchObject({ saved: false, cart: { lines: [] } });

    session.save(withProducts(snapshot.cart, 1));
    await settle();
    expect(save).not.toHaveBeenCalled();
    expect(session.getSnapshot()).toMatchObject({ saved: false });
  });

  it("si la lectura se cuelga, no deja la pantalla esperando", async () => {
    const session = open(ANA, {
      store: storeWith({ claim: () => new Promise(() => {}) }),
      storageTimeoutMs: 20,
    });

    expect(await ready(session)).toMatchObject({ saved: false });
  });

  it("si un guardado falla avisa, y cuando vuelve a andar deja de avisar", async () => {
    const real = createCartStore();
    const save = vi
      .fn<CartStore["save"]>(real.save)
      .mockRejectedValueOnce(new Error("sin lugar"));
    const session = open(ANA, { store: { ...real, save } });
    const { cart, epoch } = await ready(session);

    session.save(withProducts(cart, 1));
    await vi.waitFor(() =>
      expect(session.getSnapshot()).toMatchObject({ saved: false, epoch }),
    );

    session.save(withProducts(cart, 2));
    await vi.waitFor(() =>
      expect(session.getSnapshot()).toMatchObject({ saved: true, epoch }),
    );
  });
});

describe("una sola pestaña con la venta (2.4)", () => {
  it("la segunda dice que está abierta en otra y no toca lo guardado", async () => {
    const first = open();
    const cart = await sell(first, 2);
    const second = open();

    await until(second, "elsewhere");
    second.save(withProducts(cart, 5));
    await settle();

    expect(await rawRows()).toEqual([expect.objectContaining({ cart })]);
    expect(first.getSnapshot().status).toBe("ready");
  });

  it("'Usar acá' trae lo último guardado y bloquea a la primera, que no vuelve a guardar", async () => {
    const first = open();
    const cart = await sell(first, 2);
    const second = open();
    await until(second, "elsewhere");

    second.takeOver();

    expect((await ready(second)).cart).toEqual(cart);
    await until(first, "elsewhere");
    first.save(withProducts(cart, 4));
    await settle();
    expect(await rawRows()).toEqual([expect.objectContaining({ cart })]);

    const more = withProducts(cart, 1);
    second.save(more);
    await vi.waitFor(async () =>
      expect(await rawRows()).toEqual([
        expect.objectContaining({ cart: more }),
      ]),
    );
  });

  it("se puede ir y volver: la primera la recupera con lo que agregó la segunda", async () => {
    const first = open();
    await sell(first, 1);
    const second = open();
    await until(second, "elsewhere");
    second.takeOver();
    const cart = await sell(second, 1);
    await until(first, "elsewhere");

    first.takeOver();

    expect((await ready(first)).cart).toEqual(cart);
    await until(second, "elsewhere");
  });

  it("si la perdió sin enterarse, el guardado se lo dice", async () => {
    const first = open();
    const cart = await sell(first, 1);
    // Otra pestaña la tomó y el navegador todavía no avisó.
    await createCartStore().claim(ANA, "otra", cart, 0);

    first.save(withProducts(cart, 1));

    await until(first, "elsewhere");
    expect(await rawRows()).toEqual([expect.objectContaining({ cart })]);
  });

  it("al cerrar la primera, la siguiente entra sin preguntar", async () => {
    const first = open();
    const cart = await sell(first, 2);
    first.dispose();

    expect((await ready(open())).cart).toEqual(cart);
  });

  it("otra persona u otro local no quedan bloqueados", async () => {
    await ready(open());

    await ready(open(BETO));
    await ready(open(ANA_OTRO_LOCAL));
  });

  it.each([
    ["sin Web Locks", null],
    [
      "con Web Locks que fallan",
      { request: () => Promise.reject(new Error("SecurityError")) },
    ],
  ])("%s funciona igual, sin protección", async (_name, broken) => {
    const first = open(ANA, { locks: broken });
    const second = open(ANA, { locks: broken });
    await ready(first);
    await ready(second);

    const cart = await sell(second, 2);
    const more = await sell(first, 1);

    expect(more).not.toEqual(cart);
    expect(first.getSnapshot()).toMatchObject({ status: "ready", saved: true });
  });
});

it("no suelta la venta con una lectura a medio hacer: la siguiente pestaña la toma después", async () => {
  const real = createCartStore();
  let finish = () => {};
  const claim = vi.fn<CartStore["claim"]>(async (...args) => {
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    return real.claim(...args);
  });
  const first = open(ANA, { store: { ...real, claim } });
  await vi.waitFor(() => expect(claim).toHaveBeenCalled());
  first.dispose();

  const second = open(ANA, { lockWaitMs: 1_000 });
  await settle();
  expect(second.getSnapshot().status).toBe("loading");

  finish();
  const { cart } = await ready(second);
  second.save(withProducts(cart, 1));
  await settle();
  expect(second.getSnapshot()).toMatchObject({ status: "ready", saved: true });
});

describe("guardar el envío antes de mandarlo (C-20, D4)", () => {
  async function toSend(session: Session) {
    const cart = await sell(session, 1);
    return { cart, pending: payloadFor(cart), uncertain: false };
  }

  it("avisa cuando ya quedó en la base, y al recargar está el mismo envío", async () => {
    const session = open();
    const sale = await toSend(session);

    expect(await session.saveSale(sale)).toBe("saved");
    expect(await rawRows()).toEqual([expect.objectContaining(sale)]);
    session.dispose();

    expect(await ready(open())).toMatchObject({ ...sale, uncertain: true });
  });

  it("sin envío, la pantalla abre sin nada pendiente", async () => {
    expect(await ready(open())).toMatchObject({
      pending: null,
      uncertain: false,
    });
  });

  it("si otra pestaña tomó la venta, dice que se perdió: no hay que mandarla", async () => {
    const session = open();
    const sale = await toSend(session);
    await createCartStore().claim(ANA, "otra", sale.cart, 0);

    expect(await session.saveSale(sale)).toBe("lost");
    expect(session.getSnapshot().status).toBe("elsewhere");
    expect(await session.saveSale(sale)).toBe("lost");
    expect(JSON.stringify(await rawRows())).not.toContain("Marta");
  });

  it("si se cerró la sesión, también", async () => {
    const session = open();
    const sale = await toSend(session);
    const db = await openCartDb();
    await db.clear(CART_STORE_NAME);
    db.close();

    expect(await session.saveSale(sale)).toBe("lost");
    expect(session.getSnapshot().status).toBe("signed_out");
    expect(await rawRows()).toEqual([]);
  });

  it.each<[string, () => ReturnType<CartStore["save"]>]>([
    ["falla", () => Promise.reject(new Error("sin lugar"))],
    ["se cuelga", () => new Promise(() => {})],
  ])(
    "si guardar %s, lo dice y la venta sigue en esta pestaña",
    async (_n, broken) => {
      const real = createCartStore();
      const save = vi.fn<CartStore["save"]>(real.save);
      const session = open(ANA, {
        store: { ...real, save },
        storageTimeoutMs: 200,
      });
      const sale = await toSend(session);
      save.mockImplementationOnce(broken);

      expect(await session.saveSale(sale)).toBe("not_saved");
      expect(session.getSnapshot()).toMatchObject({
        status: "ready",
        saved: false,
      });

      // Reintentar lo mismo vuelve a probar.
      expect(await session.saveSale(sale)).toBe("saved");
      expect(session.getSnapshot()).toMatchObject({ saved: true });
    },
  );

  it("si no se pudo leer al abrir, no se guarda pero se puede mandar", async () => {
    const session = open(ANA, {
      store: storeWith({ claim: () => Promise.reject(new Error("x")) }),
    });
    const { cart } = await ready(session);
    const sold = withProducts(cart, 1);

    expect(
      await session.saveSale({
        cart: sold,
        pending: payloadFor(sold),
        uncertain: false,
      }),
    ).toBe("not_saved");
  });

  it("guardar dos veces lo mismo escribe una sola y contesta igual", async () => {
    const real = createCartStore();
    const save = vi.fn<CartStore["save"]>(real.save);
    const session = open(ANA, { store: { ...real, save } });
    const sale = await toSend(session);
    save.mockClear();

    expect(
      await Promise.all([
        session.saveSale(sale),
        session.saveSale({ ...sale }),
      ]),
    ).toEqual(["saved", "saved"]);
    expect(save).toHaveBeenCalledOnce();
  });

  it("cambiar una línea conserva que la venta es incierta", async () => {
    const session = open();
    const { cart } = await toSend(session);
    await session.saveSale({ cart, pending: null, uncertain: true });

    const corrected = withProducts(cart, 1);
    session.save(corrected);
    session.dispose();

    expect(await ready(open())).toMatchObject({
      cart: corrected,
      uncertain: true,
    });
  });

  it("si falló guardar el envío, el cambio siguiente no olvida que es incierta", async () => {
    const real = createCartStore();
    const save = vi.fn<CartStore["save"]>(real.save);
    const session = open(ANA, { store: { ...real, save } });
    const { cart } = await toSend(session);
    save.mockRejectedValueOnce(new Error("sin lugar"));
    await session.saveSale({ cart, pending: null, uncertain: true });

    session.save(withProducts(cart, 1));
    session.dispose();

    expect(await ready(open())).toMatchObject({ uncertain: true });
  });

  it("con la venta nueva no queda nada del envío: ni la referencia", async () => {
    const session = open();
    await session.saveSale(await toSend(session));
    expect(JSON.stringify(await rawRows())).toContain("Marta");

    const next = openCart(saleId(99));
    session.save(next);
    await vi.waitFor(async () =>
      expect(await rawRows()).toEqual([expect.objectContaining(unsent(next))]),
    );
    expect(JSON.stringify(await rawRows())).not.toContain("Marta");
  });
});
