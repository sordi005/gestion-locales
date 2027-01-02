import "fake-indexeddb/auto";

import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { domainError, err } from "@/shared/lib/result";
import type { ActionResult } from "@/shared/lib/result";

import {
  ANA,
  cartOf,
  payloadFor,
  putRaw,
  rawRows,
} from "../../cart-storage/__tests__/support";
import { hasWaitingSale } from "../../cart-storage/waiting-sale";
import type { RegisteredSale } from "../../domain/register-sale-result";
import { buildStoredCart } from "../../domain/stored-cart";
import {
  CASH_SESSION,
  METHODS,
  OTHER_CASH_SESSION,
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

// Spec pos-sale-submission en la pantalla entera: una venta nunca se cobra dos veces.

vi.setConfig({ testTimeout: 20_000 });

type Answer = ActionResult<RegisteredSale>;
type Register = (typeof import("../../actions"))["registerSale"];
const mocks = vi.hoisted(() => ({
  registerSale: vi.fn<Register>(),
  serverIsReachable: vi.fn(() => Promise.resolve(true)),
  reloadPage: vi.fn(),
  router: { refresh: vi.fn() },
}));
const { registerSale, serverIsReachable, reloadPage, router } = mocks;
vi.mock("../../actions", () => ({
  registerSale: mocks.registerSale,
}));
vi.mock("@/shared/lib/server-reachable", () => ({
  serverIsReachable: mocks.serverIsReachable,
}));
vi.mock("../reload-page", () => ({ reloadPage: mocks.reloadPage }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("@/features/catalog/actions", () => ({
  createProduct: vi.fn(),
  findProductByBarcode: vi.fn(),
  findProductById: vi.fn(),
  setInitialSalePrice: vi.fn(),
}));
vi.mock("@/features/shared-products/server", () => ({
  lookupSharedProduct: vi.fn(),
}));
const cache = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/features/catalog/cache", () => ({
  useCatalogCache: () => cache.current,
}));

const ALFAJOR = ean(1);
const AGUA = ean(2);
let catalog = createFakeCatalog();

beforeEach(() => {
  vi.clearAllMocks();
  registerSale.mockReset();
  serverIsReachable.mockReset().mockResolvedValue(true);
  vi.stubGlobal("indexedDB", new IDBFactory());
  setPointer(true);
  catalog = createFakeCatalog();
  catalog.set({
    [ALFAJOR]: makeCached(1, { name: "Alfajor", salePriceCents: 150_000 }),
    [AGUA]: makeCached(2, { name: "Agua", salePriceCents: 90_000 }),
  });
  cache.current = catalog;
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
const region = () => screen.queryByRole("region", { name: "Cobro" });
const sent = () => registerSale.mock.calls.map(([, payload]) => payload);
const enter = (repeat = false) =>
  act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: "Enter", repeat });
  });
const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const rejection = (...args: Parameters<typeof domainError>) =>
  err(domainError(...args));
type Row = {
  cart: { saleId: string };
  pending?: { id: string } | null;
  uncertain?: boolean;
};
const row = async () => ((await rawRows()) as Row[])[0];

async function openCheckout(over = {}) {
  const view = await openScreen(over);
  await enterCode(ALFAJOR);
  await enterCode(AGUA);
  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: "F9" });
  });
  expect(region()).toBeInTheDocument();
  return view;
}
const registeredText = () => screen.findByText("Venta N.º 123 registrada");
const UNKNOWN = "No sabemos si la venta se registró";

/** Los 15 segundos del tope, sin esperarlos. IndexedDB sigue con el reloj real. */
function fakeDeadline() {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout"],
    shouldAdvanceTime: true,
  });
  return () => act(() => vi.advanceTimersByTimeAsync(15_000));
}

