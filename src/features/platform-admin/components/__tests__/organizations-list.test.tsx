import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { OrganizationListItem } from "../../domain/views";
import { OrganizationsList } from "../organizations-list";

// Spec platform-admin-area "Listado y alta de organizaciones": nombre, slug, estado
// y cantidad de locales, con un enlace al detalle. Tabla en PC y tarjetas en
// celular (los dos dibujos están en el DOM; el CSS muestra uno).

const ITEMS: readonly OrganizationListItem[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Kiosco El Sol",
    slug: "kiosco-el-sol",
    status: "active",
    locationCount: 2,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Almacén Rosa",
    slug: "almacen-rosa",
    status: "suspended",
    locationCount: 0,
  },
];

describe("OrganizationsList", () => {
  it("la tabla de PC muestra nombre, slug, estado y locales, con enlace al detalle", () => {
    render(<OrganizationsList organizations={ITEMS} />);

    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3); // encabezado + 2
    expect(
      within(rows[1]!).getByRole("link", { name: "Kiosco El Sol" }),
    ).toHaveAttribute(
      "href",
      "/admin/organizaciones/11111111-1111-4111-8111-111111111111",
    );
    expect(rows[1]).toHaveTextContent("kiosco-el-sol");
    expect(rows[1]).toHaveTextContent("Activa");
    expect(rows[1]).toHaveTextContent("2");
    expect(rows[2]).toHaveTextContent("Suspendida");
  });

  it("las tarjetas de celular repiten los datos con el mismo enlace", () => {
    render(<OrganizationsList organizations={ITEMS} />);

    const list = screen.getByRole("list", { name: "Organizaciones" });
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(
      within(cards[0]!).getByRole("link", { name: "Kiosco El Sol" }),
    ).toHaveAttribute(
      "href",
      "/admin/organizaciones/11111111-1111-4111-8111-111111111111",
    );
    expect(cards[0]).toHaveTextContent("kiosco-el-sol");
    expect(cards[0]).toHaveTextContent("2 locales");
    expect(cards[1]).toHaveTextContent("Sin locales");
  });

  it.each([
    [0, "Sin locales"],
    [1, "1 local"],
    [3, "3 locales"],
  ])("la tarjeta con %i locales dice %j", (count, text) => {
    render(
      <OrganizationsList
        organizations={[{ ...ITEMS[0]!, locationCount: count }]}
      />,
    );

    const card = within(
      screen.getByRole("list", { name: "Organizaciones" }),
    ).getByRole("listitem");
    expect(card).toHaveTextContent(text);
  });

  it("sin organizaciones muestra el aviso y ninguna tabla", () => {
    render(<OrganizationsList organizations={[]} />);

    expect(
      screen.getByText("Todavía no hay organizaciones. Creá la primera."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
