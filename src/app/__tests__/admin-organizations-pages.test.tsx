import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import OrganizationsPage from "@/app/(app)/admin/organizaciones/page";
import NewOrganizationPage from "@/app/(app)/admin/organizaciones/nueva/page";
import { listOrganizations } from "@/features/platform-admin/server";
import { requirePlatformAdmin } from "@/features/tenancy/server";

// Spec platform-admin-area "Listado y alta de organizaciones": el listado y el alta
// son del super-admin (la guarda va primero, por su cuenta), el listado lee con la
// sesión del admin y tiene "Nueva organización"; ninguna página dibuja su propio
// `<main>` (el único es el de AdminShell).

vi.mock("@/features/tenancy/server", () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock("@/features/platform-admin/server", () => ({
  listOrganizations: vi.fn(),
}));
vi.mock("@/features/platform-admin/components", () => ({
  OrganizationsList: ({
    organizations,
  }: {
    organizations: readonly { name: string }[];
  }) => <p>{`lista de ${organizations.length}`}</p>,
  OrganizationForm: () => <p>formulario de alta</p>,
}));

beforeEach(() => {
  vi.mocked(requirePlatformAdmin)
    .mockReset()
    .mockResolvedValue({} as never);
  vi.mocked(listOrganizations)
    .mockReset()
    .mockResolvedValue([
      {
        id: "o-1",
        name: "Kiosco El Sol",
        slug: "kiosco-el-sol",
        status: "active",
        locationCount: 1,
      },
    ]);
});

describe("página /admin/organizaciones", () => {
  it("llama a la guarda, lee con la sesión del admin y muestra el listado y 'Nueva organización'", async () => {
    render(await OrganizationsPage());

    expect(requirePlatformAdmin).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "Organizaciones" }),
    ).toBeVisible();
    expect(screen.getByText("lista de 1")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Nueva organización" }),
    ).toHaveAttribute("href", "/admin/organizaciones/nueva");
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
  });

  it("si la guarda corta (404), no lee ninguna organización", async () => {
    vi.mocked(requirePlatformAdmin).mockRejectedValue(
      new Error("NEXT_NOT_FOUND"),
    );

    await expect(OrganizationsPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(listOrganizations).not.toHaveBeenCalled();
  });
});

describe("página /admin/organizaciones/nueva", () => {
  it("llama a la guarda y muestra el formulario con un enlace para volver", async () => {
    render(await NewOrganizationPage());

    expect(requirePlatformAdmin).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "Nueva organización" }),
    ).toBeVisible();
    expect(screen.getByText("formulario de alta")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Volver a organizaciones" }),
    ).toHaveAttribute("href", "/admin/organizaciones");
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
  });

  it("si la guarda corta (404), no dibuja el formulario", async () => {
    vi.mocked(requirePlatformAdmin).mockRejectedValue(
      new Error("NEXT_NOT_FOUND"),
    );

    await expect(NewOrganizationPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
