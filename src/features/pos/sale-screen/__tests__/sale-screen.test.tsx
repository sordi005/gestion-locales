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

import { err, ok } from "@/shared/lib/result";

import {
  ANA,
  createFakeLocks,
  putRaw,
  rawRows,
  saleId,
  withProducts,
} from "../../cart-storage/__tests__/support";
import { openCart } from "../../domain/cart";
import { buildStoredCart } from "../../domain/stored-cart";
import {
  codeInput,
  createFakeCatalog,
  deferred,
  ean,
  enterCode,
  line,
  lines,
  makeCached,
  openScreen,
  readerBurst,
  setPointer,
  total,
} from "./support";

// Specs pos-sale-screen, pos-cart-storage y pos-hotkeys en la pantalla entera. Se
// simulan los límites: las Server Actions, la base compartida y la caché del catálogo.

vi.setConfig({ testTimeout: 20_000 });

type CatalogActions = typeof import("@/features/catalog/actions");
const actions = vi.hoisted(() => ({
  createProduct: vi.fn<CatalogActions["createProduct"]>(),
  findProductByBarcode: vi.fn<CatalogActions["findProductByBarcode"]>(),
  findProductById: vi.fn<CatalogActions["findProductById"]>(),
  setInitialSalePrice: vi.fn<CatalogActions["setInitialSalePrice"]>(),
}));
const {
  createProduct,
  findProductByBarcode,
  findProductById,
  setInitialSalePrice,
} = actions;
vi.mock("@/features/catalog/actions", () => actions);
vi.mock("@/features/shared-products/server", () => ({
  lookupSharedProduct: vi.fn(() => Promise.resolve({ ok: true, value: null })),
}));
const { registerSale } = vi.hoisted(() => ({ registerSale: vi.fn() }));
vi.mock("../../actions", () => ({ registerSale }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
const cache = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/features/catalog/cache", () => ({
  useCatalogCache: () => cache.current,
}));

const ALFAJOR = ean(1);
const AGUA = ean(2);
const QUESO = ean(3);
const TURRON = ean(4);
const VIEJO = ean(5);
const FIAMBRE_VIEJO = ean(7);
const UNKNOWN = ean(90);
const UNKNOWN_2 = ean(91);

let catalog = createFakeCatalog();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("indexedDB", new IDBFactory());
  setPointer(true);
  catalog = createFakeCatalog();
  catalog.set({
    [ALFAJOR]: makeCached(1, {
      name: "Alfajor triple",
      brand: "Campo Verde",
      salePriceCents: 150_000,
    }),
    [AGUA]: makeCached(2, { name: "Agua", salePriceCents: 90_000 }),
    [QUESO]: makeCached(3, {
      name: "Queso de máquina",
      unit: "kg",
      salePriceCents: 1_100_000,
    }),
    [TURRON]: makeCached(4, { name: "Turrón", salePriceCents: null }),
    [VIEJO]: makeCached(5, {
      name: "Jugo viejo",
      status: "inactive",
      salePriceCents: 100_000,
    }),
    [FIAMBRE_VIEJO]: makeCached(7, {
      name: "Salame viejo",
      unit: "kg",
      status: "inactive",
      salePriceCents: 900_000,
    }),
    [ean(6)]: makeCached(6, {
      name: "Alfajor simple",
      salePriceCents: 80_000,
    }),
  });
  cache.current = catalog;
  vi.mocked(findProductByBarcode).mockResolvedValue(ok(null));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (key: string, target: Element = document.activeElement!) =>
  act(async () => {
    fireEvent.keyDown(target, { key, code: key });
  });
const savedSaleId = async () => {
  const [row] = (await rawRows()) as { cart: { saleId: string } }[];
  return row?.cart.saleId;
};

