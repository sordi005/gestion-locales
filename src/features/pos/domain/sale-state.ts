// Estado de la pantalla de venta (C-19, design D3): un reducer PURO sobre el dominio
// del carrito (`./cart`). No repite ninguna regla del carrito: llama a sus funciones.
//
// - El `id` de una venta nueva entra en la acción (`start_new_sale`): React puede
//   correr un reducer dos veces y las dos tienen que dar lo mismo. Es la ÚNICA acción
//   que cambia el `id` (D6): es lo que evita cobrar dos veces.
// - Lo que necesita una respuesta del cajero es una pregunta (`prompt`). Se muestra de
//   a una; las que llegan con otra abierta esperan en `queue`, en orden (D4).
// - Cada pregunta tiene un `id` y cada respuesta dice a cuál contesta: una respuesta
//   que llega tarde o repetida (doble toque, un guardado lento) no cae en otra.
// - Los avisos son datos; el texto lo pone la pantalla.

import type { Cents, QuantityMilli } from "@/shared/lib/money";
import { domainError, err, ok } from "@/shared/lib/result";
import type { DomainError, Result } from "@/shared/lib/result";
import type { Scan } from "@/shared/lib/scanner/scan-result";

import {
  MAX_MANUAL_DESCRIPTION_LENGTH,
  UNIT_MILLI,
  addManualItem,
  addProduct,
  addProductWithPrice,
  checkCartForCheckout,
  decrementLine,
  incrementLine,
  openCart,
  removeLine,
  scanQuantity,
  setLineQuantity,
} from "./cart";
import type { Cart, CartLine, CartProduct } from "./cart";

/** Lo que se le pregunta al cajero, sin el `id` que le pone la cola. */
type PromptBody =
  | { readonly kind: "unknown_code"; readonly scan: Scan }
  | {
      readonly kind: "price";
      readonly product: CartProduct;
      readonly multiplier: number | null;
      /** `null` si el producto se eligió por nombre. */
      readonly scan: Scan | null;
    }
  | {
      readonly kind: "weight";
      readonly product: CartProduct;
      /** Precio por kilo con el que va a entrar (el de la línea, si ya está). */
      readonly unitPriceCents: Cents;
      readonly priceSource: "catalog" | "set_at_sale";
    }
  | {
      readonly kind: "inactive";
      readonly product: CartProduct;
      readonly multiplier: number | null;
    }
  | {
      readonly kind: "manual_item";
      readonly description: string;
      readonly unitPriceCents: Cents | null;
      readonly quantityMilli: QuantityMilli;
    }
  | { readonly kind: "edit_quantity"; readonly key: number }
  | {
      readonly kind: "confirm_removal";
      readonly key: number;
      readonly description: string;
    }
  | { readonly kind: "confirm_cancel" }
  /** Carrito recuperado de hace rato: "Seguir" (cerrar) o "Empezar de nuevo". */
  | { readonly kind: "stale_cart"; readonly updatedAt: number }
  | { readonly kind: "search" }
  | { readonly kind: "help" };

export type SalePrompt = PromptBody & { readonly id: number };

export type SaleNotice =
  | { readonly kind: "line_removed"; readonly description: string }
  /** Otra persona le puso precio antes: entró con el del catálogo. */
  | { readonly kind: "price_taken"; readonly description: string }
  /** Se vendió con el precio escrito, que no quedó guardado. */
  | { readonly kind: "price_not_saved"; readonly description: string }
  /** Lo que contó el alta rápida (p. ej. que otra persona ya cargó el código). */
  | { readonly kind: "note"; readonly text: string }
  | {
      readonly kind: "checkout_blocked";
      readonly reason: "empty" | "zero_total";
    }
  /** El cobro es de C-20: hasta entonces, el carrito queda igual. */
  | { readonly kind: "checkout_unavailable" }
  | { readonly kind: "rejected"; readonly error: DomainError };

export type SaleState = {
  readonly cart: Cart;
  readonly selectedKey: number | null;
  readonly prompt: SalePrompt | null;
  readonly queue: readonly SalePrompt[];
  readonly notice: SaleNotice | null;
  readonly nextPromptId: number;
};

/** Cómo terminó la hoja del precio (D8). La salida "ítem manual" es `choose_manual`. */
export type PriceResult =
  | { readonly kind: "saved"; readonly unitPriceCents: Cents }
  /** Lo puso otra persona: `product` es el releído, con su precio. */
  | { readonly kind: "taken"; readonly product: CartProduct }
  | { readonly kind: "not_saved"; readonly unitPriceCents: Cents };

