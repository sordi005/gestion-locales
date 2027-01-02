"use client";

import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "cn";
import { ArrowLeftIcon, Trash2Icon } from "lucide-react";

import {
  MAX_PAYMENT_REFERENCE_LENGTH,
  cashAmountCents,
  changeCents,
  pendingCents,
  setPaymentAmount,
} from "@/features/payments";
import type {
  Checkout,
  NonCashPayment,
  PaymentMethod,
} from "@/features/payments";
import { formatArs } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { MoneyInput } from "@/shared/ui/money-input";
import { Spinner } from "@/shared/ui/spinner";

import type { CheckoutPhase } from "../domain/checkout-phase";
import { paymentMethodSlots } from "../domain/hotkeys";
import { CheckoutKeys } from "./checkout-keys";
import { READING_IGNORED_TEXT, rejectionText } from "./messages";
import { useSale } from "./sale-context";

// El cobro (C-20, design D1, D9 y D10). Las reglas son de `features/payments`; acá se
// decide dónde está el foco y qué se ve mientras se escribe un monto.

const BILLS: readonly Cents[] = [100_000, 200_000, 1_000_000, 2_000_000];

/** El doble toque en "Cobrar" cae donde aparece "Confirmar": no puede cobrar solo. */
const TOUCH_GUARD_MS = 400;

/** Campos de 52 px, con texto grande también en la PC. */
const MONEY_FIELD =
  "[&_[data-slot=input]]:h-13 [&_[data-slot=input]]:scroll-mb-64 [&_[data-slot=input]]:text-lg";

/** El monto que se está escribiendo: recién al aceptarlo cambia el pago. */
type Draft = {
  readonly index: number;
  readonly cents: Cents | null;
  readonly message: string;
  /** Se quiso aceptar: ahora también se avisa que está vacío. */
  readonly tried: boolean;
};

/** Por qué se llevó al monto de un pago que cubre todo (D10). */
const SPLIT_TEXT = {
  cash: "Escribí cuánto paga con este medio. El resto va en efectivo.",
  other: "Para sumar otro medio, bajá este monto.",
} as const;

const hasMouse = () => window.matchMedia("(pointer: fine)").matches;
const wholePesos = (cents: Cents) => formatArs(cents).replace(/,00$/, "");

