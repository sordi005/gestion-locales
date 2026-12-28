import { useState } from "react";

import { NOTICES } from "./messages";

/**
 * Cierre de una hoja que guarda. Mientras se envía no se cierra. Si no se sabe si se
 * guardó, cerrar pide los movimientos de nuevo; sin red se queda abierta, porque adentro
 * está el único reintento que no duplica (D7).
 */
export function useUnconfirmedClose(options: {
  readonly onClose: () => void;
  /** Resuelve `false` si no se pudo refrescar. */
  readonly onCloseUnconfirmed: () => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  async function close() {
    if (busy) return;
    setCloseError(null);
    if (!unconfirmed) {
      options.onClose();
      return;
    }
    setBusy(true);
    const closed = await options.onCloseUnconfirmed();
    setBusy(false);
    if (closed) setUnconfirmed(false);
    else setCloseError(NOTICES.offlineUnconfirmed);
  }

  return {
    busy,
    unconfirmed,
    closeError,
    close: () => void close(),
    /** Al empezar y al terminar un envío. */
    onBusyChange: (next: boolean) => {
      setBusy(next);
      setCloseError(null);
    },
    onUnconfirmedChange: setUnconfirmed,
  };
}
