const PROBE_TIMEOUT_MS = 8_000;

/**
 * ¿Se llega al servidor? Cualquier respuesta alcanza. `navigator.onLine` no sirve: dice
 * que sí con un wifi sin internet. Va antes de un `router.refresh()`, que si falla por
 * red termina en una carga completa del navegador.
 */
export async function serverIsReachable(): Promise<boolean> {
  try {
    await fetch("/api/ping", {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return true;
  } catch {
    return false;
  }
}
