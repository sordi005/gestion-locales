"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactNode, Ref } from "react";

import { formatArs } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";
import { DOMAIN_ERROR_MESSAGES, isErr } from "@/shared/lib/result";
import type { DomainError } from "@/shared/lib/result";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { MoneyInput } from "@/shared/ui/money-input";
import type { MoneyInputState } from "@/shared/ui/money-input";

import { closeCashSession } from "../actions";
import type { CloseScreen } from "../close-queries";
import { countKey, removeCounts } from "../count-storage/clear-counts";
import { readSavedCount, saveCount } from "../count-storage/saved-count";
import {
  BILL_VALUES_CENTS,
  EMPTY_COUNT_DRAFT,
  billLabel,
  countOf,
  parseBillQuantity,
} from "../domain/close";
import type { CloseCashResult, CountDraft } from "../domain/close";
import { cashOpenHref, cashSummaryHref } from "../domain/open-href";
import {
  CASH_FORM_MESSAGES,
  MAX_CASH_TEXT_CHARACTERS,
} from "../domain/schemas";
import { normalizeText } from "../domain/text";
import { Amounts } from "./amounts";
import { alreadyClosedNotice } from "./messages";
import { SubmitButton } from "./submit-button";

type CloseViewProps = {
  readonly locationId: string;
  readonly userId: string;
  readonly screen: CloseScreen;
};

/**
 * Contar y cerrar la caja (C-23). Se queda con la pantalla con la que se montó: al cerrar,
 * `revalidatePath` vuelve a dibujar la página, que ya no tiene caja abierta, y eso no
 * puede desmontar lo que lleva al resumen (D7).
 */
export function CloseView({ locationId, userId, screen }: CloseViewProps) {
  const [initial] = useState(screen);
  return (
    <div className="flex max-w-lg flex-1 flex-col gap-4 px-4 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Cerrar la caja</h1>
      <CloseContent locationId={locationId} userId={userId} screen={initial} />
    </div>
  );
}

const subscribeToNothing = () => () => {};

function CloseContent({ locationId, userId, screen }: CloseViewProps) {
  // En el servidor no hay `sessionStorage`: los campos esperan apagados a que se lea lo
  // guardado, para no pisar lo que alguien escriba antes.
  const hydrated = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const openSessionId = screen.status === "open" ? screen.sessionId : undefined;
  useEffect(() => {
    if (screen.status !== "suspended") {
      removeCounts(userId, locationId, openSessionId);
    }
  }, [screen.status, userId, locationId, openSessionId]);

  if (screen.status === "suspended") {
    return (
      <>
        <p>La cuenta está suspendida: no se puede cerrar la caja.</p>
        <Exits locationId={locationId} summarySessionId={null} />
      </>
    );
  }
  if (screen.status === "no_session") {
    return (
      <>
        <p>No hay una caja abierta en este local.</p>
        <Exits
          locationId={locationId}
          summarySessionId={screen.summarySessionId}
        />
      </>
    );
  }
  return (
    <CloseFlow
      key={hydrated ? "ready" : "server"}
      ready={hydrated}
      locationId={locationId}
      userId={userId}
      sessionId={screen.sessionId}
      methods={screen.methods}
    />
  );
}

/** A dónde ir cuando acá no queda nada por hacer. */
function Exits({
  locationId,
  summarySessionId,
}: {
  readonly locationId: string;
  readonly summarySessionId: string | null;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {summarySessionId === null ? null : (
        <Button asChild className="h-11">
          <Link href={cashSummaryHref(locationId, summarySessionId)}>
            Ver el resumen
          </Link>
        </Button>
      )}
      <Button asChild variant="outline" className="h-11">
        <Link href={cashOpenHref(locationId)}>Ir a la caja</Link>
      </Button>
    </div>
  );
}

const IDS = {
  total: "cash-count-total",
  loose: "cash-count-loose",
  bill: (valueCents: Cents) => `cash-count-bill-${valueCents}`,
  /** El total por billetes, que no es un campo. */
  sum: "cash-count-sum",
  declared: (methodId: string) => `cash-declared-${methodId}`,
  note: "cash-close-note",
} as const;

