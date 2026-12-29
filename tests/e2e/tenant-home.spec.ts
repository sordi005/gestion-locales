import { expect, test } from "@playwright/test";

import { SESSION_COOKIE } from "./support/auth-ui";
import { storageStateFor } from "./support/storage-state";
import type { StorageStateUser } from "./support/storage-state";

// Spec tenant-context "Redirección de inicio por rol y dispositivo" y spec
// platform-admin-area "Inicio del super-admin" (C-07: ya no hay pantalla provisoria): cada persona del seed entra por `/` y llega a su
// inicio. Corre en `desktop-keyboard` y en `mobile` (Pixel 7, `Sec-CH-UA-Mobile: ?1`):
// todos van a Vender (C-19), salvo el dueño en el celular, que va a la caja (C-22).
// Las sesiones guardadas son de solo lectura: acá solo se abre `/`.

const LOCAL_CENTRO_NORTE = "00000000-0000-4000-b000-000000000001";
const LOCAL_CENTRO_SUR = "00000000-0000-4000-b000-000000000002";

const WITH_ONE_LOCATION: ReadonlyArray<{
  user: StorageStateUser;
  role: string;
  locationId: string;
  /** "Catálogo" es de dueño y encargado; "Productos" (C-12) lo ven los tres roles. */
  hasCatalog: boolean;
}> = [
  {
    user: "employee.norte",
    role: "empleado",
    locationId: LOCAL_CENTRO_NORTE,
    hasCatalog: false,
  },
  {
    user: "manager.sur",
    role: "encargado",
    locationId: LOCAL_CENTRO_SUR,
    hasCatalog: true,
  },
  {
    user: "owner.norte",
    role: "dueño",
    locationId: LOCAL_CENTRO_NORTE,
    hasCatalog: true,
  },
];

for (const { user, role, locationId, hasCatalog } of WITH_ONE_LOCATION) {
  test.describe(`${user} (${role} con un solo local)`, () => {
    test.use({ storageState: storageStateFor(user) });

    test("/ termina en su pantalla de inicio, y el inicio lista sus secciones", async ({
      page,
      isMobile,
    }) => {
      const title = role === "dueño" && isMobile ? "Caja" : "Vender";
      await page.goto("/");

      await expect(page).toHaveURL(`/l/${locationId}/${title.toLowerCase()}`);
      await expect(
        page.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();

      await page.goto(`/l/${locationId}`);
      await expect(
        page.getByRole("heading", { level: 1, name: "Local Centro" }),
      ).toBeVisible();
      // Con "Productos" (C-12) construido, los tres roles ven la lista de secciones y no
      // el aviso de "muy pronto"; "Catálogo" (C-09) es solo de dueño y encargado.
      const soon = page.getByText(
        "Muy pronto vas a poder vender y manejar la caja",
      );
      const sections = page.getByRole("list", { name: "Secciones del local" });
      await expect(
        sections.getByRole("link", { name: "Productos" }),
      ).toBeVisible();
      await expect(soon).toHaveCount(0);
      await expect(
        sections.getByRole("link", { name: "Catálogo" }),
      ).toHaveCount(hasCatalog ? 1 : 0);
    });
  });
}

test.describe("owner.sur (dueño con dos locales)", () => {
  test.use({ storageState: storageStateFor("owner.sur") });

  test("/ termina en el selector de local", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL("/locales");
    await expect(
      page.getByRole("heading", { level: 1, name: "Elegí un local" }),
    ).toBeVisible();
  });
});

test.describe("admin (super-admin sin locales)", () => {
  test.use({ storageState: storageStateFor("admin") });

  test("/ termina en el listado de organizaciones del admin, con su nombre, y sigue con la sesión abierta", async ({
    page,
    context,
  }) => {
    await page.goto("/");

    // No es falta de acceso: no se lo manda a la salida ni se le cierra la sesión.
    await expect(page).toHaveURL("/admin/organizaciones");
    await expect(
      page.getByRole("heading", { level: 1, name: "Organizaciones" }),
    ).toBeVisible();
    await expect(page.getByText("Admin Demo", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Cerrar sesión" }),
    ).toBeVisible();

    expect(
      (await context.cookies()).some(({ name }) => SESSION_COOKIE.test(name)),
    ).toBe(true);
    // Y la sesión sigue sirviendo al recargar.
    await page.reload();
    await expect(page).toHaveURL("/admin/organizaciones");
    await expect(
      page.getByRole("heading", { level: 1, name: "Organizaciones" }),
    ).toBeVisible();
  });
});
