// Quién tiene la venta entre las pestañas del mismo navegador (C-19, design D6). Dos
// pestañas con el mismo carrito tendrían el mismo `id` de venta: un Web Lock por
// persona y local la deja en una sola.

/** Lo que usa el carrito de `navigator.locks` (se inyecta en los tests). */
export type CartLocks = {
  request(
    name: string,
    options: { readonly signal?: AbortSignal; readonly steal?: boolean },
    callback: () => Promise<void>,
  ): Promise<void>;
};

export type LockResult =
  | { readonly kind: "held"; readonly release: () => void }
  /** Lo tiene otra pestaña. */
  | { readonly kind: "busy" }
  /** El navegador no tiene Web Locks o los negó: se sigue sin protección. */
  | { readonly kind: "unprotected" };

export function browserLocks(): CartLocks | null {
  if (typeof navigator === "undefined" || !("locks" in navigator)) return null;
  const { locks } = navigator;
  return {
    request: (name, options, callback) =>
      locks.request(name, options, callback),
  };
}

/**
 * Pide el lock y lo conserva hasta `release`. Espera hasta `waitMs` en lugar de
 * preguntar "¿está libre?": al volver a montar la pantalla (o recargar), el lock
 * anterior de esta misma pestaña tarda un instante en soltarse y se vería ocupado.
 * Con `steal` se lo saca a quien lo tenga. `onLost`: otra pestaña se lo sacó a esta.
 */
export function acquireCartLock(
  locks: CartLocks | null,
  name: string,
  options: {
    readonly steal: boolean;
    readonly waitMs: number;
    readonly onLost: () => void;
  },
): Promise<LockResult> {
  if (locks === null) return Promise.resolve({ kind: "unprotected" });

  return new Promise((resolve) => {
    let granted = false;
    let release = () => {};
    const untilReleased = new Promise<void>((done) => {
      release = done;
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.waitMs);

    // `steal` y `signal` no se pueden pedir juntos.
    locks
      .request(
        name,
        options.steal ? { steal: true } : { signal: controller.signal },
        () => {
          granted = true;
          clearTimeout(timer);
          resolve({ kind: "held", release });
          return untilReleased;
        },
      )
      .catch(() => {
        clearTimeout(timer);
        if (granted) options.onLost();
        else {
          resolve({
            kind: controller.signal.aborted ? "busy" : "unprotected",
          });
        }
      });
  });
}