describe("guardar y mandar", () => {
  it("lo guarda antes de mandarlo, y al registrarse lo borra con otro id", async () => {
    const answer = deferred<Answer>();
    let savedWhenSent: Row | undefined;
    registerSale.mockImplementation(async () => {
      savedWhenSent = await row();
      return answer.promise;
    });
    await openCheckout();
    await enter();
    await waitFor(() => expect(savedWhenSent).toBeDefined());
    const [payload] = sent();
    expect(registerSale).toHaveBeenCalledWith(ANA.locationId, payload);
    expect(savedWhenSent?.pending).toEqual(payload);
    expect(payload).toMatchObject({
      id: savedWhenSent?.cart.saleId,
      cash_session_id: CASH_SESSION,
      total_cents: 240_000,
    });
    expect(screen.getByText("Registrando la venta…")).toBeInTheDocument();

    await act(async () => answer.resolve(registered(payload!)));
    await registeredText();
    await waitFor(async () => {
      const after = await row();
      expect(after?.pending ?? null).toBeNull();
      expect(after?.cart.saleId).not.toBe(payload!.id);
    });
  });

  it("dos toques o dos Enter: un solo envío", async () => {
    await openCheckout();
    const confirm = button("Confirmar");
    await waitFor(() =>
      expect(confirm).toHaveAttribute("aria-disabled", "false"),
    );
    act(() => {
      confirm.click();
      confirm.click();
      fireEvent.keyDown(document.body, { key: "Enter" });
    });
    await registeredText();
    expect(sent()).toHaveLength(1);
  });

  it("el segundo toque de un doble toque en Cobrar no confirma", async () => {
    await openCheckout();
    await press("Confirmar");
    expect(sent()).toHaveLength(0);
    expect(region()).toBeInTheDocument();
  });

  it("si el aparato no puede guardar, la manda igual con el aviso a la vista", async () => {
    vi.stubGlobal("indexedDB", {
      open: () => {
        throw new Error("sin almacenamiento");
      },
    });
    await openCheckout();
    await enter();
    await registeredText();
    expect(sent()).toHaveLength(1);
    expect(
      screen.getByText("No podemos guardar la venta en este aparato."),
    ).toBeInTheDocument();
  });

  it("nada del envío va a la consola, ni con la referencia de un cliente", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map(
      (level) => vi.spyOn(console, level),
    );
    registerSale.mockRejectedValue(new TypeError("Failed to fetch"));
    await openCheckout();
    await press("Fiado");
    const reference = screen.getByLabelText("Referencia (obligatoria)");
    fireEvent.change(reference, { target: { value: "Marta Paz" } });
    reference.focus();
    await enter();
    await enter();
    await screen.findByText(UNKNOWN);
    expect(JSON.stringify(logs.map((spy) => spy.mock.calls))).not.toContain(
      "Marta",
    );
  });
});

describe("sin conexión", () => {
  it("si el servidor no contesta, no manda ni guarda y los pagos siguen", async () => {
    catalog.status = "stale";
    serverIsReachable.mockResolvedValue(false);
    await openCheckout();
    await press("Débito");
    await enter();
    await enter();
    await screen.findByText("No hay conexión: la venta no se mandó.");
    expect(sent()).toHaveLength(0);
    expect(screen.getByLabelText("Débito")).toBeInTheDocument();
    expect((await row())?.pending ?? null).toBeNull();

    serverIsReachable.mockResolvedValue(true);
    act(() => screen.getByRole("region", { name: "Cobro" }).focus());
    await enter();
    await registeredText();
    expect(sent()).toHaveLength(1);
  });
});

