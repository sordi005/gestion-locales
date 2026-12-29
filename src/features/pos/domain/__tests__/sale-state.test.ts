import { describe, expect, it } from "vitest";

import { normalizeBarcode } from "@/shared/lib/barcode";
import { MAX_CENTS } from "@/shared/lib/money";
import type { Scan } from "@/shared/lib/scanner/scan-result";

import { addProduct, cartTotals, openCart } from "../cart";
import type { Cart, CartProduct } from "../cart";
import { createSaleState, saleReducer } from "../sale-state";
import type { PriceResult, SaleAction, SaleState } from "../sale-state";

// Specs pos-sale-screen (cada lectura se agrega, sin precio, por peso, desactivado,
// cambiar y quitar líneas, cancelar) y pos-cart-storage ("El id de la venta se
// conserva"). Design D3, D4, D6 y D8.

const SALE_ID = "01a1660e-ac00-7000-8000-000000000000";
const OTHER_SALE_ID = "01a1660e-ac00-7000-8000-000000000001";

const product = (overrides: Partial<CartProduct> = {}): CartProduct => ({
  id: "P1",
  name: "Alfajor triple",
  unit: "unit",
  status: "active",
  salePriceCents: 150_000,
  ...overrides,
});
const alfajor = product();
const agua = product({ id: "P2", name: "Agua", salePriceCents: 90_000 });
const chicle = product({ id: "P3", name: "Chicle", salePriceCents: 20_000 });
const sinPrecio = product({ id: "P4", name: "Turrón", salePriceCents: null });
const queso = product({
  id: "P5",
  name: "Queso de máquina",
  unit: "kg",
  salePriceCents: 1_100_000,
});

function scan(code: string, multiplier: number | null = null): Scan {
  const result = normalizeBarcode(code);
  if (!result.ok) throw new Error(`Código inválido en el test: ${code}`);
  return {
    norm: result.value.norm,
    key: result.value.norm,
    raw: code,
    source: "camera",
    multiplier,
    warnings: [],
  };
}
const SCAN_A = scan("7790001000019");
const SCAN_B = scan("7790001000026");

const run = (state: SaleState, ...actions: SaleAction[]): SaleState =>
  actions.reduce(saleReducer, state);

const start = (): SaleState => createSaleState(openCart(SALE_ID));

const offer = (
  p: CartProduct,
  extra: Partial<Extract<SaleAction, { type: "offer_product" }>> = {},
): SaleAction => ({
  type: "offer_product",
  product: p,
  multiplier: null,
  scan: null,
  ...extra,
});

/** El id de la pregunta abierta; falla si no hay ninguna. */
function open(state: SaleState): number {
  if (state.prompt === null) throw new Error("Se esperaba una pregunta");
  return state.prompt.id;
}

/** Contesta la hoja del precio que está abierta. */
const price = (state: SaleState, result: PriceResult): SaleState =>
  saleReducer(state, { type: "answer_price", promptId: open(state), result });

const summary = (state: SaleState) =>
  state.cart.lines.map((l) => [
    l.description,
    l.quantityMilli,
    l.unitPriceCents,
  ]);

const three = () => run(start(), offer(alfajor), offer(agua), offer(chicle));

describe("createSaleState", () => {
  it("arranca con el carrito recibido, sin preguntas ni avisos", () => {
    const cart = openCart(SALE_ID);

    expect(createSaleState(cart)).toMatchObject({
      cart,
      selectedKey: null,
      prompt: null,
      queue: [],
      notice: null,
    });
  });

  it("con un carrito recuperado selecciona la última línea", () => {
    expect(createSaleState(three().cart).selectedKey).toBe(3);
  });

  it("con un carrito viejo pregunta; 'Seguir' lo deja igual y 'Empezar de nuevo' lo vacía con otro id", () => {
    const { cart } = three();
    const state = createSaleState(cart, { staleSince: 1_000 });
    expect(state.prompt).toMatchObject({
      kind: "stale_cart",
      updatedAt: 1_000,
    });

    const seguir = run(state, {
      type: "dismiss_prompt",
      promptId: open(state),
    });
    expect(seguir.prompt).toBeNull();
    expect(seguir.cart).toBe(cart);

    const nuevo = run(state, {
      type: "start_new_sale",
      saleId: OTHER_SALE_ID,
    });
    expect(nuevo.prompt).toBeNull();
    expect(nuevo.cart).toEqual(openCart(OTHER_SALE_ID));
  });
});

