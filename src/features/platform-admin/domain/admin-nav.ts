// Ítems del menú del admin y cuál está activo según la ruta. Es independiente del
// marco de los comercios (`tenancy/domain/navigation.ts`). Módulo puro.

export const ADMIN_PATH = "/admin";
export const ADMIN_ORGANIZATIONS_PATH = "/admin/organizaciones";
export const ADMIN_PRODUCTS_PATH = "/admin/base-de-productos";

export type AdminNavItem = {
  readonly href: string;
  readonly label: string;
};

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  { href: ADMIN_ORGANIZATIONS_PATH, label: "Organizaciones" },
  { href: ADMIN_PRODUCTS_PATH, label: "Base de productos" },
];

/** El ítem de la ruta actual (la propia o una de sus subrutas), o null. */
export function activeAdminNavItem(pathname: string): AdminNavItem | null {
  const path = pathname.replace(/\/+$/, "");
  return (
    ADMIN_NAV_ITEMS.find(
      (item) => path === item.href || path.startsWith(`${item.href}/`),
    ) ?? null
  );
}
