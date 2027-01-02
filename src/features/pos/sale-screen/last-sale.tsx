"use client";

import { useEffect, useRef } from "react";

import { formatArs } from "@/shared/lib/money";
import { Button } from "@/shared/ui/button";

import type { LastSale } from "../domain/sale-state";
import { useSale } from "./sale-context";

/** La venta recién registrada (C-20, D8). La región queda siempre: así se anuncia. */
export function LastSaleSummary() {
  const { state, act } = useSale();
  const { lastSale } = state;
  return (
    <div role="status" className="empty:-mb-2">
      {lastSale === null ? null : (
        <Summary
          key={lastSale.saleNumber}
          sale={lastSale}
          onClose={() => act({ type: "dismiss_last_sale" })}
        />
      )}
    </div>
  );
}

function Summary({
  sale,
  onClose,
}: {
  readonly sale: LastSale;
  readonly onClose: () => void;
}) {
  const block = useRef<HTMLDivElement>(null);
  useEffect(() => {
    block.current?.scrollIntoView?.({ block: "start" });
  }, []);
  const voided = sale.status === "voided";
  const paidCash = sale.payments.some((p) => p.kind === "cash");

  return (
    <div
      ref={block}
      className="flex scroll-mt-20 flex-col gap-2 rounded-lg border bg-card p-3"
    >
      <p className="text-lg font-semibold">
        {voided
          ? `La venta N.º ${sale.saleNumber} está anulada`
          : `Venta N.º ${sale.saleNumber} registrada`}
      </p>
      <dl className="flex flex-col gap-1">
        <Row name="Total" cents={sale.totalCents} />
        {sale.payments.map((payment, index) => (
          <Row
            key={index}
            name={payment.methodName || "Otro medio"}
            cents={payment.amountCents}
          />
        ))}
        {paidCash && !voided ? (
          <div className="flex items-baseline justify-between gap-2 border-t pt-1">
            <dt className="text-base">Vuelto</dt>
            <dd className="text-4xl font-bold tabular-nums">
              {formatArs(sale.changeCents)}
            </dd>
          </div>
        ) : null}
      </dl>
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full text-base"
        onClick={onClose}
      >
        Listo
      </Button>
    </div>
  );
}

function Row({
  name,
  cents,
}: {
  readonly name: string;
  readonly cents: number;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="min-w-0 break-words text-muted-foreground">{name}</dt>
      <dd className="tabular-nums">{formatArs(cents)}</dd>
    </div>
  );
}
