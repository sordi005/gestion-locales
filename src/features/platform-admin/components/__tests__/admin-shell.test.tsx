import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PRODUCT_NAME } from "@/shared/lib/brand";

import { AdminShell } from "../admin-shell";

// Spec platform-admin-area "Marco propio del admin" y app-shell "Un solo main en
// el admin": el marco muestra el producto, "Super-admin", la persona, un menú con
// el ítem actual en `aria-current="page"` y "Cerrar sesión", y dibuja el único
// `<main id="contenido">` (el menú queda fuera). Se simulan los bordes: la ruta
// actual, la Server Action de cierre y la limpieza local.

const route = vi.hoisted(() => ({ pathname: "/admin/organizaciones" }));

vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
vi.mock("@/features/auth/actions", () => ({ logout: vi.fn() }));
vi.mock("@/features/auth/logout-cleanup", () => ({
  runLogoutCleanups: vi.fn(async () => {}),
}));

function renderShell(userName = "Admin Demo") {
  render(
    <AdminShell userName={userName}>
      <h1>Contenido de la pantalla</h1>
    </AdminShell>,
  );
  return {
    header: screen.getByRole("banner"),
    nav: screen.getByRole("navigation", { name: "Menú del admin" }),
    main: screen.getByRole("main"),
  };
}

beforeEach(() => {
  route.pathname = "/admin/organizaciones";
});

describe("AdminShell — marco", () => {
  it("muestra el nombre del producto, Super-admin, la persona y Cerrar sesión en el encabezado", () => {
    const { header } = renderShell("Admin Demo");

    expect(within(header).getByText(PRODUCT_NAME)).toBeVisible();
    expect(within(header).getByText("Super-admin")).toBeVisible();
    expect(within(header).getByText("Admin Demo")).toBeVisible();
    expect(
      within(header).getByRole("button", { name: "Cerrar sesión" }),
    ).toBeEnabled();
  });

  it("muestra a la persona sin nombre con lo que reciba (su email)", () => {
    const { header } = renderShell("admin@demo.test");

    expect(within(header).getByText("admin@demo.test")).toBeVisible();
  });

  it("el nombre del producto no se traduce", () => {
    const { header } = renderShell();

    expect(within(header).getByText(PRODUCT_NAME)).toHaveAttribute(
      "translate",
      "no",
    );
  });

  it("dibuja un único main con id contenido, con las páginas adentro", () => {
    const { main } = renderShell();

    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(main).toHaveAttribute("id", "contenido");
    expect(
      within(main).getByRole("heading", { name: "Contenido de la pantalla" }),
    ).toBeVisible();
  });

  it("el menú, el encabezado y Cerrar sesión quedan fuera del main", () => {
    const { header, nav, main } = renderShell();

    expect(main).not.toContainElement(header);
    expect(main).not.toContainElement(nav);
    expect(
      within(main).queryByRole("button", { name: "Cerrar sesión" }),
    ).not.toBeInTheDocument();
  });
});

describe("AdminShell — menú", () => {
  it("tiene Organizaciones y Base de productos, con sus destinos", () => {
    const { nav } = renderShell();

    expect(
      within(nav).getByRole("link", { name: "Organizaciones" }),
    ).toHaveAttribute("href", "/admin/organizaciones");
    expect(
      within(nav).getByRole("link", { name: "Base de productos" }),
    ).toHaveAttribute("href", "/admin/base-de-productos");
    expect(within(nav).getAllByRole("link")).toHaveLength(2);
  });

  it.each([
    ["/admin/organizaciones", "Organizaciones", "Base de productos"],
    ["/admin/organizaciones/nueva", "Organizaciones", "Base de productos"],
    [
      "/admin/organizaciones/00000000-0000-4000-8000-000000000001",
      "Organizaciones",
      "Base de productos",
    ],
    ["/admin/base-de-productos", "Base de productos", "Organizaciones"],
  ])("en %s marca %s como actual y no a %s", (pathname, current, other) => {
    route.pathname = pathname;
    const { nav } = renderShell();

    expect(within(nav).getByRole("link", { name: current })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: other })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("en una ruta que no es del menú no marca ningún ítem", () => {
    route.pathname = "/admin";
    const { nav } = renderShell();

    for (const link of within(nav).getAllByRole("link")) {
      expect(link).not.toHaveAttribute("aria-current");
    }
  });
});
