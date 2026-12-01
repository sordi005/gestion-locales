"use client";

import { useActionState, useState } from "react";

import { Badge } from "@/shared/ui/badge";

import { createLocation } from "../actions";
import type { CreateLocationState } from "../domain/results";
import { LOCATION_STATUS_LABELS, type LocationView } from "../domain/views";
import {
  ErrorNotice,
  SubmitButton,
  SuccessNotice,
  TextField,
} from "./form-controls";
import { useFormSubmit } from "./use-form-submit";

const INITIAL_STATE: CreateLocationState = {};

type LocationsSectionProps = {
  readonly organizationId: string;
  readonly locations: readonly LocationView[];
};

/**
 * Locales de la organización y "Agregar local" (C-07). La lista llega del servidor:
 * `createLocation` hace `revalidatePath` del detalle y Next la vuelve a mandar con el
 * local nuevo (sin recargar a mano). Los campos son controlados para no perder lo
 * escrito si hay un error (ver `useFormSubmit`); al agregar, quedan vacíos.
 */
export function LocationsSection({
  organizationId,
  locations,
}: LocationsSectionProps) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [added, setAdded] = useState(false);

  async function submit(
    previous: CreateLocationState,
    formData: FormData,
  ): Promise<CreateLocationState> {
    setAdded(false);
    const next = await createLocation(previous, formData);
    if (next.result !== undefined) {
      setName("");
      setAddress("");
      setAdded(true);
    }
    return next;
  }

  const [state, formAction, pending] = useActionState(submit, INITIAL_STATE);
  const handleSubmit = useFormSubmit(formAction);
  const fieldErrors = state.fieldErrors ?? {};
  const formMessage =
    state.message !== undefined && Object.keys(fieldErrors).length === 0
      ? state.message
      : undefined;

  return (
    <section aria-labelledby="locales-titulo" className="flex flex-col gap-4">
      <h2 id="locales-titulo" className="text-lg font-semibold">
        Locales
      </h2>

      {locations.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Esta organización todavía no tiene locales.
        </p>
      ) : (
        <ul aria-label="Locales" className="flex flex-col gap-2">
          {locations.map((location) => (
            <li
              key={location.id}
              className="flex flex-col gap-1 rounded-xl border bg-card p-3 md:flex-row md:items-center md:justify-between"
            >
              <div className="flex flex-col">
                <span className="font-medium">{location.name}</span>
                <span className="text-sm text-muted-foreground">
                  {location.address ?? "Sin dirección"}
                </span>
              </div>
              <Badge
                variant={location.status === "active" ? "secondary" : "outline"}
                className="self-start md:self-auto"
              >
                {LOCATION_STATUS_LABELS[location.status] ?? location.status}
              </Badge>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        aria-label="Agregar local"
        className="flex flex-col gap-3 rounded-xl border p-3"
      >
        <input type="hidden" name="organizationId" value={organizationId} />
        <TextField
          label="Nombre del local"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="off"
          required
          error={fieldErrors.name}
        />
        <TextField
          label="Dirección (opcional)"
          name="address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          autoComplete="off"
          error={fieldErrors.address}
        />
        {formMessage === undefined ? null : (
          <ErrorNotice message={formMessage} />
        )}
        {added && formMessage === undefined && state.result !== undefined ? (
          <SuccessNotice message="Agregamos el local." />
        ) : null}
        <SubmitButton pending={pending} pendingLabel="Agregando…">
          Agregar local
        </SubmitButton>
      </form>
    </section>
  );
}
