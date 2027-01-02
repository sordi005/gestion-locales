import type { ComponentProps, ReactNode } from "react";
import { useId } from "react";
import { cn } from "cn";

import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

type FormFieldProps = Omit<ComponentProps<typeof Input>, "id"> & {
  label: string;
  /** Error del campo (ya en castellano): lo marca inválido y lo deja como su descripción. */
  error?: string;
  /** Control dentro del campo, a la derecha (el ojito de la contraseña). */
  trailing?: ReactNode;
};

/**
 * Etiqueta + campo + mensaje de error de los formularios de auth. El error queda
 * asociado con `aria-describedby`, así que el lector de pantalla lo lee junto con
 * el campo; `aria-invalid` también le sirve a `useFocusOnError` para encontrarlo.
 */
export function FormField({
  label,
  error,
  trailing,
  className,
  ...inputProps
}: FormFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          {...inputProps}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            "h-13 px-3 focus-visible:ring-1 focus-visible:ring-ring md:text-base",
            trailing ? "pr-13" : null,
            className,
          )}
        />
        {trailing ? (
          <div className="absolute inset-y-0 right-1 flex items-center">
            {trailing}
          </div>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
