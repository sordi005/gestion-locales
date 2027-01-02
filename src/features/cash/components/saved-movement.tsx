"use client";

import { useEffect, useRef } from "react";

import { Button } from "@/shared/ui/button";

/**
 * "Gasto de $ 1.500,00 guardado" (D14). La región ya está en la página cuando llega el
 * texto: así el lector de pantalla la anuncia. El margen al desplazarse deja afuera el
 * encabezado y la barra inferior del celular, que quedan fijos encima.
 */
export function SavedMovementStatus({
  message,
  onDismiss,
}: {
  readonly message: string | null;
  readonly onDismiss: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message !== null) box.current?.scrollIntoView({ block: "nearest" });
  }, [message]);

  return (
    <div
      ref={box}
      tabIndex={-1}
      className={
        message === null
          ? "outline-none"
          : "mb-3 flex scroll-my-24 items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 outline-none"
      }
    >
      <p role="status" className="min-w-0 text-sm font-medium break-words">
        {message}
      </p>
      {message === null ? null : (
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={() => {
            // El botón desaparece: el foco se queda acá, al lado de los movimientos.
            box.current?.focus();
            onDismiss();
          }}
        >
          Entendido
        </Button>
      )}
    </div>
  );
}
