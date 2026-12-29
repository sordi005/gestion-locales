import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { isUuidV7 } from "@/shared/lib/ids";
import { domainError, err, ok } from "@/shared/lib/result";
import type { DomainErrorCode } from "@/shared/lib/result";

import * as actions from "../../actions";
import type { LiveCash, MovementView } from "../../domain/live-cash";
import type { CashScreen } from "../../queries";
import { CashView } from "../cash-view";

// La pantalla de caja (C-22). Se simulan las acciones y la navegación; lo demás es real.

vi.mock("../../actions", () => ({
  openCashSession: vi.fn(),
  registerCashMovement: vi.fn(),
  voidCashMovement: vi.fn(),
  createCashSupplier: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const LOCATION = "loc-1";
const SELL = "/l/loc-1/vender";
const fail = (code: DomainErrorCode, field?: string) =>
  err(domainError(code, field === undefined ? undefined : { field }));

type ClosedScreen = Extract<CashScreen, { status: "closed" }>;
const CLOSED: ClosedScreen = {
  status: "closed",
  writable: true,
  updatedAtLabel: "11:32",
  lastClose: {
    closedAtLabel: "ayer 23:05",
    closeKind: "counted",
    countedCashCents: 1_800_000,
  },
};

const EXPENSE: MovementView = {
  id: "v1",
  type: "expense",
  status: "registered",
  amountCents: 150_000,
  description: "Artículos de limpieza",
  supplierName: null,
  occurredAtLabel: "hoy 09:00",
  authorName: "Beto",
  voidReason: null,
  voidedByName: null,
};

const COMMON = {
  sessionId: "00000000-0000-4000-e300-000000000101",
  openedAtLabel: "hoy 08:10",
  openedByName: "Ana",
  openingFloatCents: 2_000_000,
  openingDifferenceCents: null,
  forgotten: false,
  otherMethods: [
    { id: "m2", name: "Mercado Pago", amountCents: 400_000 },
    { id: "m3", name: "Débito", amountCents: 220_000 },
  ],
  movements: [EXPENSE],
};
const OWNER_LIVE: LiveCash = {
  ...COMMON,
  canVoid: true,
  cash: "visible",
  breakdown: {
    cashSalesCents: 750_000,
    depositsCents: 200_000,
    expensesCents: 150_000,
    supplierPaymentsCents: 1_000_000,
    withdrawalsCents: 500_000,
    refundsCents: 0,
    expectedCashCents: 1_300_000,
  },
  totalSoldCents: 1_370_000,
};
const EMPLOYEE_LIVE: LiveCash = { ...COMMON, canVoid: false, cash: "hidden" };

const openScreen = (
  live: LiveCash = EMPLOYEE_LIVE,
  over: Partial<Extract<CashScreen, { status: "open" }>> = {},
): CashScreen => ({
  status: "open",
  writable: true,
  updatedAtLabel: "11:32",
  live,
  suppliers: [
    { id: "p1", name: "Arcor" },
    { id: "p2", name: "Distribuidora Sur" },
  ],
  ...over,
});

type Props = Partial<React.ComponentProps<typeof CashView>>;
const view = (screenData: CashScreen, props: Props = {}) => (
  <CashView
    locationId={LOCATION}
    screen={screenData}
    returnTo={null}
    sellHref={null}
    {...props}
  />
);

const text = () => (document.body.textContent ?? "").replaceAll("\u00a0", " ");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const amount = () => screen.getByLabelText<HTMLInputElement>(/monto/i);

const network = vi.fn<typeof fetch>();
const online = () => network.mockResolvedValue(new Response(null));
const offline = () => network.mockRejectedValue(new TypeError("sin red"));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", network);
  online();
});

describe("abrir la caja", () => {
  it("propone lo contado en el último cierre y dice de cuál sale", () => {
    render(view(CLOSED));
    expect(amount()).toHaveValue("18.000,00");
    expect(text()).toContain("ayer 23:05");
    expect(text()).toContain("$ 18.000,00");
    expect(text()).not.toMatch(/más que|menos que/);
  });

  it.each([
    ["20000", "Hay $ 2.000,00 más que en el último cierre"],
    ["17500", "Hay $ 500,00 menos que en el último cierre"],
  ])(
    "con %s muestra la diferencia y deja abrir igual",
    async (typed, message) => {
      vi.mocked(actions.openCashSession).mockResolvedValue(
        ok({ status: "opened" }),
      );
      render(view(CLOSED));
      await userEvent.clear(amount());
      await userEvent.type(amount(), typed);
      expect(text()).toContain(message);

      await userEvent.keyboard("{Enter}");
      expect(actions.openCashSession).toHaveBeenCalledExactlyOnceWith(
        LOCATION,
        {
          openingFloatCents: Number(typed) * 100,
        },
      );
    },
  );

  it.each([
    ["primera vez", null],
    [
      "cierre forzado",
      { closedAtLabel: "x", closeKind: "forced", countedCashCents: null },
    ],
  ] as const)(
    "%s: vacío, sin diferencia, y exige un monto",
    async (_l, lastClose) => {
      render(view({ ...CLOSED, lastClose }));
      expect(amount()).toHaveValue("");
      await userEvent.click(button("Abrir la caja"));
      expect(actions.openCashSession).not.toHaveBeenCalled();
      expect(amount()).toBeInvalid();

      vi.mocked(actions.openCashSession).mockResolvedValue(
        ok({ status: "opened" }),
      );
      await userEvent.type(amount(), "0");
      expect(text()).not.toMatch(/más que|menos que/);
      await userEvent.click(button("Abrir la caja"));
      expect(actions.openCashSession).toHaveBeenCalledWith(LOCATION, {
        openingFloatCents: 0,
      });
    },
  );

  it("viniendo de vender, vuelve a la venta sin dejar el formulario atrás", async () => {
    vi.mocked(actions.openCashSession).mockResolvedValue(
      ok({ status: "opened" }),
    );
    render(view(CLOSED, { returnTo: "vender", sellHref: SELL }));
    await userEvent.click(button("Abrir la caja"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(SELL));
  });

  it.each([
    ["sin `volver`", { returnTo: null, sellHref: SELL }],
    ["con Vender sin construir", { returnTo: "vender", sellHref: null }],
  ] as const)("%s se queda en la caja", async (_label, props) => {
    vi.mocked(actions.openCashSession).mockResolvedValue(
      ok({ status: "opened" }),
    );
    const { rerender } = render(view(CLOSED, props));
    await userEvent.click(button("Abrir la caja"));
    rerender(view(openScreen(), props));

    expect(router.replace).not.toHaveBeenCalled();
    const link = screen.queryByRole("link", { name: "Ir a vender" });
    if (props.sellHref === null) expect(link).toBeNull();
    else expect(link).toHaveAttribute("href", SELL);
  });

  it("si otro la abrió antes, no salta: dice quién y con cuánto", async () => {
    vi.mocked(actions.openCashSession).mockResolvedValue(
      ok({
        status: "already_open",
        openedByName: "Ana",
        openingFloatCents: 2_000_000,
        forgotten: false,
      }),
    );
    const props = { returnTo: "vender", sellHref: SELL } as const;
    const { rerender } = render(view(CLOSED, props));
    await userEvent.click(button("Abrir la caja"));
    rerender(view(openScreen(), props));

    expect(router.replace).not.toHaveBeenCalled();
    expect(text()).toContain("Ana ya abrió la caja con $ 20.000,00");
    expect(text()).toContain("no se guardó");
    expect(screen.getByRole("link", { name: "Ir a vender" })).toBeVisible();
  });

  it.each([
    ["contesta CJ-E10", () => Promise.resolve(fail("CJ-E10"))],
    ["la red corta", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])(
    "si %s, no afirma que falló y ofrece reintentar",
    async (_label, answer) => {
      vi.mocked(actions.openCashSession).mockImplementationOnce(answer);
      render(view(CLOSED));
      await userEvent.click(button("Abrir la caja"));
      expect(
        await screen.findByText(/No pudimos confirmar si se guardó/),
      ).toBeVisible();

      vi.mocked(actions.openCashSession).mockResolvedValue(
        ok({ status: "opened" }),
      );
      await userEvent.click(button("Reintentar"));
      expect(actions.openCashSession).toHaveBeenCalledTimes(2);
    },
  );

  it("CJ-E03 se marca en el campo", async () => {
    vi.mocked(actions.openCashSession).mockResolvedValue(fail("CJ-E03"));
    render(view(CLOSED));
    await userEvent.click(button("Abrir la caja"));
    await waitFor(() => expect(amount()).toBeInvalid());
  });

  it("suspendido o sin caja activa: sin formulario", () => {
    const { rerender } = render(view({ ...CLOSED, writable: false }));
    expect(screen.queryByRole("textbox")).toBeNull();
    rerender(
      view({ status: "no_register", writable: true, updatedAtLabel: "11:32" }),
    );
    expect(screen.queryByRole("button", { name: "Abrir la caja" })).toBeNull();
    expect(text()).toContain("no tiene ninguna caja activa");
  });
});

describe("caja en vivo", () => {
  it("el owner ve cuánto debería haber y cómo se llega", () => {
    render(view(openScreen(OWNER_LIVE)));
    for (const expected of [
      "Ana",
      "hoy 08:10",
      "$ 13.000,00",
      "$ 7.500,00",
      "$ 13.700,00",
      "$ 4.000,00",
      "$ 2.200,00",
    ]) {
      expect(text()).toContain(expected);
    }
    expect(text()).not.toContain("se ve al cerrar la caja");
  });

  it("el employee ve los otros medios y que el efectivo se ve al cerrar", () => {
    render(view(openScreen()));
    expect(text()).toContain("Mercado Pago$ 4.000,00");
    expect(text()).toContain("Lo vendido en efectivo se ve al cerrar la caja");
    expect(text()).not.toMatch(/debería haber|total vendido/i);
    expect(screen.queryByRole("button", { name: /anular/i })).toBeNull();
    expect(text()).toContain("pedile al dueño o al encargado que lo anule");
  });

  it("sin otros medios no afirma si hubo ventas", () => {
    render(view(openScreen({ ...EMPLOYEE_LIVE, otherMethods: [] })));
    expect(text()).toContain("No hay cobros con otros medios");
    expect(text()).not.toMatch(/no hubo ventas|sin ventas/i);
  });

  it("sin nombre dice 'otra persona' y muestra la diferencia entre turnos", () => {
    render(
      view(
        openScreen({
          ...EMPLOYEE_LIVE,
          openedByName: null,
          openingDifferenceCents: -50_000,
        }),
      ),
    );
    expect(text()).toContain("otra persona");
    expect(text()).toContain("$ 500,00 menos que en el último cierre");
  });

  it("olvidada: avisa, deja cargar movimientos y no ofrece cerrar", () => {
    render(
      view(
        openScreen({
          ...EMPLOYEE_LIVE,
          forgotten: true,
          openedAtLabel: "18/12 08:10",
        }),
      ),
    );
    const notice = screen.getByRole("alert");
    expect(notice).toHaveTextContent("18/12 08:10");
    expect(notice).toHaveTextContent("Ana");
    expect(notice).toHaveTextContent(/contarla y cerrarla/);
    expect(notice).toHaveTextContent(/seguir vendiendo/);
    for (const name of ["Gasto", "Pago a proveedor", "Retiro", "Aporte"]) {
      expect(button(name)).toBeEnabled();
    }
    expect(
      screen.queryByRole("button", { name: /cerrar la caja/i }),
    ).toBeNull();
  });

  it("un anulado queda a la vista, tachado, con motivo y quién", () => {
    render(
      view(
        openScreen({
          ...OWNER_LIVE,
          movements: [
            {
              ...EXPENSE,
              status: "voided",
              voidReason: "Cargado dos veces",
              voidedByName: "Ana",
            },
          ],
        }),
      ),
    );
    const item = within(screen.getByRole("list", { name: "Movimientos" }));
    expect(item.getByText("−$ 1.500,00").closest("del")).not.toBeNull();
    expect(item.getByText(/Cargado dos veces/)).toHaveTextContent("Ana");
    expect(item.queryByRole("button")).toBeNull();
  });

  it("una devolución no ofrece anular acá", () => {
    render(
      view(
        openScreen({
          ...OWNER_LIVE,
          movements: [{ ...EXPENSE, type: "refund" }],
        }),
      ),
    );
    expect(screen.queryByRole("button", { name: /anular/i })).toBeNull();
  });

  it("suspendido: todo a la vista y nada para tocar", () => {
    render(
      view(openScreen({ ...OWNER_LIVE, canVoid: false }, { writable: false })),
    );
    expect(text()).toContain("$ 13.000,00");
    expect(screen.queryByRole("button", { name: "Gasto" })).toBeNull();
    expect(text()).not.toContain("pedile al dueño");
  });
});

describe("cargar un movimiento", () => {
  const sheet = () => screen.getByRole("dialog");
  const sent = (call = 0) =>
    vi.mocked(actions.registerCashMovement).mock.calls[call]![1];

  it("gasto: foco en el monto, Enter confirma, se cierra y el foco vuelve", async () => {
    vi.mocked(actions.registerCashMovement).mockResolvedValue(ok({ id: "x" }));
    render(view(openScreen()));
    await userEvent.click(button("Gasto"));
    expect(amount()).toHaveFocus();
    await userEvent.type(amount(), "1500");
    await userEvent.type(
      screen.getByLabelText(/en qué se gastó/i),
      "Pan{Enter}",
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent()).toEqual({
      id: expect.any(String),
      sessionId: COMMON.sessionId,
      type: "expense",
      amountCents: 150_000,
      description: "Pan",
      supplierId: null,
    });
    expect(isUuidV7(sent().id)).toBe(true);
    await waitFor(() => expect(button("Gasto")).toHaveFocus());
    expect(text()).not.toMatch(/no alcanza|supera/i);
  });

  it("marca lo que falta y no envía nada", async () => {
    render(view(openScreen()));
    await userEvent.click(button("Gasto"));
    await userEvent.type(amount(), "0");
    await userEvent.type(screen.getByLabelText(/en qué se gastó/i), "   ");
    await userEvent.click(button("Guardar"));
    expect(amount()).toBeInvalid();
    expect(screen.getByLabelText(/en qué se gastó/i)).toBeInvalid();
    expect(actions.registerCashMovement).not.toHaveBeenCalled();
  });

  it("aporte: descripción opcional y el recordatorio del fiado", async () => {
    vi.mocked(actions.registerCashMovement).mockResolvedValue(ok({ id: "x" }));
    render(view(openScreen()));
    await userEvent.click(button("Aporte"));
    expect(sheet()).toHaveTextContent("Pago de fiado");
    await userEvent.type(amount(), "2000");
    await userEvent.click(button("Guardar"));
    expect(sent()).toMatchObject({ type: "deposit", description: null });
  });

  it("cada apertura de la hoja es otro movimiento", async () => {
    vi.mocked(actions.registerCashMovement).mockResolvedValue(ok({ id: "x" }));
    render(view(openScreen()));
    for (let i = 0; i < 2; i++) {
      await userEvent.click(button("Retiro"));
      expect(amount()).toHaveValue("");
      await userEvent.type(amount(), "10{Enter}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(sent(0).id).not.toBe(sent(1).id);
  });

  it("un doble toque envía una sola vez y no se puede cerrar en el medio", async () => {
    let finish: (
      value: Awaited<ReturnType<typeof actions.registerCashMovement>>,
    ) => void = () => {};
    vi.mocked(actions.registerCashMovement).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    render(view(openScreen()));
    await userEvent.click(button("Retiro"));
    await userEvent.type(amount(), "10");
    await userEvent.dblClick(button("Guardar"));
    await userEvent.keyboard("{Escape}");
    expect(actions.registerCashMovement).toHaveBeenCalledOnce();
    expect(sheet()).toBeVisible();
    await act(async () => finish(ok({ id: "x" })));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("CJ-E10 bloquea los datos y reintenta exactamente lo mismo", async () => {
    vi.mocked(actions.registerCashMovement)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(ok({ id: "x" }));
    render(view(openScreen()));
    await userEvent.click(button("Gasto"));
    await userEvent.type(amount(), "5000");
    await userEvent.type(
      screen.getByLabelText(/en qué se gastó/i),
      "Pan{Enter}",
    );

    expect(
      await screen.findByText(/No pudimos confirmar si se guardó/),
    ).toBeVisible();
    expect(amount()).toBeDisabled();
    expect(screen.getByLabelText(/en qué se gastó/i)).toBeDisabled();
    expect(button("Cerrar y ver los movimientos")).toBeVisible();

    await userEvent.click(button("Reintentar"));
    expect(sent(1)).toEqual(sent(0));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("'Cerrar y ver los movimientos' cierra y vuelve a pedir los datos", async () => {
    vi.mocked(actions.registerCashMovement).mockResolvedValue(fail("CJ-E10"));
    render(view(openScreen()));
    await userEvent.click(button("Retiro"));
    await userEvent.type(amount(), "10{Enter}");
    await userEvent.click(
      await screen.findByRole("button", { name: /ver los movimientos/ }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.refresh).toHaveBeenCalled();
    expect(text()).toContain("Fijate en la lista antes de cargarlo otra vez");
  });

  it("sin red no se puede cerrar un movimiento sin confirmar: se conserva el reintento", async () => {
    vi.mocked(actions.registerCashMovement).mockRejectedValueOnce(
      new TypeError("x"),
    );
    offline();
    render(view(openScreen()));
    await userEvent.click(button("Retiro"));
    await userEvent.type(amount(), "10{Enter}");
    await userEvent.click(
      await screen.findByRole("button", { name: /ver los movimientos/ }),
    );
    expect(await within(sheet()).findByText(/Sin conexión/)).toBeVisible();

    vi.mocked(actions.registerCashMovement).mockResolvedValue(ok({ id: "x" }));
    expect(text()).toContain("los datos pueden estar viejos");
    await userEvent.click(button("Reintentar"));
    expect(sent(1)).toEqual(sent(0));
    // Guardar bien demuestra que volvió la red.
    await waitFor(() => expect(text()).not.toContain("Sin conexión"));
  });

  it("un reintento rechazado por permisos no suelta los datos: puede estar guardado", async () => {
    vi.mocked(actions.registerCashMovement)
      .mockResolvedValueOnce(fail("CJ-E10"))
      .mockResolvedValueOnce(fail("CJ-E07"));
    render(view(openScreen()));
    await userEvent.click(button("Retiro"));
    await userEvent.type(amount(), "10{Enter}");
    await userEvent.click(
      await screen.findByRole("button", { name: "Reintentar" }),
    );
    expect(
      await screen.findByText("No tenés permiso para hacer esto."),
    ).toBeVisible();
    expect(amount()).toBeDisabled();
    expect(button("Cerrar y ver los movimientos")).toBeVisible();
  });

  it("los avisos se pueden cerrar y se van al guardar bien", async () => {
    vi.mocked(actions.registerCashMovement).mockResolvedValue(fail("CJ-E04"));
    render(view(openScreen()));
    const tryOnce = async () => {
      await userEvent.click(button("Retiro"));
      await userEvent.type(amount(), "10{Enter}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await tryOnce();
    await userEvent.click(button("Entendido"));
    expect(screen.queryByText(/La caja se cerró/)).toBeNull();

    await tryOnce();
    expect(screen.getByText(/La caja se cerró/)).toBeVisible();
    vi.mocked(actions.registerCashMovement).mockResolvedValue(ok({ id: "x" }));
    await tryOnce();
    expect(screen.queryByText(/La caja se cerró/)).toBeNull();
  });

  it("si la caja se cerró, lo dice aunque la pantalla ya haya cambiado", async () => {
    vi.mocked(actions.registerCashMovement).mockResolvedValue(fail("CJ-E04"));
    const { rerender } = render(view(openScreen()));
    await userEvent.click(button("Retiro"));
    await userEvent.type(amount(), "10{Enter}");
    rerender(view(CLOSED));
    expect(await screen.findByText(/La caja se cerró/)).toHaveTextContent(
      /no se registró/,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("otro rechazo deja corregir", async () => {
    vi.mocked(actions.registerCashMovement).mockResolvedValue(fail("CJ-E07"));
    render(view(openScreen()));
    await userEvent.click(button("Retiro"));
    await userEvent.type(amount(), "10{Enter}");
    expect(
      await screen.findByText("No tenés permiso para hacer esto."),
    ).toBeVisible();
    expect(amount()).toBeEnabled();
  });
});

describe("proveedor", () => {
  const search = () => screen.getByLabelText("Proveedor");
  const openPayment = async () => {
    render(view(openScreen()));
    await userEvent.click(button("Pago a proveedor"));
    await userEvent.type(amount(), "8000");
  };

  it("elige uno de la lista buscando sin acentos", async () => {
    vi.mocked(actions.registerCashMovement).mockResolvedValue(ok({ id: "x" }));
    await openPayment();
    await userEvent.type(search(), "distribuidora súr");
    expect(screen.queryByRole("button", { name: /^Agregar/ })).toBeNull();
    await userEvent.click(button("Distribuidora Sur"));
    expect(button("Cambiar")).toHaveFocus();
    await userEvent.click(button("Cambiar"));
    expect(search()).toHaveFocus();
    await userEvent.click(button("Distribuidora Sur"));
    await userEvent.click(button("Guardar"));
    expect(actions.registerCashMovement).toHaveBeenCalledWith(
      LOCATION,
      expect.objectContaining({ type: "supplier_payment", supplierId: "p2" }),
    );
  });

  it("agrega uno nuevo y queda elegido; Enter en el buscador no guarda el pago", async () => {
    vi.mocked(actions.createCashSupplier).mockResolvedValue(
      ok({ id: "p9", name: "Quilmes" }),
    );
    vi.mocked(actions.registerCashMovement).mockResolvedValue(ok({ id: "x" }));
    await openPayment();
    await userEvent.type(search(), "Quilmes{Enter}");
    expect(actions.registerCashMovement).not.toHaveBeenCalled();
    await userEvent.click(button("Agregar «Quilmes»"));
    expect(actions.createCashSupplier).toHaveBeenCalledWith(LOCATION, {
      name: "Quilmes",
    });
    expect(await screen.findByText("Quilmes")).toBeVisible();
    await userEvent.click(button("Guardar"));
    expect(actions.registerCashMovement).toHaveBeenCalledWith(
      LOCATION,
      expect.objectContaining({ supplierId: "p9" }),
    );
  });

  it("si mientras se agrega la persona ya escribe en otro campo, no le saca el foco", async () => {
    let finish: (
      value: Awaited<ReturnType<typeof actions.createCashSupplier>>,
    ) => void = () => {};
    vi.mocked(actions.createCashSupplier).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    await openPayment();
    await userEvent.type(search(), "Quilmes");
    await userEvent.click(button("Agregar «Quilmes»"));
    const detail = screen.getByLabelText(/Detalle/);
    await userEvent.click(detail);
    await act(async () => finish(ok({ id: "p9", name: "Quilmes" })));
    expect(button("Cambiar")).toBeVisible();
    expect(detail).toHaveFocus();
  });

  it("si no se pudo agregar lo dice y deja reintentar", async () => {
    vi.mocked(actions.createCashSupplier).mockRejectedValue(new TypeError("x"));
    await openPayment();
    await userEvent.type(search(), "Quilmes");
    await userEvent.click(button("Agregar «Quilmes»"));
    expect(
      await screen.findByText(/No pudimos confirmar si se guardó/),
    ).toBeVisible();
    expect(button("Agregar «Quilmes»")).toBeEnabled();
  });

  it("sin proveedor no guarda", async () => {
    await openPayment();
    await userEvent.click(button("Guardar"));
    expect(search()).toBeInvalid();
    expect(actions.registerCashMovement).not.toHaveBeenCalled();
  });
});

describe("anular", () => {
  const start = async () => {
    render(view(openScreen(OWNER_LIVE)));
    await userEvent.click(button(/^Anular Gasto/));
    return within(screen.getByRole("alertdialog"));
  };

  it("exige el motivo, anula y cierra", async () => {
    vi.mocked(actions.voidCashMovement).mockResolvedValue(ok({ id: "v1" }));
    const dialog = await start();
    expect(dialog.getByLabelText("Motivo")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(actions.voidCashMovement).not.toHaveBeenCalled();
    expect(dialog.getByLabelText("Motivo")).toBeInvalid();

    await userEvent.type(
      dialog.getByLabelText("Motivo"),
      "Cargado dos veces{Enter}",
    );
    expect(actions.voidCashMovement).toHaveBeenCalledExactlyOnceWith(LOCATION, {
      movementId: "v1",
      reason: "Cargado dos veces",
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Movimientos" }),
      ).toHaveFocus(),
    );
  });

  it("si la caja se cerró en el medio, nunca dice que salió bien", async () => {
    vi.mocked(actions.voidCashMovement).mockResolvedValue(fail("CJ-E04"));
    const dialog = await start();
    await userEvent.type(dialog.getByLabelText("Motivo"), "x{Enter}");
    expect(await screen.findByText(/La caja se cerró/)).toHaveTextContent(
      /no se anuló/,
    );
  });

  it("CJ-E10 deja reintentar con el mismo motivo", async () => {
    vi.mocked(actions.voidCashMovement).mockRejectedValueOnce(
      new TypeError("x"),
    );
    const dialog = await start();
    await userEvent.type(dialog.getByLabelText("Motivo"), "x{Enter}");
    expect(
      await dialog.findByText(/No pudimos confirmar si se guardó/),
    ).toBeVisible();
    vi.mocked(actions.voidCashMovement).mockResolvedValue(ok({ id: "v1" }));
    expect(dialog.getByLabelText("Motivo")).toBeDisabled();
    await userEvent.click(dialog.getByRole("button", { name: "Reintentar" }));
    expect(actions.voidCashMovement).toHaveBeenCalledTimes(2);
  });

  it("cerrar sin confirmar vuelve a pedir los movimientos", async () => {
    vi.mocked(actions.voidCashMovement).mockResolvedValue(fail("CJ-E10"));
    const dialog = await start();
    await userEvent.type(dialog.getByLabelText("Motivo"), "x{Enter}");
    await userEvent.click(
      await dialog.findByRole("button", {
        name: "Cerrar y ver los movimientos",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(router.refresh).toHaveBeenCalled();
    expect(text()).toContain("Fijate en la lista si quedó anulado");
  });
});

describe("datos al día", () => {
  const returnToApp = (state: "visible" | "hidden") => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  };

  it("vuelve a pedir los datos al volver a la app y con 'Actualizar'", async () => {
    const { unmount } = render(view(openScreen()));
    expect(text()).toContain("Actualizado 11:32");
    returnToApp("hidden");
    await act(async () => {});
    expect(router.refresh).not.toHaveBeenCalled();
    returnToApp("visible");
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    await userEvent.click(button("Actualizar"));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(2));
    unmount();
    returnToApp("visible");
    await act(async () => {});
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  // Next cambia un refresco sin red por una carga completa: se perdería la pantalla.
  it("sin red no refresca: lo dice, y al volver la red el aviso se va", async () => {
    offline();
    render(view(openScreen()));
    returnToApp("visible");
    expect(await screen.findByText(/Sin conexión/)).toBeVisible();
    expect(router.refresh).not.toHaveBeenCalled();

    online();
    await userEvent.click(button("Actualizar"));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    expect(screen.queryByText(/Sin conexión/)).toBeNull();
  });

  it("refresca solo cuando vuelve la red", async () => {
    offline();
    render(view(openScreen()));
    returnToApp("visible");
    await screen.findByText(/Sin conexión/);
    online();
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });

  it("si se abre una hoja mientras comprueba la red, espera igual", async () => {
    let answer: (response: Response) => void = () => {};
    network.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(view(openScreen()));
    returnToApp("visible");
    await userEvent.click(button("Gasto"));
    await act(async () => answer(new Response(null)));
    expect(router.refresh).not.toHaveBeenCalled();
    online();
    await userEvent.click(button("Cancelar"));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });

  it("con una hoja abierta espera: refresca recién al cerrarla", async () => {
    render(view(openScreen()));
    await userEvent.click(button("Gasto"));
    returnToApp("visible");
    await act(async () => {});
    expect(router.refresh).not.toHaveBeenCalled();
    await userEvent.click(button("Cancelar"));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });

  it("el monto propuesto sigue al último cierre si nadie lo tocó", () => {
    const { rerender } = render(view(CLOSED));
    const lastClose = { ...CLOSED.lastClose!, countedCashCents: 2_500_000 };
    rerender(view({ ...CLOSED, lastClose }));
    expect(amount()).toHaveValue("25.000,00");
  });

  it("un refresco no borra lo que se está escribiendo", async () => {
    const { rerender } = render(view(openScreen()));
    await userEvent.click(button("Gasto"));
    await userEvent.type(amount(), "1500");
    await userEvent.type(screen.getByLabelText(/en qué se gastó/i), "Pan");
    rerender(
      view(
        openScreen(
          { ...EMPLOYEE_LIVE, movements: [] },
          { updatedAtLabel: "11:40" },
        ),
      ),
    );
    expect(amount()).toHaveValue("1500,00".replace("1500", "1.500"));
    expect(screen.getByLabelText(/en qué se gastó/i)).toHaveValue("Pan");
  });

  it("tampoco el monto de la apertura", async () => {
    const { rerender } = render(view(CLOSED));
    await userEvent.clear(amount());
    await userEvent.type(amount(), "123");
    rerender(view({ ...CLOSED, updatedAtLabel: "11:40" }));
    expect(amount()).toHaveValue("123");
  });
});
