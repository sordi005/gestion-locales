"use client";

import { PlusIcon } from "lucide-react";
import { useRef, useState, useTransition } from "react";

import { DOMAIN_ERROR_MESSAGES } from "@/shared/lib/result";
import { Button } from "@/shared/ui/button";
import { Field, FieldError, FieldLabel } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";

import { createCashSupplier } from "../actions";
import { MAX_SUPPLIER_NAME_CHARACTERS } from "../domain/schemas";
import { searchSuppliers } from "../domain/supplier-search";
import { normalizeText } from "../domain/text";
import type { SupplierOption } from "../queries";

const SEARCH_ID = "cash-supplier";
const MAX_VISIBLE = 5;

type SupplierPickerProps = {
  readonly locationId: string;
  readonly suppliers: readonly SupplierOption[];
  readonly value: SupplierOption | null;
  readonly onChange: (supplier: SupplierOption | null) => void;
  readonly error: string | undefined;
  readonly disabled: boolean;
};

/** Buscar un proveedor del comercio o agregarlo escribiendo su nombre (D9, P3). */
export function SupplierPicker({
  locationId,
  suppliers,
  value,
  onChange,
  error,
  disabled,
}: SupplierPickerProps) {
  const [query, setQuery] = useState("");
  const [addError, setAddError] = useState<string | undefined>();
  // Elegir o cambiar reemplaza el control con el foco: lo recibe el que aparece.
  const [moveFocus, setMoveFocus] = useState(false);
  const [adding, startAdding] = useTransition();

  const picker = useRef<HTMLDivElement>(null);
  /** Al llegar un alta, la persona puede estar escribiendo en otro campo. */
  const isTypingElsewhere = () =>
    document.activeElement instanceof HTMLInputElement &&
    !picker.current?.contains(document.activeElement);

  function choose(supplier: SupplierOption | null) {
    setMoveFocus(!isTypingElsewhere());
    onChange(supplier);
  }

  if (value !== null) {
    return (
      <Field>
        <p className="text-sm font-medium">Proveedor</p>
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 break-words">{value.name}</span>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-auto"
            autoFocus={moveFocus}
            disabled={disabled}
            onClick={() => choose(null)}
          >
            Cambiar
          </Button>
        </div>
      </Field>
    );
  }

  const { matches, canAdd } = searchSuppliers(suppliers, query);
  const name = normalizeText(query);
  const message = addError ?? error;

  function add() {
    setAddError(undefined);
    startAdding(async () => {
      try {
        const result = await createCashSupplier(locationId, { name });
        if (result.ok) choose(result.value);
        else setAddError(result.error.message);
      } catch {
        setAddError(DOMAIN_ERROR_MESSAGES["CJ-E10"]);
      }
    });
  }

  return (
    <Field ref={picker} data-invalid={message === undefined ? undefined : true}>
      <FieldLabel htmlFor={SEARCH_ID}>Proveedor</FieldLabel>
      <Input
        id={SEARCH_ID}
        className="h-11"
        autoComplete="off"
        placeholder="Buscá o escribí el nombre"
        maxLength={MAX_SUPPLIER_NAME_CHARACTERS}
        value={query}
        autoFocus={moveFocus}
        disabled={disabled || adding}
        aria-invalid={message === undefined ? undefined : true}
        aria-describedby={
          message === undefined ? undefined : `${SEARCH_ID}-error`
        }
        onChange={(event) => {
          setQuery(event.target.value);
          setAddError(undefined);
        }}
        onKeyDown={(event) => {
          // Enter acá elige el único que coincide; nunca guarda el pago a medio cargar.
          if (event.key !== "Enter") return;
          event.preventDefault();
          const [only, another] = matches;
          if (only !== undefined && another === undefined && !canAdd) {
            choose(only);
          }
        }}
      />
      {message === undefined ? null : (
        <FieldError id={`${SEARCH_ID}-error`}>{message}</FieldError>
      )}
      {matches.length === 0 ? null : (
        <ul aria-label="Proveedores" className="flex flex-col gap-1">
          {matches.slice(0, MAX_VISIBLE).map((supplier) => (
            <li key={supplier.id}>
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full justify-start"
                disabled={disabled || adding}
                onClick={() => choose(supplier)}
              >
                <span className="truncate">{supplier.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {matches.length > MAX_VISIBLE ? (
        <p className="text-sm text-muted-foreground">
          Hay más: escribí el nombre para encontrarlo.
        </p>
      ) : null}
      {canAdd ? (
        <Button
          type="button"
          variant="secondary"
          className="h-11 justify-start"
          disabled={disabled || adding}
          onClick={add}
        >
          <PlusIcon data-icon="inline-start" />
          <span className="truncate">Agregar «{name}»</span>
        </Button>
      ) : null}
    </Field>
  );
}