type FormError = { readonly id: string; readonly message: string };

/** Lo que respondió el último envío. */
type Notice = {
  /** `unconfirmed`: pudo haberse cerrado; solo se puede reintentar lo mismo. */
  readonly kind: "mismatch" | "unconfirmed" | "error";
  readonly message: string;
};

type CloseFlowProps = {
  /** `false` en el servidor: todo apagado. */
  readonly ready: boolean;
  readonly locationId: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly methods: Extract<CloseScreen, { status: "open" }>["methods"];
};

function CloseFlow({
  ready,
  locationId,
  userId,
  sessionId,
  methods,
}: CloseFlowProps) {
  const router = useRouter();
  const storageKey = countKey(userId, locationId, sessionId);
  const [draft, setDraft] = useState<CountDraft>(() =>
    ready ? readSavedCount(storageKey) : EMPTY_COUNT_DRAFT,
  );
  // Los montos que no se entienden, por campo: no pueden pasar por "vacío".
  const [unreadable, setUnreadable] = useState<
    Readonly<Record<string, string | undefined>>
  >({});
  const [error, setError] = useState<FormError | null>(null);
  const [step, setStep] = useState<"count" | "review">("count");
  const [note, setNote] = useState("");
  const [noteVisible, setNoteVisible] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [result, setResult] = useState<CloseCashResult | null>(null);
  // No es `useTransition`: `pending` se apaga un instante después de la respuesta, y
  // hasta entonces el campo de la nota quedaría a la vista pero sin poder escribirse.
  const [sending, setSending] = useState(false);

  const countHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const otherMethods = useRef<HTMLDetailsElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Lo recuperado de la pestaña viaja igual: no puede quedar escondido.
  const [startsCompared] = useState(() =>
    methods.some(({ id }) => draft.declared[id] !== undefined),
  );

  useEffect(() => {
    if (!moved.current) return; // Al entrar, el foco es de quien navega.
    (step === "count" ? countHeading : reviewHeading).current?.focus();
  }, [step]);
  useEffect(() => {
    if (notice !== null || result !== null) noticeRef.current?.focus();
  }, [notice, result]);

  const unconfirmed = notice?.kind === "unconfirmed";
  const mismatch = notice?.kind === "mismatch";
  const busy = sending || result?.status === "closed";
  const locked = !ready || busy || unconfirmed;
  const count = countOf(draft);

  function update(change: Partial<CountDraft>) {
    const next = { ...draft, ...change };
    setDraft(next);
    setError(null);
    saveCount(storageKey, next);
  }
  const trackMoney = (id: string, { valid, message }: MoneyInputState) =>
    setUnreadable((current) => ({
      ...current,
      [id]: valid ? undefined : message,
    }));
  const errorOf = (id: string) =>
    error?.id === id ? error.message : undefined;

  function goTo(next: "count" | "review") {
    moved.current = true;
    setStep(next);
  }
  function showFieldError(found: FormError) {
    setError(found);
    document.getElementById(found.id)?.focus();
  }

  function countError(): FormError | null {
    if (draft.mode === "total") {
      const message = unreadable[IDS.total];
      if (message !== undefined) return { id: IDS.total, message };
    } else {
      const wrong = BILL_VALUES_CENTS.find((valueCents) =>
        isErr(parseBillQuantity(draft.quantities[valueCents] ?? "")),
      );
      if (wrong !== undefined) {
        return { id: IDS.bill(wrong), message: CASH_FORM_MESSAGES.quantity };
      }
      const message = unreadable[IDS.loose];
      if (message !== undefined) return { id: IDS.loose, message };
    }
    if (!isErr(count)) return null;
    if (count.error === "out_of_range") {
      return { id: IDS.sum, message: CASH_FORM_MESSAGES.countTooBig };
    }
    return {
      id:
        draft.mode === "total"
          ? IDS.total
          : IDS.bill(BILL_VALUES_CENTS[0] ?? 0),
      message: CASH_FORM_MESSAGES.counted,
    };
  }

  function review() {
    if (locked) return;
    const found = countError();
    if (found !== null) return showFieldError(found);
    setError(null);
    goTo("review");
  }

  /** Enter en un monto pasa al siguiente: cerrar no se deshace, y puede faltar otro. */
  function goToNextMethod(event: KeyboardEvent<HTMLDetailsElement>) {
    const { target, currentTarget } = event;
    if (event.key !== "Enter" || !(target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (event.repeat) return;
    const fields = [...currentTarget.querySelectorAll("input")];
    (fields[fields.indexOf(target) + 1] ?? closeButton.current)?.focus();
  }

  function countAgain() {
    setNotice(null);
    setError(null);
    // La nota ya escrita sigue a la vista y viaja (D5).
    setNoteVisible(normalizeText(note) !== "");
    goTo("count");
  }

  function showFailure({ code, message }: DomainError) {
    if (code === "CJ-E05") {
      setNoteVisible(true);
      setNotice({ kind: "mismatch", message });
      return;
    }
    // Un reintento sin permiso (el comercio se suspendió) no dice nada del primer envío.
    const unknown = code === "CJ-E10" || (unconfirmed && code === "CJ-E07");
    setNotice({ kind: unknown ? "unconfirmed" : "error", message });
  }

  async function submit() {
    if (!ready || busy || isErr(count)) return;
    const wrong = methods.find(
      ({ id }) => unreadable[IDS.declared(id)] !== undefined,
    );
    if (wrong !== undefined) {
      const id = IDS.declared(wrong.id);
      if (otherMethods.current !== null) otherMethods.current.open = true;
      return showFieldError({ id, message: unreadable[id] ?? "" });
    }
    const text = noteVisible ? normalizeText(note) : "";
    if (mismatch && text === "") {
      return showFieldError({ id: IDS.note, message: CASH_FORM_MESSAGES.note });
    }
    setError(null);

    const listed = new Set(methods.map((method) => method.id));
    const input = {
      sessionId,
      countedCents: count.value.countedCents,
      countDetail:
        count.value.countDetail === null
          ? null
          : {
              ...count.value.countDetail,
              denominations: [...count.value.countDetail.denominations],
            },
      declaredByMethod: Object.fromEntries(
        Object.entries(draft.declared).filter(([id]) => listed.has(id)),
      ),
      note: text === "" ? null : text,
    };
    setSending(true);
    try {
      const response = await closeCashSession(locationId, input);
      if (!response.ok) {
        showFailure(response.error);
        return;
      }
      removeCounts(userId, locationId);
      setNotice(null);
      setResult(response.value);
      // Con mala señal, la persona pudo irse a otra pantalla: no se la trae de vuelta.
      if (response.value.status === "closed" && mounted.current) {
        // `replace`: "atrás" no vuelve al conteo.
        router.replace(cashSummaryHref(locationId, sessionId));
      }
    } catch {
      // Se cortó la conexión: puede haberse cerrado. Reintentar es seguro.
      setNotice({
        kind: "unconfirmed",
        message: DOMAIN_ERROR_MESSAGES["CJ-E10"],
      });
    } finally {
      setSending(false);
    }
  }

  if (result?.status === "already_closed") {
    return (
      <>
        <Alert ref={noticeRef} tabIndex={-1} className="outline-none">
          <AlertDescription>
            {alreadyClosedNotice(result.closedByYou, result.closedByName)}
          </AlertDescription>
        </Alert>
        <Exits
          locationId={locationId}
          summarySessionId={result.canSeeSummary ? sessionId : null}
        />
      </>
    );
  }

  // Los dos pasos quedan montados: volver a contar no pierde ni lo que está a medio
  // escribir.
  return (
    <>
      <div hidden={step !== "count"}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            review();
          }}
        >
          <StepHeading ref={countHeading}>Contá la plata del cajón</StepHeading>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
            <li>Mientras contás, no cobren en esta caja.</li>
            <li>
              Si alguien se lleva plata, cargá el retiro en Caja antes de
              contar.
            </li>
          </ul>

          <div hidden={draft.mode !== "total"}>
            <Field
              data-invalid={errorOf(IDS.total) === undefined ? undefined : true}
            >
              <FieldLabel htmlFor={IDS.total}>Plata en el cajón</FieldLabel>
              <MoneyInput
                id={IDS.total}
                className="[&_input]:h-11"
                value={draft.totalCents}
                error={errorOf(IDS.total)}
                disabled={locked}
                onValueChange={(cents, state) => {
                  trackMoney(IDS.total, state);
                  update({ totalCents: cents });
                }}
              />
            </Field>
          </div>
          <div hidden={draft.mode !== "bills"}>
            <BillFields
              draft={draft}
              disabled={locked}
              errorOf={errorOf}
              onChange={update}
              onLooseState={(state) => trackMoney(IDS.loose, state)}
            />
          </div>

          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={locked}
            onClick={() =>
              update({ mode: draft.mode === "total" ? "bills" : "total" })
            }
          >
            {draft.mode === "total"
              ? "Contar por billetes"
              : "Escribir el total"}
          </Button>
          <SubmitButton pending={false} disabled={locked}>
            Seguir
          </SubmitButton>
        </form>
      </div>

      <div hidden={step !== "review"}>
        <form
          noValidate
          className="flex flex-col gap-4"
          // Enter apretado de más: la repetición no puede llegar al botón de cerrar.
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.repeat) event.preventDefault();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <StepHeading ref={reviewHeading}>Revisá y cerrá</StepHeading>
          {isErr(count) ? null : (
            <Amounts
              rows={[
                {
                  key: "counted",
                  label: "Contaste",
                  amount: formatArs(count.value.countedCents),
                },
              ]}
            />
          )}
          {notice === null ? null : (
            <Alert
              ref={noticeRef}
              tabIndex={-1}
              variant={mismatch ? "default" : "destructive"}
              className="outline-none"
            >
              <AlertDescription>{notice.message}</AlertDescription>
            </Alert>
          )}
          {noteVisible ? (
            <Field
              data-invalid={errorOf(IDS.note) === undefined ? undefined : true}
            >
              <FieldLabel htmlFor={IDS.note}>¿Sabés qué pasó?</FieldLabel>
              <Input
                id={IDS.note}
                className="h-11"
                autoComplete="off"
                maxLength={MAX_CASH_TEXT_CHARACTERS}
                value={note}
                disabled={locked}
                aria-required={mismatch ? true : undefined}
                aria-invalid={
                  errorOf(IDS.note) === undefined ? undefined : true
                }
                aria-describedby={
                  errorOf(IDS.note) === undefined
                    ? undefined
                    : `${IDS.note}-error`
                }
                onChange={(event) => {
                  setNote(event.target.value);
                  setError(null);
                }}
              />
              {errorOf(IDS.note) === undefined ? null : (
                <FieldError id={`${IDS.note}-error`}>
                  {errorOf(IDS.note)}
                </FieldError>
              )}
            </Field>
          ) : null}

          {methods.length === 0 ? null : (
            <details
              ref={otherMethods}
              open={startsCompared}
              onKeyDown={goToNextMethod}
            >
              <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">
                Comparar otros medios (opcional)
              </summary>
              <FieldGroup className="pt-2">
                <p className="text-sm text-muted-foreground">
                  Anotá cuánto dice cada plataforma. La comparación la ves en el
                  resumen. Lo que no mires, dejalo vacío.
                </p>
                {methods.map((method) => {
                  const id = IDS.declared(method.id);
                  return (
                    <Field
                      key={method.id}
                      data-invalid={
                        errorOf(id) === undefined ? undefined : true
                      }
                    >
                      <FieldLabel htmlFor={id}>{method.name}</FieldLabel>
                      <MoneyInput
                        id={id}
                        className="[&_input]:h-11"
                        value={draft.declared[method.id] ?? null}
                        error={errorOf(id)}
                        disabled={locked}
                        onValueChange={(cents, state) => {
                          trackMoney(id, state);
                          const declared = { ...draft.declared };
                          if (cents === null) delete declared[method.id];
                          else declared[method.id] = cents;
                          update({ declared });
                        }}
                      />
                    </Field>
                  );
                })}
              </FieldGroup>
            </details>
          )}

          <p className="text-sm">Una caja cerrada no se vuelve a abrir.</p>
          <SubmitButton
            ref={closeButton}
            pending={busy}
            disabled={!ready || busy}
          >
            {unconfirmed
              ? "Reintentar"
              : mismatch
                ? "Cerrar con la nota"
                : "Cerrar la caja"}
          </SubmitButton>
          {unconfirmed ? (
            <Button asChild variant="outline" className="h-11">
              <Link href={cashOpenHref(locationId)}>Ir a la caja</Link>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={locked}
              onClick={countAgain}
            >
              Contar de nuevo
            </Button>
          )}
        </form>
      </div>
    </>
  );
}

