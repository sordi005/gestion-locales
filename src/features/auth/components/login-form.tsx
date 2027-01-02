"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";

import { Button } from "@/shared/ui/button";

import { login } from "../actions";
import { RECOVERY_PATH } from "../domain/auth-paths";
import type { LoginNotice } from "../domain/login-notice";
import type { LoginState } from "../form-state";
import { runLogoutCleanups } from "../logout-cleanup";
import { AUTH_BUTTON_CLASS } from "./auth-button-class";
import { AuthNotice } from "./auth-notice";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { PasswordField } from "./password-field";
import { useFocusOnError } from "./use-focus-on-error";

const TEXT = {
  title: "Ingresá a tu kiosco",
  email: "Email",
  password: "Contraseña",
  submit: "Ingresar",
  forgotPassword: "¿Olvidaste tu contraseña?",
} as const;

const INITIAL_STATE: LoginState = {};

type LoginFormProps = {
  /** Destino ya filtrado por `safeNextPath`; la acción lo vuelve a filtrar. */
  next?: string;
  /** Aviso que llega por la URL (`?aviso=contrasena-actualizada` o `?aviso=sin-acceso`). */
  notice?: LoginNotice;
};

export function LoginForm({ next, notice }: LoginFormProps) {
  const [state, formAction, pending] = useActionState(login, INITIAL_STATE);
  // Un error de credenciales deja el foco en la contraseña (queda vacía).
  const formRef = useFocusOnError(state, "password");
  const [passwordVisible, setPasswordVisible] = useState(false);

  // Si la sesión venció o se cerró desde otro lado, al volver acá los datos locales
  // que se reconstruyen del servidor igual se borran (D10). Lo que no se puede
  // reconstruir (una venta a medio cargar) queda: lo dice el motivo. Solo al abrir.
  useEffect(() => {
    void runLogoutCleanups("login-screen");
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-[1.375rem] leading-tight font-semibold">
        {TEXT.title}
      </h2>

      {notice === undefined ? null : <AuthNotice kind={notice} />}

      <form
        ref={formRef}
        action={formAction}
        // Al enviar, la contraseña vuelve a quedar oculta: no se queda en pantalla
        // mientras carga, y el navegador reconoce el campo para guardarla.
        onSubmit={() => setPasswordVisible(false)}
        noValidate
        className="flex flex-col gap-4"
      >
        {next === undefined ? null : (
          <input type="hidden" name="next" value={next} />
        )}

        {state.formError ? <FormAlert>{state.formError}</FormAlert> : null}

        <FormField
          label={TEXT.email}
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={state.values?.email}
          error={state.fieldErrors?.email}
        />
        <PasswordField
          label={TEXT.password}
          name="password"
          visible={passwordVisible}
          onVisibleChange={setPasswordVisible}
          autoComplete="current-password"
          required
          error={state.fieldErrors?.password}
        />

        <Button type="submit" className={AUTH_BUTTON_CLASS} disabled={pending}>
          {TEXT.submit}
        </Button>
      </form>

      <Link
        href={RECOVERY_PATH}
        className="flex min-h-11 items-center justify-center text-center text-brand-ink-soft underline underline-offset-4 hover:text-foreground"
      >
        {TEXT.forgotPassword}
      </Link>
    </div>
  );
}
