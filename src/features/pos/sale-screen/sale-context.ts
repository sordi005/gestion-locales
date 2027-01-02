"use client";

import { createContext, use } from "react";
import type { RefObject } from "react";

import type { PaymentMethod } from "@/features/payments";
import type { Scan } from "@/shared/lib/scanner/scan-result";

import type { SaleAction, SaleState } from "../domain/sale-state";
import type { Connection } from "./connection";
import type { SaleSender } from "./use-submission";

export type SaleContextValue = {
  readonly state: SaleState;
  /** Aplica una acción y devuelve el foco al campo del código (con mouse). */
  act(action: SaleAction): void;
  /** Una lectura: caché, después base; nunca frena ni pisa a otra. */
  scan(scan: Scan): void;
  /**
   * Empieza otra venta con otro `id`: al cancelar o tras VT-E12. Con un envío sin
   * respuesta no hace nada, porque cambiar el `id` la cobraría dos veces.
   */
  startNewSale(): void;
  /** Pasa al cobro, o avisa por qué no se puede. */
  openCheckout(): void;
  /** Manda la venta y la reintenta (C-20). */
  readonly sender: SaleSender;
  /** Medios de pago activos, en su orden. */
  readonly methods: readonly PaymentMethod[];
  /** La caja abierta según la última lectura de la página. */
  readonly cashSessionId: string;
  /** Hay códigos que todavía se están buscando en la base. */
  readonly lookingUp: boolean;
  readonly connection: Connection;
  /** Falso si la persona perdió el acceso al local: no se carga nada más. */
  readonly accepting: boolean;
  readonly codeField: RefObject<HTMLInputElement | null>;
  readonly organizationId: string;
  readonly locationId: string;
  readonly timeZone: string;
};

export const SaleContext = createContext<SaleContextValue | null>(null);

/** La venta en curso. Lo usan las piezas de la pantalla y, desde C-20, el cobro. */
export function useSale(): SaleContextValue {
  const context = use(SaleContext);
  if (context === null) {
    throw new Error("useSale necesita estar dentro de SaleProvider");
  }
  return context;
}
