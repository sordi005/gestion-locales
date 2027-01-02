"use client";

import { useState, useTransition } from "react";

import { newCashMovementId } from "@/shared/lib/ids";
import type { Cents } from "@/shared/lib/money";
import { DOMAIN_ERROR_MESSAGES } from "@/shared/lib/result";
import type { DomainError } from "@/shared/lib/result";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { MoneyInput } from "@/shared/ui/money-input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/shared/ui/sheet";

import { registerCashMovement } from "../actions";
import { MOVEMENT_LABELS } from "../domain/movements";
import type { ManualMovementType } from "../domain/movements";
import {
  CASH_FORM_MESSAGES,
  MAX_CASH_TEXT_CHARACTERS,
} from "../domain/schemas";
import type { RegisterMovementInput } from "../domain/schemas";
import { normalizeText } from "../domain/text";
import type { SupplierOption } from "../queries";
import type { SavedMovement } from "./messages";
import { SubmitButton } from "./submit-button";
import { SupplierPicker } from "./supplier-picker";
import { useUnconfirmedClose } from "./use-unconfirmed-close";

const HELP: Readonly<Record<ManualMovementType, string>> = {
  expense: "Plata que sale del cajón para un gasto del local.",
  supplier_payment: "Plata que sale del cajón para pagarle a un proveedor.",
  withdrawal: "Plata que se saca del cajón y no es un gasto.",
  deposit:
    "Plata que entra al cajón y no es una venta. Si te pagan un fiado en efectivo, cargalo acá y escribí «Pago de fiado».",
};

const AMOUNT_ID = "cash-movement-amount";
const DESCRIPTION_ID = "cash-movement-description";

type FieldErrors = {
  readonly amount?: string;
  readonly description?: string;
  readonly supplier?: string;
};

type MovementSheetProps = {
  readonly locationId: string;
  readonly sessionId: string;
  readonly suppliers: readonly SupplierOption[];
  /** El tipo elegido, o `null` con la hoja cerrada. */
  readonly type: ManualMovementType | null;
  readonly onClose: () => void;
  /** Se cerró sin saber si se guardó: hay que volver a pedir los movimientos. */
  readonly onCloseUnconfirmed: () => Promise<boolean>;
  readonly onSaved: (movement: SavedMovement) => void;
  readonly onCashClosed: () => void;
  /** Al cerrarse, el foco vuelve al botón que abrió la hoja. */
  readonly restoreFocus: () => void;
};

export function MovementSheet({
  type,
  restoreFocus,
  ...bodyProps
}: MovementSheetProps) {
  const closing = useUnconfirmedClose(bodyProps);

  return (
    <Sheet
      open={type !== null}
      onOpenChange={(open) => {
        if (!open) closing.close();
      }}
    >
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="mx-auto max-h-[92dvh] w-full max-w-lg rounded-t-xl pb-[env(safe-area-inset-bottom)]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        {type === null ? null : (
          <MovementForm {...bodyProps} type={type} closing={closing} />
        )}
      </SheetContent>
    </Sheet>
  );
}

type MovementFormProps = Omit<
  MovementSheetProps,
  "type" | "restoreFocus" | "onClose" | "onCloseUnconfirmed"
> & {
  readonly type: ManualMovementType;
  readonly closing: ReturnType<typeof useUnconfirmedClose>;
};

/**
 * Se monta en cada apertura: un id nuevo por movimiento. Con `CJ-E10` los datos quedan
 * bloqueados: si se pudieran editar, el reintento ya no sería el mismo movimiento (D7).
 */
