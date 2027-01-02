import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ANA } from "../../cart-storage/__tests__/support";
import { hasWaitingSale } from "../../cart-storage/waiting-sale";
import { SaleEntry } from "../sale-entry";
import type { SaleAvailability } from "../sale-entry";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../../cart-storage/waiting-sale", () => ({
  hasWaitingSale: vi.fn(() => Promise.resolve(false)),
}));
vi.mock("../sale-screen", () => ({ SaleScreen: () => <p>la venta</p> }));

const OPEN: SaleAvailability = {
  status: "open",
  cashOpenedAt: "2026-12-28T11:15:00Z",
  timeZone: "America/Argentina/Mendoza",
  cashSessionId: "00000000-0000-4000-a000-000000000001",
  methods: [],
};
const show = (availability: SaleAvailability, href: string | null = "/caja") =>
  render(
    <SaleEntry scope={ANA} availability={availability} openCashHref={href} />,
  );

const ping = vi.fn<typeof fetch>();
let visibility: DocumentVisibilityState = "visible";

async function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
  });
}
async function goAwayFor(ms: number) {
  await setVisibility("hidden");
  vi.setSystemTime(Date.now() + ms);
  await setVisibility("visible");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
  ping.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", ping);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SaleEntry", () => {
  it("con caja abierta muestra la venta", () => {
    show(OPEN);
    expect(screen.getByText("la venta")).toBeInTheDocument();
  });

  it("sin caja ofrece abrirla", () => {
    show({ status: "no_cash" }, "/l/x/caja?volver=vender");
    expect(
      screen.getByText("No hay una caja abierta en este local"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir la caja" })).toHaveAttribute(
      "href",
      "/l/x/caja?volver=vender",
    );
    expect(screen.queryByText("la venta")).toBeNull();
  });

  it("sin caja y con un envío sin respuesta, avisa que hay una venta esperando", async () => {
    vi.mocked(hasWaitingSale).mockResolvedValueOnce(true);
    show({ status: "no_cash" });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(hasWaitingSale).toHaveBeenCalledWith(ANA);
    expect(
      screen.getByText(/Hay una venta esperando que no sabemos/),
    ).toBeInTheDocument();
  });

  it("sin caja y sin esa pantalla construida, lo dice sin ningún link", () => {
    show({ status: "no_cash" }, null);
    expect(
      screen.getByText("La apertura de la caja todavía no está disponible."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("suspendida: ni venta ni link a la caja", () => {
    show({ status: "suspended" });
    expect(screen.getByText("No se pueden cargar ventas")).toBeInTheDocument();
    expect(screen.queryByText("la venta")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("volver a la pestaña", () => {
  it("después de más de 60 segundos vuelve a leer la caja; antes no", async () => {
    show(OPEN);
    await goAwayFor(59_000);
    expect(router.refresh).not.toHaveBeenCalled();
    await goAwayFor(120_000);
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("también sin caja: otra persona pudo abrirla", async () => {
    show({ status: "no_cash" });
    await goAwayFor(120_000);
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("sin red no recarga (perdería la pantalla): espera a que vuelva", async () => {
    ping.mockRejectedValueOnce(new TypeError("offline"));
    show(OPEN);
    await goAwayFor(120_000);
    expect(router.refresh).not.toHaveBeenCalled();
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("al salir de la pantalla no refresca más", async () => {
    const { unmount } = show(OPEN);
    unmount();
    await goAwayFor(120_000);
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
