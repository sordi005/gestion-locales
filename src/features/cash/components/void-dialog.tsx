"use client";

import { useState, useTransition } from "react";

import { formatArs } from "@/shared/lib/money";
import { DOMAIN_ERROR_MESSAGES } from "@/shared/lib/result";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";
import { Field, FieldError, FieldLabel } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";

import { voidCashMovement } from "../actions";
import type { MovementView } from "../domain/live-cash";
import { MOVEMENT_LABELS } from "../domain/movements";
import {
  CASH_FORM_MESSAGES,
  MAX_CASH_TEXT_CHARACTERS,
} from "../domain/schemas";
import { normalizeText } from "../domain/text";
import { SubmitButton } from "./submit-button";
import { useUnconfirmedClose } from "./use-unconfirmed-close";

const REASON_ID = "cash-void-reason";

type VoidDialogProps = {
  readonly locationId: string;
  /** El movimiento a anular, o `null` con el diálogo cerrado. */
  readonly movement: MovementView | null;
  readonly onClose: () => void;
  /** Se cerró sin saber si se anuló: hay que volver a pedir los movimientos. */
  readonly onCloseUnconfirmed: () => Promise<boolean>;
  readonly onVoided: () => void;
  readonly onCashClosed: () => void;
  readonly restoreFocus: () => void;
};

/** Anular con motivo obligatorio (D8). Solo se ofrece a dueño y encargado. */
export function VoidDialog({
  movement,
  restoreFocus,
  onClose,
  onCloseUnconfirmed,
  ...formProps
}: VoidDialogProps) {
  const closing = useUnconfirmedClose({ onClose, onCloseUnconfirmed });
  return (
    <AlertDialog
      open={movement !== null}
      onOpenChange={(open) => {
        if (!open) closing.close();
      }}
    >
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        {movement === null ? null : (
          <VoidForm {...formProps} movement={movement} closing={closing} />
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function VoidForm({
  locationId,
  movement,
  onVoided,
  onCashClosed,
  closing,
}: Omit<
  VoidDialogProps,
  "movement" | "onClose" | "onCloseUnconfirmed" | "restoreFocus"
> & {
  readonly movement: MovementView;
  readonly closing: ReturnType<typeof useUnconfirmedClose>;
}) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const { busy, unconfirmed, closeError, onBusyChange, onUnconfirmedChange } =
    closing;
  const [pending, startTransition] = useTransition();

  function submit() {
    if (pending || busy) return;
    const text = normalizeText(reason);
    if (text === "") {
      setReasonError(CASH_FORM_MESSAGES.reason);
      return;
    }
    setFormError(null);
    onBusyChange(true);
    startTransition(async () => {
      try {
        const result = await voidCashMovement(locationId, {
          movementId: movement.id,
          reason: text,
        });
        onBusyChange(false);
        if (result.ok) {
          onUnconfirmedChange(false);
          onVoided();
        } else if (result.error.code === "CJ-E04") {
          onUnconfirmedChange(false);
          onCashClosed();
        } else {
          onUnconfirmedChange(
            result.error.code === "CJ-E10" ||
              (unconfirmed && result.error.code === "CJ-E07"),
          );
          setFormError(result.error.message);
        }
      } catch {
        onBusyChange(false);
        onUnconfirmedChange(true);
        setFormError(DOMAIN_ERROR_MESSAGES["CJ-E10"]);
      }
    });
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <AlertDialogHeader>
        <AlertDialogTitle>
          ¿Anular {MOVEMENT_LABELS[movement.type]} de{" "}
          {formatArs(movement.amountCents)}?
        </AlertDialogTitle>
        <AlertDialogDescription>
          No se borra: queda a la vista, tachado, con el motivo y tu nombre.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <Field data-invalid={reasonError === undefined ? undefined : true}>
        <FieldLabel htmlFor={REASON_ID}>Motivo</FieldLabel>
        <Input
          id={REASON_ID}
          autoFocus
          className="h-11"
          autoComplete="off"
          maxLength={MAX_CASH_TEXT_CHARACTERS}
          value={reason}
          disabled={pending || unconfirmed}
          aria-required
          aria-invalid={reasonError === undefined ? undefined : true}
          aria-describedby={
            reasonError === undefined ? undefined : `${REASON_ID}-error`
          }
          onChange={(event) => {
            setReason(event.target.value);
            setReasonError(undefined);
          }}
        />
        {reasonError === undefined ? null : (
          <FieldError id={`${REASON_ID}-error`}>{reasonError}</FieldError>
        )}
      </Field>
      {formError === null ? null : (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      {closeError === null ? null : (
        <Alert>
          <AlertDescription>{closeError}</AlertDescription>
        </Alert>
      )}
      <AlertDialogFooter>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={pending || busy}
          onClick={closing.close}
        >
          {unconfirmed ? "Cerrar y ver los movimientos" : "Cancelar"}
        </Button>
        <SubmitButton pending={pending || busy} variant="destructive">
          {unconfirmed ? "Reintentar" : "Anular"}
        </SubmitButton>
      </AlertDialogFooter>
    </form>
  );
}