describe("líneas y selección (1.1)", () => {
  it("agregar un producto lo suma y deja su línea seleccionada", () => {
    const state = run(start(), offer(alfajor), offer(agua));

    expect(summary(state)).toEqual([
      ["Alfajor triple", 1000, 150_000],
      ["Agua", 1000, 90_000],
    ]);
    expect(state.selectedKey).toBe(2);
  });

  it("reescanear suma a la misma línea y la vuelve a seleccionar", () => {
    const state = run(start(), offer(alfajor), offer(agua), offer(alfajor));

    expect(summary(state)[0]).toEqual(["Alfajor triple", 2000, 150_000]);
    expect(state.cart.lines).toHaveLength(2);
    expect(state.selectedKey).toBe(1);
  });

  it("respeta el N* del escáner", () => {
    const state = run(start(), offer(alfajor, { multiplier: 3 }));

    expect(summary(state)).toEqual([["Alfajor triple", 3000, 150_000]]);
  });

  it("sumar y restar cambian la cantidad de esa línea y la seleccionan", () => {
    const mas = run(three(), { type: "step_line", key: 1, step: "increment" });
    expect(mas.cart.lines[0]?.quantityMilli).toBe(2000);
    expect(mas.selectedKey).toBe(1);

    const menos = run(mas, { type: "step_line", key: 1, step: "decrement" });
    expect(menos.cart.lines[0]?.quantityMilli).toBe(1000);
  });

  it("restar la última unidad pregunta; quitar cierra la pregunta y avisa, cancelar no cambia nada", () => {
    const state = run(three(), {
      type: "step_line",
      key: 2,
      step: "decrement",
    });
    expect(state.prompt).toMatchObject({
      kind: "confirm_removal",
      key: 2,
      description: "Agua",
    });
    expect(state.cart.lines).toHaveLength(3);

    const quitada = run(state, { type: "remove_line", key: 2 });
    expect(quitada.prompt).toBeNull();
    expect(summary(quitada).map(([name]) => name)).toEqual([
      "Alfajor triple",
      "Chicle",
    ]);
    expect(quitada.notice).toEqual({
      kind: "line_removed",
      description: "Agua",
    });

    const dejada = run(state, {
      type: "dismiss_prompt",
      promptId: open(state),
    });
    expect(dejada.prompt).toBeNull();
    expect(dejada.cart).toBe(state.cart);
  });

  it.each([
    ["la del medio", 2, 3],
    ["la última", 3, 2],
    ["la primera", 1, 2],
  ])("quitar %s deja seleccionada una vecina", (_name, key, expected) => {
    const state = run(
      three(),
      { type: "select_line", key },
      { type: "remove_line", key },
    );

    expect(state.selectedKey).toBe(expected);
  });

  it("quitar una línea que no es la seleccionada no mueve la selección", () => {
    expect(run(three(), { type: "remove_line", key: 1 }).selectedKey).toBe(3);
  });

  it("quitar la única línea deja la selección vacía", () => {
    const state = run(start(), offer(alfajor), { type: "remove_line", key: 1 });

    expect(state.selectedKey).toBeNull();
    expect(state.cart.lines).toEqual([]);
  });

  it("mover la selección va de a una y frena en las puntas", () => {
    const up = { type: "move_selection", direction: "previous" } as const;
    const down = { type: "move_selection", direction: "next" } as const;

    expect(run(three(), up).selectedKey).toBe(2);
    expect(run(three(), up, up, up).selectedKey).toBe(1);
    expect(run(three(), down).selectedKey).toBe(3);
    expect(run(start(), down).selectedKey).toBeNull();
  });

  it("una acción sobre una línea que ya no está no hace nada (doble toque)", () => {
    const state = run(three(), { type: "remove_line", key: 2 });

    for (const action of [
      { type: "remove_line", key: 2 },
      { type: "step_line", key: 2, step: "increment" },
      { type: "select_line", key: 2 },
      { type: "ask_quantity", key: 2 },
    ] satisfies SaleAction[]) {
      expect(saleReducer(state, action)).toBe(state);
    }
  });

  it("escribir la cantidad cambia la línea; una cantidad inválida deja la pregunta abierta con el motivo", () => {
    const asked = run(three(), { type: "ask_quantity", key: 1 });
    expect(asked.prompt).toMatchObject({ kind: "edit_quantity", key: 1 });

    const mal = run(asked, {
      type: "answer_quantity",
      promptId: open(asked),
      quantityMilli: 1500,
    });
    expect(mal.prompt).toEqual(asked.prompt);
    expect(mal.cart).toBe(asked.cart);
    expect(mal.notice).toMatchObject({
      kind: "rejected",
      error: { code: "VT-E03" },
    });

    const bien = run(mal, {
      type: "answer_quantity",
      promptId: open(mal),
      quantityMilli: 6000,
    });
    expect(bien.prompt).toBeNull();
    expect(bien.cart.lines[0]?.quantityMilli).toBe(6000);
    // El motivo del rechazo ya no corresponde.
    expect(bien.notice).toBeNull();
  });

  it("un total fuera de rango se rechaza con aviso y no toca el carrito", () => {
    const caro = product({ id: "P9", salePriceCents: MAX_CENTS });
    const state = run(start(), offer(caro));
    const next = run(state, offer(caro));

    expect(next.cart).toBe(state.cart);
    expect(next.notice).toMatchObject({
      kind: "rejected",
      error: { code: "VT-E03", details: { reason: "out_of_range" } },
    });
  });

  it("el precio de la línea no cambia cuando cambia el catálogo (RN-PC-06)", () => {
    const state = run(
      start(),
      offer(alfajor),
      offer({ ...alfajor, salePriceCents: 160_000 }),
    );

    expect(summary(state)).toEqual([["Alfajor triple", 2000, 150_000]]);
  });

  it("cierra el aviso", () => {
    const state = run(
      three(),
      { type: "remove_line", key: 1 },
      { type: "dismiss_notice" },
    );

    expect(state.notice).toBeNull();
  });
});

