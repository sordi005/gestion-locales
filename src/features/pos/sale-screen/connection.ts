import { useSyncExternalStore } from "react";

import type { CatalogCacheStatus } from "@/features/catalog/cache";

// Conexión y sesión (C-19, design D13). C-34 cambia la fuente, no lo que se muestra.

export type Connection = "online" | "offline" | "signed_out" | "no_access";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function useConnection(cacheStatus: CatalogCacheStatus): Connection {
  const hasNetwork = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  if (cacheStatus === "no-access") return "no_access";
  if (cacheStatus === "unauthenticated") return "signed_out";
  return hasNetwork && cacheStatus !== "stale" ? "online" : "offline";
}
