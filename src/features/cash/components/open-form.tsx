"use client";

import { useState, useTransition } from "react";

import type { Cents } from "@/shared/lib/money";
import { formatArs } from "@/shared/lib/money";
import { DOMAIN_ERROR_MESSAGES } from "@/shared/lib/result";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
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
  return `${countedText(lastClose.closedAtLabel, lastClose.countedCashCents)} Contá la plata del cajón y escribí cuánta hay.`;
}

const countedText = (closedAtLabel: string, cents: Cents) =>
  `En el último cierre (${closedAtLabel}) se contaron ${formatArs(cents)}.`;

type OpenFormProps = {
  readonly locationId: string;
  readonly lastClose: LastClose | null;
  readonly onOpen: (result: OpenCashResult) => void;
};

/**
 * Apertura (RN-CJ-03). Con un cierre contado, pregunta si hay lo mismo en vez de dejar el
 * monto escrito, que invitaba a tocar "Abrir" sin contar (C-23, D12).
 */
export function OpenForm({ locationId, lastClose, onOpen }: OpenFormProps) {
  const [otherAmount, setOtherAmount] = useState(false);
  const [amount, setAmount] = useState<Cents | null>(null);
  const counted = lastClose?.countedCashCents ?? null;
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  // El monto que se mandó sin saber si abrió: "Reintentar" vale solo para ese mismo.
  const [unconfirmed, setUnconfirmed] = useState<Cents | null>(null);
  const [pending, startTransition] = useTransition();

  const asking = lastClose !== null && counted !== null && !otherAmount;
  const difference = openingDifferenceText(
    amount === null ? null : openingDifferenceCents(amount, lastClose),
  );

  function submit() {
    if (amount === null) {
      setFieldError(CASH_FORM_MESSAGES.openingFloat);
      return;
    }
    open(amount);
  }

  function open(openingFloatCents: Cents) {
    if (pending) return;
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await openCashSession(locationId, { openingFloatCents });
        if (result.ok) {
          onOpen(result.value);
          return;
        }
        setUnconfirmed(
          result.error.code === "CJ-E10" ? openingFloatCents : null,
        );
        if (result.error.code === "CJ-E03" && !asking)
          setFieldError(result.error.message);
        else setFormError(result.error.message);
      } catch {
        // Se cortó la conexión: no se sabe si se abrió. Reintentar es seguro.
        setUnconfirmed(openingFloatCents);
        setFormError(DOMAIN_ERROR_MESSAGES["CJ-E10"]);
      }
    });
  }

  const failure =
    formError === null ? null : (
      <Alert variant="destructive">
        <AlertDescription>{formError}</AlertDescription>
      </Alert>
    );

  if (asking) {
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <p>
          {countedText(lastClose.closedAtLabel, counted)} Contá la plata del
          cajón. ¿Hay lo mismo?
        </p>
        {failure}
        <SubmitButton
          type="button"
          pending={pending}
          onClick={() => open(counted)}
        >
          {unconfirmed === counted
            ? "Reintentar"
            : `Sí, hay ${formatArs(counted)}`}
        </SubmitButton>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={pending}
          onClick={() => {
            setFormError(null);
            setOtherAmount(true);
          }}
        >
          No, hay otra cantidad
        </Button>
      </div>
    );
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
            // Se llega acá tocando "No, hay otra cantidad".
            autoFocus={otherAmount}
            className="[&_input]:h-11"
            aria-describedby={`${FLOAT_ID}-help`}
            value={amount}
            error={fieldError}
            disabled={pending}
            onValueChange={(cents) => {
              setAmount(cents);
              setFieldError(undefined);
            }}
          />
          <p aria-live="polite" className="text-sm font-medium">
            {difference === null ? null : `Hay ${difference}. Queda anotado.`}
          </p>
        </Field>
      </FieldGroup>
      {failure}
      <SubmitButton pending={pending}>
        {unconfirmed !== null && unconfirmed === amount
          ? "Reintentar"
          : "Abrir la caja"}
      </SubmitButton>
    </form>
  );
}
