"use client";

import { useId, useState } from "react";

import { formatQuantityText } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";
import { Button } from "@/shared/ui/button";
import { DialogFooter } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { MoneyInput } from "@/shared/ui/money-input";

import { MAX_MANUAL_DESCRIPTION_LENGTH, UNIT_MILLI } from "../domain/cart";
import type { SalePrompt } from "../domain/sale-state";
import { PromptDialog, Rejection } from "./prompt-dialog";

/** Lo que se vende sin código ni stock (RN-VT-04): qué es y cuánto sale. */
export function ManualItemDialog({
  prompt,
  onSubmit,
  onClose,
}: {
  readonly prompt: Extract<SalePrompt, { kind: "manual_item" }>;
  readonly onSubmit: (description: string, unitPriceCents: Cents) => void;
  readonly onClose: () => void;
}) {
  const id = useId();
  const [description, setDescription] = useState(prompt.description);
  const [price, setPrice] = useState(prompt.unitPriceCents);
  /** Los errores aparecen al intentar agregar, no mientras se escribe. */
  const [tried, setTried] = useState(false);

  const missingName = tried && description.trim() === "";
  const missingPrice = tried && (price === null || price <= 0);
  const several = prompt.quantityMilli > UNIT_MILLI;

  return (
    <PromptDialog
      title="Ítem manual"
      description={
        several
          ? `Se agregan ${formatQuantityText(prompt.quantityMilli)} unidades. No baja stock.`
          : "Para lo que no tiene código. No baja stock."
      }
      onClose={onClose}
      keepOnOutsideTap
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (description.trim() !== "" && price !== null && price > 0) {
            onSubmit(description, price);
          }
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-name`}>Descripción</Label>
          <Input
            id={`${id}-name`}
            autoFocus
            autoComplete="off"
            placeholder="Fotocopias"
            maxLength={MAX_MANUAL_DESCRIPTION_LENGTH}
            value={description}
            aria-invalid={missingName ? true : undefined}
            aria-describedby={missingName ? `${id}-name-error` : undefined}
            onChange={(event) => setDescription(event.target.value)}
          />
          {missingName ? (
            <p id={`${id}-name-error`} className="text-sm text-destructive">
              Escribí qué es.
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-price`}>
            {several ? "Importe de cada uno" : "Importe"}
          </Label>
          <MoneyInput
            id={`${id}-price`}
            value={price}
            onValueChange={setPrice}
            error={missingPrice ? "Escribí un importe mayor a $ 0." : undefined}
          />
        </div>
        <Rejection />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit">Agregar</Button>
        </DialogFooter>
      </form>
    </PromptDialog>
  );
}