function MovementForm({
  locationId,
  sessionId,
  suppliers,
  type,
  closing,
  onSaved,
  onCashClosed,
}: MovementFormProps) {
  const [id] = useState(() => newCashMovementId());
  const [amount, setAmount] = useState<Cents | null>(null);
  const [description, setDescription] = useState("");
  const [supplier, setSupplier] = useState<SupplierOption | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { busy, unconfirmed, closeError, onBusyChange, onUnconfirmedChange } =
    closing;
  const locked = pending || unconfirmed;

  function validate(): RegisterMovementInput | null {
    const text = normalizeText(description);
    const found: FieldErrors = {
      ...((amount === null || amount <= 0) && {
        amount: CASH_FORM_MESSAGES.amount,
      }),
      ...(type === "expense" &&
        text === "" && { description: CASH_FORM_MESSAGES.description }),
      ...(type === "supplier_payment" &&
        supplier === null && { supplier: CASH_FORM_MESSAGES.supplier }),
    };
    setErrors(found);
    if (amount === null || Object.keys(found).length > 0) return null;
    return {
      id,
      sessionId,
      type,
      amountCents: amount,
      description: text === "" ? null : text,
      supplierId: supplier?.id ?? null,
    };
  }

  function showError({ code, message, details }: DomainError) {
    // Un reintento sin permiso (el comercio se suspendió) no dice nada del primer envío.
    onUnconfirmedChange(
      code === "CJ-E10" || (unconfirmed && code === "CJ-E07"),
    );
    const field = details?.field;
    if (field === "amount" || field === "description" || field === "supplier") {
      setErrors({ [field]: message });
    } else {
      setFormError(message);
    }
  }

  function submit() {
    if (pending || busy) return;
    const movement = validate();
    if (movement === null) return;
    setFormError(null);
    onBusyChange(true);
    startTransition(async () => {
      try {
        const result = await registerCashMovement(locationId, movement);
        onBusyChange(false);
        if (result.ok) {
          onUnconfirmedChange(false);
          onSaved(movement);
        } else if (result.error.code === "CJ-E04") {
          onUnconfirmedChange(false);
          onCashClosed();
        } else {
          showError(result.error);
        }
      } catch {
        // Se cortó la conexión: puede haberse guardado.
        onBusyChange(false);
        onUnconfirmedChange(true);
        setFormError(DOMAIN_ERROR_MESSAGES["CJ-E10"]);
      }
    });
  }

  return (
    <form
      noValidate
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <SheetHeader>
        <SheetTitle>{MOVEMENT_LABELS[type]}</SheetTitle>
        <SheetDescription>{HELP[type]}</SheetDescription>
      </SheetHeader>

      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 py-1">
        <FieldGroup>
          <Field data-invalid={errors.amount === undefined ? undefined : true}>
            <FieldLabel htmlFor={AMOUNT_ID}>Monto</FieldLabel>
            <MoneyInput
              id={AMOUNT_ID}
              autoFocus
              required
              className="[&_input]:h-11"
              value={amount}
              error={errors.amount}
              disabled={locked}
              onValueChange={(cents) => {
                setAmount(cents);
                setErrors((current) => ({ ...current, amount: undefined }));
              }}
            />
          </Field>
          {type === "supplier_payment" ? (
            <SupplierPicker
              locationId={locationId}
              suppliers={suppliers}
              value={supplier}
              error={errors.supplier}
              disabled={locked}
              onChange={(next) => {
                setSupplier(next);
                setErrors((current) => ({ ...current, supplier: undefined }));
              }}
            />
          ) : null}
          <Field
            data-invalid={errors.description === undefined ? undefined : true}
          >
            <FieldLabel htmlFor={DESCRIPTION_ID}>
              {type === "expense" ? "¿En qué se gastó?" : "Detalle (opcional)"}
            </FieldLabel>
            <Input
              id={DESCRIPTION_ID}
              className="h-11"
              autoComplete="off"
              maxLength={MAX_CASH_TEXT_CHARACTERS}
              value={description}
              disabled={locked}
              aria-required={type === "expense" ? true : undefined}
              aria-invalid={errors.description === undefined ? undefined : true}
              aria-describedby={
                errors.description === undefined
                  ? undefined
                  : `${DESCRIPTION_ID}-error`
              }
              onChange={(event) => {
                setDescription(event.target.value);
                setErrors((current) => ({
                  ...current,
                  description: undefined,
                }));
              }}
            />
            {errors.description === undefined ? null : (
              <FieldError id={`${DESCRIPTION_ID}-error`}>
                {errors.description}
              </FieldError>
            )}
          </Field>
        </FieldGroup>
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
      </div>

      <SheetFooter>
        <SubmitButton pending={pending || busy}>
          {unconfirmed ? "Reintentar" : "Guardar"}
        </SubmitButton>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={pending || busy}
          onClick={closing.close}
        >
          {unconfirmed ? "Cerrar y ver los movimientos" : "Cancelar"}
        </Button>
      </SheetFooter>
    </form>
  );
}
