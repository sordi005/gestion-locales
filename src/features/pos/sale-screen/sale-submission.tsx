"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { formatArs } from "@/shared/lib/money";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Spinner } from "@/shared/ui/spinner";

import type { SubmittingPhase } from "../domain/sale-state";
import { canLeaveUnconfirmed } from "../domain/submission";
import { useSale } from "./sale-context";
import { useIgnoredReadings } from "./use-ignored-readings";

// La venta mandada (C-20, design D5 a D7). Nunca dice que se registró ni que falló si
// no se sabe, y no ofrece otra venta hasta tener una respuesta.

const MAIN_BUTTON = "h-16 w-full text-xl font-semibold";
const OTHER_BUTTON = "h-12 w-full text-base";

export function SaleSubmission({ phase }: { readonly phase: SubmittingPhase }) {
  const { state, act } = useSale();
  const { submission, readingIgnored } = phase;
  const { status } = submission;
  const panel = useRef<HTMLElement>(null);
  useIgnoredReadings(panel, () => act({ type: "ignore_reading" }));

  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: "start" });
  }, []);

  // El foco va al panel y no al botón: un `Enter` que quedó apretado no reintenta.
  const promptOpen = state.prompt !== null;
  useEffect(() => {
    if (!promptOpen) panel.current?.focus({ preventScroll: true });
  }, [promptOpen, status]);

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label="Envío de la venta"
      className="flex scroll-mt-20 flex-col gap-3 outline-none md:rounded-lg md:border md:p-4"
    >
      <p className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-sm text-muted-foreground">Total</span>
        <span className="text-3xl font-bold tabular-nums">
          {formatArs(submission.payload.total_cents)}
        </span>
      </p>
      <Status phase={phase} />
      <p role="status" className="text-sm empty:hidden">
        {readingIgnored
          ? "Ese producto no se agregó: falta saber qué pasó con esta venta."
          : null}
      </p>
    </section>
  );
}

function Status({ phase }: { readonly phase: SubmittingPhase }) {
  const { act, sender, cashSessionId, startNewSale, accepting } = useSale();
  const { submission } = phase;

  switch (submission.status) {
    case "sending":
      return (
        <div role="status" className="flex items-center gap-3 py-4 text-lg">
          <Spinner aria-hidden="true" className="size-6 shrink-0" />
          <p>
            {sender.waitingPrevious
              ? "Esperando la respuesta del envío anterior…"
              : submission.unanswered > 0
                ? "Comprobando si la venta se registró…"
                : "Registrando la venta…"}
          </p>
        </div>
      );

    case "unknown":
      return (
        <>
          <Message title="No sabemos si la venta se registró">
            No llegó la respuesta. Reintentá: si ya estaba registrada, no se
            cobra dos veces.
          </Message>
          <Button type="button" className={MAIN_BUTTON} onClick={sender.retry}>
            Reintentar
          </Button>
          {canLeaveUnconfirmed(submission) ? (
            <Button
              type="button"
              variant="outline"
              className={OTHER_BUTTON}
              onClick={() => act({ type: "ask_leave" })}
            >
              Dejarla y empezar otra
            </Button>
          ) : null}
        </>
      );

    case "cash_closed": {
      const hasNewCash = cashSessionId !== submission.payload.cash_session_id;
      return (
        <>
          <Message title="La caja se cerró y la venta no se registró en ella">
            {hasNewCash
              ? "Hay otra caja abierta: podés registrarla ahí con los mismos pagos."
              : "Buscá si ya hay otra caja abierta. La venta queda guardada."}
          </Message>
          {hasNewCash ? (
            <Button
              type="button"
              className={MAIN_BUTTON}
              disabled={!accepting}
              onClick={() => act({ type: "resend_in_session", cashSessionId })}
            >
              Registrar en la caja nueva
            </Button>
          ) : (
            <Button
              type="button"
              className={MAIN_BUTTON}
              onClick={sender.reread}
            >
              Buscar la caja abierta
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className={OTHER_BUTTON}
            onClick={() => act({ type: "back_to_cart" })}
          >
            Volver al carrito
          </Button>
        </>
      );
    }

    case "already_registered":
      return (
        <>
          <Message
            title={
              submission.saleNumber === null
                ? "Esta venta ya estaba registrada"
                : `Esta venta ya estaba registrada con el N.º ${submission.saleNumber}`
            }
          >
            Quedó con los datos del primer envío. Los cambios que le hiciste
            después no se guardaron: revisá con el cliente lo que se cobró.
          </Message>
          <Button type="button" className={MAIN_BUTTON} onClick={startNewSale}>
            Empezar otra venta
          </Button>
        </>
      );
  }
}

function Message({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <Alert className="p-3">
      <AlertTitle className="text-lg">{title}</AlertTitle>
      <AlertDescription className="text-base">{children}</AlertDescription>
    </Alert>
  );
}

/** Con la venta otra vez en el carrito o en el cobro, un envío anterior pudo entrar. */
export function UncertainWarning() {
  const { state } = useSale();
  if (!state.uncertain || state.phase.kind === "submitting") return null;
  return (
    <Alert>
      <AlertTitle>Esta venta puede haberse registrado</AlertTitle>
      <AlertDescription>
        Un envío anterior quedó sin respuesta. Cobrala desde acá: no se registra
        dos veces.
      </AlertDescription>
    </Alert>
  );
}