describe("ítem manual", () => {
  it("se pide, se carga y queda seleccionado; dos iguales son dos líneas", () => {
    let state = run(start(), { type: "ask", what: "manual_item" });
    expect(state.prompt).toMatchObject({
      kind: "manual_item",
      description: "",
      unitPriceCents: null,
      quantityMilli: 1000,
    });
    const add = (s: SaleState): SaleAction => ({
      type: "add_manual_item",
      promptId: open(s),
      description: "Fotocopias",
      unitPriceCents: 30_000,
    });
    state = run(state, add(state), { type: "ask", what: "manual_item" });
    state = run(state, add(state));

    expect(summary(state)).toEqual([
      ["Fotocopias", 1000, 30_000],
      ["Fotocopias", 1000, 30_000],
    ]);
    expect(state.selectedKey).toBe(2);
    expect(state.prompt).toBeNull();
  });

  it("sin importe no entra y el diálogo sigue abierto con el motivo", () => {
    const asked = run(start(), { type: "ask", what: "manual_item" });
    const state = run(asked, {
      type: "add_manual_item",
      promptId: open(asked),
      description: "Fotocopias",
      unitPriceCents: 0,
    });

    expect(state.prompt).toEqual(asked.prompt);
    expect(state.cart.lines).toEqual([]);
    expect(state.notice).toMatchObject({ error: { code: "VT-E04" } });
  });
});

