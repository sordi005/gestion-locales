import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { serverIsReachable } from "@/shared/lib/server-reachable";

/**
 * Volver a pedir los datos de la caja (D10): con un botón y al volver a la app. Antes
 * comprueba que haya red, porque un `router.refresh()` que falla termina en una carga
 * completa del navegador: se perdería lo escrito y, con ello, el id del reintento.
 * Con `paused` (una hoja abierta) espera a que se cierre.
 */
export function useCashRefresh(paused: boolean) {
  const router = useRouter();
  const [probing, setProbing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [refreshing, startRefresh] = useTransition();

  const pausedNow = useRef(paused);
  const missed = useRef(false);

  const probe = useCallback(async (): Promise<boolean> => {
    setProbing(true);
    const reachable = await serverIsReachable();
    setProbing(false);
    setOffline(!reachable);
    return reachable;
  }, []);

  /** Lo pidió la persona. `false` si no hay conexión: no se refrescó nada. */
  const refresh = useCallback(async (): Promise<boolean> => {
    const reachable = await probe();
    if (reachable) startRefresh(() => router.refresh());
    return reachable;
  }, [probe, router]);

  useEffect(() => {
    pausedNow.current = paused;

    // Solo: al volver a la app o a tener red. Se mira la hoja antes y después de
    // comprobar la red, que con mala señal tarda.
    const refreshAlone = async () => {
      missed.current = true;
      if (pausedNow.current || !(await probe()) || pausedNow.current) return;
      missed.current = false;
      startRefresh(() => router.refresh());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshAlone();
    };
    const onOnline = () => void refreshAlone();

    if (!paused && missed.current) void refreshAlone();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [paused, probe, router]);

  return {
    refresh,
    refreshing: probing || refreshing,
    offline,
    /** Una acción que salió bien trajo datos nuevos: hay red. */
    markOnline: useCallback(() => setOffline(false), []),
  };
}
