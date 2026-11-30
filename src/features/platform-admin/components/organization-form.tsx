"use client";

import { useActionState, useState } from "react";

import { createOrganization } from "../actions";
import type { CreateOrganizationState } from "../domain/results";
import { suggestSlug } from "../domain/slug";
import {
  ARGENTINA_TIMEZONES,
  DEFAULT_TIMEZONE,
  timezoneLabel,
} from "../domain/timezones";
import {
  ErrorNotice,
  SelectField,
  SubmitButton,
  TextField,
  type SelectOption,
} from "./form-controls";
import { useFormSubmit } from "./use-form-submit";

const INITIAL_STATE: CreateOrganizationState = {};

const TIMEZONE_OPTIONS: readonly SelectOption[] = ARGENTINA_TIMEZONES.map(
  (zone) => ({ value: zone, label: timezoneLabel(zone) }),
);

/**
 * Alta de una organización (C-07, `/admin/organizaciones/nueva`). Los campos son
 * CONTROLADOS: el estado del formulario no devuelve lo escrito y React 19 lo vacía
 * al terminar una acción (`useFormSubmit` lo evita), así que con un error la
 * persona conserva el nombre, el slug y la zona sin pedirlos de nuevo. El slug se
 * sugiere desde el nombre mientras la persona no lo edite (si lo vacía, vuelve a
 * seguir al nombre). Al crear, la acción redirige al detalle.
 */
export function OrganizationForm() {
  const [state, formAction, pending] = useActionState(
    createOrganization,
    INITIAL_STATE,
  );
  const handleSubmit = useFormSubmit(formAction);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  // Mientras la persona no escribe el slug a mano, sigue al nombre.
  const [slugEdited, setSlugEdited] = useState(false);
  const [timezone, setTimezone] = useState<string>(DEFAULT_TIMEZONE);

  const fieldErrors = state.fieldErrors ?? {};
  const formMessage =
    state.message !== undefined && Object.keys(fieldErrors).length === 0
      ? state.message
      : undefined;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <TextField
        label="Nombre del comercio"
        name="name"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          if (!slugEdited) setSlug(suggestSlug(event.target.value));
        }}
        autoComplete="off"
        required
        error={fieldErrors.name}
      />
      <TextField
        label="Slug"
        name="slug"
        value={slug}
        onChange={(event) => {
          setSlug(event.target.value);
          setSlugEdited(event.target.value !== "");
        }}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        hint="Es el nombre corto del comercio. Se arma solo desde el nombre; podés cambiarlo."
        error={fieldErrors.slug}
      />
      <SelectField
        label="Zona horaria"
        name="timezone"
        value={timezone}
        onValueChange={setTimezone}
        options={TIMEZONE_OPTIONS}
        error={fieldErrors.timezone}
      />

      {formMessage === undefined ? null : <ErrorNotice message={formMessage} />}

      <SubmitButton pending={pending} pendingLabel="Creando…" size="lg">
        Crear organización
      </SubmitButton>
    </form>
  );
}