export type SaleAction =
  | {
      /** Única entrada de un producto: escáner, búsqueda, alta rápida o botón. */
      readonly type: "offer_product";
      readonly product: CartProduct;
      readonly multiplier: number | null;
      readonly scan: Scan | null;
      /** La pregunta que contesta (alta de un código desconocido, búsqueda). */
      readonly promptId?: number;
      /** La venta para la que se leyó: si ya empezó otra, la lectura no cuenta. */
      readonly forSale?: string;
      readonly note?: string;
    }
  | {
      readonly type: "unknown_code";
      readonly scan: Scan;
      readonly forSale?: string;
    }
  | {
      readonly type: "answer_price";
      readonly promptId: number;
      readonly result: PriceResult;
    }
  | {
      readonly type: "answer_weight";
      readonly promptId: number;
      readonly quantityMilli: QuantityMilli;
    }
  | {
      readonly type: "answer_quantity";
      readonly promptId: number;
      readonly quantityMilli: QuantityMilli;
    }
  | { readonly type: "choose_manual"; readonly promptId: number }
  | {
      readonly type: "add_manual_item";
      readonly promptId: number;
      readonly description: string;
      readonly unitPriceCents: Cents;
    }
  | {
      readonly type: "step_line";
      readonly key: number;
      readonly step: "increment" | "decrement";
    }
  | { readonly type: "remove_line"; readonly key: number }
  | { readonly type: "select_line"; readonly key: number }
  | {
      readonly type: "move_selection";
      readonly direction: "previous" | "next";
    }
  | { readonly type: "ask_quantity"; readonly key: number }
  | {
      readonly type: "ask";
      readonly what: "search" | "help" | "manual_item" | "cancel";
    }
  | { readonly type: "dismiss_prompt"; readonly promptId: number }
  | { readonly type: "dismiss_notice" }
  | { readonly type: "checkout" }
  | { readonly type: "start_new_sale"; readonly saleId: string };

// ---------------------------------------------------------------------------
// Preguntas y cola (D4)
// ---------------------------------------------------------------------------

/** Abre la pregunta, o la deja al final de la cola si ya hay una abierta. */
function enqueue(state: SaleState, body: PromptBody): SaleState {
  const prompt: SalePrompt = { ...body, id: state.nextPromptId };
  const next = { ...state, nextPromptId: state.nextPromptId + 1 };
  return state.prompt === null
    ? { ...next, prompt }
    : { ...next, queue: [...state.queue, prompt] };
}

/** Lo que pide el cajero a mano: con otra pregunta abierta no se hace nada. */
function openIfFree(state: SaleState, body: PromptBody): SaleState {
  return state.prompt === null ? enqueue(state, body) : state;
}

/**
 * Si no hay nada abierto, muestra lo que sigue en la cola. Un producto que esperaba
 * se vuelve a ofrecer: si la lectura anterior ya le puso precio, entra sin preguntar.
 */
function advance(state: SaleState): SaleState {
  let current = state;
  while (current.prompt === null) {
    const [next, ...queue] = current.queue;
    if (next === undefined) return current;
    current = { ...current, queue };
    if (next.kind === "price") {
      current = offerProduct(current, next.product, next.multiplier, next.scan);
    } else if (next.kind === "weight") {
      current = offerProduct(current, next.product, null, null);
    } else {
      current = { ...current, prompt: next };
    }
  }
  return current;
}

/** Cierra la pregunta abierta y, con ella, el motivo por el que se había rechazado. */
function closed(state: SaleState): SaleState {
  const notice = state.notice?.kind === "rejected" ? null : state.notice;
  return { ...state, prompt: null, notice };
}

function rejected(state: SaleState, error: DomainError): SaleState {
  return { ...state, notice: { kind: "rejected", error } };
}

// ---------------------------------------------------------------------------
// Líneas
// ---------------------------------------------------------------------------

function findLine(cart: Cart, key: number): CartLine | undefined {
  return cart.lines.find((line) => line.key === key);
}

function productLine(cart: Cart, productId: string) {
  return cart.lines.find(
    (line) => line.itemType === "product" && line.productId === productId,
  );
}

/** Carrito nuevo con la línea de ese producto seleccionada. */
function withProduct(
  state: SaleState,
  cart: Cart,
  productId: string,
): SaleState {
  return {
    ...state,
    cart,
    selectedKey: productLine(cart, productId)?.key ?? state.selectedKey,
  };
}

