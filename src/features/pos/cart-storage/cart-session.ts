import { newSaleId } from "@/shared/lib/ids";

import { openCart } from "../domain/cart";
import type { Cart } from "../domain/cart";
import { staleCartSince } from "../domain/stored-cart";
import type { CartScope } from "../domain/stored-cart";
import { onCartsCleared } from "./cart-channel";
import { acquireCartLock, browserLocks } from "./cart-lock";
import type { CartLocks, LockResult } from "./cart-lock";
import { createCartStore } from "./cart-store";
import type { CartStore } from "./cart-store";
import { setUnsavedSale } from "./unsaved-sale";

// La venta en curso en ESTA pestaña (C-19, design D5 a D7): la recupera, la guarda en
// cada cambio y la suelta cuando deja de ser suya. No sabe de React: la pantalla la
// lee con `useSyncExternalStore(session.subscribe, session.getSnapshot)`.
//
// Cómo se usa: con `ready`, la pantalla arma su reducer con `cart` (y `epoch` como
// `key`, para empezar de cero si la venta se volvió a tomar) y llama a `save` con cada
// carrito nuevo. En cualquier otro estado NO tiene que haber un carrito en memoria.

export type CartSessionSnapshot =
  | { readonly status: "loading" }
  | {
      readonly status: "ready";
      /** Cambia cada vez que se vuelve a tomar la venta. */
      readonly epoch: number;
      /** El carrito con el que se abrió; los cambios los tiene la pantalla. */
      readonly cart: Cart;
      /** Hora del último cambio, si hay que preguntar "¿seguís con esta venta?". */
      readonly staleSince: number | null;
      /** `false`: la venta sigue solo en memoria; se pierde al cerrar la pantalla. */
      readonly saved: boolean;
    }
  /** La venta está abierta en otra pestaña: `takeOver()` la trae. */
  | { readonly status: "elsewhere" }
  /** Se cerró la sesión en este aparato: el carrito se borró. */
  | { readonly status: "signed_out" };

export type CartSession = {
  getSnapshot(): CartSessionSnapshot;
  subscribe(listener: () => void): () => void;
  /** Toma la venta si está libre. No hace nada si ya la tiene. */
  start(): void;
  /** Guarda un cambio. Sin la venta en esta pestaña, no hace nada. */
  save(cart: Cart): void;
  /** "Usar acá": se la saca a la otra pestaña y lee lo último guardado. */
  takeOver(): void;
  /** La pantalla se cerró: termina de guardar y suelta la venta. Se puede reabrir. */
  dispose(): void;
};

export type CartSessionOptions = {
  readonly store?: CartStore;
  /** `undefined`: los del navegador; `null`: sin Web Locks. */
  readonly locks?: CartLocks | null;
  readonly now?: () => number;
  readonly newId?: () => string;
  readonly lockWaitMs?: number;
  readonly storageTimeoutMs?: number;
};

/** Cuánto se espera a que otra pestaña suelte la venta antes de decir que la tiene. */
const LOCK_WAIT_MS = 300;

/**
 * Tope de cada operación con IndexedDB, que en algunos navegadores se cuelga sin dar
 * error. Pasado el tope se sigue en memoria: guardar nunca frena una venta.
 */
const STORAGE_TIMEOUT_MS = 3_000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("La base local no contestó a tiempo.")),
      ms,
    );
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Un período con la venta en esta pestaña, desde que la pide hasta que la suelta. */
type Tenure = {
  readonly holder: string;
  /** La pantalla sigue abierta con esta venta. */
  active: boolean;
  /** Ya no es suya: nada de este período se puede volver a escribir. */
  lost: boolean;
  /** Dueño que se controla al escribir; `null` sin Web Locks. */
  owner: string | null;
  release: () => void;
  memoryOnly: boolean;
  lastCart: Cart | null;
  readonly pending: Set<Promise<unknown>>;
};

