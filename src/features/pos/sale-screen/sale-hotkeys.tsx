"use client";

import { Hotkeys } from "@/shared/ui/hotkeys";

import { resolveHotkey } from "../domain/hotkeys";
import type { HotkeyAction } from "../domain/hotkeys";
import { useSale } from "./sale-context";
import type { SaleContextValue } from "./sale-context";

type Actions = Partial<Record<HotkeyAction, () => void>>;

/** Lo que hoy tiene una acción conectada. C-26 suma `quick_sale` (F4). */
function saleActions({
  state,
  act,
  openCheckout,
  accepting,
}: SaleContextValue): Actions {
  const { selectedKey } = state;
  const onLine = (run: (key: number) => void) => () => {
    if (selectedKey !== null) run(selectedKey);
  };
  return {
    ...(accepting && {
      search_product: () => act({ type: "ask", what: "search" }),
      manual_item: () => act({ type: "ask", what: "manual_item" }),
      checkout: openCheckout,
    }),
    cancel_cart: () => act({ type: "ask", what: "cancel" }),
    increment_line: onLine((key) =>
      act({ type: "step_line", key, step: "increment" }),
    ),
    decrement_line: onLine((key) =>
      act({ type: "step_line", key, step: "decrement" }),
    ),
    remove_line: onLine((key) => act({ type: "remove_line", key })),
    select_previous_line: () =>
      act({ type: "move_selection", direction: "previous" }),
    select_next_line: () => act({ type: "move_selection", direction: "next" }),
    show_help: () => act({ type: "ask", what: "help" }),
  };
}

const HOTKEY_ACTIONS: readonly HotkeyAction[] = [
  "search_product",
  "quick_sale",
  "manual_item",
  "checkout",
  "cancel_cart",
  "increment_line",
  "decrement_line",
  "remove_line",
  "select_previous_line",
  "select_next_line",
  "show_help",
];

/** Las que muestra la ayuda: las conectadas y las que son del campo del código. */
export function availableHotkeys(sale: SaleContextValue): HotkeyAction[] {
  const actions = saleActions(sale);
  return [
    ...HOTKEY_ACTIONS.filter((action) => actions[action] !== undefined),
    ...(sale.accepting ? (["add_by_code", "add_quantity"] as const) : []),
  ];
}

export function SaleHotkeys() {
  const sale = useSale();
  return (
    <Hotkeys<HotkeyAction>
      resolve={(event) => resolveHotkey(event, "cart")?.action ?? null}
      actions={saleActions(sale)}
      mainField={sale.codeField}
      onlyWhenEmpty={["remove_line"]}
      inOtherFields={["search_product", "manual_item", "checkout"]}
      repeatable={[
        "increment_line",
        "decrement_line",
        "select_previous_line",
        "select_next_line",
      ]}
    />
  );
}
