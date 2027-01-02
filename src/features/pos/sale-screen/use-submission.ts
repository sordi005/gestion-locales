"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch } from "react";
import { useRouter } from "next/navigation";

import type { Checkout, PaymentMethod } from "@/features/payments";
import { newSaleId } from "@/shared/lib/ids";
import { serverIsReachable } from "@/shared/lib/server-reachable";

import { registerSale } from "../actions";
import type { CartSession } from "../cart-storage/cart-session";
import { buildSalePayload } from "../domain/sale-payload";
import { saleSubmission } from "../domain/sale-state";
import type { SaleAction, SaleState } from "../domain/sale-state";
import type { Submission, SubmissionAnswer } from "../domain/submission";
import type { Connection } from "./connection";
import { reloadPage } from "./reload-page";

// El envío de la venta (C-20, design D4 a D7): guardar, mandar, esperar con un tope y
// reintentar. Qué quiere decir cada respuesta lo decide el reducer. Acá no se escribe
// ningún log: el payload lleva la referencia del pago, que puede nombrar a un cliente.

/** Pasado este tiempo sin respuesta, no se sabe si la venta se registró. */
const ANSWER_TIMEOUT_MS = 15_000;

/** La caja o los medios que tiene la pantalla ya no valen: hay que releer la página. */
const OUTDATED_PAGE: ReadonlySet<string> = new Set([
  "VT-E01",
  "VT-E06",
  "PA-E05",
]);

export type SaleSender = {
  /** Arma la venta con ese cobro y la manda. */
  confirm(checkout: Checkout): Promise<void>;
  /** Vuelve a mandar exactamente lo mismo. */
  retry(): void;
  /** Vuelve a leer la caja y los medios. */
  reread(): void;
  /** Se está probando si hay conexión antes de mandar. */
  readonly checking: boolean;
  /** No había conexión y la venta NO se mandó. */
  readonly notSent: boolean;
  /** Un envío anterior sigue abierto y este espera su turno. */
  readonly waitingPrevious: boolean;
};

type SenderInput = {
  readonly state: SaleState;
  readonly dispatch: Dispatch<SaleAction>;
  readonly saveSale: CartSession["saveSale"];
  readonly locationId: string;
  readonly cashSessionId: string;
  readonly methods: readonly PaymentMethod[];
  readonly connection: Connection;
};

export function useSubmission(input: SenderInput): SaleSender {
  const { state, dispatch, saveSale } = input;
  const router = useRouter();
  const latest = useRef(input);
  const mounted = useRef(false);
  /** El último envío que se tomó: un efecto repetido no manda dos veces. */
  const taken = useRef(0);
  const inFlight = useRef(0);
  const confirming = useRef(false);
  const [checking, setChecking] = useState(false);
  const [notSentWith, setNotSentWith] = useState<Checkout | null>(null);
  const [waitingPrevious, setWaitingPrevious] = useState(false);

  useEffect(() => {
    latest.current = input;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { cart, phase } = state;
  const { pending, uncertain } = saleSubmission(state);
  // El carrito y su envío van juntos en cada cambio: registrar una venta borra su envío
  // en la misma escritura que guarda el carrito nuevo.
  useEffect(() => {
    void saveSale({ cart, pending, uncertain });
  }, [cart, pending, uncertain, saveSale]);

  const submission = phase.kind === "submitting" ? phase.submission : null;

  useEffect(() => {
    if (submission?.status !== "sending") return;
    if (submission.attempt <= taken.current) return;
    taken.current = submission.attempt;
    void deliver(submission);

    async function deliver({ attempt, payload }: Submission) {
      const answer = (result: SubmissionAnswer) =>
        dispatch({
          type: "submission_answered",
          attempt,
          payload,
          answer: result,
          methods: latest.current.methods,
          nextSaleId: newSaleId(),
        });
      const stillWaited = () => {
        const { phase: now } = latest.current.state;
        return (
          mounted.current &&
          now.kind === "submitting" &&
          now.submission.attempt === attempt
        );
      };

      // Es la misma escritura del efecto de arriba, no una segunda.
      const saved = await saveSale({ cart, pending: payload, uncertain });
      if (saved === "lost" || !stillWaited()) return;

      const deadline = setTimeout(() => answer("no_answer"), ANSWER_TIMEOUT_MS);
      if (inFlight.current > 0 && saved === "saved") {
        // El envío anterior sigue colgado y frena a este. Recargar corta la cola y la
        // venta guardada se retoma sola; sin conexión, recargar perdería la pantalla.
        const reachable = await serverIsReachable();
        if (!stillWaited()) return clearTimeout(deadline);
        if (inFlight.current > 0) {
          if (reachable) return reloadPage();
          clearTimeout(deadline);
          return answer("no_answer");
        }
      }
      setWaitingPrevious(inFlight.current > 0);
      inFlight.current += 1;
      const result = await registerSale(
        latest.current.locationId,
        payload,
      ).then<SubmissionAnswer, SubmissionAnswer>(
        // Una respuesta que no es de la acción (un desvío al ingreso) llega vacía.
        (value: SubmissionAnswer | undefined) => value ?? "no_answer",
        () => "no_answer",
      );
      inFlight.current -= 1;
      clearTimeout(deadline);
      if (!mounted.current) return;
      if (inFlight.current === 0) setWaitingPrevious(false);
      answer(result);
      if (
        result !== "no_answer" &&
        !result.ok &&
        OUTDATED_PAGE.has(result.error.code)
      ) {
        router.refresh();
      }
    }
  }, [submission, cart, uncertain, saveSale, dispatch, router]);

  const confirm = useCallback(
    async (checkout: Checkout) => {
      if (confirming.current) return;
      const now = latest.current;
      const built = buildSalePayload({
        cart: now.state.cart,
        checkout,
        methods: now.methods,
        cashSessionId: now.cashSessionId,
        now: new Date(),
      });
      if (!built.ok) {
        return dispatch({ type: "confirm_rejected", error: built.error });
      }
      setNotSentWith(null);
      if (now.connection !== "online") {
        confirming.current = true;
        setChecking(true);
        const reachable = await serverIsReachable();
        confirming.current = false;
        if (!mounted.current) return;
        setChecking(false);
        const { phase: current } = latest.current.state;
        if (current.kind !== "checkout") return;
        if (!reachable) return setNotSentWith(current.checkout);
      }
      dispatch({ type: "send", payload: built.value });
    },
    [dispatch],
  );

  const retry = useCallback(() => dispatch({ type: "resend" }), [dispatch]);
  const reread = useCallback(() => router.refresh(), [router]);

  return {
    confirm,
    retry,
    reread,
    checking,
    notSent:
      notSentWith !== null &&
      phase.kind === "checkout" &&
      phase.checkout === notSentWith,
    waitingPrevious,
  };
}
