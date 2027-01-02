"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useCatalogCache } from "@/features/catalog/cache";
import { useScanResolver } from "@/features/catalog/components";
import type { PaymentMethod } from "@/features/payments";
import { newSaleId } from "@/shared/lib/ids";
import type { Scan } from "@/shared/lib/scanner/scan-result";

import type { CartSession } from "../cart-storage/cart-session";
import { createSaleState, saleReducer } from "../domain/sale-state";
import type { SaleAction, SaleState } from "../domain/sale-state";
import type { SavedSale } from "../domain/stored-cart";
import { useConnection } from "./connection";
import { SaleContext } from "./sale-context";
import type { SaleContextValue } from "./sale-context";
import { SUBMITTING_STEPS, useBackSteps } from "./use-back-steps";
import { useSubmission } from "./use-submission";

/** Pasado este tiempo sin respuesta de la base, el código vale como desconocido (D4). */
const LOOKUP_TIMEOUT_MS = 4_000;

function withDeadline<T>(work: Promise<T>, late: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(late), LOOKUP_TIMEOUT_MS);
    work.then(resolve, () => resolve(late)).finally(() => clearTimeout(timer));
  });
}

type SaleProviderProps = {
  readonly organizationId: string;
  readonly locationId: string;
  readonly timeZone: string;
  readonly cashSessionId: string;
  readonly methods: readonly PaymentMethod[];
  /** La venta con la que se abre; para otra, montar con otra `key`. */
  readonly initial: SavedSale;
  readonly staleSince: number | null;
  readonly saveSale: CartSession["saveSale"];
  readonly children: ReactNode;
};

/** Un envío que quedó sin respuesta se vuelve a mandar una vez, solo (C-20, D6). */
function openingState(
  { cart, pending, uncertain }: SavedSale,
  staleSince: number | null,
): SaleState {
  const state = createSaleState(cart, { staleSince, pending, uncertain });
  return pending === null ? state : saleReducer(state, { type: "resend" });
}

export function SaleProvider({
  organizationId,
  locationId,
  timeZone,
  cashSessionId,
  methods,
  initial,
  staleSince,
  saveSale,
  children,
}: SaleProviderProps) {
  const [state, dispatch] = useReducer(saleReducer, null, () =>
    openingState(initial, staleSince),
  );
  const { cart, prompt, selectedKey } = state;
  const inCart = state.phase.kind === "cart";
  const { status, findByBarcode } = useCatalogCache();
  const resolve = useScanResolver(organizationId);
  const connection = useConnection(status);
  const accepting = connection !== "no_access";
  const [lookups, setLookups] = useState(0);
  const codeField = useRef<HTMLInputElement>(null);

  const sender = useSubmission({
    state,
    dispatch,
    saveSale,
    locationId,
    cashSessionId,
    methods,
    connection,
  });

  // Con el dedo no: abriría el teclado en pantalla en cada toque (D10). En el cobro el
  // foco es del panel. Sin desplazar: taparía lo último que se cargó.
  const focusCode = useCallback(() => {
    if (inCart && window.matchMedia("(pointer: fine)").matches) {
      codeField.current?.focus({ preventScroll: true });
    }
  }, [inCart]);

  // Al abrir, cuando cambia la venta y al cerrarse una pregunta (Radix no devuelve
  // el foco de un diálogo que se abrió sin botón propio).
  useEffect(() => {
    if (prompt === null) focusCode();
  }, [prompt, cart, selectedKey, focusCode]);

  const act = useCallback(
    (action: SaleAction) => {
      dispatch(action);
      focusCode();
    },
    [focusCode],
  );

  const { saleId } = cart;
  const scan = useCallback(
    (read: Scan) => {
      const inCache = findByBarcode(read.norm) !== null;
      if (!inCache) setLookups((count) => count + 1);
      void withDeadline(resolve(read), { kind: "unknown" }).then(
        (resolution) => {
          if (!inCache) setLookups((count) => count - 1);
          // `forSale`: si mientras tanto empezó otra venta, no entra en ella.
          dispatch(
            resolution.kind === "found"
              ? {
                  type: "offer_product",
                  product: resolution.product,
                  multiplier: read.multiplier,
                  scan: read,
                  forSale: saleId,
                }
              : { type: "unknown_code", scan: read, forSale: saleId },
          );
        },
      );
    },
    [findByBarcode, resolve, saleId],
  );

  const startNewSale = useCallback(
    () => act({ type: "start_new_sale", saleId: newSaleId() }),
    [act],
  );

  const lookingUp = lookups > 0;
  const openCheckout = useCallback(
    () => act({ type: "checkout", methods, lookingUp }),
    [act, methods, lookingUp],
  );

  const { phase } = state;
  const steps =
    phase.kind === "cart"
      ? 0
      : phase.kind === "checkout"
        ? 1 + phase.checkout.nonCash.length
        : SUBMITTING_STEPS;
  useBackSteps(steps, () => {
    if (!sender.checking) act({ type: "step_back" });
  });

  const value: SaleContextValue = {
    state,
    act,
    scan,
    startNewSale,
    openCheckout,
    sender,
    methods,
    cashSessionId,
    lookingUp,
    connection,
    accepting,
    codeField,
    organizationId,
    locationId,
    timeZone,
  };

  return <SaleContext value={value}>{children}</SaleContext>;
}
