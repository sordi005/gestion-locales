"use client";

import { useState, useTransition } from "react";
import type { ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";

import { logout } from "../actions";
import { collectLogoutWarnings, runLogoutCleanups } from "../logout-cleanup";

const TEXT = {
  title: "¿Cerrar sesión?",
  back: "Volver",
  confirm: "Cerrar sesión",
} as const;

/**
 * "Cerrar sesión", para el botón del marco y la pantalla de error:
 * 1. pregunta a cada feature si se pierde algo (una venta sin cobrar, C-19) y, si es
 *    así, lo muestra y espera: volver atrás no limpia ni cierra nada;
 * 2. borra los datos locales de la persona (las tareas que registró cada feature, D10);
 * 3. recién después la Server Action cierra la sesión de este dispositivo y lleva a
 *    `/login`. Si se invirtiera el orden, la redirección podría cortar la limpieza.
 */
export function useLogout(): {
  readonly pending: boolean;
  readonly requestLogout: () => void;
  /** Hay que dibujarlo junto al botón. */
  readonly dialog: ReactNode;
} {
  // Dos esperas distintas: el diálogo se abre con la consulta todavía terminando, y si
  // sus botones nacieran deshabilitados el foco no caería en "Volver".
  const [checking, startCheck] = useTransition();
  const [closing, startClosing] = useTransition();
  const [warnings, setWarnings] = useState<readonly string[]>([]);

  function closeSession() {
    startClosing(async () => {
      await runLogoutCleanups("logout");
      await logout();
    });
  }

  function requestLogout() {
    startCheck(async () => {
      const found = await collectLogoutWarnings();
      if (found.length > 0) setWarnings(found);
      else closeSession();
    });
  }

  const dialog = (
    <AlertDialog
      open={warnings.length > 0}
      onOpenChange={(open) => {
        // Mientras se cierra la sesión el diálogo no se puede cerrar.
        if (!open && !closing) setWarnings([]);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{TEXT.title}</AlertDialogTitle>
          <AlertDialogDescription>{warnings.join(" ")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11" disabled={closing}>
            {TEXT.back}
          </AlertDialogCancel>
          <AlertDialogAction
            className="min-h-11"
            variant="destructive"
            disabled={closing}
            onClick={(event) => {
              // Sin esto Radix cerraría el diálogo antes de terminar.
              event.preventDefault();
              closeSession();
            }}
          >
            {TEXT.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { pending: checking || closing, requestLogout, dialog };
}
