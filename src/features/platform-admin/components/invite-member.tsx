"use client";

import { useActionState, useId, useState } from "react";

import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Label } from "@/shared/ui/label";

import { inviteMember } from "../actions";
import type { InviteMemberState } from "../domain/results";
import type { MemberRole } from "../domain/schemas";
import {
  ROLE_LABELS,
  hasActiveLocation,
  type LocationView,
} from "../domain/views";
import {
  ErrorNotice,
  FieldError,
  SelectField,
  SubmitButton,
  SuccessNotice,
  TextField,
  WarningNotice,
  type SelectOption,
} from "./form-controls";
import { InviteLinkDialog, type InviteLink } from "./invite-link-dialog";
import { useFormSubmit } from "./use-form-submit";

export type DeliveryMode = "email" | "link";

type InviteMemberProps = {
  readonly organizationId: string;
  readonly organizationName: string;
  readonly locations: readonly LocationView[];
  /** Cómo llega la invitación en este entorno (`null` si la configuración no se pudo leer). */
  readonly deliveryMode: DeliveryMode | null;
};

const INITIAL_STATE: InviteMemberState = {};

const ROLE_OPTIONS: readonly SelectOption[] = (
  ["employee", "manager", "owner"] as const
).map((role) => ({ value: role, label: ROLE_LABELS[role] }));

const SUBMIT_LABELS: Readonly<Record<DeliveryMode, string>> = {
  email: "Invitar y mandar email",
  link: "Invitar y generar link",
};

const DESCRIPTIONS: Readonly<Record<DeliveryMode, string>> = {
  email:
    "Le mandamos un email con un link para que defina su contraseña y entre.",
  link: "No se manda ningún email: te mostramos un link para que se lo mandes vos (por ejemplo, por WhatsApp).",
};

type Notice = { readonly message?: string; readonly warning?: string };

/**
 * "Invitar" del equipo (C-07): un diálogo con email, nombre, rol y locales (ocultos
 * para el dueño —accede a todos— y obligatorios para el resto). Sin ningún local
 * activo el botón queda deshabilitado con "Primero agregá un local". El botón de
 * enviar dice lo que va a pasar según el modo de entrega del entorno. El resultado
 * se ve fuera del diálogo (que se cierra): email o cuenta existente → un aviso; link
 * → `InviteLinkDialog`, que muestra el link una sola vez y lo borra al cerrar.
 * Los campos son controlados para no perder lo escrito ante un error.
 */