describe("cada lectura se agrega", () => {
  it("escanear dos veces suma en la misma línea", async () => {
    await openScreen();
    await enterCode(ALFAJOR);
    await enterCode(ALFAJOR);
    expect(lines()).toEqual([line("Alfajor triple", "2", 300_000)]);
    expect(total()).toContain("3.000,00");
    expect(codeInput()).toHaveValue("");
  });

  it("3* antes del código agrega 3", async () => {
    await openScreen();
    await enterCode(`3*${ALFAJOR}`);
    expect(lines()).toEqual([line("Alfajor triple", "3", 450_000)]);
  });

  it("el lector agrega aunque el foco esté en un botón", async () => {
    await openScreen();
    act(() => button("Buscar").focus());
    await readerBurst(AGUA);
    await waitFor(() => expect(lines()).toHaveLength(1));
  });

  it("una consulta lenta no frena ni pierde la lectura siguiente", async () => {
    const slow =
      deferred<Awaited<ReturnType<CatalogActions["findProductByBarcode"]>>>();
    vi.mocked(findProductByBarcode).mockReturnValueOnce(slow.promise);
    await openScreen();
    await enterCode(UNKNOWN);
    expect(screen.getByText("Buscando el código…")).toBeInTheDocument();
    await enterCode(AGUA);
    expect(lines()).toEqual([line("Agua", "1", 90_000)]);
    await act(async () =>
      slow.resolve(ok(makeCached(7, { name: "Nuevo", salePriceCents: 5_000 }))),
    );
    expect(lines()).toEqual([
      line("Agua", "1", 90_000),
      line("Nuevo", "1", 5_000),
    ]);
    expect(screen.queryByText("Buscando el código…")).toBeNull();
  });

  it("dos desconocidos seguidos: la hoja del primero y, al cerrarla, la del segundo", async () => {
    const user = userEvent.setup();
    await openScreen();
    const answers = [UNKNOWN, UNKNOWN_2].map(() => {
      const answer =
        deferred<Awaited<ReturnType<CatalogActions["findProductByBarcode"]>>>();
      vi.mocked(findProductByBarcode).mockReturnValueOnce(answer.promise);
      return answer;
    });
    await enterCode(UNKNOWN);
    await enterCode(UNKNOWN_2);
    await act(async () => answers.forEach((a) => a.resolve(ok(null))));
    expect(screen.getByRole("dialog")).toHaveTextContent(UNKNOWN);
    expect(screen.getByRole("dialog")).not.toHaveTextContent(UNKNOWN_2);
    await user.click(button("Cancelar"));
    expect(screen.getByRole("dialog")).toHaveTextContent(UNKNOWN_2);
    await user.click(button("Cancelar"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lines()).toEqual([]);
  });

  it("si la base no contesta en 4 segundos, vale como desconocido", async () => {
    vi.mocked(findProductByBarcode).mockReturnValue(new Promise(() => {}));
    await openScreen();
    vi.useFakeTimers();
    await enterCode(UNKNOWN);
    await act(() => vi.advanceTimersByTimeAsync(3_900));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByRole("dialog")).toHaveTextContent(UNKNOWN);
  });

  it("lo que vuelve tarde de la base no entra en la venta siguiente", async () => {
    const slow =
      deferred<Awaited<ReturnType<CatalogActions["findProductByBarcode"]>>>();
    vi.mocked(findProductByBarcode).mockReturnValueOnce(slow.promise);
    const user = userEvent.setup();
    await openScreen();
    await enterCode(ALFAJOR);
    await enterCode(UNKNOWN);
    await user.click(button("Cancelar venta"));
    await user.click(button("Sí, cancelar la venta"));
    await act(async () =>
      slow.resolve(ok(makeCached(7, { name: "Nuevo", salePriceCents: 5_000 }))),
    );
    expect(lines()).toEqual([]);
  });

  it("con un diálogo abierto el lector no agrega productos", async () => {
    await openScreen();
    await press("F8");
    await readerBurst(AGUA);
    expect(lines()).toEqual([]);
  });
});

