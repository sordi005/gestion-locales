"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ADMIN_NAV_ITEMS, activeAdminNavItem } from "../domain/admin-nav";

const LINK_CLASS =
  "flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground touch-manipulation outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-foreground aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground";

/**
 * Menú del admin: un componente cliente chico solo porque necesita la ruta actual
 * (`usePathname`) para marcar el ítem con `aria-current="page"`. En celular es una
 * fila que se desliza hacia los costados; en PC, una columna.
 */
export function AdminNav() {
  const current = activeAdminNavItem(usePathname());

  return (
    <nav aria-label="Menú del admin">
      <ul className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        {ADMIN_NAV_ITEMS.map((item) => (
          <li key={item.href} className="flex md:block">
            <Link
              href={item.href}
              aria-current={item === current ? "page" : undefined}
              className={LINK_CLASS}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
