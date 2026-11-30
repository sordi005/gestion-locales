"use client";

import type { FormEvent } from "react";
import { startTransition } from "react";

/**
 * `onSubmit` para un formulario con `useActionState`: llama a la acción con el
 * `FormData` DENTRO de una transición, igual que `<form action>`, pero sin que React
 * 19 vacíe el formulario al terminar. Los formularios del admin tienen campos
 * controlados (el estado del formulario no devuelve lo escrito) y un selector de
 * Radix cuyo campo nativo el reseteo del navegador deja en el valor inicial: con
 * un error, la persona tiene que conservar todo lo que escribió y eligió.
 */
export function useFormSubmit(formAction: (formData: FormData) => void) {
  return function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  };
}
