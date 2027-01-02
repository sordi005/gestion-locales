import "fake-indexeddb/auto";

import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatArs } from "@/shared/lib/money";
import { ok } from "@/shared/lib/result";

import {
  METHODS,
  codeInput,
  createFakeCatalog,
  deferred,
  ean,
  enterCode,
  lines,
  makeCached,
  openScreen,
  readerBurst,
  registered,
  setPointer,
} from "./support";

// Spec pos-checkout-screen en la pantalla entera. El envío está en submission.test.tsx.

vi.setConfig({ testTimeout: 20_000 });

type Register = (typeof import("../../actions"))["registerSale"];
const { registerSale } = vi.hoisted(() => ({
  registerSale: vi.fn<Register>(),
}));
vi.mock("../../actions", () => ({ registerSale }));
vi.mock("next/navigation", () => {
  const router = { refresh: vi.fn() };
  return { useRouter: () => router };
});
const { findProductByBarcode } = vi.hoisted(() => ({
  findProductByBarcode: vi.fn(),
}));
vi.mock("@/features/catalog/actions", () => ({
  createProduct: vi.fn(),
  findProductByBarcode,
  findProductById: vi.fn(),
  setInitialSalePrice: vi.fn(),
}));
vi.mock("@/features/shared-products/server", () => ({
  lookupSharedProduct: vi.fn(() => Promise.resolve({ ok: true, value: null })),
}));
const cache = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/features/catalog/cache", () => ({
  useCatalogCache: () => cache.current,
}));

/** Cuesta $ 500: la cantidad arma el total. */
const CARAMELOS = ean(1);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("indexedDB", new IDBFactory());
  setPointer(true);
  const catalog = createFakeCatalog();
  catalog.set({
    [CARAMELOS]: makeCached(1, { name: "Caramelos", salePriceCents: 50_000 }),
  });
  cache.current = catalog;
  findProductByBarcode.mockResolvedValue(ok(null));
  registerSale.mockImplementation(async (_location, payload) =>
    registered(payload),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const panel = () => screen.getByRole("region", { name: "Cobro" });
const field = (name: string | RegExp) =>
  screen.getByLabelText<HTMLInputElement>(name);
const received = () => field(/^Entregó/);
const balance = () =>
  screen.getByRole("status", { name: "Vuelto o lo que falta" }).textContent;
const cash = () =>
  document.querySelector('[data-cash="amount"]')?.textContent ?? null;
const sent = () => registerSale.mock.calls.map(([, payload]) => payload);

type User = ReturnType<typeof userEvent.setup>;

/** Abre el cobro de una venta de ese total (múltiplo de $ 500). */
async function openCheckout(pesos: number, over = {}) {
  const user = userEvent.setup();
  const view = await openScreen(over);
  await enterCode(`${pesos / 500}*${CARAMELOS}`);
  await user.keyboard("{F9}");
  expect(panel()).toBeInTheDocument();
  return { user, view };
}
/** Un dígito elige el medio a los 60 ms: se espera a que el foco llegue. */
async function pick(user: User, digit: string, name: string | RegExp) {
  await user.keyboard(digit);
  await waitFor(() => expect(field(name)).toHaveFocus());
}

describe("entrar y volver", () => {
  it.each(["botón", "Esc"])("volver (%s) retrocede un paso", async (how) => {
    const { user } = await openCheckout(8_000);
    const back = () =>
      how === "Esc" ? user.keyboard("{Escape}") : user.click(button("Volver"));
    await pick(user, "3", "Mercado Pago");
    await user.keyboard("{Enter}");
    await back();
    expect(panel()).toHaveFocus();
    expect(screen.queryByLabelText("Mercado Pago")).toBeNull();
    expect(cash()).toBe(formatArs(800_000));

    await back();
    expect(screen.queryByRole("region", { name: "Cobro" })).toBeNull();
    expect(lines()).toHaveLength(1);
    expect(codeInput()).toHaveFocus();

    await user.keyboard("{F9}");
    expect(cash()).toBe(formatArs(800_000));
    expect(screen.queryByLabelText("Mercado Pago")).toBeNull();
  });

  it("las líneas se ven sin controles", async () => {
    await openCheckout(8_000);
    expect(lines()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Sumar a/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Quitar/ })).toBeNull();
  });

  it("con un código buscándose no abre y lo avisa", async () => {
    const answer = deferred<ReturnType<typeof ok<null>>>();
    findProductByBarcode.mockReturnValue(answer.promise);
    const user = userEvent.setup();
    await openScreen();
    await enterCode(CARAMELOS);
    await enterCode(ean(90));
    await user.keyboard("{F9}");
    expect(screen.queryByRole("region", { name: "Cobro" })).toBeNull();
    expect(
      screen.getByText(/Todavía se está buscando un código/),
    ).toBeInTheDocument();
    await act(async () => answer.resolve(ok(null)));
  });
});

