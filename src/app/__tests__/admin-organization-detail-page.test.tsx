import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import OrganizationDetailPage from "@/app/(app)/admin/organizaciones/[orgId]/page";
import {
  getOrganizationDetail,
  readDeliveryMode,
} from "@/features/platform-admin/server";
import { requirePlatformAdmin } from "@/features/tenancy/server";

// Spec platform-admin-area "Detalle de la organización con sus locales": solo el
// super-admin (la guarda va primero y por su cuenta); `orgId` mal formado o
// inexistente es el 404 uniforme (lo lanza la lectura); la página le pasa a la vista
// el detalle y el modo de entrega leído en el servidor.

vi.mock("@/features/tenancy/server", () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock("@/features/platform-admin/server", () => ({
  getOrganizationDetail: vi.fn(),
  readDeliveryMode: vi.fn(),
}));
vi.mock("@/features/platform-admin/components", () => ({
  OrganizationDetailView: ({
    detail,
    deliveryMode,
  }: {
    detail: { organization: { name: string } };
    deliveryMode: string | null;
  }) => <p>{`detalle de ${detail.organization.name} (${deliveryMode})`}</p>,
}));

const ORG = "11111111-1111-4111-8111-111111111111";

function renderPage(orgId = ORG) {
  return OrganizationDetailPage({
    params: Promise.resolve({ orgId }),
  } as never);
}

beforeEach(() => {
  vi.mocked(requirePlatformAdmin)
    .mockReset()
    .mockResolvedValue({} as never);
  vi.mocked(getOrganizationDetail)
    .mockReset()
    .mockResolvedValue({
      organization: {
        id: ORG,
        name: "Kiosco El Sol",
        slug: "kiosco-el-sol",
        status: "active",
        timezone: "America/Argentina/Mendoza",
      },
      locations: [],
      members: [],
    });
  vi.mocked(readDeliveryMode).mockReset().mockReturnValue("link");
});

describe("página /admin/organizaciones/[orgId]", () => {
  it("llama a la guarda, lee el detalle del orgId de la URL y le pasa el modo de entrega", async () => {
    render(await renderPage());

    expect(requirePlatformAdmin).toHaveBeenCalledTimes(1);
    expect(getOrganizationDetail).toHaveBeenCalledWith(ORG);
    expect(
      screen.getByText("detalle de Kiosco El Sol (link)"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
  });

  it("si la guarda corta (404), no lee nada", async () => {
    vi.mocked(requirePlatformAdmin).mockRejectedValue(
      new Error("NEXT_NOT_FOUND"),
    );

    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getOrganizationDetail).not.toHaveBeenCalled();
  });

  it.each(["no-es-uuid", "00000000-0000-4000-8000-000000000000"])(
    "si la lectura no encuentra la organización (%s), el 404 sube sin dibujar nada",
    async (orgId) => {
      vi.mocked(getOrganizationDetail).mockRejectedValue(
        new Error("NEXT_NOT_FOUND"),
      );

      await expect(renderPage(orgId)).rejects.toThrow("NEXT_NOT_FOUND");
      expect(getOrganizationDetail).toHaveBeenCalledWith(orgId);
    },
  );
});
