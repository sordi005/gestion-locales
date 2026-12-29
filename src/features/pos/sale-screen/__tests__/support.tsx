import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";

import type { CachedProduct } from "@/features/catalog/cache";
import { formatArs } from "@/shared/lib/money";

import { ANA } from "../../cart-storage/__tests__/support";
import { SaleScreen } from "../sale-screen";
import type { SaleScreenProps } from "../sale-screen";

// Arnés de la pantalla de venta: catálogo falso en memoria y ayudas para operarla.
// No lo corre Vitest (no termina en `.test.tsx`).

/** EAN-13 válido a partir de un número chico. */
export function ean(n: number): string {
  const body = `779${String(n).padStart(9, "0")}`;
  const sum = [...body].reduce(
    (total, digit, i) => total + Number(digit) * (i % 2 === 0 ? 1 : 3),
    0,
  );
  return `${body}${(10 - (sum % 10)) % 10}`;
}

export function makeCached(
  n: number,
  over: Partial<CachedProduct> = {},
): CachedProduct {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    name: `Producto ${n}`,
    brand: null,
    categoryId: null,
    unit: "unit",
    status: "active",
    tracksStock: true,
    tracksExpiry: false,
    salePriceCents: 100_000,
    salePriceUpdatedAt: null,
    quickSale: null,
    updatedAt: "2026-12-28T12:00:00Z",
    ...over,
  };
}

/** Lo que devuelve `useCatalogCache()` en estos tests. */
export function createFakeCatalog() {
  const byCode = new Map<string, CachedProduct>();
  const catalog = {
    status: "ready" as string,
    lastSyncedAt: null,
    refresh: vi.fn(() => Promise.resolve("synced")),
    findByBarcode: (raw: string) => byCode.get(raw.trim()) ?? null,
    search: (query: string) => {
      const exact = byCode.get(query.trim());
      if (exact !== undefined) return [exact];
      const text = query.trim().toLowerCase();
      if (text === "") return [];
      return [...byCode.values()].filter(
        (p) => p.status === "active" && p.name.toLowerCase().includes(text),
      );
    },
    set(products: Record<string, CachedProduct>) {
      byCode.clear();
      for (const [code, product] of Object.entries(products)) {
        byCode.set(code, product);
      }
    },
  };
  return catalog;
}

export const PROPS: SaleScreenProps = {
  ...ANA,
  cashOpenedAt: "2026-12-28T11:15:00Z",
  timeZone: "America/Argentina/Mendoza",
};

export async function openScreen(over: Partial<SaleScreenProps> = {}) {
  const view = render(<SaleScreen {...PROPS} {...over} />);
  await screen.findByLabelText("Código de barras");
  return {
    ...view,
    redraw: () => view.rerender(<SaleScreen {...PROPS} {...over} />),
  };
}

export const codeInput = () =>
  screen.getByLabelText<HTMLInputElement>("Código de barras");

/** Tipea un código (o `3*código`) y toca Enter; espera lo que se resuelve al toque. */
export async function enterCode(text: string) {
  await act(async () => {
    fireEvent.change(codeInput(), { target: { value: text } });
    fireEvent.keyDown(codeInput(), { key: "Enter", code: "Enter" });
  });
}

/** Las líneas como se ven: descripción, cantidad y total. */
export function lines(): string[] {
  const list = screen.queryByRole("list", { name: "Productos de la venta" });
  if (list === null) return [];
  return within(list)
    .getAllByRole("listitem")
    .map((item) =>
      ["description", "quantity", "total"]
        .map((part) =>
          item.querySelector(`[data-line="${part}"]`)?.textContent?.trim(),
        )
        .join(" | "),
    );
}

export const line = (description: string, quantity: string, cents: number) =>
  `${description} | ${quantity} | ${formatArs(cents)}`;

export const total = () =>
  screen.getByRole("group", { name: "Total de la venta" }).textContent;

/** Una ráfaga del lector USB en modo teclado sobre el elemento con foco. */
let burstClock = 1_000_000;
export async function readerBurst(code: string) {
  burstClock += 10_000;
  const start = burstClock;
  const send = (key: string, time: number) => {
    const target = document.activeElement ?? document.body;
    const event = new KeyboardEvent("keydown", {
      key,
      code: /[0-9]/.test(key) ? `Digit${key}` : key,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, "timeStamp", { value: time });
    target.dispatchEvent(event);
    if (event.defaultPrevented) return;
    if (key.length === 1 && target instanceof HTMLInputElement) {
      fireEvent.change(target, { target: { value: target.value + key } });
    }
    if (key === "Enter") {
      if (target instanceof HTMLButtonElement) fireEvent.click(target);
      else if (target instanceof HTMLInputElement && target.form !== null) {
        fireEvent.submit(target.form);
      }
    }
  };
  await act(async () => {
    [...code].forEach((digit, i) => send(digit, start + i * 8));
    send("Enter", start + code.length * 8);
  });
}

/** Una promesa que se resuelve a mano. */
export function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Simula mouse (`fine`) o dedo. */
export function setPointer(fine: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: query === "(pointer: fine)" && fine,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}
