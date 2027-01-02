import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CloseCashPage from "@/app/(app)/l/[locationId]/caja/cerrar/page";
import CashSummaryPage from "@/app/(app)/l/[locationId]/caja/cierre/[sessionId]/page";
import { getCashCloseSummary, getCloseScreen } from "@/features/cash/server";
import type { CloseScreen, CloseSummary } from "@/features/cash/server";
import { buildTenantContext, resolveLocationAccess } from "@/features/tenancy";
import {
  LOC_NORTE_CENTRO,
  rowsFor,
} from "@/features/tenancy/domain/__tests__/fixtures";
import { requireLocationContext } from "@/features/tenancy/server";

// Las páginas de cierre y resumen (C-23): guarda propia, y al cliente cruza solo lo que
// arman las lecturas del servidor.

vi.mock("@/features/tenancy/server", () => ({
  requireLocationContext: vi.fn(),
}));
vi.mock("@/features/cash/server", () => ({
  getCloseScreen: vi.fn(),
  getCashCloseSummary: vi.fn(),
}));
vi.mock("@/features/auth/components", () => ({
  LogoutButton: () => <button>Cerrar sesión</button>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
const received = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("@/features/cash/components", () => ({
  CloseView: (props: Record<string, unknown>) => {
    received.props.push(props);
    return null;
  },
  CloseSummary: ({
    actions,
    ...props
  }: Record<string, unknown> & { actions: React.ReactNode }) => {
    received.props.push(props);
    return actions;
  },
}));

const SESSION = "00000000-0000-4000-e300-000000000101";
const closePage = () =>
  CloseCashPage({
    params: Promise.resolve({ locationId: LOC_NORTE_CENTRO }),
    searchParams: Promise.resolve({}),
  });
const summaryPage = () =>
  CashSummaryPage({
    params: Promise.resolve({
      locationId: LOC_NORTE_CENTRO,
      sessionId: SESSION,
    }),
    searchParams: Promise.resolve({}),
  });

function signIn() {
  const access = resolveLocationAccess(
    buildTenantContext(rowsFor("employee.norte")),
    LOC_NORTE_CENTRO,
  );
  if (access.kind !== "ok") throw new Error("sin acceso");
  vi.mocked(requireLocationContext).mockResolvedValue(access.context);
  return access.context;
}

beforeEach(() => {
  vi.clearAllMocks();
  received.props = [];
});

describe("/l/[locationId]/caja/cerrar", () => {
  it("pasa la persona, el local y lo leído, nada más", async () => {
    const context = signIn();
    const data: CloseScreen = {
      status: "open",
      sessionId: SESSION,
      methods: [],
    };
    vi.mocked(getCloseScreen).mockResolvedValue(data);
    render(await closePage());
    expect(requireLocationContext).toHaveBeenCalledWith(LOC_NORTE_CENTRO);
    expect(getCloseScreen).toHaveBeenCalledWith(context);
    expect(received.props[0]).toEqual({
      locationId: LOC_NORTE_CENTRO,
      userId: context.user.id,
      screen: data,
    });
  });
});

describe("/l/[locationId]/caja/cierre/[sessionId]", () => {
  it("muestra el resumen, con la vuelta a la caja y 'Cerrar sesión'", async () => {
    const context = signIn();
    const summary = { sessionId: SESSION } as CloseSummary;
    vi.mocked(getCashCloseSummary).mockResolvedValue(summary);
    render(await summaryPage());
    expect(getCashCloseSummary).toHaveBeenCalledWith(context, SESSION);
    expect(received.props[0]).toEqual({
      summary,
      locationName: context.location.name,
    });
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Ir a la caja" })).toHaveAttribute(
      "href",
      `/l/${LOC_NORTE_CENTRO}/caja`,
    );
  });

  it("sin resumen para esa persona, 404", async () => {
    signIn();
    vi.mocked(getCashCloseSummary).mockResolvedValue(null);
    await expect(summaryPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

it.each([
  ["cerrar", closePage],
  ["resumen", summaryPage],
])("%s, local ajeno: la guarda corta y no se lee nada", async (_l, page) => {
  vi.mocked(requireLocationContext).mockRejectedValue(
    new Error("NEXT_NOT_FOUND"),
  );
  await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
  expect(getCloseScreen).not.toHaveBeenCalled();
  expect(getCashCloseSummary).not.toHaveBeenCalled();
});