describe("código desconocido", () => {
  it("lo carga y entra con la cantidad del N*", async () => {
    const user = userEvent.setup();
    vi.mocked(createProduct).mockResolvedValue(
      ok({
        product: makeCached(8, { name: "Encendedor", salePriceCents: 90_000 }),
        warnings: [],
      }) as Awaited<ReturnType<CatalogActions["createProduct"]>>,
    );
    await openScreen();
    await enterCode(`3*${UNKNOWN}`);
    fireEvent.change(await screen.findByLabelText("Nombre"), {
      target: { value: "Encendedor" },
    });
    fireEvent.change(screen.getByLabelText("Precio"), {
      target: { value: "900" },
    });
    await user.click(button("Guardar"));
    await waitFor(() =>
      expect(lines()).toEqual([line("Encendedor", "3", 270_000)]),
    );
  });

  it("como ítem manual conserva la cantidad y no crea ningún producto", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(`2*${UNKNOWN}`);
    await user.click(
      await screen.findByRole("button", { name: "Vender como ítem manual" }),
    );
    fireEvent.change(screen.getByLabelText("Descripción"), {
      target: { value: "Encendedor" },
    });
    fireEvent.change(screen.getByLabelText("Importe de cada uno"), {
      target: { value: "800" },
    });
    await user.click(button("Agregar"));
    expect(lines()).toEqual([line("Encendedor", "2", 160_000)]);
    expect(createProduct).not.toHaveBeenCalled();
  });
});

describe("producto sin precio", () => {
  async function typePrice(value: string) {
    fireEvent.change(await screen.findByLabelText("Precio"), {
      target: { value },
    });
    await userEvent.setup().click(button("Guardar"));
  }

  it("se guarda y entra; otra lectura no lo vuelve a pedir", async () => {
    vi.mocked(setInitialSalePrice).mockResolvedValue(
      ok({
        product: makeCached(4, { name: "Turrón", salePriceCents: 120_000 }),
      }),
    );
    await openScreen();
    await enterCode(TURRON);
    await typePrice("1200");
    await waitFor(() =>
      expect(lines()).toEqual([line("Turrón", "1", 120_000)]),
    );
    await enterCode(TURRON);
    expect(lines()).toEqual([line("Turrón", "2", 240_000)]);
  });

  it("si no se pudo guardar, se vende igual y avisa", async () => {
    vi.mocked(setInitialSalePrice).mockRejectedValue(new Error("offline"));
    await openScreen();
    await enterCode(TURRON);
    await typePrice("1200");
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: /Vender igual/ }));
    expect(lines()).toEqual([line("Turrón", "1", 120_000)]);
    expect(
      screen.getByText("Turrón se vende a ese precio, pero no quedó guardado."),
    ).toBeInTheDocument();
  });

  it("si otra persona llegó antes, entra con ese precio y avisa", async () => {
    vi.mocked(setInitialSalePrice).mockResolvedValue(
      err({
        code: "CA-E08",
        message: "Otra persona ya le puso precio.",
      }) as Awaited<ReturnType<CatalogActions["setInitialSalePrice"]>>,
    );
    vi.mocked(findProductById).mockResolvedValue(
      ok(makeCached(4, { name: "Turrón", salePriceCents: 130_000 })),
    );
    await openScreen();
    await enterCode(TURRON);
    await typePrice("1200");
    await waitFor(() =>
      expect(lines()).toEqual([line("Turrón", "1", 130_000)]),
    );
    expect(
      screen.getByText("Otra persona ya le había puesto precio a Turrón."),
    ).toBeInTheDocument();
  });
});

describe("producto desactivado", () => {
  it("avisa y lo vende como ítem manual con el nombre y el precio puestos", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(VIEJO);
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "Jugo viejo está desactivado",
    );
    await user.click(button("Vender como ítem manual"));
    expect(screen.getByLabelText("Descripción")).toHaveValue("Jugo viejo");
    expect(screen.getByLabelText("Importe")).toHaveValue("1.000,00");
    await user.click(button("Agregar"));
    expect(lines()).toEqual([line("Jugo viejo", "1", 100_000)]);
  });
});