/**
 * Único camino de un producto hacia la venta (D3): desactivado → sin precio → por
 * peso → a la lista. Un producto que ya está en la venta usa el precio de su línea.
 */
function offerProduct(
  state: SaleState,
  product: CartProduct,
  multiplier: number | null,
  scan: Scan | null,
): SaleState {
  if (product.status === "inactive") {
    return enqueue(state, { kind: "inactive", product, multiplier });
  }

  const line = productLine(state.cart, product.id);
  const unitPriceCents = line?.unitPriceCents ?? product.salePriceCents;
  if (unitPriceCents === null || unitPriceCents === 0) {
    return enqueue(state, { kind: "price", product, multiplier, scan });
  }

  const quantity = scanQuantity(product, multiplier);
  if (quantity.kind === "ask_weight") {
    const priceSource =
      line?.itemType === "product" ? line.priceSource : "catalog";
    return enqueue(state, {
      kind: "weight",
      product,
      unitPriceCents,
      priceSource,
    });
  }

  const added = addProduct(state.cart, product, quantity.quantityMilli);
  if (!added.ok) return rejected(state, added.error);
  // `needs_price` ya se descartó arriba con la misma regla.
  if (added.value.kind !== "added") return state;
  return withProduct(state, added.value.cart, product.id);
}

/** Suma los kilos, con el precio que se mostró al pedirlos. */
function addWeight(
  cart: Cart,
  prompt: Extract<SalePrompt, { kind: "weight" }>,
  quantityMilli: QuantityMilli,
): Result<Cart, DomainError> {
  const { product, unitPriceCents, priceSource } = prompt;
  if (priceSource === "set_at_sale") {
    return addProductWithPrice(cart, product, unitPriceCents, quantityMilli);
  }
  const added = addProduct(
    cart,
    { ...product, salePriceCents: unitPriceCents },
    quantityMilli,
  );
  if (!added.ok) return added;
  // El precio es mayor a 0 desde que se armó la pregunta (`offerProduct`).
  return added.value.kind === "added"
    ? ok(added.value.cart)
    : err(domainError("VT-E04", { field: "unit_price" }));
}

/** Agrega con el precio puesto en el mostrador; por peso, falta pedir los kilos. */
function sellAtPrice(
  state: SaleState,
  prompt: Extract<SalePrompt, { kind: "price" }>,
  unitPriceCents: Cents,
): SaleState {
  const { product, multiplier } = prompt;
  const quantity = scanQuantity(product, multiplier);
  if (quantity.kind === "ask_weight" && unitPriceCents > 0) {
    return enqueue(closed(state), {
      kind: "weight",
      product,
      unitPriceCents,
      priceSource: "set_at_sale",
    });
  }
  const added = addProductWithPrice(
    state.cart,
    product,
    unitPriceCents,
    quantity.kind === "quantity" ? quantity.quantityMilli : UNIT_MILLI,
  );
  if (!added.ok) return rejected(state, added.error);
  return withProduct(closed(state), added.value, product.id);
}

/**
 * Respuesta de la hoja del precio (D8). Un precio que no entra deja la hoja abierta.
 * El aviso se pone solo si el producto avanzó.
 */
function answerPrice(
  state: SaleState,
  prompt: Extract<SalePrompt, { kind: "price" }>,
  result: PriceResult,
): SaleState {
  const { product, multiplier, scan } = prompt;
  if (result.kind === "taken") {
    const next = offerProduct(
      { ...closed(state), notice: null },
      result.product,
      multiplier,
      scan,
    );
    // Un rechazo del carrito es más importante que contar quién puso el precio.
    if (next.notice !== null) return next;
    return {
      ...next,
      notice: { kind: "price_taken", description: result.product.name },
    };
  }
  const next = sellAtPrice(state, prompt, result.unitPriceCents);
  if (next.prompt === prompt || result.kind === "saved") return next;
  return {
    ...next,
    notice: { kind: "price_not_saved", description: product.name },
  };
}

