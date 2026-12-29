"use client";

import Link from "next/link";

import { Button } from "@/shared/ui/button";

import type { CartScope } from "../domain/stored-cart";
import { SaleScreen } from "./sale-screen";
import { useRereadCash } from "./use-reread-cash";

/** Si se puede vender ahora, decidido en el servidor (C-19, design D1 y D2). */
export type SaleAvailability =
  | { readonly status: "suspended" }
  | { readonly status: "no_cash" }
  | {
      readonly status: "open";
      /** Instante de apertura de la caja, en ISO (UTC). */
      readonly cashOpenedAt: string;
      /** Zona horaria del local. */
      readonly timeZone: string;
    };

/**
 * Entrada de "Vender": la venta, o por qué no se puede vender. En los dos casos se
 * vuelve a leer la caja al volver a la pestaña; el carrito guardado no se toca.
 */
export function SaleEntry({
  scope,
  availability,
  openCashHref,
}: {
  readonly scope: CartScope;
  readonly availability: SaleAvailability;
  /** Adónde se abre la caja; `null` si esa pantalla no está construida. */
  readonly openCashHref: string | null;
}) {
  useRereadCash();

  switch (availability.status) {
    case "suspended":
      return (
        <Unavailable
          title="No se pueden cargar ventas"
          text="La cuenta está suspendida: solo se pueden consultar los datos."
        />
      );
    case "no_cash":
      return (
        <Unavailable
          title="No hay una caja abierta en este local"
          text={
            openCashHref === null
              ? "La apertura de la caja todavía no está disponible."
              : "Abrila para empezar a vender. Si había una venta a medio cargar, sigue guardada."
          }
        >
          {openCashHref === null ? null : (
            <Button asChild className="h-11">
              <Link href={openCashHref}>Abrir la caja</Link>
            </Button>
          )}
        </Unavailable>
      );
    case "open":
      return (
        <SaleScreen
          {...scope}
          cashOpenedAt={availability.cashOpenedAt}
          timeZone={availability.timeZone}
        />
      );
  }
}

function Unavailable({
  title,
  text,
  children,
}: {
  readonly title: string;
  readonly text: string;
  readonly children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-8 text-center">
      <h1 className="sr-only">Vender</h1>
      <h2 className="text-xl font-semibold text-balance">{title}</h2>
      <p className="max-w-sm text-balance text-muted-foreground">{text}</p>
      {children}
    </div>
  );
}
