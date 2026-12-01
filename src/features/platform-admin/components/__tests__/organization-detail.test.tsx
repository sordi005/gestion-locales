import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { OrganizationDetail } from "../../domain/views";
import { OrganizationDetailView } from "../organization-detail";

// Spec platform-admin-area "Detalle de la organización con sus locales" y "Equipo de
// la organización": los datos de la organización, sus locales con "Agregar local" y
// el equipo con "Invitar". Sin locales activos "Invitar" dice "Primero agregá un
// local". Las acciones están simuladas.

vi.mock("../../actions", () => ({
  createLocation: vi.fn(),
  inviteMember: vi.fn(),
  disableMembership: vi.fn(),
  reactivateMembership: vi.fn(),
  resendInvitation: vi.fn(),
}));

const DETAIL: OrganizationDetail = {
  organization: {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Kiosco El Sol",
    slug: "kiosco-el-sol",
    status: "active",
    timezone: "America/Argentina/Mendoza",
  },
  locations: [
    { id: "l-1", name: "Centro", address: "San Martín 100", status: "active" },
  ],
  members: [
    {
      membershipId: "m-1",
      userId: "u-1",
      fullName: "Ana Pérez",
      email: "ana@ejemplo.com",
      role: "employee",
      status: "active",
      locationIds: ["l-1"],
      invitationPending: true,
    },
    {
      membershipId: "m-2",
      userId: "u-2",
      fullName: "Beto Gómez",
      email: "beto@ejemplo.com",
      role: "owner",
      status: "disabled",
      locationIds: [],
      invitationPending: false,
    },
  ],
};

describe("OrganizationDetailView", () => {
  it("muestra los datos de la organización y un enlace para volver al listado", () => {
    render(<OrganizationDetailView detail={DETAIL} deliveryMode="email" />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Kiosco El Sol" }),
    ).toBeInTheDocument();
    const header = screen.getByRole("banner");
    expect(header).toHaveTextContent("kiosco-el-sol");
    expect(header).toHaveTextContent("Activa");
    expect(header).toHaveTextContent("Mendoza");
    expect(
      screen.getByRole("link", { name: "Volver a organizaciones" }),
    ).toHaveAttribute("href", "/admin/organizaciones");
  });

  it("lista los locales y el equipo con las acciones de cada fila", () => {
    render(<OrganizationDetailView detail={DETAIL} deliveryMode="email" />);

    const locations = screen.getByRole("list", { name: "Locales" });
    expect(within(locations).getByText("San Martín 100")).toBeInTheDocument();

    const team = screen.getByRole("list", { name: "Equipo" });
    const [ana, beto] = within(team).getAllByRole("listitem");
    expect(ana).toHaveTextContent("Invitación pendiente");
    expect(
      within(ana!).getByRole("button", { name: /^Reenviar invitación/ }),
    ).toBeInTheDocument();
    expect(
      within(ana!).getByRole("button", { name: /^Deshabilitar/ }),
    ).toBeInTheDocument();
    expect(beto).toHaveTextContent("Deshabilitada");
    expect(
      within(beto!).getByRole("button", { name: /^Reactivar/ }),
    ).toBeInTheDocument();
  });

  it("con un local activo 'Invitar' está habilitado", () => {
    render(<OrganizationDetailView detail={DETAIL} deliveryMode="email" />);

    expect(screen.getByRole("button", { name: "Invitar" })).toBeEnabled();
  });

  it("una organización recién creada (sin locales ni equipo): 'Invitar' deshabilitado con 'Primero agregá un local'", () => {
    render(
      <OrganizationDetailView
        detail={{ ...DETAIL, locations: [], members: [] }}
        deliveryMode="email"
      />,
    );

    expect(screen.getByRole("button", { name: "Invitar" })).toBeDisabled();
    expect(screen.getByText("Primero agregá un local")).toBeInTheDocument();
    expect(
      screen.getByText("Todavía no hay nadie en el equipo."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Equipo" }),
    ).not.toBeInTheDocument();
  });

  it("una zona desconocida se muestra tal cual", () => {
    render(
      <OrganizationDetailView
        detail={{
          ...DETAIL,
          organization: { ...DETAIL.organization, timezone: "UTC" },
        }}
        deliveryMode="email"
      />,
    );

    expect(screen.getByText("UTC")).toBeInTheDocument();
  });
});