/** El ítem manual que reemplaza a un código o un producto que no puede entrar. */
function manualInstead(prompt: SalePrompt): PromptBody | null {
  const wholeUnits = (multiplier: number | null) =>
    (multiplier ?? 1) * UNIT_MILLI;

  if (prompt.kind === "unknown_code" || prompt.kind === "search") {
    return {
      kind: "manual_item",
      description: "",
      unitPriceCents: null,
      quantityMilli: wholeUnits(
        prompt.kind === "unknown_code" ? prompt.scan.multiplier : null,
      ),
    };
  }
  if (prompt.kind === "price" || prompt.kind === "inactive") {
    const { product, multiplier } = prompt;
    return {
      kind: "manual_item",
      description: product.name.slice(0, MAX_MANUAL_DESCRIPTION_LENGTH),
      // Por peso, el del catálogo es del kilo entero: cuánto sale lo escribe el cajero.
      unitPriceCents:
        product.unit === "kg" ? null : product.salePriceCents || null,
      // Por peso el `N*` se ignora, igual que en el escaneo.
      quantityMilli:
        product.unit === "kg" ? UNIT_MILLI : wholeUnits(multiplier),
    };
  }
  return null;
}

/**
 * Terminó el alta de un código desconocido: las otras lecturas del MISMO código que
 * esperaban también son ese producto (darlo de alta otra vez fallaría por repetido).
 */
function offerSameCode(
  state: SaleState,
  key: string,
  product: CartProduct,
): SaleState {
  const isSame = (prompt: SalePrompt) =>
    prompt.kind === "unknown_code" && prompt.scan.key === key;
  const same = state.queue.filter(isSame);
  const rest = { ...state, queue: state.queue.filter((p) => !isSame(p)) };
  return same.reduce<SaleState>(
    (current, prompt) =>
      prompt.kind === "unknown_code"
        ? offerProduct(current, product, prompt.scan.multiplier, prompt.scan)
        : current,
    rest,
  );
}

/**
 * Una consulta a la base puede volver cuando ya se empezó otra venta: lo que se leyó
 * para la anterior no entra en la nueva.
 */
function isForAnotherSale(state: SaleState, saleId: string | undefined) {
  return saleId !== undefined && saleId !== state.cart.saleId;
}

// ---------------------------------------------------------------------------
// Estado inicial y reducer
// ---------------------------------------------------------------------------

/**
 * Estado al abrir la pantalla, con el carrito nuevo o el recuperado del dispositivo.
 * `staleSince`: el carrito es de hace rato (`staleCartSince`) y hay que preguntar.
 */
export function createSaleState(
  cart: Cart,
  options: { readonly staleSince?: number | null } = {},
): SaleState {
  const state: SaleState = {
    cart,
    selectedKey: cart.lines.at(-1)?.key ?? null,
    prompt: null,
    queue: [],
    notice: null,
    nextPromptId: 1,
  };
  const updatedAt = options.staleSince ?? null;
  return updatedAt === null
    ? state
    : enqueue(state, { kind: "stale_cart", updatedAt });
}

