import { EyeIcon, EyeOffIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { Button } from "@/shared/ui/button";

import { FormField } from "./form-field";

type PasswordFieldProps = Omit<
  ComponentProps<typeof FormField>,
  "type" | "trailing"
> & {
  /** Si la contraseña se lee. Lo maneja el formulario, que la oculta al enviar. */
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
};

/**
 * Campo de contraseña con el "ojito" para leer lo escrito. El nombre del botón no
 * cambia y su estado va en `aria-pressed`: el lector de pantalla dice "Mostrar la
 * contraseña, activado". Solo cambia el `type`: `name` y `autocomplete` quedan
 * igual, así el gestor de contraseñas sigue reconociendo el campo.
 */
export function PasswordField({
  visible,
  onVisibleChange,
  ...fieldProps
}: PasswordFieldProps) {
  const Icon = visible ? EyeOffIcon : EyeIcon;

  return (
    <FormField
      {...fieldProps}
      type={visible ? "text" : "password"}
      // Visible es un campo de texto: que el teclado no ponga mayúscula ni el
      // navegador mande la contraseña a su corrector.
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      // Edge trae su propio ojito: sin esto se verían dos.
      className="[&::-ms-reveal]:hidden"
      trailing={
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 text-brand-ink-soft [&_svg]:size-5"
          aria-label="Mostrar la contraseña"
          aria-pressed={visible}
          // El foco sigue en el campo: en el celular no se cierra el teclado.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onVisibleChange(!visible)}
        >
          <Icon aria-hidden="true" />
        </Button>
      }
    />
  );
}
