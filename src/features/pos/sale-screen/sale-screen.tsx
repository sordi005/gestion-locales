"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "cn";
import { PencilLineIcon, SearchIcon } from "lucide-react";

import type { PaymentMethod } from "@/features/payments";
import { formatArs } from "@/shared/lib/money";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Scanner } from "@/shared/ui/scanner";
import { Skeleton } from "@/shared/ui/skeleton";

import { createCartSession } from "../cart-storage/cart-session";
import { cartTotals } from "../domain/cart";
import type { CartScope } from "../domain/stored-cart";
import { CheckoutPanel } from "./checkout-panel";
import { LastSaleSummary } from "./last-sale";
import { localTimeLabel } from "./local-time";
import { useSale } from "./sale-context";
import { SaleHotkeys } from "./sale-hotkeys";
import { SaleLines } from "./sale-lines";
import { SalePrompts } from "./sale-prompts";
import { SaleProvider } from "./sale-provider";
import { SaleSubmission, UncertainWarning } from "./sale-submission";
import { ConnectionStatus, LoginLink, SaleNotices } from "./sale-status";

// Pantalla de venta (C-19). Un solo árbol para todos los anchos (design D14): el
// ancho lo resuelve el CSS. Montar dos escáneres duplicaría la captura del lector.

export type SaleScreenProps = CartScope & {
  /** Instante de apertura de la caja, en ISO (UTC). */
  readonly cashOpenedAt: string;
  /** Zona horaria del local. */
  readonly timeZone: string;
  readonly cashSessionId: string;
  /** Medios de pago activos, en su orden. */
  readonly methods: readonly PaymentMethod[];
};

/** Otra persona u otro local es otra venta: se empieza de cero. */
export function SaleScreen(props: SaleScreenProps) {
  return <SaleSession key={`${props.userId}:${props.locationId}`} {...props} />;
}

function SaleSession({
  userId,
  organizationId,
  locationId,
  cashOpenedAt,
  timeZone,
  cashSessionId,
  methods,
}: SaleScreenProps) {
  const [session] = useState(() =>
    createCartSession({ userId, organizationId, locationId }),
  );
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  useEffect(() => {
    session.start();
    return () => session.dispose();
  }, [session]);

  switch (snapshot.status) {
    case "loading":
      return (
        <Frame>
          <p role="status" className="sr-only">
            Cargando la venta…
          </p>
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-40 w-full" />
        </Frame>
      );
    case "elsewhere":
      return (
        <Frame>
          <Alert>
            <AlertTitle>La venta está abierta en otra pestaña.</AlertTitle>
            <AlertDescription>
              Podés seguirla acá: la otra pestaña deja de usarla.
            </AlertDescription>
          </Alert>
          <Button
            type="button"
            className="h-11 self-start"
            onClick={() => session.takeOver()}
          >
            Usar acá
          </Button>
        </Frame>
      );
    case "signed_out":
      return (
        <Frame>
          <Alert>
            <AlertTitle>Se cerró la sesión en este dispositivo.</AlertTitle>
            <AlertDescription>
              Volvé a ingresar para empezar una venta.
            </AlertDescription>
          </Alert>
          <div>
            <LoginLink locationId={locationId} />
          </div>
        </Frame>
      );
    case "ready":
      return (
        <SaleProvider
          key={snapshot.epoch}
          organizationId={organizationId}
          locationId={locationId}
          timeZone={timeZone}
          cashSessionId={cashSessionId}
          methods={methods}
          initial={snapshot}
          staleSince={snapshot.staleSince}
          saveSale={session.saveSale}
        >
          <OpenSale saved={snapshot.saved} cashOpenedAt={cashOpenedAt} />
        </SaleProvider>
      );
  }
}

function Frame({ children }: { readonly children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-3 px-4 pt-4">
      <h1 className="sr-only">Vender</h1>
      {children}
    </div>
  );
}