describe("offerProduct: orden de los controles (1.2)", () => {
  it.each([
    ["desactivado", { status: "inactive" }, "inactive"],
    [
      "desactivado, sin precio y por peso: gana desactivado",
      { status: "inactive", salePriceCents: null, unit: "kg" },
      "inactive",
    ],
    ["sin precio", { salePriceCents: null }, "price"],
    ["en $ 0", { salePriceCents: 0 }, "price"],
    [
      "sin precio y por peso: primero el precio",
      { salePriceCents: null, unit: "kg" },
      "price",
    ],
    ["por peso", { unit: "kg" }, "weight"],
  ] satisfies [string, Partial<CartProduct>, string][])(
    "%s",
    (_name, overrides, kind) => {
      const state = run(start(), offer(product(overrides)));

      expect(state.prompt).toMatchObject({ kind });
      expect(state.cart.lines).toEqual([]);
    },
  );

  it("un producto que ya tiene precio puesto en esta venta no lo vuelve a pedir", () => {
    let state = run(start(), offer(sinPrecio));
    state = price(state, { kind: "saved", unitPriceCents: 120_000 });
    state = run(state, offer(sinPrecio));

    expect(state.prompt).toBeNull();
    expect(summary(state)).toEqual([["Turrón", 2000, 120_000]]);
  });

  it("por peso: pide los kilos con el precio, ignora el N* y suma a la misma línea", () => {
    let state = run(start(), offer(queso, { multiplier: 3 }));
    expect(state.prompt).toMatchObject({
      kind: "weight",
      unitPriceCents: 1_100_000,
      priceSource: "catalog",
    });
    state = run(state, {
      type: "answer_weight",
      promptId: open(state),
      quantityMilli: 250,
    });
    expect(cartTotals(state.cart).totalCents).toBe(275_000);

    // El catálogo cambió: el precio que se muestra es el de la línea.
    state = run(state, offer({ ...queso, salePriceCents: 1_200_000 }));
    expect(state.prompt).toMatchObject({ unitPriceCents: 1_100_000 });
    state = run(state, {
      type: "answer_weight",
      promptId: open(state),
      quantityMilli: 100,
    });

    expect(summary(state)).toEqual([["Queso de máquina", 350, 1_100_000]]);
    expect(state.selectedKey).toBe(1);
  });

  it("un peso inválido no agrega nada y deja la pregunta abierta", () => {
    const asked = run(start(), offer(queso));
    const state = run(asked, {
      type: "answer_weight",
      promptId: open(asked),
      quantityMilli: 0,
    });

    expect(state.prompt).toEqual(asked.prompt);
    expect(state.cart.lines).toEqual([]);
    expect(state.notice).toMatchObject({ error: { code: "VT-E03" } });
  });

  it("sin precio y por peso: primero el precio por kilo y enseguida el peso, antes que lo que espera en la cola", () => {
    let state = run(start(), offer({ ...queso, salePriceCents: null }), {
      type: "unknown_code",
      scan: SCAN_A,
    });
    state = price(state, { kind: "saved", unitPriceCents: 900_000 });
    expect(state.prompt).toMatchObject({
      kind: "weight",
      unitPriceCents: 900_000,
      priceSource: "set_at_sale",
    });
    expect(state.cart.lines).toEqual([]);

    state = run(state, {
      type: "answer_weight",
      promptId: open(state),
      quantityMilli: 500,
    });
    expect(state.cart.lines[0]).toMatchObject({
      quantityMilli: 500,
      unitPriceCents: 900_000,
      priceSource: "set_at_sale",
    });
    expect(state.prompt).toMatchObject({ kind: "unknown_code" });
  });

  it("+ y - en una línea por peso abren la edición del peso", () => {
    let state = run(start(), offer(queso));
    state = run(state, {
      type: "answer_weight",
      promptId: open(state),
      quantityMilli: 250,
    });

    for (const step of ["increment", "decrement"] as const) {
      const asked = run(state, { type: "step_line", key: 1, step });
      expect(asked.prompt).toMatchObject({ kind: "edit_quantity", key: 1 });
      expect(asked.cart).toBe(state.cart);
    }
  });

  it("desactivado por peso: el ítem manual sale con el nombre y sin precio (el del catálogo es por kilo)", () => {
    let state = run(
      start(),
      offer(
        product({ status: "inactive", unit: "kg", salePriceCents: 1_100_000 }),
      ),
    );
    state = run(state, { type: "choose_manual", promptId: open(state) });
    expect(state.prompt).toMatchObject({
      kind: "manual_item",
      description: "Alfajor triple",
      unitPriceCents: null,
      quantityMilli: 1000,
    });
  });

  it("desactivado: el ítem manual sale con el nombre, el precio y la cantidad ya puestos", () => {
    let state = run(
      start(),
      offer(product({ status: "inactive", salePriceCents: 100_000 }), {
        multiplier: 2,
      }),
    );
    state = run(state, { type: "choose_manual", promptId: open(state) });
    expect(state.prompt).toMatchObject({
      kind: "manual_item",
      description: "Alfajor triple",
      unitPriceCents: 100_000,
      quantityMilli: 2000,
    });

    state = run(state, {
      type: "add_manual_item",
      promptId: open(state),
      description: "Alfajor triple",
      unitPriceCents: 100_000,
    });
    expect(state.cart.lines).toEqual([
      {
        key: 1,
        itemType: "manual",
        description: "Alfajor triple",
        unitPriceCents: 100_000,
        quantityMilli: 2000,
      },
    ]);
  });

  it("un producto con precio entra aunque haya una pregunta abierta", () => {
    const state = run(
      start(),
      { type: "unknown_code", scan: SCAN_A },
      offer(alfajor),
    );

    expect(state.prompt).toMatchObject({ kind: "unknown_code" });
    expect(summary(state)).toEqual([["Alfajor triple", 1000, 150_000]]);
  });
});