export function InviteMember({
  organizationId,
  organizationName,
  locations,
  deliveryMode,
}: InviteMemberProps) {
  const activeLocations = locations.filter(
    (location) => location.status === "active",
  );
  const canInvite = hasActiveLocation(locations);

  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<MemberRole>("employee");
  const [locationIds, setLocationIds] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [link, setLink] = useState<InviteLink | null>(null);

  function resetForm() {
    setEmail("");
    setFullName("");
    setRole("employee");
    setLocationIds([]);
  }

  async function submit(
    previous: InviteMemberState,
    formData: FormData,
  ): Promise<InviteMemberState> {
    const next = await inviteMember(previous, formData);
    const outcome = next.result;
    if (outcome === undefined) return next;

    const sentTo = String(formData.get("email") ?? "").trim();
    const personName = String(formData.get("fullName") ?? "").trim();
    if (outcome.kind === "link") {
      setLink({ url: outcome.url, personName });
      setNotice(
        outcome.warning === undefined ? null : { warning: outcome.warning },
      );
    } else {
      setNotice({
        message:
          outcome.kind === "email"
            ? `Le mandamos la invitación a ${sentTo}.`
            : `Ya tenía cuenta: ahora también es parte de ${organizationName}. Entra con su contraseña de siempre.`,
        ...(outcome.warning === undefined ? {} : { warning: outcome.warning }),
      });
    }
    resetForm();
    setOpen(false);
    // El link ya pasó al estado local del diálogo: `useActionState` no lo conserva.
    return INITIAL_STATE;
  }

  const [state, formAction, pending] = useActionState(submit, INITIAL_STATE);
  const handleSubmit = useFormSubmit(formAction);
  const fieldErrors = state.fieldErrors ?? {};
  const formMessage =
    state.message !== undefined && Object.keys(fieldErrors).length === 0
      ? state.message
      : undefined;
  const hintId = useId();

  function toggleLocation(id: string, checked: boolean) {
    setLocationIds((current) =>
      checked ? [...current, id] : current.filter((value) => value !== id),
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:gap-3">
        <Button
          type="button"
          size="lg"
          className="min-h-11 self-start"
          disabled={!canInvite}
          aria-describedby={canInvite ? undefined : hintId}
          onClick={() => setOpen(true)}
        >
          Invitar
        </Button>
        {canInvite ? null : (
          <p id={hintId} className="text-sm text-muted-foreground">
            Primero agregá un local
          </p>
        )}
      </div>

      {notice === null ? null : (
        <div className="flex flex-col gap-2">
          {notice.message === undefined ? null : (
            <SuccessNotice message={notice.message} />
          )}
          {notice.warning === undefined ? null : (
            <WarningNotice message={notice.warning} />
          )}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invitar a una persona</DialogTitle>
            <DialogDescription>
              {deliveryMode === null
                ? "Sumala al equipo de este comercio."
                : DESCRIPTIONS[deliveryMode]}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="flex flex-col gap-4"
          >
            <input type="hidden" name="organizationId" value={organizationId} />
            <TextField
              label="Email"
              name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              error={fieldErrors.email}
            />
            <TextField
              label="Nombre y apellido"
              name="fullName"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              autoComplete="off"
              required
              error={fieldErrors.fullName}
            />
            <SelectField
              label="Rol"
              name="role"
              value={role}
              onValueChange={(value) => setRole(value as MemberRole)}
              options={ROLE_OPTIONS}
              error={fieldErrors.role}
            />

            {role === "owner" ? (
              <p className="text-sm text-muted-foreground">
                El dueño accede a todos los locales: no hace falta elegir
                ninguno.
              </p>
            ) : (
              <LocationPicker
                locations={activeLocations}
                selected={locationIds}
                onToggle={toggleLocation}
                error={fieldErrors.locationIds}
              />
            )}

            {formMessage === undefined ? null : (
              <ErrorNotice message={formMessage} />
            )}

            <SubmitButton pending={pending} pendingLabel="Invitando…" size="lg">
              {deliveryMode === null ? "Invitar" : SUBMIT_LABELS[deliveryMode]}
            </SubmitButton>
          </form>
        </DialogContent>
      </Dialog>

      <InviteLinkDialog link={link} onClose={() => setLink(null)} />
    </div>
  );
}

function LocationPicker({
  locations,
  selected,
  onToggle,
  error,
}: {
  readonly locations: readonly LocationView[];
  readonly selected: readonly string[];
  readonly onToggle: (id: string, checked: boolean) => void;
  readonly error: string | undefined;
}) {
  const baseId = useId();
  const errorId = `${baseId}-error`;
  return (
    <fieldset
      className="flex flex-col gap-1"
      aria-describedby={error === undefined ? undefined : errorId}
    >
      <legend className="mb-1 text-sm font-medium">Locales</legend>
      {locations.map((location) => {
        const id = `${baseId}-${location.id}`;
        return (
          <div key={location.id} className="flex min-h-11 items-center gap-3">
            <Checkbox
              id={id}
              checked={selected.includes(location.id)}
              onCheckedChange={(checked) =>
                onToggle(location.id, checked === true)
              }
            />
            <Label htmlFor={id} className="flex min-h-11 flex-1 items-center">
              {location.name}
            </Label>
          </div>
        );
      })}
      {selected.map((id) => (
        <input key={id} type="hidden" name="locationIds" value={id} />
      ))}
      <FieldError id={errorId} message={error} />
    </fieldset>
  );
}
