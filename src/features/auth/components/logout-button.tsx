"use client";

import { Button } from "@/shared/ui/button";

import { useLogout } from "./use-logout";

/** "Cerrar sesión" del marco: ver `useLogout`. */
export function LogoutButton() {
  const { pending, requestLogout, dialog } = useLogout();

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={requestLogout}
      >
        Cerrar sesión
      </Button>
      {dialog}
    </>
  );
}