export function CheckoutPanel({ phase }: { readonly phase: CheckoutPhase }) {
  const { state, act, sender, methods, accepting } = useSale();
  const { checkout, error, readingIgnored } = phase;
  const { checking } = sender;
  const id = useId();
  const amountId = (index: number) => `${id}-amount-${index}`;
  const referenceId = (index: number) => `${id}-reference-${index}`;
  const receivedId = `${id}-received`;

  const panel = useRef<HTMLElement>(null);
  const [draft, setDraftState] = useState<Draft | null>(null);
  // Al irse el foco, el campo todavía ve el render anterior: lo escrito se lee de acá.
  const draftNow = useRef<Draft | null>(null);
  const setDraft = (next: Draft | null) => {
    draftNow.current = next;
    setDraftState(next);
  };
  const [receivedError, setReceivedError] = useState<string | null>(null);
  /** Otro número vuelve a armar el campo: borra también un texto que no es un monto. */
  const [receivedKey, setReceivedKey] = useState(0);
  const receivedBefore = useRef<Cents | null>(null);
  const added = useRef(false);
  const [armed, setArmed] = useState(false);
  const [splitting, setSplitting] = useState<keyof typeof SPLIT_TEXT | null>(
    null,
  );

  const focusPanel = () => panel.current?.focus({ preventScroll: true });
  const focusField = (fieldId: string) =>
    document.getElementById(fieldId)?.focus();

  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: "start" });
    const timer = setTimeout(() => setArmed(true), TOUCH_GUARD_MS);
    return () => clearTimeout(timer);
  }, []);

  const promptOpen = state.prompt !== null;
  useEffect(() => {
    if (!promptOpen) panel.current?.focus({ preventScroll: true });
  }, [promptOpen]);

  const paymentCount = checkout.nonCash.length;
  useEffect(() => {
    if (!added.current) {
      // "Atrás" sacó el pago en el que se estaba escribiendo.
      if (document.activeElement === document.body) {
        panel.current?.focus({ preventScroll: true });
      }
      return;
    }
    added.current = false;
    const amount = document.getElementById(`${id}-amount-${paymentCount - 1}`);
    // Con el dedo no se enfoca, porque abriría el teclado: alcanza con que se vea.
    if (hasMouse()) amount?.focus();
    else amount?.closest("li")?.scrollIntoView?.({ block: "start" });
  }, [id, paymentCount]);

  // Va después de los otros: lo que falta corregir gana el foco.
  const errorIndex =
    typeof error?.details?.index === "number" ? error.details.index : null;
  useEffect(() => {
    if (error?.code === "PA-E06" && errorIndex !== null) {
      document.getElementById(`${id}-reference-${errorIndex}`)?.focus();
    }
  }, [id, error, errorIndex]);

  /** El cobro con lo que se está escribiendo, y por qué no se puede aceptar. */
  function withDraft(current: Draft | null): {
    readonly shown: Checkout;
    readonly problem: string | null;
  } {
    if (current === null || checkout.nonCash[current.index] === undefined) {
      return { shown: checkout, problem: null };
    }
    if (current.cents === null) {
      return { shown: checkout, problem: current.message };
    }
    const changed = setPaymentAmount(checkout, current.index, current.cents);
    return changed.ok
      ? { shown: changed.value, problem: null }
      : { shown: checkout, problem: changed.error.message };
  }

  const { shown, problem } = withDraft(draft);
  const cashCents = cashAmountCents(shown);
  const pending = pendingCents(shown);
  const change = changeCents(shown);
  const isActive = (methodId: string) => methods.some((m) => m.id === methodId);
  const cashGone =
    shown.cash !== null && cashCents > 0 && !isActive(shown.cash.methodId);
  /** Los otros medios cubren todo: para sumar algo hay que bajar un monto. */
  const covered = cashCents === 0 && pending === 0;
  const canConfirm =
    accepting &&
    !checking &&
    problem === null &&
    receivedError === null &&
    pending === 0 &&
    change !== null &&
    !cashGone &&
    shown.nonCash.every((p) => isActive(p.methodId));

  /** Acepta el monto escrito. `false`: no se puede, y queda a la vista por qué. */
  function acceptDraft(): boolean {
    const current = draftNow.current;
    if (current === null) return true;
    // "Atrás" pudo sacar ese pago.
    if (checkout.nonCash[current.index] === undefined) {
      setDraft(null);
      return true;
    }
    if (withDraft(current).problem !== null || current.cents === null) {
      setDraft({ ...current, tried: true });
      return false;
    }
    act({
      type: "set_payment_amount",
      index: current.index,
      amountCents: current.cents,
    });
    setDraft(null);
    return true;
  }

  /** Lleva al monto del último pago, para repartir con otro medio. */
  function split(reason: keyof typeof SPLIT_TEXT) {
    const amount = document.getElementById(amountId(paymentCount - 1));
    amount?.focus();
    if (amount instanceof HTMLInputElement) amount.select();
    setSplitting(reason);
  }

  function chooseMethod(method: PaymentMethod) {
    if (checking) return;
    const isCash = method.kind === "cash" && checkout.cash !== null;
    if (isCash && !covered) return focusField(receivedId);
    if (!acceptDraft()) return;
    if (covered) return split(isCash ? "cash" : "other");
    added.current = method.kind !== "cash";
    act({ type: "add_payment", method });
  }

  function clearReceived(receivedCents: Cents | null) {
    setReceivedError(null);
    setReceivedKey((key) => key + 1);
    act({ type: "set_cash_received", receivedCents });
  }

  function confirm() {
    if (canConfirm && acceptDraft()) void sender.confirm(shown);
  }

  function back() {
    if (checking) return;
    setDraft(null);
    act({ type: "step_back" });
    focusPanel();
  }

  /** `Enter` acepta y `Esc` deja como estaba; los dos devuelven el foco al panel. */
  function onFieldKey(
    event: KeyboardEvent,
    accept: () => void,
    undo: () => void,
  ) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.key === "Enter") return accept();
    undo();
    focusPanel();
  }

  const slotOf = new Map(
    paymentMethodSlots(methods).map(({ slot, methodId }) => [methodId, slot]),
  );

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      className="flex scroll-mt-20 flex-col gap-3 outline-none md:rounded-lg md:border md:p-4"
    >
      <CheckoutKeys
        panel={panel}
        methods={methods}
        onMethod={chooseMethod}
        onConfirm={confirm}
        onBack={back}
        onHelp={() => act({ type: "ask", what: "help" })}
        onReading={() => act({ type: "ignore_reading" })}
      />
      <fieldset disabled={checking} className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <Button
            type="button"
            variant="ghost"
            className="-ml-2.5 h-11 text-base"
            onClick={back}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Volver
          </Button>
          <h2 id={`${id}-title`} className="sr-only">
            Cobro
          </h2>
          <div
            role="group"
            aria-label="Total a cobrar"
            className="ml-auto flex items-baseline gap-2"
          >
            <span className="text-sm text-muted-foreground">Total</span>
            <span className="text-3xl font-bold tabular-nums">
              {formatArs(checkout.totalCents)}
            </span>
          </div>
        </div>

        <div role="status" className="flex flex-col gap-2 empty:hidden">
          {readingIgnored ? (
            <p className="rounded-lg border bg-card px-3 py-2 text-sm">
              {READING_IGNORED_TEXT}
            </p>
          ) : null}
        </div>
        {error !== null && errorIndex === null ? (
          <Alert variant="destructive">
            <AlertTitle>{rejectionText(error)}</AlertTitle>
          </Alert>
        ) : null}
        {sender.notSent ? (
          <Alert variant="destructive">
            <AlertTitle>No hay conexión: la venta no se mandó.</AlertTitle>
            <AlertDescription>
              Los pagos siguen cargados. Probá de nuevo cuando vuelva internet.
            </AlertDescription>
          </Alert>
        ) : null}

        <div
          role="group"
          aria-label="Medios de pago"
          className="grid grid-cols-2 gap-2"
        >
          {methods.map((method) => (
            <Button
              key={method.id}
              type="button"
              variant="outline"
              className="h-auto min-h-13 min-w-0 px-2 text-base whitespace-normal"
              onClick={() => chooseMethod(method)}
            >
              {slotOf.has(method.id) ? (
                <kbd
                  aria-hidden="true"
                  className="hidden rounded border bg-muted px-1.5 font-mono text-xs pointer-fine:inline"
                >
                  {slotOf.get(method.id)}
                </kbd>
              ) : null}
              <span className="min-w-0 break-words">
                {/* "Transferencia/Alias" se corta en la barra, no en medio de "Alias". */}
                {method.name.split("/").map((part, index) => (
                  <Fragment key={index}>
                    {index === 0 ? null : (
                      <>
                        /<wbr />
                      </>
                    )}
                    {part}
                  </Fragment>
                ))}
              </span>
            </Button>
          ))}
        </div>

        {checkout.nonCash.length === 0 ? null : (
          <ul aria-label="Pagos cargados" className="flex flex-col gap-2">
            {checkout.nonCash.map((payment, index) => {
              const mine = draft?.index === index ? draft : null;
              const amountError =
                mine !== null && (mine.tried || mine.cents !== null)
                  ? (problem ?? undefined)
                  : undefined;
              const rejected =
                errorIndex === index && error !== null
                  ? rejectionText(error)
                  : null;
              return (
                <PaymentRow
                  key={index}
                  payment={payment}
                  amountId={amountId(index)}
                  referenceId={referenceId(index)}
                  amountCents={mine === null ? payment.amountCents : mine.cents}
                  amountError={
                    amountError ??
                    (rejected !== null && error?.code !== "PA-E06"
                      ? rejected
                      : undefined)
                  }
                  referenceError={error?.code === "PA-E06" ? rejected : null}
                  isGone={!isActive(payment.methodId)}
                  split={
                    covered && index === checkout.nonCash.length - 1 ? (
                      <SplitHelp
                        reason={splitting}
                        canUseCash={
                          shown.cash !== null && isActive(shown.cash.methodId)
                        }
                        onSplit={() => split("cash")}
                      />
                    ) : null
                  }
                  onAmountChange={(cents, message) =>
                    setDraft({
                      index,
                      cents,
                      message: message ?? "Ingresá un monto",
                      tried: false,
                    })
                  }
                  onAmountBlur={() => {
                    setSplitting(null);
                    acceptDraft();
                  }}
                  onAmountKeyDown={(event) =>
                    onFieldKey(
                      event,
                      () => {
                        if (!acceptDraft()) return;
                        if (
                          payment.requiresReference &&
                          payment.reference === null
                        ) {
                          focusField(referenceId(index));
                        } else {
                          focusPanel();
                        }
                      },
                      () => setDraft(null),
                    )
                  }
                  onReferenceChange={(reference) =>
                    act({ type: "set_payment_reference", index, reference })
                  }
                  onReferenceKeyDown={(event) =>
                    onFieldKey(event, focusPanel, () => {})
                  }
                  onRemove={() => {
                    setDraft(null);
                    act({ type: "remove_payment", index });
                    focusPanel();
                  }}
                />
              );
            })}
          </ul>
        )}

        {shown.cash === null ? null : covered ? (
          <p className="flex items-baseline justify-between gap-2 rounded-lg border px-3 py-2 text-muted-foreground">
            <span>{shown.cash.methodName || "Efectivo"}</span>
            <span data-cash="amount" className="tabular-nums">
              {formatArs(0)}
            </span>
          </p>
        ) : (
          <div
            role="group"
            aria-label="Efectivo"
            className="flex flex-col gap-2 rounded-lg border p-3"
          >
            <p className="flex items-baseline justify-between gap-2">
              <span className="font-medium">
                {shown.cash.methodName || "Efectivo"}
              </span>
              <span
                data-cash="amount"
                className="text-lg font-semibold tabular-nums"
              >
                {formatArs(cashCents)}
              </span>
            </p>
            {cashGone ? (
              <p role="alert" className="text-sm text-destructive">
                El efectivo ya no está disponible. Volvé al carrito y cobrá de
                nuevo.
              </p>
            ) : null}
            <Label htmlFor={receivedId}>Entregó (vacío si paga justo)</Label>
            <MoneyInput
              key={receivedKey}
              id={receivedId}
              className={MONEY_FIELD}
              enterKeyHint="done"
              value={shown.cash.receivedCents}
              onFocus={() => {
                receivedBefore.current = checkout.cash?.receivedCents ?? null;
              }}
              onValueChange={(receivedCents, input) => {
                setReceivedError(
                  input.valid ? null : (input.message ?? "Ingresá un monto"),
                );
                act({ type: "set_cash_received", receivedCents });
              }}
              onKeyDown={(event) =>
                onFieldKey(
                  event,
                  () => {
                    if (receivedError === null) focusPanel();
                  },
                  () => clearReceived(receivedBefore.current),
                )
              }
            />
            <div className="grid grid-cols-3 gap-2">
              {BILLS.map((bill) => (
                <Button
                  key={bill}
                  type="button"
                  variant="outline"
                  className="h-12 px-1 text-base tabular-nums"
                  aria-label={`Sumar un billete de ${wholePesos(bill)}`}
                  onClick={() => {
                    setReceivedError(null);
                    act({ type: "add_bill", amountCents: bill });
                    focusPanel();
                  }}
                >
                  {wholePesos(bill)}
                </Button>
              ))}
              <Button
                type="button"
                variant="ghost"
                className="col-span-2 h-12 text-base"
                aria-label="Borrar lo entregado"
                onClick={() => {
                  clearReceived(null);
                  focusPanel();
                }}
              >
                Borrar
              </Button>
            </div>
          </div>
        )}
      </fieldset>

      <div className="sticky bottom-[calc(3.5625rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-col gap-2 border-t bg-background px-4 py-2 md:static md:mx-0 md:border-t-0 md:p-0">
        <Balance
          pending={pending}
          missing={
            change === null
              ? cashCents - (shown.cash?.receivedCents ?? 0)
              : null
          }
          change={cashCents > 0 ? change : null}
        />
        <Button
          type="button"
          className="h-16 w-full text-xl font-semibold"
          disabled={!canConfirm}
          aria-disabled={!canConfirm || !armed}
          onClick={() => {
            if (armed) confirm();
          }}
        >
          {checking ? (
            <>
              <Spinner aria-hidden="true" data-icon="inline-start" />
              Probando la conexión…
            </>
          ) : (
            "Confirmar"
          )}
        </Button>
      </div>
    </section>
  );
}