export function saleReducer(state: SaleState, action: SaleAction): SaleState {
  const { cart, prompt } = state;

  switch (action.type) {
    case "offer_product": {
      const { product, multiplier, scan, promptId, note } = action;
      if (isForAnotherSale(state, action.forSale)) return state;
      if (promptId === undefined) {
        return offerProduct(state, product, multiplier, scan);
      }
      // Contesta una pregunta que ya no está: el producto ya entró (doble toque).
      if (prompt?.id !== promptId) return state;
      let next = offerProduct(closed(state), product, multiplier, scan);
      if (prompt.kind === "unknown_code") {
        next = offerSameCode(next, prompt.scan.key, product);
      }
      if (note !== undefined && next.notice?.kind !== "rejected") {
        next = { ...next, notice: { kind: "note", text: note } };
      }
      return advance(next);
    }

    case "unknown_code":
      return isForAnotherSale(state, action.forSale)
        ? state
        : enqueue(state, { kind: "unknown_code", scan: action.scan });

    case "answer_price":
      if (prompt?.kind !== "price" || prompt.id !== action.promptId) {
        return state;
      }
      return advance(answerPrice(state, prompt, action.result));

    case "answer_weight": {
      if (prompt?.kind !== "weight" || prompt.id !== action.promptId) {
        return state;
      }
      const added = addWeight(cart, prompt, action.quantityMilli);
      if (!added.ok) return rejected(state, added.error);
      return advance(
        withProduct(closed(state), added.value, prompt.product.id),
      );
    }

    case "answer_quantity": {
      if (prompt?.kind !== "edit_quantity" || prompt.id !== action.promptId) {
        return state;
      }
      const { key } = prompt;
      if (findLine(cart, key) === undefined) return advance(closed(state));
      const changed = setLineQuantity(cart, key, action.quantityMilli);
      if (!changed.ok) return rejected(state, changed.error);
      return advance({
        ...closed(state),
        cart: changed.value,
        selectedKey: key,
      });
    }

    case "choose_manual": {
      if (prompt?.id !== action.promptId) return state;
      const manual = manualInstead(prompt);
      return manual === null ? state : enqueue(closed(state), manual);
    }

    case "add_manual_item": {
      if (prompt?.kind !== "manual_item" || prompt.id !== action.promptId) {
        return state;
      }
      const { description, unitPriceCents } = action;
      const added = addManualItem(cart, { description, unitPriceCents });
      if (!added.ok) return rejected(state, added.error);
      const key = cart.nextKey;
      const withQuantity = setLineQuantity(
        added.value,
        key,
        prompt.quantityMilli,
      );
      if (!withQuantity.ok) return rejected(state, withQuantity.error);
      return advance({
        ...closed(state),
        cart: withQuantity.value,
        selectedKey: key,
      });
    }

    case "step_line": {
      const { key } = action;
      if (findLine(cart, key) === undefined) return state;
      const step = action.step === "increment" ? incrementLine : decrementLine;
      const result = step(cart, key);
      if (!result.ok) return rejected(state, result.error);
      const outcome = result.value;
      const selected = { ...state, selectedKey: key };
      if (outcome.kind === "changed")
        return { ...selected, cart: outcome.cart };
      if (outcome.kind === "edit_weight") {
        return openIfFree(selected, { kind: "edit_quantity", key });
      }
      return openIfFree(selected, {
        kind: "confirm_removal",
        key,
        description: outcome.description,
      });
    }

    case "remove_line": {
      const { key } = action;
      const index = cart.lines.findIndex((line) => line.key === key);
      const line = cart.lines[index];
      if (line === undefined) return state;
      const next = removeLine(cart, key);
      const neighbor = next.lines[index] ?? next.lines.at(-1);
      const asksForIt =
        (prompt?.kind === "confirm_removal" ||
          prompt?.kind === "edit_quantity") &&
        prompt.key === key;
      return advance({
        ...state,
        cart: next,
        selectedKey:
          state.selectedKey === key
            ? (neighbor?.key ?? null)
            : state.selectedKey,
        prompt: asksForIt ? null : prompt,
        notice: { kind: "line_removed", description: line.description },
      });
    }

    case "select_line":
      return findLine(cart, action.key) === undefined
        ? state
        : { ...state, selectedKey: action.key };

    case "move_selection": {
      if (cart.lines.length === 0) return state;
      const index = cart.lines.findIndex((l) => l.key === state.selectedKey);
      const target =
        action.direction === "next"
          ? Math.min(index + 1, cart.lines.length - 1)
          : Math.max(index - 1, 0);
      return { ...state, selectedKey: cart.lines[target]?.key ?? null };
    }

    case "ask_quantity":
      return findLine(cart, action.key) === undefined
        ? state
        : openIfFree(state, { kind: "edit_quantity", key: action.key });

    case "ask":
      switch (action.what) {
        case "manual_item":
          return openIfFree(state, {
            kind: "manual_item",
            description: "",
            unitPriceCents: null,
            quantityMilli: UNIT_MILLI,
          });
        case "cancel":
          // Sin nada cargado no hay nada que cancelar.
          return cart.lines.length === 0
            ? state
            : openIfFree(state, { kind: "confirm_cancel" });
        case "search":
        case "help":
          return openIfFree(state, { kind: action.what });
      }

    case "dismiss_prompt":
      return prompt?.id === action.promptId ? advance(closed(state)) : state;

    case "dismiss_notice":
      return state.notice === null ? state : { ...state, notice: null };

    case "checkout": {
      const checked = checkCartForCheckout(cart);
      if (checked.ok) {
        return { ...state, notice: { kind: "checkout_unavailable" } };
      }
      const reason = cart.lines.length === 0 ? "empty" : "zero_total";
      return { ...state, notice: { kind: "checkout_blocked", reason } };
    }

    case "start_new_sale":
      return {
        ...createSaleState(openCart(action.saleId)),
        // No vuelve a 1: una respuesta tardía de la venta anterior no puede
        // coincidir con una pregunta de la nueva.
        nextPromptId: state.nextPromptId,
      };
  }
}