describe("cola de preguntas (1.3)", () => {
  const twoUnknown = () =>
    run(
      start(),
      { type: "unknown_code", scan: SCAN_A },
      { type: "unknown_code", scan: SCAN_B },
    );

  it("dos códigos desconocidos seguidos se muestran de a uno y en orden", () => {
    const first = twoUnknown();
    expect(first.prompt).toMatchObject({ kind: "unknown_code", scan: SCAN_A });
    expect(first.queue).toHaveLength(1);

    const second = run(first, {
      type: "dismiss_prompt",
      promptId: open(first),
    });
    expect(second.prompt).toMatchObject({ kind: "unknown_code", scan: SCAN_B });
    expect(second.queue).toEqual([]);
    expect(second.cart).toBe(first.cart);

    expect(
      run(second, { type: "dismiss_prompt", promptId: open(second) }).prompt,
    ).toBeNull();
  });

  it("una respuesta repetida no cierra ni contesta la pregunta siguiente", () => {
    const first = twoUnknown();
    const dismiss = { type: "dismiss_prompt", promptId: open(first) } as const;

    const state = run(first, dismiss, dismiss);

    expect(state.prompt).toMatchObject({ scan: SCAN_B });
  });

  it("el alta de un código desconocido agrega el producto una sola vez, con su N*, y pasa al siguiente", () => {
    const first = run(
      start(),
      { type: "unknown_code", scan: scan("7790001000019", 3) },
      { type: "unknown_code", scan: SCAN_B },
    );
    const created = offer(agua, {
      scan: SCAN_A,
      multiplier: 3,
      promptId: open(first),
    });

    const state = run(first, created, created);

    expect(summary(state)).toEqual([["Agua", 3000, 90_000]]);
    expect(state.prompt).toMatchObject({ scan: SCAN_B });
  });

  it("el mismo código desconocido leído dos veces se da de alta una sola vez y suma las dos", () => {
    const first = run(
      start(),
      { type: "unknown_code", scan: SCAN_A },
      { type: "unknown_code", scan: SCAN_B },
      { type: "unknown_code", scan: scan("7790001000019", 2) },
    );
    const state = run(
      first,
      offer(agua, { scan: SCAN_A, promptId: open(first) }),
    );

    expect(summary(state)).toEqual([["Agua", 3000, 90_000]]);
    expect(state.prompt).toMatchObject({ scan: SCAN_B });
    expect(state.queue).toEqual([]);
  });

  it("el mismo producto sin precio leído dos veces pide el precio una sola vez", () => {
    let state = run(start(), offer(sinPrecio), offer(sinPrecio));
    state = price(state, { kind: "saved", unitPriceCents: 120_000 });

    expect(state.prompt).toBeNull();
    expect(summary(state)).toEqual([["Turrón", 2000, 120_000]]);
  });

  it("si se cancela el precio, la segunda lectura lo vuelve a pedir", () => {
    const first = run(start(), offer(sinPrecio), offer(sinPrecio));
    const state = run(first, { type: "dismiss_prompt", promptId: open(first) });

    expect(state.prompt).toMatchObject({ kind: "price" });
    expect(state.queue).toEqual([]);
  });

  it("de un código desconocido al ítem manual conserva la cantidad y no pierde la cola", () => {
    const first = run(
      start(),
      { type: "unknown_code", scan: scan("7790001000019", 3) },
      { type: "unknown_code", scan: SCAN_B },
    );
    let state = run(first, { type: "choose_manual", promptId: open(first) });
    expect(state.prompt).toMatchObject({
      kind: "manual_item",
      description: "",
      unitPriceCents: null,
      quantityMilli: 3000,
    });
    state = run(state, {
      type: "add_manual_item",
      promptId: open(state),
      description: "Encendedor",
      unitPriceCents: 80_000,
    });

    expect(summary(state)).toEqual([["Encendedor", 3000, 80_000]]);
    expect(state.prompt).toMatchObject({ scan: SCAN_B });
  });

  it("lo que llega con la búsqueda abierta espera; elegir un producto la cierra", () => {
    const searching = run(
      start(),
      { type: "ask", what: "search" },
      { type: "unknown_code", scan: SCAN_A },
    );
    expect(searching.prompt).toMatchObject({ kind: "search" });

    const state = run(searching, offer(alfajor, { promptId: open(searching) }));
    expect(summary(state)).toHaveLength(1);
    expect(state.prompt).toMatchObject({ kind: "unknown_code" });
  });

  it("con una pregunta abierta, los pedidos del cajero no abren otra", () => {
    const state = run(three(), { type: "ask", what: "search" });

    for (const action of [
      { type: "ask", what: "manual_item" },
      { type: "ask", what: "cancel" },
      { type: "ask", what: "help" },
      { type: "ask_quantity", key: 1 },
      { type: "step_line", key: 1, step: "decrement" },
    ] satisfies SaleAction[]) {
      const next = saleReducer(state, action);
      expect(next.prompt).toBe(state.prompt);
      expect(next.queue).toEqual([]);
    }
  });
});