function OpenSale({
  saved,
  cashOpenedAt,
}: {
  readonly saved: boolean;
  readonly cashOpenedAt: string;
}) {
  const { state, act, scan, accepting, codeField } = useSale();
  const { phase, lastSale } = state;
  const inCart = phase.kind === "cart";

  /** `Enter` con el campo vacío cierra el resumen; el que quedó apretado, no. */
  function closeSummary(event: KeyboardEvent<HTMLInputElement>) {
    if (lastSale === null || event.key !== "Enter" || event.repeat) return;
    if (event.currentTarget.value.trim() !== "") return;
    event.preventDefault();
    act({ type: "dismiss_last_sale" });
  }

  return (
    <Frame>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <ConnectionStatus />
        {/* La `key`: la caja pudo cerrarse y abrirse otra con la venta armada. */}
        <CashOpenedAt key={cashOpenedAt} instant={cashOpenedAt} />
      </div>
      {saved ? null : (
        <Alert variant="destructive">
          <AlertTitle>No podemos guardar la venta en este aparato.</AlertTitle>
          <AlertDescription>
            Si cerrás esta pantalla, se pierde la venta.
          </AlertDescription>
        </Alert>
      )}

      <LastSaleSummary />
      <UncertainWarning />

      <div
        className={cn(
          "flex flex-1 flex-col gap-2 md:grid md:flex-none md:items-start md:gap-6",
          inCart
            ? "md:grid-cols-[minmax(0,1fr)_18rem]"
            : // Al escribir un monto, el efectivo aparece o se va: sin esto el
              // navegador corre la pantalla y el campo se escapa.
              "[overflow-anchor:none] md:grid-cols-[minmax(0,1fr)_24rem]",
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {/* En el cobro se oculta sin desmontar: la cámara queda lista para el
              próximo cliente. */}
          <div className={inCart ? "flex flex-col gap-2" : "hidden"}>
            <Scanner.Root
              enabled={inCart && accepting && state.prompt === null}
              onScan={scan}
              // La cámara mide 52 px de alto en vez de 44.
              className="[&_[data-slot=button]]:min-h-13"
            >
              <Scanner.Input
                ref={codeField}
                className="h-11"
                placeholder="Escaneá o escribí el código"
                disabled={!accepting}
                onKeyDown={closeSummary}
              />
              <Scanner.Status />
              {accepting ? <Scanner.Camera mode="continuous" /> : null}
            </Scanner.Root>
            <AddButtons />
            <SaleNotices />
          </div>
          <SaleLines />
        </div>
        {phase.kind === "cart" ? (
          <SaleTotal />
        ) : (
          <div className="order-first min-w-0 md:order-none">
            {phase.kind === "checkout" ? (
              <CheckoutPanel phase={phase} />
            ) : (
              <SaleSubmission phase={phase} />
            )}
          </div>
        )}
      </div>
      <SalePrompts />
      {inCart ? <SaleHotkeys /> : null}
    </Frame>
  );
}

function CashOpenedAt({ instant }: { readonly instant: string }) {
  const { timeZone } = useSale();
  const [label] = useState(() =>
    localTimeLabel(new Date(instant), new Date(), timeZone),
  );
  return (
    <p className="text-sm text-muted-foreground">Caja abierta desde {label}</p>
  );
}

function AddButtons() {
  const { act, accepting } = useSale();
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-11"
        disabled={!accepting}
        onClick={() => act({ type: "ask", what: "search" })}
      >
        <SearchIcon data-icon="inline-start" />
        Buscar
      </Button>
      <Button
        type="button"
        variant="outline"
        className="h-11"
        disabled={!accepting}
        onClick={() => act({ type: "ask", what: "manual_item" })}
      >
        <PencilLineIcon data-icon="inline-start" />
        Ítem manual
      </Button>
    </div>
  );
}

function SaleTotal() {
  const { state, act, openCheckout, accepting } = useSale();
  const { cart, uncertain } = state;
  const isEmpty = cart.lines.length === 0;
  return (
    <div
      // En el celular queda fijo encima de la barra de secciones; en la PC, al costado.
      className="sticky bottom-[calc(3.5625rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-col gap-2 border-t bg-background px-4 py-2 md:top-4 md:bottom-auto md:mx-0 md:rounded-lg md:border md:p-4"
    >
      <div className="flex flex-wrap items-center gap-x-2">
        <Button
          type="button"
          variant="ghost"
          className="-ml-2 h-11 px-2 text-[15px] text-[#4b5563]"
          disabled={isEmpty && !uncertain}
          onClick={() => act({ type: "ask", what: "cancel" })}
        >
          Cancelar venta
        </Button>
        <div
          role="group"
          aria-label="Total de la venta"
          className="ml-auto flex flex-col items-end"
        >
          <span className="text-sm leading-4 text-muted-foreground">Total</span>
          <span className="text-3xl leading-8 font-bold tabular-nums">
            {formatArs(cartTotals(cart).totalCents)}
          </span>
        </div>
      </div>
      <Button
        type="button"
        className="h-16 w-full text-xl font-semibold"
        disabled={!accepting || isEmpty}
        onClick={openCheckout}
      >
        Cobrar
      </Button>
    </div>
  );
}
