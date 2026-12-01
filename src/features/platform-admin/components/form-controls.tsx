import type { ComponentProps, ReactNode } from "react";
import { useId } from "react";

import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Spinner } from "@/shared/ui/spinner";

// Piezas chicas que comparten los formularios del admin: campo de texto, selector,
// botón de envío con Spinner y avisos. Alto mínimo de 44 px en todo lo que se toca
// (celular). Los errores van en castellano, asociados al campo con
// `aria-describedby` y marcándolo `aria-invalid`.

/** Texto del error de un campo (nada si no hay). */
export function FieldError({
  id,
  message,
}: {
  readonly id: string;
  readonly message: string | undefined;
}) {
  if (message === undefined || message === "") return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  );
}

type TextFieldProps = Omit<ComponentProps<typeof Input>, "id"> & {
  readonly label: string;
  readonly error?: string | undefined;
  /** Ayuda corta debajo del campo (se lee junto con el campo). */
  readonly hint?: string;
};

/** Etiqueta + campo + ayuda + error, con el error asociado al campo. */
export function TextField({
  label,
  error,
  hint,
  ...inputProps
}: TextFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const invalid = error !== undefined && error !== "";
  const describedBy =
    [hint === undefined ? null : hintId, invalid ? errorId : null]
      .filter((value): value is string => value !== null)
      .join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        {...inputProps}
        id={id}
        className="h-11 text-base md:text-sm"
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
      />
      {hint === undefined ? null : (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={errorId} message={error} />
    </div>
  );
}

export type SelectOption = {
  readonly value: string;
  readonly label: string;
};

type SelectFieldProps = {
  readonly label: string;
  /** Nombre del campo en el `FormData` (un `<input hidden>` lo lleva). */
  readonly name: string;
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly options: readonly SelectOption[];
  readonly error?: string | undefined;
  readonly disabled?: boolean;
};

/** Selector (Radix) con etiqueta y error; el valor viaja en un campo oculto. */
export function SelectField({
  label,
  name,
  value,
  onValueChange,
  options,
  error,
  disabled,
}: SelectFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const invalid = error !== undefined && error !== "";

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <input type="hidden" name={name} value={value} />
      <Select value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectTrigger
          id={id}
          className="h-11 w-full text-base md:text-sm"
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? errorId : undefined}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldError id={errorId} message={error} />
    </div>
  );
}

type SubmitButtonProps = Omit<ComponentProps<typeof Button>, "type"> & {
  readonly pending: boolean;
  /** Lo que dice mientras envía ("Creando…"). */
  readonly pendingLabel: string;
  readonly children: ReactNode;
};

/** Botón de envío: mientras corre muestra un Spinner y queda deshabilitado. */
export function SubmitButton({
  pending,
  pendingLabel,
  children,
  className,
  ...buttonProps
}: SubmitButtonProps) {
  return (
    <Button
      {...buttonProps}
      type="submit"
      className={`min-h-11 ${className ?? ""}`}
      disabled={pending || buttonProps.disabled === true}
    >
      {pending ? (
        <>
          <Spinner aria-label={pendingLabel.replace("…", "")} />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

/** Aviso de error de todo el formulario o de una fila (`role="alert"`). */
export function ErrorNotice({ message }: { readonly message: string }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

/** Aviso que no bloquea (por ejemplo, la auditoría que no quedó): se lee sin cortar. */
export function WarningNotice({ message }: { readonly message: string }) {
  return (
    <p
      role="status"
      className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-2.5 py-2 text-sm"
    >
      {message}
    </p>
  );
}

/** Confirmación de algo que salió bien (`role="status"`: se anuncia sin interrumpir). */
export function SuccessNotice({ message }: { readonly message: string }) {
  return (
    <p
      role="status"
      className="rounded-lg border border-border bg-muted/50 px-2.5 py-2 text-sm"
    >
      {message}
    </p>
  );
}