/** Lo que falta o el vuelto: siempre a la vista, arriba de "Confirmar". */
function Balance({
  pending,
  missing,
  change,
}: {
  readonly pending: Cents;
  readonly missing: Cents | null;
  /** `null`: no hay efectivo. */
  readonly change: Cents | null;
}) {
  const [label, amount] =
    pending > 0
      ? ["Falta cobrar", pending]
      : missing !== null
        ? ["Faltan", missing]
        : change !== null
          ? ["Vuelto", change]
          : [null, 0];
  return (
    <p
      role="status"
      aria-label="Vuelto o lo que falta"
      className={cn(
        "flex items-baseline justify-between gap-2 empty:hidden",
        (pending > 0 || missing !== null) && "text-destructive",
      )}
    >
      {label === null ? null : (
        <>
          <span className="text-base">{label}</span>{" "}
          <span className="text-4xl font-bold tabular-nums">
            {formatArs(amount)}
          </span>
        </>
      )}
    </p>
  );
}

/** Nada decía que el monto se puede bajar: el botón lo muestra y lleva a hacerlo. */
function SplitHelp({
  reason,
  canUseCash,
  onSplit,
}: {
  readonly reason: keyof typeof SPLIT_TEXT | null;
  readonly canUseCash: boolean;
  readonly onSplit: () => void;
}) {
  // Mismo alto en los dos casos: al enfocar el monto no se mueve nada.
  if (reason !== null) {
    return (
      <p role="status" className="flex min-h-12 items-center text-base">
        {SPLIT_TEXT[reason]}
      </p>
    );
  }
  return canUseCash ? (
    <Button
      type="button"
      variant="outline"
      className="h-12 w-full text-base"
      onClick={onSplit}
    >
      Paga una parte en efectivo
    </Button>
  ) : null;
}