describe("medios de pago", () => {
  it("mitad Mercado Pago y mitad efectivo, con vuelto", async () => {
    const { user } = await openCheckout(8_000);
    await user.click(button("Mercado Pago"));
    await user.clear(field("Mercado Pago"));
    await user.type(field("Mercado Pago"), "4000");
    // El resto cambia mientras se escribe, sin salir del campo.
    expect(cash()).toBe(formatArs(400_000));
    await user.type(received(), "5000");
    expect(balance()).toBe(`Vuelto ${formatArs(100_000)}`);
    expect(button("Confirmar")).toBeEnabled();
  });

  it("tres medios: el efectivo es el resto", async () => {
    const { user } = await openCheckout(12_000);
    for (const name of ["Débito", "Transferencia"]) {
      await user.click(button(name));
      await user.clear(field(name));
      await user.type(field(name), "5000{Enter}");
    }
    expect(cash()).toBe(formatArs(200_000));
    expect(button("Confirmar")).toBeEnabled();
  });

  it("un monto que supera el total se rechaza y no se puede confirmar; Esc lo deja como estaba", async () => {
    const { user } = await openCheckout(2_000);
    await pick(user, "2", "Transferencia");
    await user.keyboard("2500");
    expect(screen.getByText(/supera lo que falta cobrar/)).toBeInTheDocument();
    expect(button("Confirmar")).toBeDisabled();
    await user.keyboard("{Enter}");
    expect(field("Transferencia")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(panel()).toHaveFocus();
    expect(field("Transferencia")).toHaveValue("2.000,00");
    expect(button("Confirmar")).toBeEnabled();
  });

  it("un monto vacío bloquea Confirmar", async () => {
    const { user } = await openCheckout(2_000);
    await user.click(button("Débito"));
    await user.clear(field("Débito"));
    expect(button("Confirmar")).toBeDisabled();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Ingresá un monto")).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
  });

  it("quitar un pago devuelve su parte al efectivo", async () => {
    const { user } = await openCheckout(8_000);
    await user.click(button("Débito"));
    expect(cash()).toBe(formatArs(0));
    expect(screen.queryByLabelText(/^Entregó/)).toBeNull();
    await user.click(button("Quitar Débito"));
    expect(cash()).toBe(formatArs(800_000));
    expect(panel()).toHaveFocus();
  });

  it("sin efectivo arranca con todo pendiente", async () => {
    await openCheckout(8_000, { methods: METHODS.slice(1) });
    expect(balance()).toBe(`Falta cobrar ${formatArs(800_000)}`);
    expect(button("Confirmar")).toBeDisabled();
  });

  it("un medio que se desactivó con el cobro abierto se señala y no deja confirmar", async () => {
    const { user, view } = await openCheckout(8_000);
    await user.click(button("Crédito"));
    view.redraw({ methods: METHODS.filter((m) => m.name !== "Crédito") });
    expect(
      screen.getByText(/Este medio ya no está disponible/),
    ).toBeInTheDocument();
    expect(button("Confirmar")).toBeDisabled();
    await user.click(button("Quitar Crédito"));
    expect(button("Confirmar")).toBeEnabled();
  });
});

describe("pago combinado a la vista", () => {
  const SPLIT = "Paga una parte en efectivo";

  it("el botón lleva al monto, seleccionado, y el resto pasa a efectivo", async () => {
    const { user } = await openCheckout(8_000);
    expect(screen.queryByRole("button", { name: SPLIT })).toBeNull();
    await user.click(button("Mercado Pago"));
    await user.click(button(SPLIT));
    expect(field("Mercado Pago")).toHaveFocus();
    expect(screen.getByText(/El resto va en efectivo/)).toBeInTheDocument();
    await user.keyboard("5000");
    expect(cash()).toBe(formatArs(300_000));
    expect(screen.queryByRole("button", { name: SPLIT })).toBeNull();
    await user.keyboard("{Enter}{Enter}");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.payments).toMatchObject([
      { method_kind: "qr_wallet", amount_cents: 500_000 },
      { method_kind: "cash", amount_cents: 300_000 },
    ]);
  });

  it("con el dedo también enfoca: ahí sí se va a escribir", async () => {
    const user = userEvent.setup();
    setPointer(false);
    await openScreen();
    await enterCode(`4*${CARAMELOS}`);
    await user.click(button("Cobrar"));
    await user.click(button("Débito"));
    await user.click(button(SPLIT));
    expect(field("Débito")).toHaveFocus();
  });

  it("elegir efectivo con todo cubierto hace lo mismo", async () => {
    const { user } = await openCheckout(8_000);
    await pick(user, "3", "Mercado Pago");
    await user.keyboard("{Enter}");
    await pick(user, "1", "Mercado Pago");
    expect(screen.getByText(/El resto va en efectivo/)).toBeInTheDocument();
  });

  it("otro medio con todo cubierto no se agrega: dice que hay que bajar el monto", async () => {
    const { user } = await openCheckout(8_000);
    await user.click(button("Mercado Pago"));
    expect(button("Débito")).toBeEnabled();
    await user.click(button("Débito"));
    expect(screen.queryByLabelText("Débito")).toBeNull();
    expect(field("Mercado Pago")).toHaveFocus();
    expect(
      screen.getByText(/Para sumar otro medio, bajá este monto/),
    ).toBeInTheDocument();
  });

  it("sin efectivo activo no ofrece el botón", async () => {
    const { user } = await openCheckout(8_000, { methods: METHODS.slice(1) });
    await user.click(button("Débito"));
    expect(screen.queryByRole("button", { name: SPLIT })).toBeNull();
    expect(cash()).toBeNull();
  });
});

