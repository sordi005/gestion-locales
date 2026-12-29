"use client";

import { useId, useState } from "react";

import { formatArs, formatQuantityText } from "@/shared/lib/money";
import type { Cents, QuantityMilli } from "@/shared/lib/money";
import { Button } from "@/shared/ui/button";
import { DialogFooter } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

import {
  needsWeightConfirmation,
  previewTotalCents,
  quantityLabel,
  readQuantity,
  weightInWords,
} from "../domain/quantity-input";
import type { QuantityUnit } from "../domain/quantity-input";
import { PromptDialog, Rejection } from "./prompt-dialog";

/** Pide una cantidad o un peso: el mismo diálogo para agregar y para corregir (D11). */
export function QuantityDialog({
  description,
  unit,
  unitPriceCents,
  initialMilli,
  alreadyMilli,
  submitLabel,
  onSubmit,
  onClose,
}: {
  readonly description: string;
  readonly unit: QuantityUnit;
  readonly unitPriceCents: Cents;
  readonly initialMilli: QuantityMilli | null;
  /** Lo que ya hay de este producto en la venta, si lo nuevo se le suma. */
  readonly alreadyMilli: QuantityMilli | null;
  readonly submitLabel: string;
  readonly onSubmit: (quantityMilli: QuantityMilli) => void;
  readonly onClose: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(
    initialMilli === null ? "" : formatQuantityText(initialMilli),
  );
  const [error, setError] = useState<string | null>(null);
  /** El peso que hay que confirmar: suele ser que escribieron los gramos (P3). */
  const [confirming, setConfirming] = useState<QuantityMilli | null>(null);

  const read = readQuantity(text, unit);
  const total = read.ok ? previewTotalCents(unitPriceCents, read.value) : null;

  function submit() {
    if (!read.ok) return setError(read.error);
    if (unit === "kg" && needsWeightConfirmation(read.value)) {
      return setConfirming(read.value);
    }
    onSubmit(read.value);
  }

  if (confirming !== null) {
    const weight = quantityLabel(confirming, "kg");
    return (
      <PromptDialog
        title={`¿Son ${weight}?`}
        description={`${description}: el peso va en kilos. Si la balanza dice gramos, corregilo.`}
        onClose={onClose}
        keepOnOutsideTap
      >
        <Rejection />
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onSubmit(confirming)}
          >
            Sí, son {weight}
          </Button>
          <Button type="button" autoFocus onClick={() => setConfirming(null)}>
            Corregir
          </Button>
        </DialogFooter>
      </PromptDialog>
    );
  }

  return (
    <PromptDialog
      title={description}
      description={`${formatArs(unitPriceCents)} ${unit === "kg" ? "por kilo" : "cada uno"}`}
      onClose={onClose}
      keepOnOutsideTap
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>
            {unit === "kg" ? "Peso en kilos" : "Cantidad"}
          </Label>
          <Input
            id={id}
            autoFocus
            autoComplete="off"
            inputMode={unit === "kg" ? "decimal" : "numeric"}
            enterKeyHint="done"
            placeholder={unit === "kg" ? "0,250" : undefined}
            value={text}
            aria-invalid={error === null ? undefined : true}
            aria-describedby={error === null ? undefined : `${id}-error`}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
          />
          {error === null ? null : (
            <p id={`${id}-error`} className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        {alreadyMilli === null ? null : (
          <p className="text-muted-foreground">
            Ya hay {quantityLabel(alreadyMilli, unit)} en la venta: se suma.
          </p>
        )}
        <p
          aria-live="polite"
          className="flex min-h-7 items-baseline justify-between gap-2 tabular-nums"
        >
          <span>
            {read.ok && unit === "kg" ? weightInWords(read.value) : ""}
          </span>
          <span className="text-lg font-semibold">
            {total === null ? "" : formatArs(total)}
          </span>
        </p>
        <Rejection />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit">{submitLabel}</Button>
        </DialogFooter>
      </form>
    </PromptDialog>
  );
}
