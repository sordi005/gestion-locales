import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { serverIsReachable } from "@/shared/lib/server-reachable";

/** Menos que esto afuera de la app no amerita volver a leer la caja (D2). */
const HIDDEN_LONG_MS = 60_000;

/**
 * Otra persona pudo abrir o cerrar la caja desde otro aparato: al volver a la pestaña
 * después de un rato se vuelve a leer la página. Sin red espera a que vuelva.
 */
export function useRereadCash(): void {
  const router = useRouter();
  useEffect(() => {
    let hiddenAt: number | null = null;
    let owed = false;
    let active = true;

    const reread = async () => {
      if (!(await serverIsReachable()) || !active || !owed) return;
      owed = false;
      router.refresh();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== null && Date.now() - hiddenAt > HIDDEN_LONG_MS) {
        owed = true;
      }
      hiddenAt = null;
      if (owed) void reread();
    };
    const onOnline = () => {
      if (owed) void reread();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
    };
  }, [router]);
}