describe("efectivo", () => {
  it("los billetes suman; Borrar vuelve a pago justo", async () => {
    const { user } = await openCheckout(11_500);
    await user.click(button(/billete de \$\s10\.000$/));
    await user.click(button(/billete de \$\s2\.000$/));
    expect(received()).toHaveValue("12.000,00");
    expect(balance()).toBe(`Vuelto ${formatArs(50_000)}`);
    await user.click(button("Borrar lo entregado"));
    expect(received()).toHaveValue("");
    expect(balance()).toBe(`Vuelto ${formatArs(0)}`);
  });

  it("si no alcanza dice cuánto falta y no confirma", async () => {
    const { user } = await openCheckout(3_500);
    await user.type(received(), "3000{Enter}{Enter}");
    expect(balance()).toBe(`Faltan ${formatArs(50_000)}`);
    expect(button("Confirmar")).toBeDisabled();
    expect(sent()).toHaveLength(0);
  });

  it("un texto que no es un monto no vale como pago justo; Borrar lo limpia", async () => {
    const { user } = await openCheckout(3_500);
    await user.type(received(), "abc");
    expect(button("Confirmar")).toBeDisabled();
    await user.click(button("Borrar lo entregado"));
    expect(received()).toHaveValue("");
    expect(button("Confirmar")).toBeEnabled();
  });
});

describe("referencia", () => {
  it("obligatoria y vacía: no manda, lo dice en ese pago y lleva el foco ahí", async () => {
    const { user } = await openCheckout(2_000);
    await user.click(button("Fiado"));
    await user.keyboard("{Enter}");
    expect(field("Referencia (obligatoria)")).toHaveFocus();
    await user.keyboard("{Enter}{Enter}");
    expect(sent()).toHaveLength(0);
    expect(screen.getByText("Falta la referencia del pago.")).toBeVisible();
    expect(field("Referencia (obligatoria)")).toHaveFocus();

    // De a poco: teclas tan seguidas serían una lectura.
    fireEvent.change(field("Referencia (obligatoria)"), {
      target: { value: "Marta Paz" },
    });
    await user.keyboard("{Enter}{Enter}");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.payments).toMatchObject([{ reference: "Marta Paz" }]);
  });

  it("opcional: se manda sin ella", async () => {
    const { user } = await openCheckout(2_000);
    await pick(user, "2", "Transferencia");
    await user.keyboard("{Enter}{Enter}");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.payments).toMatchObject([{ reference: null }]);
  });
});

