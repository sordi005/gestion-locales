import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DOMAIN_ERROR_MESSAGES,
  domainError,
  err,
  ok,
} from "@/shared/lib/result";
import type { DomainErrorCode } from "@/shared/lib/result";

import { closeCashSession } from "../../actions";
import type { CloseScreen } from "../../close-queries";
import { clearSavedCounts } from "../../logout-cleanup";
import { CloseView } from "../close-view";

// Contar y cerrar la caja (C-23, D2 a D7). Se simulan la acción y la navegación.

vi.mock("../../actions", () => ({ closeCashSession: vi.fn() }));
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const LOCATION = "loc-1";
const SESSION = "00000000-0000-4000-e300-000000000101";
const OPEN: CloseScreen = {
  status: "open",
  sessionId: SESSION,
  methods: [
    { id: "mp", name: "Mercado Pago" },
    { id: "db", name: "Débito" },
  ],
};
const SUMMARY = `/l/${LOCATION}/caja/cierre/${SESSION}`;
const CLOSED = ok({ status: "closed", sessionId: SESSION } as const);
const fail = (code: DomainErrorCode) => err(domainError(code));

const view = (data: CloseScreen = OPEN, userId = "u-ana") => (
  <CloseView locationId={LOCATION} userId={userId} screen={data} />
);
const answer = (...results: Awaited<ReturnType<typeof closeCashSession>>[]) => {
  for (const result of results) {
    vi.mocked(closeCashSession).mockResolvedValueOnce(result);
  }
};
const sent = (call = 0) => vi.mocked(closeCashSession).mock.calls[call]![1];
const text = () => (document.body.textContent ?? "").replaceAll("\u00a0", " ");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const total = () =>
  screen.getByLabelText<HTMLInputElement>("Plata en el cajón");
const bill = (value: string) =>
  screen.getByLabelText<HTMLInputElement>(`Billetes de $ ${value}`);
const note = () => screen.queryByLabelText(/qué pasó/i);

async function countTotal(amount: string) {
  await userEvent.type(total(), amount);
  await click("Seguir");
}

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
});

describe("contar", () => {
  it("arranca con el total vacío y los dos avisos", () => {
    render(view());
    expect(total()).toHaveValue("");
    expect(text()).toMatch(/no cobren/i);
    expect(text()).toMatch(/retiro.*antes de contar/i);
  });

  it("sin contar, marca lo que falta y no avanza; $ 0 sí", async () => {
    render(view());
    await click("Seguir");
    expect(total()).toBeInvalid();
    expect(total()).toHaveFocus();
    await userEvent.type(total(), "0{Enter}");
    expect(text()).toContain("Contaste$ 0,00");
  });

  it("un texto que no es un monto no se toma como vacío", async () => {
    render(view());
    await userEvent.type(total(), "12x");
    await click("Seguir");
    expect(total()).toBeInvalid();
    expect(text()).toContain("Escribí un monto, por ejemplo");
  });

  it("por billetes suma a la vista y manda el detalle", async () => {
    answer(CLOSED);
    render(view());
    await click("Contar por billetes");
    await click("Seguir");
    expect(bill("20.000")).toBeInvalid();

    await userEvent.type(bill("10.000"), "1");
    await userEvent.type(bill("2.000"), "1");
    await userEvent.type(screen.getByLabelText("Monedas y lo suelto"), "700");
    expect(text()).toContain("Total$ 12.700,00");
    await click("Seguir");
    await click("Cerrar la caja");
    expect(sent()).toEqual({
      sessionId: SESSION,
      countedCents: 1_270_000,
      countDetail: {
        denominations: [
          { valueCents: 1_000_000, quantity: 1 },
          { valueCents: 200_000, quantity: 1 },
        ],
        looseCents: 70_000,
      },
      declaredByMethod: {},
      note: null,
    });
  });

  it("una cantidad que no es entera se marca y no avanza", async () => {
    render(view());
    await click("Contar por billetes");
    await userEvent.type(bill("500"), "1,5");
    await click("Seguir");
    expect(bill("500")).toBeInvalid();
    expect(bill("500")).toHaveFocus();
  });

  it("cambiar de modo no borra lo cargado, y vale el modo a la vista", async () => {
    answer(CLOSED);
    render(view());
    await click("Contar por billetes");
    await userEvent.type(bill("100"), "3");
    await click("Escribir el total");
    expect(total()).toHaveValue("");
    await click("Contar por billetes");
    expect(bill("100")).toHaveValue("3");
    await click("Escribir el total");
    await countTotal("12700");
    await click("Cerrar la caja");
    expect(sent()).toMatchObject({
      countedCents: 1_270_000,
      countDetail: null,
    });
  });
});

