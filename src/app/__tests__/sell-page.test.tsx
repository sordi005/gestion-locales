import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SellPage from "@/app/(app)/l/[locationId]/vender/page";
import { getSaleAvailability } from "@/features/pos/server";
import { buildTenantContext, resolveLocationAccess } from "@/features/tenancy";
import type { Section } from "@/features/tenancy";
import {
  LOC_NORTE_CENTRO,
  ORG_NORTE,
  rowsFor,
} from "@/features/tenancy/domain/__tests__/fixtures";
import { requireLocationContext } from "@/features/tenancy/server";

// La página de venta (C-19, D1): guarda propia y lo mínimo que cruza al cliente.

const registry = vi.hoisted(() => ({ sections: [] as Section[] }));
vi.mock("@/features/tenancy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/tenancy")>();
  registry.sections.push(...actual.SECTIONS);
  return { ...actual, SECTIONS: registry.sections };
});
vi.mock("@/features/tenancy/server", () => ({
  requireLocationContext: vi.fn(),
}));
vi.mock("@/features/pos/server", () => ({ getSaleAvailability: vi.fn() }));
const received = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("@/features/pos/components", () => ({
  SaleEntry: (props: Record<string, unknown>) => {
    received.props.push(props);
    return <p>pantalla de venta</p>;
  },
}));

const renderPage = () =>
  SellPage({
    params: Promise.resolve({ locationId: LOC_NORTE_CENTRO }),
    searchParams: Promise.resolve({}),
  });

function setCashBuilt(built: boolean) {
  const next = registry.sections.map((s) =>
    s.key === "caja" ? { ...s, built } : s,
  );
  registry.sections.splice(0, registry.sections.length, ...next);
}

beforeEach(() => {
  vi.clearAllMocks();
  received.props = [];
  setCashBuilt(true);
  vi.mocked(getSaleAvailability).mockResolvedValue({ status: "no_cash" });
});

describe("página /l/[locationId]/vender", () => {
  it.each(["owner.norte", "manager.norte", "employee.norte"] as const)(
    "%s entra, y al cliente cruzan solo ids, la caja y el link para abrirla",
    async (user) => {
      const tenant = buildTenantContext(rowsFor(user));
      const access = resolveLocationAccess(tenant, LOC_NORTE_CENTRO);
      if (access.kind !== "ok") throw new Error("sin acceso");
      vi.mocked(requireLocationContext).mockResolvedValue(access.context);

      render(await renderPage());

      expect(requireLocationContext).toHaveBeenCalledWith(LOC_NORTE_CENTRO);
      expect(getSaleAvailability).toHaveBeenCalledWith(access.context);
      expect(screen.getByText("pantalla de venta")).toBeInTheDocument();
      expect(received.props[0]).toEqual({
        scope: {
          userId: tenant.user.id,
          organizationId: ORG_NORTE,
          locationId: LOC_NORTE_CENTRO,
        },
        availability: { status: "no_cash" },
        openCashHref: `/l/${LOC_NORTE_CENTRO}/caja?volver=vender`,
      });
    },
  );

  it("con la caja sin construir no arma un link roto", async () => {
    setCashBuilt(false);
    const access = resolveLocationAccess(
      buildTenantContext(rowsFor("employee.norte")),
      LOC_NORTE_CENTRO,
    );
    if (access.kind !== "ok") throw new Error("sin acceso");
    vi.mocked(requireLocationContext).mockResolvedValue(access.context);
    render(await renderPage());
    expect(received.props[0]).toMatchObject({ openCashHref: null });
  });

  it("un local ajeno: la guarda corta y no se lee la caja", async () => {
    vi.mocked(requireLocationContext).mockRejectedValue(
      new Error("NEXT_NOT_FOUND"),
    );
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getSaleAvailability).not.toHaveBeenCalled();
  });
});