describe("producto desactivado por peso", () => {
  it("deja el importe vacío: el del catálogo es del kilo entero", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(FIAMBRE_VIEJO);
    await user.click(button("Vender como ítem manual"));
    expect(screen.getByLabelText("Descripción")).toHaveValue("Salame viejo");
    expect(screen.getByLabelText("Importe")).toHaveValue("");
    await user.click(button("Agregar"));
    expect(
      screen.getByText("Escribí un importe mayor a $ 0."),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText("Importe"), "2500");
    await user.click(button("Agregar"));
    expect(lines()).toEqual([line("Salame viejo", "1", 250_000)]);
  });
});

describe("búsqueda", () => {
  const searchBox = () => screen.getByLabelText("Nombre o código");

  it("F2, escribir, bajar una vez y Enter agrega el segundo", async () => {
    await openScreen();
    await press("F2");
    expect(searchBox()).toHaveFocus();
    fireEvent.change(searchBox(), { target: { value: "alfajor" } });
    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent("Campo Verde");
    await press("ArrowDown");
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    await press("Enter");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lines()).toEqual([line("Alfajor simple", "1", 80_000)]);
  });

  it("Enter usa el texto del momento, no la lista dibujada", async () => {
    await openScreen();
    await press("F2");
    fireEvent.change(searchBox(), { target: { value: "alfajor" } });
    await screen.findAllByRole("option");
    await act(async () => {
      fireEvent.change(searchBox(), { target: { value: AGUA } });
      fireEvent.keyDown(searchBox(), { key: "Enter" });
    });
    expect(lines()).toEqual([line("Agua", "1", 90_000)]);
  });

  it("el lector encima de un texto ya escrito agrega el producto del código", async () => {
    await openScreen();
    await press("F2");
    fireEvent.change(searchBox(), { target: { value: "alfa" } });
    await readerBurst(AGUA);
    expect(lines()).toEqual([line("Agua", "1", 90_000)]);
  });

  it("tocar un resultado lo agrega", async () => {
    const user = userEvent.setup();
    await openScreen();
    await user.click(button("Buscar"));
    fireEvent.change(searchBox(), { target: { value: "agua" } });
    await user.click(await screen.findByRole("option"));
    expect(lines()).toEqual([line("Agua", "1", 90_000)]);
  });

  it("sin resultados lo dice, Enter no agrega nada y ofrece el ítem manual", async () => {
    const user = userEvent.setup();
    await openScreen();
    await press("F2");
    fireEvent.change(searchBox(), { target: { value: "zapato" } });
    expect(
      await screen.findByText("No encontramos productos con ese nombre."),
    ).toBeInTheDocument();
    await press("Enter", searchBox());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Ítem manual",
      }),
    );
    expect(screen.getByLabelText("Descripción")).toBeInTheDocument();
  });
});

describe("peso y cantidad", () => {
  const weight = () => screen.getByLabelText("Peso en kilos");

  it("muestra los gramos y el total mientras se escribe, y entra con ese total", async () => {
    await openScreen();
    await enterCode(QUESO);
    fireEvent.change(weight(), { target: { value: "0,250" } });
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("250 g");
    expect(dialog).toHaveTextContent("2.750,00");
    await userEvent.setup().click(button("Agregar"));
    expect(lines()).toEqual([line("Queso de máquina", "0,25 kg", 275_000)]);
  });

  it("de 20 kg para arriba pregunta; corregir vuelve al campo", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(QUESO);
    fireEvent.change(weight(), { target: { value: "250" } });
    await user.click(button("Agregar"));
    expect(lines()).toEqual([]);
    expect(screen.getByRole("dialog")).toHaveTextContent("¿Son 250 kg?");
    await user.click(button("Corregir"));
    expect(weight()).toHaveValue("250");
    await user.click(button("Agregar"));
    await user.click(button("Sí, son 250 kg"));
    expect(lines()).toEqual([line("Queso de máquina", "250 kg", 275_000_000)]);
  });

  it("un peso inválido no agrega y dice qué corregir", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(QUESO);
    await user.click(button("Agregar"));
    expect(weight()).toHaveAccessibleDescription(
      /Escribí el peso en kilos, por ejemplo 0,250\./,
    );
    expect(lines()).toEqual([]);
  });

  it("la ráfaga del lector no queda como peso ni envía el formulario", async () => {
    await openScreen();
    await enterCode(QUESO);
    fireEvent.change(weight(), { target: { value: "0,3" } });
    act(() => weight().focus());
    await readerBurst(AGUA);
    expect(weight()).toHaveValue("0,3");
    expect(lines()).toEqual([]);
  });

  it("escribir la cantidad de una línea la cambia", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(ALFAJOR);
    await user.click(button(/cambiar la cantidad de Alfajor triple/));
    expect(screen.getByLabelText("Cantidad")).toHaveValue("1");
    fireEvent.change(screen.getByLabelText("Cantidad"), {
      target: { value: "12" },
    });
    await user.click(button("Guardar"));
    expect(lines()).toEqual([line("Alfajor triple", "12", 1_800_000)]);
  });

  it("+ en una línea por peso abre la edición con el peso que tenía", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(QUESO);
    fireEvent.change(weight(), { target: { value: "0,25" } });
    await user.click(button("Agregar"));
    await user.click(button("Sumar a Queso de máquina"));
    expect(weight()).toHaveValue("0,25");
  });
});