describe("revisar", () => {
  it("muestra lo contado, avisa que no se reabre, y el foco va al paso", async () => {
    render(view());
    await countTotal("12700");
    expect(text()).toContain("Contaste$ 12.700,00");
    expect(text()).toMatch(/no se vuelve a abrir/);
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
    expect(note()).toBeNull();
  });

  it("los otros medios, cerrados y opcionales: vacío no viaja y $ 0 sí", async () => {
    answer(CLOSED);
    render(view());
    await countTotal("1");
    const block = screen.getByText(/Comparar otros medios/).closest("details")!;
    expect(block.open).toBe(false);
    await userEvent.click(screen.getByText(/Comparar otros medios/));
    await userEvent.type(within(block).getByLabelText("Débito"), "0");
    await click("Cerrar la caja");
    expect(sent()).toMatchObject({ declaredByMethod: { db: 0 } });
  });

  it("un monto declarado que no se entiende no se descarta en silencio", async () => {
    render(view());
    await countTotal("1");
    await userEvent.click(screen.getByText(/Comparar otros medios/));
    await userEvent.type(screen.getByLabelText("Débito"), "5mil");
    await click("Cerrar la caja");
    expect(screen.getByLabelText("Débito")).toBeInvalid();
    expect(closeCashSession).not.toHaveBeenCalled();
  });

  it("'Contar de nuevo' vuelve con lo escrito, y lo declarado sigue", async () => {
    render(view());
    await click("Contar por billetes");
    await userEvent.type(bill("1.000"), "4");
    await click("Seguir");
    await userEvent.click(screen.getByText(/Comparar otros medios/));
    await userEvent.type(screen.getByLabelText("Débito"), "50");
    await click("Contar de nuevo");
    expect(bill("1.000")).toHaveValue("4");
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
    await click("Seguir");
    expect(screen.getByLabelText("Débito")).toHaveValue("50,00");
  });

  it("Enter en un medio pasa al siguiente: no cierra la caja", async () => {
    answer(CLOSED);
    render(view());
    await countTotal("1");
    await userEvent.click(screen.getByText(/Comparar otros medios/));
    await userEvent.type(screen.getByLabelText("Mercado Pago"), "50{Enter}");
    expect(screen.getByLabelText("Débito")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(closeCashSession).not.toHaveBeenCalled();
    expect(button("Cerrar la caja")).toHaveFocus();
    // La tecla que quedó apretada no llega a tocar el botón.
    const repeated = createEvent.keyDown(button("Cerrar la caja"), {
      key: "Enter",
      repeat: true,
    });
    fireEvent(button("Cerrar la caja"), repeated);
    expect(repeated.defaultPrevented).toBe(true);
  });

  it("sin otros medios no hay bloque", async () => {
    render(view({ ...OPEN, methods: [] }));
    await countTotal("1");
    expect(screen.queryByText(/Comparar otros medios/)).toBeNull();
  });
});

describe("no coincide (CJ-E05)", () => {
  it("avisa sin montos ni signo y recién ahí ofrece la nota, que es obligatoria", async () => {
    answer(fail("CJ-E05"), CLOSED);
    render(view());
    await countTotal("12700");
    await click("Cerrar la caja");

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("El conteo no coincide");
    expect(notice.textContent).not.toMatch(/\d|\$|falta|sobra/i);
    expect(notice).toHaveFocus();
    expect(router.replace).not.toHaveBeenCalled();

    await userEvent.type(note()!, "   ");
    await click("Cerrar con la nota");
    expect(note()).toBeInvalid();
    expect(closeCashSession).toHaveBeenCalledOnce();

    await userEvent.type(note()!, "Vuelto mal dado{Enter}");
    expect(sent(1)).toMatchObject({ note: "Vuelto mal dado" });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(SUMMARY));
  });

  it("recontar y acertar cierra sin nota", async () => {
    answer(fail("CJ-E05"), CLOSED);
    render(view());
    await countTotal("12700");
    await click("Cerrar la caja");
    await screen.findByRole("alert");
    await click("Contar de nuevo");
    await userEvent.clear(total());
    await countTotal("13000");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(note()).toBeNull();
    await click("Cerrar la caja");
    expect(sent(1)).toMatchObject({ countedCents: 1_300_000, note: null });
  });

  it("la nota escrita sigue a la vista y viaja aunque se recuente", async () => {
    answer(fail("CJ-E05"), CLOSED);
    render(view());
    await countTotal("12700");
    await click("Cerrar la caja");
    await screen.findByRole("alert");
    await userEvent.type(note()!, "Pagué el hielo");
    await click("Contar de nuevo");
    await click("Seguir");
    expect(note()).toHaveValue("Pagué el hielo");
    await click("Cerrar la caja");
    expect(sent(1)).toMatchObject({ note: "Pagué el hielo" });
  });
});

