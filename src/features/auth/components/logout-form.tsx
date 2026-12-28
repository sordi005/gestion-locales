"use client";

import { Button } from "@/shared/ui/button";

import { logout } from "../actions";
import { useLogout } from "./use-logout";

/**
 * "Cerrar sesión" de la pantalla de error: un formulario hacia la Server Action, que
 * también funciona si el resto de la app no llegó a cargar (en ese caso, sin aviso ni
 * limpieza). Con la app andando hace lo mismo que `LogoutButton`.
 */
export function LogoutForm() {
  const { pending, requestLogout, dialog } = useLogout();

  return (
    <>
      <form
        action={logout}
        onSubmit={(event) => {
          event.preventDefault();
          requestLogout();
        }}
      >
        <Button type="submit" size="lg" variant="outline" disabled={pending}>
          Cerrar sesión
        </Button>
      </form>
      {dialog}
    </>
  );
}
