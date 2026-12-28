// Aviso entre pestañas de que se cerró la sesión y los carritos se borraron (C-19,
// design D7). Sirve para que las otras suelten la venta de la memoria enseguida; que no
// la vuelvan a guardar lo asegura la base (`cart-store.ts`), aunque el aviso se pierda.

const CART_CHANNEL_NAME = "pos-cart";
const CLEARED = "cleared";

export function announceCartsCleared(): void {
  if (typeof BroadcastChannel !== "function") return;
  const channel = new BroadcastChannel(CART_CHANNEL_NAME);
  channel.postMessage({ type: CLEARED });
  channel.close();
}

/** Escucha el aviso; devuelve cómo dejar de escuchar. */
export function onCartsCleared(listener: () => void): () => void {
  if (typeof BroadcastChannel !== "function") return () => {};
  const channel = new BroadcastChannel(CART_CHANNEL_NAME);
  channel.addEventListener("message", (event: { readonly data: unknown }) => {
    const { data } = event;
    if (
      typeof data === "object" &&
      data !== null &&
      "type" in data &&
      data.type === CLEARED
    ) {
      listener();
    }
  });
  return () => channel.close();
}