describe("enviar", () => {
  it("un doble toque envía una vez y nada se puede tocar mientras tanto", async () => {
    let finish: (value: typeof CLOSED) => void = () => {};
    vi.mocked(closeCashSession).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    render(view());
    await countTotal("1");
    await userEvent.dblClick(button("Cerrar la caja"));
    expect(closeCashSession).toHaveBeenCalledOnce();
    expect(button("Contar de nuevo")).toBeDisabled();
    await act(async () => finish(CLOSED));
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(SUMMARY);
  });

  it("al cerrar bien, el aviso anterior se va y no recibe el foco", async () => {
    answer(fail("CJ-E10"), CLOSED);
    render(view());
    await countTotal("1");
    await click("Cerrar la caja");
    await click("Reintentar");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(SUMMARY));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("si la persona ya se fue de la pantalla, la respuesta no la trae de vuelta", async () => {
    let finish: (value: typeof CLOSED) => void = () => {};
    vi.mocked(closeCashSession).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    const { unmount } = render(view());
    await countTotal("1");
    await click("Cerrar la caja");
    unmount();
    await act(async () => finish(CLOSED));
    expect(router.replace).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  // `revalidatePath` vuelve a dibujar la página, que ya no tiene caja abierta (D7).
  it("si la página se redibuja sin caja antes de la respuesta, igual va al resumen", async () => {
    let finish: (value: typeof CLOSED) => void = () => {};
    vi.mocked(closeCashSession).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    const { rerender } = render(view());
    await countTotal("1");
    await click("Cerrar la caja");
    rerender(view({ status: "no_session", summarySessionId: SESSION }));
    expect(text()).not.toMatch(/no hay una caja abierta/i);
    await act(async () => finish(CLOSED));
    expect(router.replace).toHaveBeenCalledWith(SUMMARY);
  });

  it.each([
    ["CJ-E10", () => Promise.resolve(fail("CJ-E10"))],
    ["un corte", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("%s bloquea todo y reintenta exactamente lo mismo", async (_l, reply) => {
    vi.mocked(closeCashSession).mockImplementationOnce(reply);
    answer(CLOSED);
    render(view());
    await countTotal("12700");
    await userEvent.click(screen.getByText(/Comparar otros medios/));
    await userEvent.type(screen.getByLabelText("Débito"), "50");
    await click("Cerrar la caja");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      DOMAIN_ERROR_MESSAGES["CJ-E10"],
    );
    expect(screen.getByLabelText("Débito")).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Contar de nuevo" }),
    ).toBeNull();
    expect(screen.getByRole("link", { name: "Ir a la caja" })).toHaveAttribute(
      "href",
      `/l/${LOCATION}/caja`,
    );
    await click("Reintentar");
    expect(sent(1)).toEqual(sent(0));
    expect(router.replace).toHaveBeenCalledWith(SUMMARY);
  });

  it("un reintento sin permiso no suelta los datos: pudo haber cerrado", async () => {
    answer(fail("CJ-E10"), fail("CJ-E07"));
    render(view());
    await countTotal("1");
    await click("Cerrar la caja");
    await click("Reintentar");
    expect(await screen.findByRole("alert")).toHaveTextContent("permiso");
    expect(button("Reintentar")).toBeEnabled();
  });

  it("CJ-E09 deja corregir con todo lo escrito", async () => {
    answer(fail("CJ-E09"));
    render(view());
    await countTotal("12700");
    await click("Cerrar la caja");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Lo cargado para cerrar no es válido",
    );
    await click("Contar de nuevo");
    expect(total()).toHaveValue("12.700,00");
  });

  const already = (over: object = {}) =>
    ok({
      status: "already_closed",
      sessionId: SESSION,
      closedByYou: false,
      closedByName: "Beto",
      canSeeSummary: false,
      ...over,
    } as const);

  it.each([
    [{}, "Beto ya cerró esta caja. Tu conteo no se guardó.", false],
    [{ closedByName: null }, "Otra persona ya cerró esta caja.", false],
    [{ canSeeSummary: true }, "Beto ya cerró esta caja.", true],
    [
      { closedByYou: true, closedByName: null, canSeeSummary: true },
      "Ya habías cerrado esta caja. Este conteo no se guardó.",
      true,
    ],
  ])("ya cerrada %j", async (over, message, link) => {
    answer(already(over));
    render(view());
    await countTotal("1");
    await click("Cerrar la caja");
    await waitFor(() => expect(text()).toContain(message));
    expect(router.replace).not.toHaveBeenCalled();
    const summary = screen.queryByRole("link", { name: /ver el resumen/i });
    if (link) expect(summary).toHaveAttribute("href", SUMMARY);
    else expect(summary).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });
});

describe("el conteo sobrevive a cambiar de app", () => {
  async function fill() {
    const { unmount } = render(view());
    await click("Contar por billetes");
    await userEvent.type(bill("1.000"), "4");
    await click("Seguir");
    await userEvent.click(screen.getByText(/Comparar otros medios/));
    await userEvent.type(screen.getByLabelText("Débito"), "50");
    return unmount;
  }

  it("vuelve con las cantidades y lo declarado, sin la nota", async () => {
    answer(fail("CJ-E05"));
    const unmount = await fill();
    await click("Cerrar la caja");
    await screen.findByRole("alert");
    await userEvent.type(note()!, "Se lo dio a Juan");
    unmount();
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("Juan");

    render(view());
    expect(bill("1.000")).toHaveValue("4");
    await click("Seguir");
    expect(screen.getByLabelText("Débito")).toHaveValue("50,00");
    // Lo recuperado va a viajar: tiene que estar a la vista.
    expect(
      screen.getByText(/Comparar otros medios/).closest("details"),
    ).toHaveProperty("open", true);
  });

  it.each([
    ["otra persona", OPEN, "u-beto"],
    [
      "la caja siguiente",
      { ...OPEN, sessionId: "00000000-0000-4000-e300-000000000102" },
      "u-ana",
    ],
  ] as const)("%s empieza vacío", async (_label, data, userId) => {
    (await fill())();
    render(view(data, userId));
    expect(total()).toHaveValue("");
  });

  it("se borra al cerrar la caja", async () => {
    answer(CLOSED);
    await fill();
    expect(sessionStorage).toHaveLength(1);
    await click("Cerrar la caja");
    await waitFor(() => expect(sessionStorage).toHaveLength(0));
  });

  it("se borra al ver que la caja ya no está abierta, solo lo de esa persona", async () => {
    (await fill())();
    render(view({ status: "no_session", summarySessionId: null }, "u-beto"));
    expect(sessionStorage).toHaveLength(1);
    render(view({ status: "no_session", summarySessionId: null }));
    expect(sessionStorage).toHaveLength(0);
  });

  it("se borra al cerrar sesión a propósito, no al vencerse", async () => {
    sessionStorage.setItem("otra-cosa", "x");
    (await fill())();
    clearSavedCounts("login-screen");
    expect(sessionStorage).toHaveLength(2);
    clearSavedCounts("logout");
    expect({ ...sessionStorage }).toEqual({ "otra-cosa": "x" });
  });

  it.each(["{", '{"mode":"otro"}', "null"])(
    "un guardado roto (%s) empieza vacío",
    async (raw) => {
      (await fill())();
      sessionStorage.setItem(sessionStorage.key(0)!, raw);
      render(view());
      expect(total()).toHaveValue("");
    },
  );

  it("sin almacenamiento funciona igual", async () => {
    const broken = () => {
      throw new DOMException("bloqueado", "SecurityError");
    };
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(broken);
    answer(CLOSED);
    render(view());
    await countTotal("12700");
    await click("Cerrar la caja");
    expect(router.replace).toHaveBeenCalledWith(SUMMARY);
    expect(() => clearSavedCounts("logout")).not.toThrow();
    vi.restoreAllMocks();
  });
});

describe("sin nada para cerrar", () => {
  it.each([
    [SESSION, true],
    [null, false],
  ])("sin caja abierta, con resumen %s", (summarySessionId, link) => {
    render(view({ status: "no_session", summarySessionId }));
    expect(text()).toMatch(/no hay una caja abierta/i);
    expect(screen.getByRole("link", { name: "Ir a la caja" })).toBeVisible();
    const summary = screen.queryByRole("link", { name: /ver el resumen/i });
    if (link) expect(summary).toHaveAttribute("href", SUMMARY);
    else expect(summary).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("suspendido: sin formulario", () => {
    render(view({ status: "suspended" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
