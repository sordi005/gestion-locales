import type { Result } from "@/shared/lib/result";

// Tipos de lo que devuelven las acciones del admin. Viven acá (y no en
// `actions.ts`) porque un archivo `"use server"` solo puede exportar funciones.

export type FieldErrors = Readonly<Partial<Record<string, string>>>;

export type AdminError = {
  readonly message: string;
  readonly fieldErrors?: FieldErrors;
  /**
   * Solo al invitar: la membresía ya quedó creada aunque la invitación falló (la
   * entrega a una cuenta pendiente), así que el equipo hay que refrescarlo. La
   * acción lo lee y no lo manda al cliente.
   */
  readonly membershipCreated?: true;
};

/** Lo que devuelven los botones de fila (`(input: unknown) => AdminResult<T>`). */
export type AdminResult<T> = Result<T, AdminError>;

/** Estado de un formulario con `useActionState`. */
export type FormState<T = undefined> = {
  readonly message?: string;
  readonly fieldErrors?: FieldErrors;
  readonly result?: T;
};

type WithWarning = {
  /** Algo salió bien pero hay que avisarlo (por ejemplo, la auditoría no quedó). */
  readonly warning?: string;
};

/**
 * Cómo terminó una invitación. `link` lleva el link UNA sola vez, en la respuesta:
 * nunca se guarda, ni se loguea, ni va a la auditoría.
 */
export type InviteOutcome = WithWarning &
  (
    | { readonly kind: "added-existing" }
    | { readonly kind: "email" }
    | { readonly kind: "link"; readonly url: string }
  );

/** Cómo terminó un reenvío: la entrega nueva siempre anula el link anterior. */
export type ResendOutcome = WithWarning & {
  readonly notice: string;
} & (
    | { readonly kind: "email"; readonly email: string }
    | { readonly kind: "link"; readonly url: string }
  );

/** Estados de formulario de cada acción con `useActionState`. */
export type CreateOrganizationState = FormState;
export type CreateLocationState = FormState<{ readonly locationId: string }>;
export type InviteMemberState = FormState<InviteOutcome>;
