"use client";

import { createContext, use } from "react";
import type { RefObject } from "react";

import type { Scan } from "@/shared/lib/scanner/scan-result";

import type { SaleAction, SaleState } from "../domain/sale-state";
import type { Connection } from "./connection";

export type SaleContextValue = {
  readonly state: SaleState;
  /** Aplica una acción y devuelve el foco al campo del código (con mouse). */
  act(action: SaleAction): void;
  /** Una lectura: caché, después base; nunca frena ni pisa a otra. */
  scan(scan: Scan): void;
  /**
   * Empieza otra venta con otro `id`. C-20: solo con la venta registrada o tras
   * VT-E12; cambiar el `id` antes de saber si se registró la cobraría dos veces.
   */
  startNewSale(): void;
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
