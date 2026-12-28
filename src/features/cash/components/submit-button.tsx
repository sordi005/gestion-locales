import type { ComponentProps } from "react";

import { Button } from "@/shared/ui/button";
import { Spinner } from "@/shared/ui/spinner";

/** Botón de guardar: 44 px, y apagado con un indicador mientras se envía. */
export function SubmitButton({
  pending,
  children,
  ...props
}: ComponentProps<typeof Button> & { readonly pending: boolean }) {
  return (
    <Button type="submit" className="h-11" disabled={pending} {...props}>
      {pending ? (
        <Spinner data-icon="inline-start" aria-label="Guardando" />
      ) : null}
      {children}
    </Button>
  );
}