describe("ítem manual", () => {
  it("pide descripción e importe; dos iguales son dos líneas", async () => {
    const user = userEvent.setup();
    await openScreen();
    await user.click(button("Ítem manual"));
    await user.click(button("Agregar"));
    expect(screen.getByLabelText("Descripción")).toHaveAccessibleDescription(
      "Escribí qué es.",
    );
    expect(screen.getByLabelText("Importe")).toHaveAccessibleDescription(
      "Escribí un importe mayor a $ 0.",
    );
    for (let i = 0; i < 2; i++) {
      if (i === 1) await user.click(button("Ítem manual"));
      fireEvent.change(screen.getByLabelText("Descripción"), {
        target: { value: "Fotocopias" },
      });
      fireEvent.change(screen.getByLabelText("Importe"), {
        target: { value: "300" },
      });
      await user.click(button("Agregar"));
    }
    expect(lines()).toEqual([
      line("Fotocopias", "1", 30_000),
      line("Fotocopias", "1", 30_000),
    ]);
  });

  it("la ráfaga del lector no cambia el importe ni cierra el diálogo", async () => {
    await openScreen();
    await press("F8");
    const amount = screen.getByLabelText("Importe");
    fireEvent.change(amount, { target: { value: "300" } });
    act(() => amount.focus());
    await readerBurst(AGUA);
    expect(amount).toHaveValue("300");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("cambiar y quitar líneas", () => {
  it("+ y − cambian la cantidad; la última unidad pregunta: Enter la quita, Esc la deja", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(ALFAJOR);
    await user.click(button("Sumar a Alfajor triple"));
    expect(lines()).toEqual([line("Alfajor triple", "2", 300_000)]);
    await user.click(button("Restar a Alfajor triple"));
    await user.click(button("Restar a Alfajor triple"));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "¿Quitar Alfajor triple de la venta?",
    );
    await user.keyboard("{Escape}");
    expect(lines()).toHaveLength(1);
    await user.click(button("Restar a Alfajor triple"));
    await user.keyboard("{Enter}");
    expect(lines()).toEqual([]);
  });

  it("el lector no confirma quitar una línea", async () => {
    const user = userEvent.setup();
    await openScreen();
    await enterCode(ALFAJOR);
    await user.click(button("Restar a Alfajor triple"));
    await readerBurst(AGUA);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("quitar no pregunta y avisa qué se quitó; el aviso se va solo", async () => {
    await openScreen();
    await enterCode(ALFAJOR);
    vi.useFakeTimers();
    fireEvent.click(button("Quitar Alfajor triple"));
    expect(lines()).toEqual([]);
    expect(screen.getByText("Se quitó Alfajor triple.")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(8_000));
    expect(screen.queryByText("Se quitó Alfajor triple.")).toBeNull();
  });

  it("el precio de la línea no cambia con el catálogo", async () => {
    const { redraw } = await openScreen();
    await enterCode(ALFAJOR);
    catalog.set({
      [ALFAJOR]: makeCached(1, {
        name: "Alfajor triple",
        salePriceCents: 160_000,
      }),
    });
    redraw();
    await enterCode(ALFAJOR);
    expect(lines()).toEqual([line("Alfajor triple", "2", 300_000)]);
  });
});

describe("cobrar y cancelar", () => {
  it("sin productos el botón está deshabilitado y F9 dice por qué; con productos abre el cobro", async () => {
    const user = userEvent.setup();
    await openScreen();
    expect(button("Cobrar")).toBeDisabled();
    await press("F9");
    expect(
      screen.getByText("La venta no tiene productos."),
    ).toBeInTheDocument();
    await enterCode(ALFAJOR);
    await user.click(button("Cobrar"));
    expect(screen.getByRole("region", { name: "Cobro" })).toHaveFocus();
    expect(lines()).toHaveLength(1);
    expect(registerSale).not.toHaveBeenCalled();
  });

  it("cancelar pregunta con el foco en seguir; al confirmar queda vacía con otro id", async () => {
    const user = userEvent.setup();
    await openScreen();
    await press("Escape");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await enterCode(ALFAJOR);
    const before = await savedSaleId();
    await press("Escape");
    expect(button("Seguir con la venta")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(lines()).toHaveLength(1);
    await press("Escape");
    await user.click(button("Sí, cancelar la venta"));
    expect(lines()).toEqual([]);
    await waitFor(async () => {
      const after = await savedSaleId();
      expect(after).toBeDefined();
      expect(after).not.toBe(before);
    });
  });
});

describe("carrito guardado", () => {
  it("al volver a abrir está la misma venta, con el mismo id", async () => {
    const first = await openScreen();
    await enterCode(ALFAJOR);
    await waitFor(async () => {
      const [row] = (await rawRows()) as { cart: { lines: unknown[] } }[];
      expect(row?.cart.lines).toHaveLength(1);
    });
    const id = await savedSaleId();
    first.unmount();
    await openScreen();
    expect(lines()).toEqual([line("Alfajor triple", "1", 150_000)]);
    expect(await savedSaleId()).toBe(id);
  });

  it("mientras se lee muestra un esqueleto, sin campo de código", async () => {
    const opening = openScreen();
    expect(screen.getByText("Cargando la venta…")).toBeInTheDocument();
    expect(screen.queryByLabelText("Código de barras")).toBeNull();
    await opening;
  });

  it("una venta de hace rato dice la hora; empezar de nuevo la vacía", async () => {
    const { unmount } = await openScreen();
    unmount();
    const cart = withProducts(openCart(saleId(1)), 2);
    const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
    await putRaw(ANA, buildStoredCart(ANA, cart, twoHoursAgo, null));
    await openScreen();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(/\d{2}:\d{2}/);
    await userEvent.setup().click(button("Empezar de nuevo"));
    expect(lines()).toEqual([]);
  });

  it("si no se puede guardar, se vende igual y se avisa", async () => {
    vi.stubGlobal("indexedDB", {
      open: () => {
        throw new Error("sin almacenamiento");
      },
    });
    await openScreen();
    await enterCode(ALFAJOR);
    expect(lines()).toHaveLength(1);
    expect(
      screen.getByText("Si cerrás esta pantalla, se pierde la venta."),
    ).toBeInTheDocument();
  });

  it("en otra pestaña no acepta lecturas; 'Usar acá' trae la venta", async () => {
    vi.stubGlobal("navigator", {
      ...window.navigator,
      onLine: true,
      userAgent: "test",
      locks: createFakeLocks(),
    });
    const first = await openScreen();
    await enterCode(ALFAJOR);
    const { render } = await import("@testing-library/react");
    const { SaleScreen } = await import("../sale-screen");
    const { PROPS } = await import("./support");
    render(<SaleScreen {...PROPS} />);
    const takeOver = await screen.findByRole("button", { name: "Usar acá" });
    expect(
      screen.getByText("La venta está abierta en otra pestaña."),
    ).toBeInTheDocument();
    await userEvent.setup().click(takeOver);
    // Una sola de las dos tiene la venta; la primera pasó a "en otra pestaña".
    await waitFor(() =>
      expect(
        within(first.container).queryByLabelText("Código de barras"),
      ).toBeNull(),
    );
    await waitFor(() => expect(lines()).toHaveLength(1));
  });
});

describe("conexión y sesión", () => {
  it("en línea lo dice; sin red avisa y se sigue vendiendo", async () => {
    await openScreen();
    expect(screen.getByText("En línea")).toBeInTheDocument();
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(
      screen.getByText("Sin conexión: podés armar la venta"),
    ).toBeInTheDocument();
    await enterCode(ALFAJOR);
    expect(lines()).toHaveLength(1);
  });

  it("si la última sincronización falló también dice sin conexión", async () => {
    catalog.status = "stale";
    await openScreen();
    expect(screen.getByText(/^Sin conexión/)).toBeInTheDocument();
  });

  it("sesión vencida: la venta queda guardada y se puede ingresar y volver", async () => {
    catalog.status = "unauthenticated";
    await openScreen();
    expect(
      screen.getByText(/Tu sesión venció\. La venta queda guardada/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ingresar" })).toHaveAttribute(
      "href",
      `/login?next=${encodeURIComponent(`/l/${ANA.locationId}/vender`)}`,
    );
  });

  it("sin acceso al local: lo dice y no acepta lecturas", async () => {
    catalog.status = "no-access";
    await openScreen();
    expect(
      screen.getByText("Ya no tenés acceso a este local"),
    ).toBeInTheDocument();
    expect(codeInput()).toBeDisabled();
    expect(button("Buscar")).toBeDisabled();
    await readerBurst(ALFAJOR);
    expect(lines()).toEqual([]);
  });

  it("dice desde qué hora está abierta la caja, en la hora del local", async () => {
    await openScreen();
    expect(screen.getByText(/Caja abierta desde.*08:15/)).toBeInTheDocument();
  });
});

describe("teclado y foco", () => {
  it("con el foco en el código, + suma a la línea seleccionada y no se escribe", async () => {
    await openScreen();
    await enterCode(ALFAJOR);
    await enterCode(AGUA);
    expect(codeInput()).toHaveFocus();
    await press("ArrowUp");
    await press("+");
    expect(lines()).toEqual([
      line("Alfajor triple", "2", 300_000),
      line("Agua", "1", 90_000),
    ]);
  });

  it("Supr quita la línea solo si el campo está vacío", async () => {
    await openScreen();
    await enterCode(ALFAJOR);
    fireEvent.change(codeInput(), { target: { value: "77" } });
    await press("Delete");
    expect(lines()).toHaveLength(1);
    fireEvent.change(codeInput(), { target: { value: "" } });
    await press("Delete");
    expect(lines()).toEqual([]);
  });

  it("? muestra los atajos que funcionan, sin F4", async () => {
    await openScreen();
    await press("?");
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("F9");
    expect(dialog).toHaveTextContent("Agregar un producto por código");
    expect(dialog).not.toHaveTextContent("F4");
  });

  it("el foco vuelve al campo después de cada acción y de cada diálogo", async () => {
    const user = userEvent.setup();
    await openScreen();
    expect(codeInput()).toHaveFocus();
    await enterCode(ALFAJOR);
    await user.click(button("Sumar a Alfajor triple"));
    expect(codeInput()).toHaveFocus();
    await user.click(button("Buscar"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(codeInput()).toHaveFocus());
  });

  it("con el dedo el campo nunca toma el foco solo", async () => {
    setPointer(false);
    const user = userEvent.setup();
    await openScreen();
    expect(codeInput()).not.toHaveFocus();
    await user.click(button("Buscar"));
    fireEvent.change(screen.getByLabelText("Nombre o código"), {
      target: { value: "agua" },
    });
    await user.click(await screen.findByRole("option"));
    expect(lines()).toHaveLength(1);
    expect(codeInput()).not.toHaveFocus();
  });
});