describe("solo con el teclado", () => {
  it("efectivo con vuelto: F9, 1, 5000, Enter y Enter", async () => {
    const { user } = await openCheckout(3_500);
    expect(panel()).toHaveFocus();
    await pick(user, "1", /^Entregó/);
    await user.keyboard("5000{Enter}{Enter}");
    expect(
      await screen.findByText("Venta N.º 123 registrada"),
    ).toBeInTheDocument();
    expect(sent()[0]?.payments).toMatchObject([
      { amount_cents: 350_000, cash_received_cents: 500_000 },
    ]);
  });

  it("combinado: F9, 3, 4000, Enter y Enter; el monto sale seleccionado", async () => {
    const { user } = await openCheckout(8_000);
    await pick(user, "3", "Mercado Pago");
    await user.keyboard("4000{Enter}{Enter}");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.payments).toMatchObject([
      { method_kind: "qr_wallet", amount_cents: 400_000 },
      { method_kind: "cash", amount_cents: 400_000 },
    ]);
  });

  it("un Enter mantenido nunca confirma", async () => {
    const { user } = await openCheckout(8_000);
    await pick(user, "3", "Mercado Pago");
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(panel()).toHaveFocus();
    for (let i = 0; i < 3; i++) {
      fireEvent.keyDown(panel(), { key: "Enter", repeat: true });
    }
    expect(sent()).toHaveLength(0);
    fireEvent.keyDown(panel(), { key: "Enter" });
    await waitFor(() => expect(sent()).toHaveLength(1));
  });

  it("? muestra los atajos del cobro, y al cerrar el foco vuelve al panel", async () => {
    const { user } = await openCheckout(8_000);
    await user.keyboard("?");
    const help = await screen.findByRole("dialog");
    expect(within(help).getByText("1–9")).toBeInTheDocument();
    expect(within(help).queryByText("F9")).toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(panel()).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(codeInput()).toHaveFocus();
  });

  it("con el dedo no enfoca ningún campo", async () => {
    const user = userEvent.setup();
    setPointer(false);
    await openScreen();
    await enterCode(`4*${CARAMELOS}`);
    await user.click(button("Cobrar"));
    await user.click(button("Débito"));
    expect(document.activeElement).not.toBeInstanceOf(HTMLInputElement);
  });
});

describe("una lectura no cambia el cobro", () => {
  it("con el foco en el panel: ni medio, ni envío, ni producto; avisa", async () => {
    await openCheckout(8_000);
    await readerBurst(CARAMELOS);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.queryByRole("list", { name: "Pagos cargados" })).toBeNull();
    expect(sent()).toHaveLength(0);
    expect(panel()).toBeInTheDocument();
    expect(
      screen.getByText(/Para sumarlo, volvé al carrito/),
    ).toBeInTheDocument();
  });

  it("con el foco en un monto, el monto queda como estaba", async () => {
    const { user } = await openCheckout(8_000);
    await user.click(button("Mercado Pago"));
    fireEvent.change(field("Mercado Pago"), { target: { value: "4000" } });
    await readerBurst(CARAMELOS);
    expect(field("Mercado Pago").value).toMatch(/^4\.?000/);
    expect(cash()).toBe(formatArs(400_000));
    expect(sent()).toHaveLength(0);
  });
});

describe("resumen", () => {
  async function sell() {
    const opened = await openCheckout(3_500);
    await opened.user.type(received(), "5000{Enter}{Enter}");
    await screen.findByText("Venta N.º 123 registrada");
    return opened;
  }
  const summary = () => screen.queryByText("Venta N.º 123 registrada");

  it("muestra lo que devolvió el servidor, con la venta nueva ya vacía", async () => {
    await sell();
    const box = summary()!.closest<HTMLElement>("[role=status]")!;
    expect(box).toHaveTextContent("$ 3.500,00");
    expect(box).toHaveTextContent("Efectivo");
    expect(within(box).getByText("$ 1.500,00")).toBeInTheDocument();
    expect(lines()).toEqual([]);
    expect(codeInput()).toHaveFocus();
  });

  it("la primera lectura lo cierra y entra en la venta nueva", async () => {
    await sell();
    await enterCode(CARAMELOS);
    expect(summary()).toBeNull();
    expect(lines()).toHaveLength(1);
  });

  it("se cierra con Listo o con Enter, pero no con el Enter que quedó apretado", async () => {
    const { user } = await sell();
    fireEvent.keyDown(codeInput(), { key: "Enter", repeat: true });
    expect(summary()).not.toBeNull();
    await user.keyboard("{Enter}");
    expect(summary()).toBeNull();
  });

  it("anulada: lo dice y no muestra vuelto", async () => {
    registerSale.mockImplementation(async (_location, payload) =>
      registered(payload, { status: "voided" }),
    );
    const { user } = await openCheckout(3_500);
    await user.keyboard("{Enter}");
    const text = await screen.findByText("La venta N.º 123 está anulada");
    expect(text.closest("[role=status]")).not.toHaveTextContent("Vuelto");
    await user.click(button("Listo"));
    expect(screen.queryByText(/está anulada/)).toBeNull();
  });
});
