"use client";

import { EllipsisIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/shared/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/shared/ui/sheet";

import type { SectionKey } from "../domain/navigation";
import type { ShellSection } from "../domain/shell-model";
import { BOTTOM_BAR_ITEM_CLASS } from "./bottom-bar-item";
import { SectionIcon } from "./section-icon";

type MoreSheetProps = {
  sections: readonly ShellSection[];
  current: SectionKey | undefined;
};

/**
 * "Más" de la barra inferior: el resto de las secciones (C-22, D13). El marco sigue
 * montado al navegar, así que el panel se cierra al elegir una.
 */
export function MoreSheet({ sections, current }: MoreSheetProps) {
  const [open, setOpen] = useState(false);
  const isCurrent = sections.some((section) => section.key === current);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-current={isCurrent ? "true" : undefined}
          className={BOTTOM_BAR_ITEM_CLASS}
        >
          <EllipsisIcon aria-hidden="true" />
          <span>Más</span>
        </button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="max-h-[92dvh] gap-4 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>Más</SheetTitle>
          <SheetDescription>El resto de las secciones</SheetDescription>
        </SheetHeader>
        <nav aria-label="Más secciones">
          <ul className="flex flex-col gap-2">
            {sections.map((section) => (
              <li key={section.key}>
                <Button
                  asChild
                  variant={section.key === current ? "secondary" : "outline"}
                  className="h-11 w-full justify-start"
                >
                  <Link
                    href={section.href}
                    aria-current={section.key === current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                  >
                    <SectionIcon sectionKey={section.key} />
                    <span>{section.label}</span>
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        </nav>
        <SheetClose asChild>
          <Button variant="ghost" className="h-11">
            Cerrar
          </Button>
        </SheetClose>
      </SheetContent>
    </Sheet>
  );
}