function StepHeading({
  ref,
  children,
}: {
  readonly ref: Ref<HTMLHeadingElement>;
  readonly children: ReactNode;
}) {
  return (
    <h2 ref={ref} tabIndex={-1} className="text-lg font-semibold outline-none">
      {children}
    </h2>
  );
}

function BillFields({
  draft,
  disabled,
  errorOf,
  onChange,
  onLooseState,
}: {
  readonly draft: CountDraft;
  readonly disabled: boolean;
  readonly errorOf: (id: string) => string | undefined;
  readonly onChange: (change: Partial<CountDraft>) => void;
  readonly onLooseState: (state: MoneyInputState) => void;
}) {
  const count = countOf({ ...draft, mode: "bills" });
  const sumError = errorOf(IDS.sum);
  return (
    <FieldGroup className="gap-3">
      {BILL_VALUES_CENTS.map((valueCents) => {
        const id = IDS.bill(valueCents);
        const message = errorOf(id);
        return (
          <Field
            key={valueCents}
            data-invalid={message === undefined ? undefined : true}
          >
            <div className="flex items-center justify-between gap-3">
              <FieldLabel htmlFor={id}>
                Billetes de {billLabel(valueCents)}
              </FieldLabel>
              <Input
                id={id}
                className="h-11 w-28 text-right"
                inputMode="numeric"
                autoComplete="off"
                value={draft.quantities[valueCents] ?? ""}
                disabled={disabled}
                aria-invalid={message === undefined ? undefined : true}
                aria-describedby={
                  message === undefined ? undefined : `${id}-error`
                }
                onChange={(event) =>
                  onChange({
                    quantities: {
                      ...draft.quantities,
                      [valueCents]: event.target.value,
                    },
                  })
                }
              />
            </div>
            {message === undefined ? null : (
              <FieldError id={`${id}-error`}>{message}</FieldError>
            )}
          </Field>
        );
      })}
      <Field data-invalid={errorOf(IDS.loose) === undefined ? undefined : true}>
        <FieldLabel htmlFor={IDS.loose}>Monedas y lo suelto</FieldLabel>
        <MoneyInput
          id={IDS.loose}
          className="[&_input]:h-11"
          value={draft.looseCents}
          error={errorOf(IDS.loose)}
          disabled={disabled}
          onValueChange={(cents, state) => {
            onLooseState(state);
            onChange({ looseCents: cents });
          }}
        />
      </Field>
      <div id={IDS.sum} tabIndex={-1} className="outline-none">
        <Amounts
          rows={[
            {
              key: "total",
              label: "Total",
              amount: isErr(count) ? "—" : formatArs(count.value.countedCents),
              strong: true,
            },
          ]}
        />
        {sumError === undefined ? null : <FieldError>{sumError}</FieldError>}
      </div>
    </FieldGroup>
  );
}
