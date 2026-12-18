"use client";

import { useEffect } from "react";

// Se importa por su efecto: el layout raíz monta este componente en todas las
// páginas, así el aviso de instalación no se pierde (ver el módulo).
import "../install-prompt-store";
import { isStandalone } from "../standalone";

async function register(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  // En desarrollo, solo paso: ver `public/sw.js`.
  const url =
    process.env.NODE_ENV === "production" ? "/sw.js" : "/sw.js?cache=off";
  try {
    await navigator.serviceWorker.register(url, {
      scope: "/",
      updateViaCache: "none",
    });
  } catch (error) {
    // Solo el tipo de error (regla dura 15).
    console.error(
      "pwa: no se pudo registrar el service worker",
      error instanceof Error ? error.name : typeof error,
    );
  }
}

/** Instalada, pide que el sistema no borre lo guardado (iOS lo hace solo). */
async function keepStorage(): Promise<void> {
  if (!isStandalone() || !navigator.storage?.persist) return;
  try {
    if (!(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    // Sin permiso todo sigue igual: la caché se rearma desde el servidor.
  }
}

/** No dibuja nada. */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    void register();
    void keepStorage();
  }, []);
  return null;
}
