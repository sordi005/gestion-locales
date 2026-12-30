"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/shared/ui/sidebar";

import { splitBottomBar } from "../domain/bottom-bar";
import { currentSectionKey } from "../domain/shell-model";
import type { ShellSection } from "../domain/shell-model";
import { BOTTOM_BAR_ITEM_CLASS } from "./bottom-bar-item";
import { MoreSheet } from "./more-sheet";
import { SectionIcon } from "./section-icon";

// Las dos navegaciones del marco (menú lateral de PC y barra inferior del
// celular) son componentes cliente chicos solo porque necesitan la ruta actual
// (`usePathname`) para marcar la sección con `aria-current="page"`. Reciben las
// secciones ya resueltas por el servidor (`ShellModel`): nada más.

type SectionsProps = {
  sections: readonly ShellSection[];
};

/** Menú lateral (PC): un `nav` con una entrada por sección visible. */
export function SidebarNav({ sections }: SectionsProps) {
  const current = currentSectionKey(usePathname(), sections);

  return (
    <nav aria-label="Menú principal">
      <SidebarGroup>
        <SidebarGroupContent>
          <SidebarMenu>
            {sections.map((section) => (
              <SidebarMenuItem key={section.key}>
                <SidebarMenuButton
                  asChild
                  size="lg"
                  isActive={section.key === current}
                >
                  <Link
                    href={section.href}
                    aria-current={section.key === current ? "page" : undefined}
                  >
                    <SectionIcon sectionKey={section.key} />
                    <span>{section.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </nav>
  );
}

type BottomNavProps = SectionsProps & {
  /** Último ítem de la barra: el botón "Cuenta" (lo arma el marco). */
  children: ReactNode;
};

/** Barra inferior (celular): un `nav` con las secciones, "Más" si no entran, y "Cuenta". */
export function BottomNav({ sections, children }: BottomNavProps) {
  const current = currentSectionKey(usePathname(), sections);
  const { bar, more } = splitBottomBar(sections);

  return (
    <nav
      aria-label="Menú inferior"
      className="sticky bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
    >
      <ul className="flex items-stretch gap-1 px-2 py-1">
        {bar.map((section) => (
          <li key={section.key} className="flex flex-1">
            <Link
              href={section.href}
              aria-current={section.key === current ? "page" : undefined}
              className={BOTTOM_BAR_ITEM_CLASS}
            >
              <SectionIcon sectionKey={section.key} />
              <span>{section.label}</span>
            </Link>
          </li>
        ))}
        {more.length === 0 ? null : (
          <li className="flex flex-1">
            <MoreSheet sections={more} current={current} />
          </li>
        )}
        <li className="flex flex-1">{children}</li>
      </ul>
    </nav>
  );
}
