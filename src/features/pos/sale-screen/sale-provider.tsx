"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { useCatalogCache } from "@/features/catalog/cache";
import { useScanResolver } from "@/features/catalog/components";
import { newSaleId } from "@/shared/lib/ids";
import type { Scan } from "@/shared/lib/scanner/scan-result";

import type { Cart } from "../domain/cart";
import { createSaleState, saleReducer } from "../domain/sale-state";
import type { SaleAction } from "../domain/sale-state";
import { useConnection } from "./connection";
import { SaleContext } from "./sale-context";
import type { SaleContextValue } from "./sale-context";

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
  /** El carrito con el que se abre; para otro, montar con otra `key`. */
  readonly initialCart: Cart;
  readonly staleSince: number | null;
  readonly onCartChange: (cart: Cart) => void;
  readonly children: ReactNode;
};

export function SaleProvider({
  organizationId,
  locationId,
  timeZone,
  initialCart,
  staleSince,
  onCartChange,
  children,
}: SaleProviderProps) {
  const [state, dispatch] = useReducer(saleReducer, null, () =>
    createSaleState(initialCart, { staleSince }),
  );
  const { cart, prompt, selectedKey } = state;
  const { status, findByBarcode } = useCatalogCache();
  const resolve = useScanResolver(organizationId);
  const connection = useConnection(status);
  const accepting = connection !== "no_access";
  const [lookups, setLookups] = useState(0);
  const codeField = useRef<HTMLInputElement>(null);

  useEffect(() => onCartChange(cart), [cart, onCartChange]);

  // Con el dedo no: abriría el teclado en pantalla en cada toque (D10).
  const focusCode = useCallback(() => {
    if (window.matchMedia("(pointer: fine)").matches) {
      codeField.current?.focus();
    }
  }, []);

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

  const value = useMemo<SaleContextValue>(
    () => ({
      state,
      act,
      scan,
      startNewSale,
      lookingUp: lookups > 0,
      connection,
      accepting,
      codeField,
      organizationId,
      locationId,
      timeZone,
    }),
    [
      state,
      act,
      scan,
      startNewSale,
      lookups,
      connection,
      accepting,
      organizationId,
      locationId,
      timeZone,
    ],
  );

  return <SaleContext value={value}>{children}</SaleContext>;
}
