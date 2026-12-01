import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AdminLayout from "@/app/(app)/admin/layout";
import { requirePlatformAdmin } from "@/features/tenancy/server";

// Spec platform-admin-area "Área /admin solo para el super-admin" y "Marco propio
// del admin": el layout llama a `requirePlatformAdmin` por su cuenta y primero, y
// dibuja las páginas hijas dentro de `AdminShell` con el nombre de la persona.
// Se simulan la guarda y el marco.

const shell = vi.hoisted(() => ({ received: [] as string[] }));

vi.mock("@/features/tenancy/server", () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock("@/features/platform-admin/components", () => ({
  AdminShell: ({
    userName,
    children,
  }: {
    userName: string;
    children: ReactNode;
  }) => {
    shell.received.push(userName);
    return <div data-testid="admin-shell">{children}</div>;
  },
}));

const admin = (displayName: string) => ({
  id: "user-1",
  email: "admin@demo.test",
  displayName,
});

function renderLayout(children: ReactNode = "contenido") {
  return AdminLayout({ children });
}

beforeEach(() => {
  vi.mocked(requirePlatformAdmin).mockReset();
  shell.received.length = 0;
});

describe("layout /admin", () => {
  it("llama a requirePlatformAdmin una sola vez", async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(admin("Admin Demo"));

    render(await renderLayout());

    expect(requirePlatformAdmin).toHaveBeenCalledTimes(1);
  });

  it.each(["Admin Demo", "admin@demo.test"])(
    "le pasa al marco el nombre a mostrar (%s) y nada más de la persona",
    async (displayName) => {
      vi.mocked(requirePlatformAdmin).mockResolvedValue(admin(displayName));

      render(await renderLayout());

      expect(shell.received).toEqual([displayName]);
    },
  );

  it("dibuja las páginas hijas dentro del marco", async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(admin("Admin Demo"));

    render(await renderLayout(<p>página de organizaciones</p>));

    expect(
      within(screen.getByTestId("admin-shell")).getByText(
        "página de organizaciones",
      ),
    ).toBeVisible();
  });

  it("si la guarda corta (404 o /login), no dibuja el marco ni las páginas", async () => {
    vi.mocked(requirePlatformAdmin).mockRejectedValue(
      new Error("NEXT_NOT_FOUND"),
    );

    await expect(renderLayout(<p>secreto</p>)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(shell.received).toEqual([]);
  });
});