describe("los resultados de la hoja del precio (1.4, D8)", () => {
  const asked = () => run(start(), offer(sinPrecio, { multiplier: 2 }));

  it("guardado: entra con ese precio como set_at_sale, sin aviso", () => {
    const state = price(asked(), { kind: "saved", unitPriceCents: 120_000 });

    expect(state.cart.lines[0]).toMatchObject({
      productId: "P4",
      unitPriceCents: 120_000,
      priceSource: "set_at_sale",
      quantityMilli: 2000,
    });
    expect(state.notice).toBeNull();
    expect(state.prompt).toBeNull();
  });

  it("lo puso otra persona: entra con el precio del catálogo y avisa", () => {
    const state = price(asked(), {
      kind: "taken",
      product: { ...sinPrecio, salePriceCents: 130_000 },
    });

    expect(state.cart.lines[0]).toMatchObject({
      unitPriceCents: 130_000,
      priceSource: "catalog",
      quantityMilli: 2000,
    });
    expect(state.notice).toEqual({
      kind: "price_taken",
      description: "Turrón",
    });
  });

  it("no se pudo guardar: se vende igual como set_at_sale y avisa", () => {
    const state = price(asked(), {
      kind: "not_saved",
      unitPriceCents: 120_000,
    });

    expect(state.cart.lines[0]).toMatchObject({
      unitPriceCents: 120_000,
      priceSource: "set_at_sale",
    });
    expect(state.notice).toEqual({
      kind: "price_not_saved",
      description: "Turrón",
    });
  });

  it("ítem manual: lleva el nombre y la cantidad, sin precio, y no agrega el producto", () => {
    const first = asked();
    const state = run(first, { type: "choose_manual", promptId: open(first) });

    expect(state.prompt).toMatchObject({
      kind: "manual_item",
      description: "Turrón",
      unitPriceCents: null,
      quantityMilli: 2000,
    });
    expect(state.cart.lines).toEqual([]);
  });

  it("un precio de $ 0 no entra y la hoja sigue abierta", () => {
    const first = asked();
    const state = price(first, { kind: "not_saved", unitPriceCents: 0 });

    expect(state.prompt).toEqual(first.prompt);
    expect(state.cart.lines).toEqual([]);
    expect(state.notice).toMatchObject({ error: { code: "VT-E04" } });
  });

  it("si mientras tanto lo desactivaron, ofrece el ítem manual", () => {
    const state = price(asked(), {
      kind: "taken",
      product: { ...sinPrecio, status: "inactive", salePriceCents: 130_000 },
    });

    expect(state.prompt).toMatchObject({ kind: "inactive" });
    expect(state.cart.lines).toEqual([]);
  });
});

