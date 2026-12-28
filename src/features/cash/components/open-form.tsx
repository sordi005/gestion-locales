"use client";

import { useState, useTransition } from "react";

import type { Cents } from "@/shared/lib/money";
import { formatArs } from "@/shared/lib/money";
import { DOMAIN_ERROR_MESSAGES } from "@/shared/lib/result";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/shared/ui/field";
import { MoneyInput } from "@/shared/ui/money-input";

import { openCashSession } from "../actions";
import { openingDifferenceCents } from "../domain/cash";
import type { OpenCashResult } from "../domain/open-result";
import { CASH_FORM_MESSAGES } from "../domain/schemas";
import type { LastClose } from "../queries";
import { openingDifferenceText } from "./messages";
import { SubmitButton } from "./submit-button";

const FLOAT_ID = "cash-opening-float";

function explanation(lastClose: LastClose | null): string {
  if (lastClose === null) {
    return "Contá la plata del cajón y escribí cuánta hay. Si no hay nada, escribí 0.";
  }
  if (lastClose.countedCashCents === null) {
    return `En el último cierre (${lastClose.closedAtLabel}) no se contó la plata. Contala y escribí cuánta hay.`;
  }
  return `En el último cierre (${lastClose.closedAtLabel}) se contaron ${formatArs(lastClose.countedCashCents)}. Contá la plata del cajón y, si hay otra cantidad, corregila.`;
}

type OpenFormProps = {
  readonly locationId: string;
  readonly lastClose: LastClose | null;
  readonly onOpen: (result: OpenCashResult) => void;
};

/** Apertura con el monto propuesto (RN-CJ-03, D4). */
export function OpenForm({ locationId, lastClose, onOpen }: OpenFormProps) {
  // `undefined`: nadie lo tocó, así que sigue al último cierre aunque la pantalla se
  // refresque con uno más nuevo.
  const [typed, setTyped] = useState<Cents | null | undefined>();
  const amount =
    typed === undefined ? (lastClose?.countedCashCents ?? null) : typed;
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [pending, startTransition] = useTransition();

  const difference = openingDifferenceText(
    amount === null ? null : openingDifferenceCents(amount, lastClose),
  );

  function submit() {
    if (pending) return;
    if (amount === null) {
      setFieldError(CASH_FORM_MESSAGES.openingFloat);
      return;
    }
    const openingFloatCents = amount;
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await openCashSession(locationId, { openingFloatCents });
        if (result.ok) {
          onOpen(result.value);
          return;
        }
        setUnconfirmed(result.error.code === "CJ-E10");
        if (result.error.code === "CJ-E03") setFieldError(result.error.message);
        else setFormError(result.error.message);
      } catch {
        // Se cortó la conexión: no se sabe si se abrió. Reintentar es seguro.
        setUnconfirmed(true);
        setFormError(DOMAIN_ERROR_MESSAGES["CJ-E10"]);
      }
    });
  }

  return (
    <form
      noValidate
      className="flex max-w-lg flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <FieldGroup>
        <Field data-invalid={fieldError === undefined ? undefined : true}>
          <FieldLabel htmlFor={FLOAT_ID}>Monto inicial</FieldLabel>
          <FieldDescription id={`${FLOAT_ID}-help`}>
            {explanation(lastClose)}
          </FieldDescription>
          <MoneyInput
            id={FLOAT_ID}
            required
            className="[&_input]:h-11"
            aria-describedby={`${FLOAT_ID}-help`}
            value={amount}
            error={fieldError}
            disabled={pending}
            onValueChange={(cents) => {
              setTyped(cents);
              setFieldError(undefined);
            }}
          />
          <p aria-live="polite" className="text-sm font-medium">
            {difference === null ? null : `Hay ${difference}. Queda anotado.`}
          </p>
        </Field>
      </FieldGroup>
      {formError === null ? null : (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <SubmitButton pending={pending}>
        {unconfirmed ? "Reintentar" : "Abrir la caja"}
      </SubmitButton>
    </form>
  );
}
