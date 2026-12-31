"use client";

import { useEffect, useRef } from "react";
import { cn } from "cn";
import { MinusIcon, PlusIcon, Trash2Icon } from "lucide-react";

import { formatArs, lineTotalCents } from "@/shared/lib/money";
import { Button } from "@/shared/ui/button";

import type { CartLine } from "../domain/cart";
import { quantityLabel } from "../domain/quantity-input";
import { useSale } from "./sale-context";

function SaleLine({
  line,
  selected,
}: {
  readonly line: CartLine;
  readonly selected: boolean;
}) {
  const { act } = useSale();
  const { key, description } = line;
  const unit = line.itemType === "product" ? line.unit : "unit";
  const quantity = quantityLabel(line.quantityMilli, unit);
  const item = useRef<HTMLLIElement>(null);

  // Lo recién agregado tiene que verse, aunque la lista sea larga.
  useEffect(() => {
    if (selected) item.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected, line.quantityMilli]);

  return (
    <li
      ref={item}
      aria-current={selected ? "true" : undefined}
      className={cn(
        // El margen deja la línea por encima del total fijo al desplazarse.
        "flex scroll-mt-20 scroll-mb-56 flex-wrap items-center gap-x-2 border-b border-l-4 border-l-transparent py-1 pl-2 last:border-b-0 md:scroll-mb-4 md:flex-nowrap",
        selected && "border-l-primary bg-muted",
      )}
    >
      <button
        type="button"
        className="flex min-h-11 min-w-0 flex-1 basis-full flex-col justify-center rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:basis-0"
        onClick={() => act({ type: "select_line", key })}
      >
        <span
          data-line="description"
          className="w-full font-medium break-words"
        >
          {description}
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {formatArs(line.unitPriceCents)}
          {unit === "kg" ? " por kilo" : " c/u"}
        </span>
      </button>
      <Button
        type="button"
        variant="outline"
        className="size-11"
        aria-label={`Restar a ${description}`}
        onClick={() => act({ type: "step_line", key, step: "decrement" })}
      >
        <MinusIcon />
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="h-11 min-w-11 tabular-nums"
        aria-label={`${quantity}, cambiar la cantidad de ${description}`}
        onClick={() => act({ type: "ask_quantity", key })}
      >
        <span data-line="quantity">{quantity}</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        className="size-11"
        aria-label={`Sumar a ${description}`}
        onClick={() => act({ type: "step_line", key, step: "increment" })}
      >
        <PlusIcon />
      </Button>
      <span
        data-line="total"
        className="ml-auto min-w-24 text-right font-semibold tracking-tight tabular-nums"
      >
        {formatArs(lineTotalCents(line.unitPriceCents, line.quantityMilli))}
      </span>
      <Button
        type="button"
        variant="ghost"
        className="size-11"
        aria-label={`Quitar ${description}`}
        onClick={() => act({ type: "remove_line", key })}
      >
        <Trash2Icon />
      </Button>
    </li>
  );
}

export function SaleLines() {
  const { state } = useSale();
  const { cart, selectedKey, phase } = state;
  if (phase.kind !== "cart") return <LockedLines lines={cart.lines} />;
  if (cart.lines.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
        Escaneá un producto o buscalo por nombre para empezar.
      </p>
    );
  }
  return (
    <ul
      aria-label="Productos de la venta"
      className="overflow-clip rounded-lg border"
    >
      {cart.lines.map((line) => (
        <SaleLine
          key={line.key}
          line={line}
          selected={line.key === selectedKey}
        />
      ))}
    </ul>
  );
}

/** Lo que se está cobrando: se ve, no se toca. */
function LockedLines({ lines }: { readonly lines: readonly CartLine[] }) {
  return (
    <ul
      aria-label="Productos de la venta"
      className="overflow-clip rounded-lg border"
    >
      {lines.map((line) => {
        const unit = line.itemType === "product" ? line.unit : "unit";
        return (
          <li
            key={line.key}
            className="flex flex-wrap items-baseline gap-x-3 border-b px-3 py-2 last:border-b-0"
          >
            <span
              data-line="description"
              className="min-w-0 flex-1 basis-40 break-words"
            >
              {line.description}
            </span>
            <span
              data-line="quantity"
              className="text-muted-foreground tabular-nums"
            >
              {quantityLabel(line.quantityMilli, unit)}
            </span>
            <span
              data-line="total"
              className="ml-auto font-semibold tabular-nums"
            >
              {formatArs(
                lineTotalCents(line.unitPriceCents, line.quantityMilli),
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
