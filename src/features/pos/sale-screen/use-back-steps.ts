"use client";

import { useEffect, useReducer, useRef } from "react";

// El "atrás" del celular retrocede un paso del cobro en vez de sacar de Vender (C-20,
// D2). Cada paso es una entrada del historial con la misma dirección, que solo guarda
// su número. Se suman cuando la persona avanza y no cuando vuelve: Chrome en Android
// saltea las que una página agrega sin que nadie la toque.

/** Mientras se manda una venta: "atrás" repetido no llega a salir de la pantalla. */
export const SUBMITTING_STEPS = 6;

const KEY = "saleStep";

function stepIn(state: unknown): number {
  if (typeof state !== "object" || state === null || !(KEY in state)) return 0;
  const step = state[KEY];
  return typeof step === "number" ? step : 0;
}

/**
 * @param steps pasos desde el carrito (0: nada que retroceder)
 * @param onBack se llama una vez por paso; si la pantalla no retrocede, se queda igual
 */
export function useBackSteps(steps: number, onBack: () => void): void {
  const latest = useRef({ steps, onBack });
  useEffect(() => {
    latest.current = { steps, onBack };
  });
  /** El paso de la entrada actual del historial. */
  const at = useRef<number | null>(null);
  /** Se pidió volver desde acá: ese aviso del navegador no es de la persona. */
  const discarding = useRef(false);
  const [checks, checkAgain] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    at.current ??= stepIn(window.history.state);
    if (discarding.current || at.current === steps) return;
    if (at.current > steps) {
      discarding.current = true;
      window.history.go(steps - at.current);
      return;
    }
    // Al descartar los pasos, el navegador movería la pantalla a donde estaba antes:
    // taparía el resumen de la venta.
    window.history.scrollRestoration = "manual";
    while (at.current < steps) {
      at.current += 1;
      // Sin dirección: Next suma lo suyo y no navega.
      window.history.pushState({ [KEY]: at.current }, "");
    }
  }, [steps, checks]);

  useEffect(() => {
    const page = window.location.pathname;
    const onPopState = (event: PopStateEvent) => {
      // Ya es otra pantalla: no es un paso de esta.
      if (window.location.pathname !== page) return;
      const from = at.current ?? 0;
      const landed = stepIn(event.state);
      at.current = landed;
      if (landed === 0) window.history.scrollRestoration = "auto";
      if (discarding.current) {
        discarding.current = false;
        return checkAgain();
      }
      for (let step = from; step > landed; step -= 1) latest.current.onBack();
      // Sin nada atrás, o adelante hacia un cobro que ya se dejó.
      if (landed === 0 || landed > latest.current.steps) checkAgain();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.history.scrollRestoration = "auto";
    };
  }, []);
}
