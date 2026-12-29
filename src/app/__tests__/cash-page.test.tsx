import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CashPage from "@/app/(app)/l/[locationId]/caja/page";
import { getCashScreen } from "@/features/cash/server";
import type { CashScreen } from "@/features/cash/server";
import { buildTenantContext, resolveLocationAccess } from "@/features/tenancy";
import {
  LOC_NORTE_CENTRO,
  rowsFor,
} from "@/features/tenancy/domain/__tests__/fixtures";
import { requireLocationContext } from "@/features/tenancy/server";

// La página de caja (C-22): guarda, lectura del servidor, y al cliente cruza solo lo que
// `getCashScreen` ya filtró por rol.

vi.mock("@/features/tenancy/server", () => ({
  requireLocationContext: vi.fn(),
}));
vi.mock("@/features/cash/server", () => ({ getCashScreen: vi.fn() }));
const received = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("@/features/cash/components", () => ({
  CashView: (props: Record<string, unknown>) => {
    received.props.push(props);
    return <p>pantalla de caja</p>;
  },
}));

const SCREEN: CashScreen = {
  status: "no_register",
  writable: true,
  updatedAtLabel: "11:32",
};

const renderPage = (volver?: string | string[]) =>
  CashPage({
    params: Promise.resolve({ locationId: LOC_NORTE_CENTRO }),
    searchParams: Promise.resolve(volver === undefined ? {} : { volver }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  received.props = [];
});

describe("página /l/[locationId]/caja", () => {
  it.each([
    [undefined, null],
    ["vender", "vender"],
    ["https://otro.sitio", null],
    [["vender", "vender"], null],
  ] as const)("con volver=%j pasa returnTo=%j", async (volver, returnTo) => {
    const access = resolveLocationAccess(
      buildTenantContext(rowsFor("employee.norte")),
      LOC_NORTE_CENTRO,
    );
    if (access.kind !== "ok") throw new Error("sin acceso");
    vi.mocked(requireLocationContext).mockResolvedValue(access.context);
    vi.mocked(getCashScreen).mockResolvedValue(SCREEN);

    render(await renderPage(volver as string | string[] | undefined));

    expect(requireLocationContext).toHaveBeenCalledWith(LOC_NORTE_CENTRO);
    expect(getCashScreen).toHaveBeenCalledWith(access.context);
    expect(screen.getByText("pantalla de caja")).toBeInTheDocument();
    expect(received.props[0]).toEqual({
      locationId: LOC_NORTE_CENTRO,
      screen: SCREEN,
      returnTo,
      // "Vender" todavía no está construida (C-19).
      sellHref: null,
    });
  });

  it("un local ajeno: la guarda corta y no se lee la caja", async () => {
    vi.mocked(requireLocationContext).mockRejectedValue(
      new Error("NEXT_NOT_FOUND"),
    );
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getCashScreen).not.toHaveBeenCalled();
  });
});
