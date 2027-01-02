import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import { subscribeHidCapture } from "@/shared/lib/scanner/hid-capture";

/**
 * Con la venta en el cobro o mandándose, el lector no carga nada (C-20, D9). La captura
 * sigue puesta para que su `Enter` no confirme y lo que escribió en un campo se deshaga.
 */
export function useIgnoredReadings(
  container: RefObject<HTMLElement | null>,
  onRead: () => void,
): void {
  const latest = useRef(onRead);
  useEffect(() => {
    latest.current = onRead;
  });
  useEffect(
    () =>
      subscribeHidCapture({
        container: () => container.current,
        onRaw: () => latest.current(),
      }),
    [container],
  );
}