function PaymentRow({
  payment,
  amountId,
  referenceId,
  amountCents,
  amountError,
  referenceError,
  isGone,
  split,
  onAmountChange,
  onAmountBlur,
  onAmountKeyDown,
  onReferenceChange,
  onReferenceKeyDown,
  onRemove,
}: {
  readonly payment: NonCashPayment;
  readonly amountId: string;
  readonly referenceId: string;
  readonly amountCents: Cents | null;
  readonly amountError: string | undefined;
  readonly referenceError: string | null;
  /** El medio se desactivó con el cobro abierto. */
  readonly isGone: boolean;
  /** Cómo repartir el pago, debajo del monto. */
  readonly split: ReactNode;
  readonly onAmountChange: (
    cents: Cents | null,
    message: string | undefined,
  ) => void;
  readonly onAmountBlur: () => void;
  readonly onAmountKeyDown: (event: KeyboardEvent) => void;
  readonly onReferenceChange: (reference: string) => void;
  readonly onReferenceKeyDown: (event: KeyboardEvent) => void;
  readonly onRemove: () => void;
}) {
  const { requiresReference } = payment;
  const name = payment.methodName || "Medio de pago";
  const saved = payment.reference ?? "";
  // El cobro guarda la referencia recortada: el campo conserva el espacio que se está
  // escribiendo. Si cambió por otro lado (se quitó un pago), manda la guardada.
  const [typed, setTyped] = useState(saved);
  const reference = typed.trim() === saved ? typed : saved;

  return (
    <li className="flex scroll-mt-20 flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={amountId} className="min-w-0 text-base break-words">
          {name}
        </Label>
        <Button
          type="button"
          variant="ghost"
          className="-my-1.5 -mr-1.5 h-11"
          aria-label={`Quitar ${name}`}
          onClick={onRemove}
        >
          <Trash2Icon data-icon="inline-start" />
          Quitar
        </Button>
      </div>
      {isGone ? (
        <p role="alert" className="text-sm text-destructive">
          Este medio ya no está disponible: quitalo y elegí otro.
        </p>
      ) : null}
      <MoneyInput
        id={amountId}
        className={MONEY_FIELD}
        required
        enterKeyHint="done"
        value={amountCents}
        error={amountError}
        onFocus={(event) => event.currentTarget.select()}
        onValueChange={(cents, input) => onAmountChange(cents, input.message)}
        onBlur={onAmountBlur}
        onKeyDown={onAmountKeyDown}
      />
      {split}
      <Label htmlFor={referenceId}>
        {requiresReference
          ? "Referencia (obligatoria)"
          : "Referencia (opcional)"}
      </Label>
      <Input
        id={referenceId}
        className="h-13 scroll-mb-64 md:text-base"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={MAX_PAYMENT_REFERENCE_LENGTH}
        aria-required={requiresReference || undefined}
        aria-invalid={referenceError === null ? undefined : true}
        aria-describedby={
          referenceError === null ? undefined : `${referenceId}-error`
        }
        value={reference}
        onChange={(event) => {
          setTyped(event.target.value);
          onReferenceChange(event.target.value);
        }}
        onKeyDown={onReferenceKeyDown}
      />
      {referenceError === null ? null : (
        <p
          id={`${referenceId}-error`}
          role="alert"
          className="text-sm text-destructive"
        >
          {referenceError}
        </p>
      )}
    </li>
  );
}