describe("el id de la venta (1.5, D6)", () => {
  it("no cambia con ninguna acción que no sea empezar otra venta", () => {
    let state = run(three(), { type: "step_line", key: 1, step: "increment" });
    const seen = new Set<string>([state.cart.saleId]);
    const go = (...actions: SaleAction[]) => {
      state = run(state, ...actions);
      seen.add(state.cart.saleId);
    };
    go({ type: "ask", what: "cancel" });
    go({ type: "dismiss_prompt", promptId: open(state) });
    go({ type: "remove_line", key: 1 }, { type: "remove_line", key: 2 });
    go({ type: "remove_line", key: 3 });
    expect(state.cart.lines).toEqual([]);
    go(offer(sinPrecio));
    state = price(state, { kind: "saved", unitPriceCents: 1_000 });
    go(offer(alfajor));

    expect([...seen]).toEqual([SALE_ID]);
  });

  it("se conserva al recuperar el carrito guardado", () => {
    const saved = JSON.parse(JSON.stringify(three().cart)) as Cart;

    expect(createSaleState(saved).cart.saleId).toBe(SALE_ID);
  });

  it("cancelar pide confirmación solo con líneas, y al confirmar empieza otra venta limpia", () => {
    const empty = start();
    expect(saleReducer(empty, { type: "ask", what: "cancel" })).toBe(empty);

    const asked = run(three(), { type: "ask", what: "cancel" });
    expect(asked.prompt).toMatchObject({ kind: "confirm_cancel" });
    expect(asked.cart.lines).toHaveLength(3);

    const state = run(
      asked,
      { type: "unknown_code", scan: SCAN_A },
      {
        type: "start_new_sale",
        saleId: OTHER_SALE_ID,
      },
    );
    expect(state).toMatchObject({
      cart: openCart(OTHER_SALE_ID),
      selectedKey: null,
      prompt: null,
      queue: [],
      notice: null,
    });
  });

  it("una respuesta de la venta anterior no entra en la nueva", () => {
    const asked = run(start(), offer(sinPrecio));
    const late: SaleAction = {
      type: "answer_price",
      promptId: open(asked),
      result: { kind: "saved", unitPriceCents: 120_000 },
    };
    const state = run(
      asked,
      { type: "start_new_sale", saleId: OTHER_SALE_ID },
      offer(sinPrecio),
      late,
    );

    expect(state.cart.lines).toEqual([]);
    expect(state.prompt).toMatchObject({ kind: "price" });
  });

  it("correr dos veces la misma acción sobre el mismo estado da lo mismo (StrictMode)", () => {
    const base = three();
    const actions: SaleAction[] = [
      offer(agua),
      offer(sinPrecio),
      { type: "unknown_code", scan: SCAN_A },
      { type: "remove_line", key: 2 },
      { type: "start_new_sale", saleId: OTHER_SALE_ID },
    ];
    for (const action of actions) {
      const before = structuredClone(base);
      const first = saleReducer(base, action);

      expect(first).not.toBe(base);
      expect(saleReducer(base, action)).toEqual(first);
      expect(base).toEqual(before);
    }
  });

  it("un id de venta que no es UUID v7 es un bug: lanza", () => {
    expect(() =>
      saleReducer(start(), { type: "start_new_sale", saleId: "otra" }),
    ).toThrow(RangeError);
  });
});

