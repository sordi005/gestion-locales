import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LogoutCleanups } from "@/app/logout-cleanups";
import {
  collectLogoutWarnings,
  runLogoutCleanups,
} from "@/features/auth/logout-cleanup";
import { clearSavedCounts } from "@/features/cash/logout-cleanup";
import { clearCatalogCache } from "@/features/catalog/logout-cleanup";
import {
  clearSavedCarts,
  unpaidSaleWarning,
} from "@/features/pos/logout-cleanup";

// Spec auth-session "Cerrar sesión...": el punto único de registro de las tareas
// de limpieza vive en la capa `app` y se monta en todas las páginas. C-11 registra
// ahí la caché del catálogo (`catalog-cache`) C-19 el carrito (`pos-cart`) y C-23 el
// conteo de la caja (`cash-count`).

vi.mock("@/features/catalog/logout-cleanup", () => ({
  clearCatalogCache: vi.fn(async () => {}),
}));
vi.mock("@/features/cash/logout-cleanup", () => ({
  clearSavedCounts: vi.fn(),
}));
vi.mock("@/features/pos/logout-cleanup", () => ({
  clearSavedCarts: vi.fn(async () => {}),
  unpaidSaleWarning: vi.fn(async () => null),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("LogoutCleanups", () => {
  it("no dibuja nada: solo existe para cargar el registro de tareas en toda página", () => {
    const { container } = render(<LogoutCleanups />);

    expect(container).toBeEmptyDOMElement();
  });

  it.each(["logout", "login-screen"] as const)(
    "con motivo %s vacía el catálogo y les pasa el motivo al carrito y al conteo de caja",
    async (reason) => {
      await runLogoutCleanups(reason);

      // El motivo no es una opción de la limpieza del catálogo: no la recibe.
      expect(clearCatalogCache).toHaveBeenCalledExactlyOnceWith();
      expect(clearSavedCarts).toHaveBeenCalledExactlyOnceWith(reason);
      expect(clearSavedCounts).toHaveBeenCalledExactlyOnceWith(reason);
    },
  );

  it("registra el aviso de la venta sin cobrar", async () => {
    vi.mocked(unpaidSaleWarning).mockResolvedValueOnce("Hay una venta.");

    expect(await collectLogoutWarnings()).toEqual(["Hay una venta."]);
  });

  it("si la limpieza de la caché falla, no frena el cierre de sesión ni la del carrito", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    vi.mocked(clearCatalogCache).mockRejectedValueOnce(
      new Error("sin IndexedDB"),
    );

    await expect(runLogoutCleanups("logout")).resolves.toBeUndefined();

    expect(clearSavedCarts).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("catalog-cache"),
      expect.any(Error),
    );
    consoleError.mockRestore();
  });
});