export function createCartSession(
  scope: CartScope,
  options: CartSessionOptions = {},
): CartSession {
  const store = options.store ?? createCartStore();
  const locks = options.locks === undefined ? browserLocks() : options.locks;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? newSaleId;
  const lockWaitMs = options.lockWaitMs ?? LOCK_WAIT_MS;
  const timeoutMs = options.storageTimeoutMs ?? STORAGE_TIMEOUT_MS;
  const lockName = `pos-cart:${scope.userId}:${scope.locationId}`;

  const listeners = new Set<() => void>();
  let snapshot: CartSessionSnapshot = { status: "loading" };
  let tenure: Tenure | null = null;
  let epoch = 0;
  let stopListening: (() => void) | null = null;

  function publish(next: CartSessionSnapshot): void {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  }

  function setSaved(mine: Tenure, saved: boolean): void {
    if (!mine.active || snapshot.status !== "ready") return;
    if (saved) setUnsavedSale(false);
    if (snapshot.saved !== saved) publish({ ...snapshot, saved });
  }

  /** Lo que hay que esperar antes de soltar el lock: nada queda escribiendo atrás. */
  function track(mine: Tenure, work: Promise<unknown>): void {
    const done = work
      .catch(() => {})
      .finally(() => {
        mine.pending.delete(done);
      });
    mine.pending.add(done);
  }

  /** La venta dejó de ser de esta pestaña: se suelta de la memoria y no se guarda más. */
  function lose(mine: Tenure, status: "elsewhere" | "signed_out"): void {
    if (mine.lost) return;
    mine.lost = true;
    mine.lastCart = null;
    mine.release();
    if (!mine.active) return;
    mine.active = false;
    tenure = null;
    setUnsavedSale(false);
    publish({ status });
  }

  /** Se cerró la sesión en este aparato (lo avisó otra pestaña, o esta misma). */
  function signedOut(): void {
    if (tenure !== null) lose(tenure, "signed_out");
    else publish({ status: "signed_out" });
  }

  async function begin(steal: boolean): Promise<void> {
    const mine: Tenure = {
      holder: newSaleId(),
      active: true,
      lost: false,
      owner: null,
      release: () => {},
      memoryOnly: false,
      lastCart: null,
      pending: new Set(),
    };
    tenure = mine;
    stopListening ??= onCartsCleared(signedOut);
    if (snapshot.status !== "loading") publish({ status: "loading" });

    const lock: LockResult = await acquireCartLock(locks, lockName, {
      steal,
      waitMs: lockWaitMs,
      onLost: () => lose(mine, "elsewhere"),
    });
    if (lock.kind === "held") {
      mine.release = lock.release;
      mine.owner = mine.holder;
    }
    if (!mine.active) return mine.release();
    if (lock.kind === "busy") return lose(mine, "elsewhere");

    const fresh = openCart(newId());
    let opened = { cart: fresh, updatedAt: now() };
    const claiming = withTimeout(
      store.claim(scope, mine.owner, fresh, opened.updatedAt),
      timeoutMs,
    );
    track(mine, claiming);
    try {
      opened = await claiming;
    } catch {
      // No se pudo leer: puede haber una venta guardada que no vimos, así que en este
      // período no se escribe nada encima.
      mine.memoryOnly = true;
    }
    if (!mine.active) return;

    mine.lastCart = opened.cart;
    epoch += 1;
    publish({
      status: "ready",
      epoch,
      cart: opened.cart,
      staleSince: staleCartSince(opened.cart, opened.updatedAt, now()),
      saved: !mine.memoryOnly,
    });
  }

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      if (tenure === null) void begin(false);
    },

    takeOver() {
      if (tenure === null) void begin(true);
    },

    save(cart) {
      const mine = tenure;
      if (mine === null || snapshot.status !== "ready") return;
      // Abrir la pantalla no es un cambio: no toca la hora de lo guardado.
      if (cart === mine.lastCart) return;
      mine.lastCart = cart;
      setUnsavedSale(cart.lines.length > 0);
      if (mine.memoryOnly) return;

      // Sin esperar al anterior: IndexedDB corre las transacciones en el orden en que
      // se piden, así que lo último guardado es siempre el último cambio.
      const saving = withTimeout(
        store.save(scope, mine.owner, cart, now(), () => !mine.lost),
        timeoutMs,
      ).then(
        (outcome) => {
          if (outcome === "taken") lose(mine, "elsewhere");
          else if (outcome === "cleared") lose(mine, "signed_out");
          else if (mine.lastCart === cart) setSaved(mine, true);
        },
        () => setSaved(mine, false),
      );
      track(mine, saving);
    },

    dispose() {
      const mine = tenure;
      tenure = null;
      snapshot = { status: "loading" };
      stopListening?.();
      stopListening = null;
      if (mine === null) return;
      mine.active = false;
      setUnsavedSale(false);
      // El último cambio se guarda aunque la pantalla se cierre enseguida; recién
      // después otra pestaña puede tomar la venta.
      void Promise.allSettled(mine.pending).then(() => {
        mine.release();
        if (tenure === null) store.close();
      });
    },
  };
}
