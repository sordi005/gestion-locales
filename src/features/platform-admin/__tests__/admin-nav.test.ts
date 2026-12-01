import { describe, expect, it } from "vitest";

import {
  ADMIN_NAV_ITEMS,
  ADMIN_ORGANIZATIONS_PATH,
  ADMIN_PRODUCTS_PATH,
  activeAdminNavItem,
} from "../domain/admin-nav";

describe("menú del admin", () => {
  it("tiene Organizaciones y Base de productos, en ese orden", () => {
    expect(ADMIN_NAV_ITEMS).toEqual([
      { href: "/admin/organizaciones", label: "Organizaciones" },
      { href: "/admin/base-de-productos", label: "Base de productos" },
    ]);
    expect(ADMIN_NAV_ITEMS.map((item) => item.href)).toEqual([
      ADMIN_ORGANIZATIONS_PATH,
      ADMIN_PRODUCTS_PATH,
    ]);
  });

  it.each([
    ["/admin/organizaciones", "/admin/organizaciones"],
    ["/admin/organizaciones/nueva", "/admin/organizaciones"],
    [
      "/admin/organizaciones/0192f0c8-0000-7000-8000-000000000001",
      "/admin/organizaciones",
    ],
    ["/admin/base-de-productos", "/admin/base-de-productos"],
    ["/admin/base-de-productos/", "/admin/base-de-productos"],
    ["/admin", null],
    ["/admin/organizaciones-viejas", null],
    ["/admin/otra", null],
    ["/", null],
  ])("la ruta %s marca %s", (pathname, expected) => {
    expect(activeAdminNavItem(pathname)?.href ?? null).toBe(expected);
  });
});
