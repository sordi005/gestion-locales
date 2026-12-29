"use client";

import { useDeferredValue, useId, useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import { cn } from "cn";

import { useCatalogCache } from "@/features/catalog/cache";
import type { CachedProduct } from "@/features/catalog/cache";
import { formatArs } from "@/shared/lib/money";
import { Button } from "@/shared/ui/button";
import { DialogFooter } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

import { PromptDialog } from "./prompt-dialog";

function priceLabel({ salePriceCents, unit }: CachedProduct): string {
  if (salePriceCents === null || salePriceCents === 0) return "Sin precio";
  return unit === "kg"
    ? `${formatArs(salePriceCents)} por kilo`
    : formatArs(salePriceCents);
}

/** Buscar en la caché, sin pedidos al servidor (D11). */
export function SearchDialog({
  onChoose,
  onManualItem,
  onClose,
}: {
  readonly onChoose: (product: CachedProduct) => void;
  readonly onManualItem: () => void;
  readonly onClose: () => void;
}) {
  const id = useId();
  const { search, findByBarcode } = useCatalogCache();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // La lista puede dibujarse un instante después que el texto: escribir no se traba.
  const drawn = useDeferredValue(query);
  const results = useMemo(
    () => (drawn.trim() === "" ? [] : search(drawn)),
    [drawn, search],
  );
  const activeIndex = Math.min(active, results.length - 1);

  function changeQuery(text: string) {
    setQuery(text);
    setActive(0);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(Math.max(0, Math.min(activeIndex + step, results.length - 1)));
    } else if (event.key === "Enter") {
      event.preventDefault();
      // Vale lo que dice el campo AHORA: un lector escribe y manda el Enter antes
      // de que la lista se redibuje, y la selección sería de la lista anterior.
      const text = event.currentTarget.value;
      const chosen =
        text === drawn
          ? results[activeIndex]
          : text.trim() === ""
            ? undefined
            : search(text)[0];
      if (chosen !== undefined) onChoose(chosen);
    }
  }

  return (
    <PromptDialog
      title="Buscar un producto"
      onClose={onClose}
      onRead={(raw) => {
        const product = findByBarcode(raw);
        if (product === null) changeQuery(raw);
        else onChoose(product);
      }}
      className="top-4 translate-y-0 sm:max-w-lg"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>Nombre o código</Label>
        <Input
          id={id}
          autoFocus
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={
            results.length > 0 ? `${id}-${activeIndex}` : undefined
          }
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={handleKeyDown}
        />
      </div>
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label="Resultados"
        className="flex max-h-[45dvh] flex-col overflow-y-auto"
      >
        {results.map((product, index) => (
          <li
            key={product.id}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === activeIndex}
            ref={(item) => {
              if (index === activeIndex) {
                item?.scrollIntoView?.({ block: "nearest" });
              }
            }}
            className={cn(
              "flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-1.5",
              index === activeIndex && "bg-muted",
            )}
            onClick={() => onChoose(product)}
          >
            <span className="flex min-w-0 flex-col">
              <span className="font-medium break-words">{product.name}</span>
              {product.brand === null ? null : (
                <span className="text-muted-foreground">{product.brand}</span>
              )}
            </span>
            <span className="shrink-0 tabular-nums">{priceLabel(product)}</span>
          </li>
        ))}
      </ul>
      <p role="status" className="text-muted-foreground empty:hidden">
        {drawn.trim() !== "" && results.length === 0
          ? "No encontramos productos con ese nombre."
          : ""}
      </p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="button" variant="outline" onClick={onManualItem}>
          Ítem manual
        </Button>
      </DialogFooter>
    </PromptDialog>
  );
}
