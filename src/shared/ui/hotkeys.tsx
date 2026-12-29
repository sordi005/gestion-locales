"use client";

import { useEffect, useRef } from "react";
import type { RefObject } from "react";

// Atajos de teclado de una pantalla (C-19, design D10). Escucha en `window`, en la
// fase normal: la captura del lector USB va antes y frena lo suyo. No sabe qué hace
// cada acción ni qué tecla la dispara: eso lo decide quien lo usa.

type HotkeysProps<Action extends string> = {
  /** La acción de una tecla, o `null` si no es un atajo. */
  readonly resolve: (event: KeyboardEvent) => Action | null;
  /** Una acción sin función no hace nada y NO bloquea su tecla. */
  readonly actions: Readonly<Partial<Record<Action, () => void>>>;
  /** Campo principal: con el foco ahí corren todos los atajos. */
  readonly mainField: RefObject<HTMLInputElement | null>;
  /** Los que en el campo principal corren solo si está vacío (borran texto). */
  readonly onlyWhenEmpty: readonly Action[];
  /** Los únicos que corren con el foco en otro campo de texto. */
  readonly inOtherFields: readonly Action[];
  /** Los que se repiten al dejar la tecla apretada. */
  readonly repeatable: readonly Action[];
};

/** Diálogos y hojas abiertos: los de Radix no ponen `aria-modal`. */
const OPEN_MODAL = [
  '[aria-modal="true"]',
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
].join(",");

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input, textarea, select"))
  );
}

export function Hotkeys<Action extends string>(props: HotkeysProps<Action>) {
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      // Con algo abierto, el `Enter` y el `Esc` son de ese diálogo.
      if (document.querySelector(OPEN_MODAL) !== null) return;

      const { resolve, actions, mainField, ...rules } = latest.current;
      const action = resolve(event);
      if (action === null) return;
      const run = actions[action];
      if (run === undefined) return;

      const field = mainField.current;
      if (field !== null && event.target === field) {
        if (field.value !== "" && rules.onlyWhenEmpty.includes(action)) return;
      } else if (
        isEditable(event.target) &&
        !rules.inOtherFields.includes(action)
      ) {
        return;
      }

      event.preventDefault();
      if (event.repeat && !rules.repeatable.includes(action)) return;
      run();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return null;
}