describe("no se sabe si se registró", () => {
  it("se perdió la respuesta: el reintento manda exactamente lo mismo", async () => {
    registerSale.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await openCheckout();
    await enter();
    await screen.findByText(UNKNOWN);
    expect(screen.queryByText(/^Venta N/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Dejarla|Volver/ })).toBeNull();
    await press("Reintentar");
    await registeredText();
    const [first, second] = sent();
    expect(second).toEqual(first);
  });

  it.each([
    ["VT-E13", rejection("VT-E13")],
    ["una respuesta vacía", undefined as unknown as Answer],
  ])("%s cuenta como sin respuesta", async (_name, answer) => {
    registerSale.mockResolvedValueOnce(answer);
    await openCheckout();
    await enter();
    expect(await screen.findByText(UNKNOWN)).toBeInTheDocument();
  });

  it("un Enter que quedó apretado no reintenta", async () => {
    registerSale.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await openCheckout();
    await enter();
    await screen.findByText(UNKNOWN);
    await enter(true);
    expect(button("Reintentar")).not.toHaveFocus();
    expect(sent()).toHaveLength(1);
  });

  it("15 segundos sin respuesta y Reintentar: recarga, sin mandar otro", async () => {
    registerSale.mockReturnValue(new Promise(() => {}));
    await openCheckout();
    const passDeadline = fakeDeadline();
    await enter();
    await waitFor(() => expect(sent()).toHaveLength(1));
    await passDeadline();
    await screen.findByText(UNKNOWN);
    await press("Reintentar");
    await waitFor(() => expect(reloadPage).toHaveBeenCalledOnce());
    expect(sent()).toHaveLength(1);
  });

  it("colgado y sin internet no recarga: perdería la pantalla", async () => {
    registerSale.mockReturnValue(new Promise(() => {}));
    await openCheckout();
    const passDeadline = fakeDeadline();
    await enter();
    await waitFor(() => expect(sent()).toHaveLength(1));
    await passDeadline();
    serverIsReachable.mockResolvedValue(false);
    await press("Reintentar");
    await screen.findByRole("button", { name: "Dejarla y empezar otra" });
    expect(reloadPage).not.toHaveBeenCalled();
    expect(sent()).toHaveLength(1);
  });

  it("una confirmación que llega tarde se acepta", async () => {
    const answer = deferred<Answer>();
    registerSale.mockReturnValue(answer.promise);
    await openCheckout();
    const passDeadline = fakeDeadline();
    await enter();
    await waitFor(() => expect(sent()).toHaveLength(1));
    await passDeadline();
    await screen.findByText(UNKNOWN);
    await act(async () => answer.resolve(registered(sent()[0]!)));
    await registeredText();
  });

  it("dejarla: recién tras el segundo sin respuesta, con aviso y el foco en seguir", async () => {
    const user = userEvent.setup();
    registerSale.mockRejectedValue(new TypeError("Failed to fetch"));
    await openCheckout();
    await enter();
    await screen.findByText(UNKNOWN);
    await press("Reintentar");
    await user.click(
      await screen.findByRole("button", { name: "Dejarla y empezar otra" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("2.400,00");
    expect(dialog).toHaveTextContent("puede haber quedado registrada");
    expect(button("Seguir con esta venta")).toHaveFocus();
    await user.click(button("Dejarla y empezar otra"));
    expect(lines()).toEqual([]);
    const [payload] = sent();
    await waitFor(async () => {
      const after = await row();
      expect(after?.cart.saleId).not.toBe(payload!.id);
      expect(after?.pending ?? null).toBeNull();
    });
  });

  it("mientras no se sabe, el lector no agrega ni confirma", async () => {
    registerSale.mockRejectedValue(new TypeError("Failed to fetch"));
    await openCheckout();
    await enter();
    await screen.findByText(UNKNOWN);
    await readerBurst(ALFAJOR);
    expect(sent()).toHaveLength(1);
    expect(
      screen.getByText(/falta saber qué pasó con esta venta/),
    ).toBeInTheDocument();
  });
});

describe("retomar al abrir", () => {
  const cart = cartOf(1, 1);
  const store = () =>
    putRaw(
      ANA,
      buildStoredCart(ANA, cart, Date.now(), null, {
        pending: payloadFor(cart),
        uncertain: true,
      }),
    );

  it("lo manda una sola vez, con su caja original", async () => {
    // Abre la base con su esquema antes de pisar la fila.
    await openCheckout();
    cleanup();
    await waitFor(async () => expect(await row()).toBeDefined());
    await store();
    expect(await hasWaitingSale(ANA)).toBe(true);
    await openScreenAgain();
    await registeredText();
    expect(sent()).toEqual([payloadFor(cart)]);
    expect(await waitForNoSale()).toBe(false);
  });

  it("sin envío no hay ninguna venta esperando", async () => {
    await openCheckout();
    cleanup();
    await putRaw(ANA, buildStoredCart(ANA, cart, Date.now(), null));
    expect(await hasWaitingSale(ANA)).toBe(false);
  });

  async function openScreenAgain() {
    const { render } = await import("@testing-library/react");
    const { SaleScreen } = await import("../sale-screen");
    const { PROPS } = await import("./support");
    return render(<SaleScreen {...PROPS} />);
  }
  async function waitForNoSale() {
    await waitFor(async () => expect(await hasWaitingSale(ANA)).toBe(false));
    return hasWaitingSale(ANA);
  }
});

describe("rechazos", () => {
  it("VT-E05 con line_no vuelve al carrito con esa línea, y se manda con el mismo id", async () => {
    registerSale.mockResolvedValueOnce(rejection("VT-E05", { line_no: 1 }));
    await openCheckout();
    await enter();
    await screen.findByText("El producto no existe o está inactivo.");
    expect(document.querySelector('[aria-current="true"]')).toHaveTextContent(
      "Alfajor",
    );
    await press("Quitar Alfajor");
    await press("Cobrar");
    await enter();
    await registeredText();
    const [first, second] = sent();
    expect(second?.id).toBe(first?.id);
    expect(second?.items).toHaveLength(1);
  });

  it("PA-E05 deja en el cobro y relee los medios", async () => {
    registerSale.mockResolvedValueOnce(rejection("PA-E05", { index: 0 }));
    const view = await openCheckout();
    await press("Crédito");
    await enter();
    await enter();
    await screen.findByText("El medio de pago no está disponible.");
    expect(router.refresh).toHaveBeenCalledOnce();
    view.redraw({ methods: METHODS.filter((m) => m.name !== "Crédito") });
    await press("Quitar Crédito");
    await press("Débito");
    await enter();
    await enter();
    await registeredText();
  });

  it("un rechazo después de un envío sin respuesta avisa que pudo entrar, y Esc no la cancela", async () => {
    registerSale
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(rejection("PA-E05", { index: 0 }));
    await openCheckout();
    await enter();
    await screen.findByText(UNKNOWN);
    await press("Reintentar");
    await screen.findByText("Esta venta puede haberse registrado");
    expect(region()).toBeInTheDocument();
    await press("Volver");
    expect(
      screen.getByText("Esta venta puede haberse registrado"),
    ).toBeInTheDocument();
    await press("Cancelar venta");
    expect(
      screen.getByText("¿Dejar esta venta sin confirmar?"),
    ).toBeInTheDocument();
  });

  it("VT-E12 dice el número y solo deja empezar otra, con otro id", async () => {
    registerSale.mockResolvedValueOnce(
      rejection("VT-E12", { sale_number: 57 }),
    );
    await openCheckout();
    await enter();
    await screen.findByText(/N\.º 57/);
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    await press("Empezar otra venta");
    expect(lines()).toEqual([]);
    const [payload] = sent();
    await waitFor(async () =>
      expect((await row())?.cart.saleId).not.toBe(payload!.id),
    );
  });
});

describe("la caja se cerró", () => {
  it("relee la caja y, con otra abierta, manda lo mismo cambiando solo la caja y solo si se toca", async () => {
    registerSale.mockResolvedValueOnce(rejection("VT-E06"));
    const view = await openCheckout();
    await enter();
    await screen.findByText(/La caja se cerró/);
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("button", { name: "Registrar en la caja nueva" }),
    ).toBeNull();
    view.redraw({ cashSessionId: OTHER_CASH_SESSION });
    expect(sent()).toHaveLength(1);
    await press("Registrar en la caja nueva");
    await registeredText();
    const [first, second] = sent();
    expect(second).toEqual({ ...first, cash_session_id: OTHER_CASH_SESSION });
  });
});