it("los carritos del test se arman con el mismo dominio que C-13", () => {
  const added = addProduct(openCart(SALE_ID), alfajor);

  expect(added.ok && added.value.kind === "added" && added.value.cart).toEqual(
    run(start(), offer(alfajor)).cart,
  );
});

describe("lo que usa la pantalla (tanda B)", () => {
  it("una lectura que salió para otra venta no entra en la nueva", () => {
    const next = run(start(), offer(alfajor), {
      type: "start_new_sale",
      saleId: OTHER_SALE_ID,
    });
    expect(run(next, offer(agua, { forSale: SALE_ID }))).toBe(next);
    expect(
      run(next, { type: "unknown_code", scan: SCAN_A, forSale: SALE_ID }),
    ).toBe(next);
    expect(
      summary(run(next, offer(agua, { forSale: OTHER_SALE_ID }))),
    ).toHaveLength(1);
  });

  it("el alta cuenta lo que pasó con el código; un rechazo del carrito es más importante", () => {
    const asked = run(start(), { type: "unknown_code", scan: SCAN_A });
    const note = "Ese código ya lo cargó otra persona: Agua";
    const done = run(asked, offer(agua, { promptId: open(asked), note }));
    expect(done.notice).toEqual({ kind: "note", text: note });
    expect(summary(done)).toHaveLength(1);

    const full = run(
      asked,
      offer(product({ id: "P9", salePriceCents: MAX_CENTS })),
    );
    const over = run(full, offer(agua, { promptId: open(full), note }));
    expect(over.notice?.kind).toBe("rejected");
  });

  it("cobrar sin productos o con total $ 0 dice por qué no se puede", () => {
    expect(run(start(), { type: "checkout" }).notice).toEqual({
      kind: "checkout_blocked",
      reason: "empty",
    });
    const asked = run(start(), offer({ ...queso, salePriceCents: 1 }));
    const zero = run(
      asked,
      { type: "answer_weight", promptId: open(asked), quantityMilli: 1 },
      { type: "checkout" },
    );
    expect(zero.notice).toEqual({
      kind: "checkout_blocked",
      reason: "zero_total",
    });
  });

  it("cobrar con productos avisa que todavía no está y no toca el carrito", () => {
    const before = three();
    const after = run(before, { type: "checkout" });
    expect(after.notice).toEqual({ kind: "checkout_unavailable" });
    expect(after.cart).toBe(before.cart);
  });

  it("de la búsqueda se puede pasar al ítem manual", () => {
    const search = run(start(), { type: "ask", what: "search" });
    const manual = run(search, {
      type: "choose_manual",
      promptId: open(search),
    });
    expect(manual.prompt).toMatchObject({
      kind: "manual_item",
      description: "",
      unitPriceCents: null,
      quantityMilli: 1_000,
    });
  });
});
