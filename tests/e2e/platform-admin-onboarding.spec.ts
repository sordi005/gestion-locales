import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import {
  INVALID_LINK_MESSAGE,
  openEmailLinkAndContinue,
  recoveryNotices,
  submitLogin,
  submitNewPassword,
} from "./support/auth-ui";
import { enter, expect, press } from "./support/catalog-ui";
import { toBaseURL } from "./support/links";
import { extractLink, findEmails, waitForEmail } from "./support/mailpit";
import { shellText } from "./support/shell-ui";
import { storageStateFor } from "./support/storage-state";
import {
  findUserByEmail,
  isolatedEmail,
  retireUser,
} from "./support/supabase-admin";
import { test } from "./support/tenant-fixture";

// Specs platform-admin-area, org-provisioning y member-invitations (modo `email`, el
// de local): el super-admin da de alta una organización, le agrega un local, invita a
// una persona, le reenvía la invitación, la suma a una segunda organización y la
// deshabilita y reactiva; la persona acepta la invitación en otro navegador. Todo lo
// que se crea es `e2e-…` (la organización y el email); el seed (`@demo.test`) solo
// ingresa y lee, y la sesión guardada del admin es de solo lectura. Las organizaciones
// no se pueden borrar (las membresías no tienen DELETE): quedan en la base local hasta
// un `supabase db reset`; a la persona se la bloquea al terminar (`retireUser`).

const NOT_FOUND_TITLE = "No encontramos esta página";
const INVITE_SUBJECT = "Te invitaron a [NOMBRE-PRODUCTO]";
const PERSON_NAME = "Ana E2E";
const LOCATION_NAME = "Local Centro";

// `next dev` compila cada pantalla la primera vez y el flujo pasa por muchas.
test.describe.configure({ timeout: 240_000 });

function orgName(): string {
  return `e2e-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

/** La fila de una persona en la lista "Equipo" del detalle. */
function teamRow(page: Page, name: string) {
  return page
    .getByRole("list", { name: "Equipo" })
    .getByRole("listitem")
    .filter({ hasText: name });
}

/** Completa y envía el diálogo "Invitar" (rol por defecto: empleado). */
async function inviteThroughUi(
  page: Page,
  person: { email: string; fullName: string },
  locationName: string,
): Promise<void> {
  await press(page.getByRole("button", { name: "Invitar", exact: true }));
  const dialog = page.getByRole("dialog", { name: "Invitar a una persona" });
  await enter(dialog.getByLabel("Email", { exact: true }), person.email);
  await enter(
    dialog.getByLabel("Nombre y apellido", { exact: true }),
    person.fullName,
  );
  const checkbox = dialog.getByRole("checkbox", { name: locationName });
  await press(checkbox);
  await expect(checkbox).toBeChecked();
  await press(
    dialog.getByRole("button", { name: "Invitar y mandar email", exact: true }),
  );
}

/** Cambia el estado de la membresía desde la fila: botón y confirmación. */
async function confirmMemberAction(
  page: Page,
  rowButton: string,
  confirmLabel: string,
): Promise<void> {
  await press(page.getByRole("button", { name: rowButton, exact: true }));
  const dialog = page.getByRole("alertdialog");
  await press(dialog.getByRole("button", { name: confirmLabel, exact: true }));
  await expect(dialog).toHaveCount(0);
}

test.describe("super-admin", () => {
  test.use({ storageState: storageStateFor("admin") });

  test("alta de organización, local e invitación; reenvío, segunda organización, deshabilitar y reactivar", async ({
    page,
    browser,
    baseURL,
    admin,
    tenant,
  }) => {
    const origin = baseURL ?? "";
    const name = orgName();
    const email = isolatedEmail();
    const person = { email, fullName: PERSON_NAME };
    // La persona ingresa en otro navegador, sin la sesión del admin.
    const personContext = await browser.newContext({
      baseURL,
      storageState: { cookies: [], origins: [] },
    });
    try {
      // --- Alta de la organización (el slug se sugiere desde el nombre). ---
      await page.goto("/admin/organizaciones");
      await expect(
        page.getByRole("heading", { level: 1, name: "Organizaciones" }),
      ).toBeVisible();
      await press(page.getByRole("link", { name: "Nueva organización" }));
      await expect(page).toHaveURL("/admin/organizaciones/nueva");
      await enter(page.getByLabel("Nombre del comercio"), name);
      await expect(page.getByLabel("Slug", { exact: true })).toHaveValue(name);
      await press(page.getByRole("button", { name: "Crear organización" }));
      await expect(page).toHaveURL(/\/admin\/organizaciones\/[0-9a-f-]{36}$/);
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      const detailPath = new URL(page.url()).pathname;

      // --- Sin local activo no se puede invitar; se agrega uno. ---
      await expect(
        page.getByRole("button", { name: "Invitar", exact: true }),
      ).toBeDisabled();
      await expect(page.getByText("Primero agregá un local")).toBeVisible();
      await enter(page.getByLabel("Nombre del local"), LOCATION_NAME);
      await press(
        page
          .getByRole("form", { name: "Agregar local" })
          .getByRole("button", { name: "Agregar local" }),
      );
      await expect(page.getByText("Agregamos el local.")).toBeVisible();
      await expect(
        page.getByRole("list", { name: "Locales" }).getByText(LOCATION_NAME),
      ).toBeVisible();

      // --- Invitación (modo email): llega un email a la dirección. ---
      await inviteThroughUi(page, person, LOCATION_NAME);
      await expect(
        page.getByText(`Le mandamos la invitación a ${email}.`),
      ).toBeVisible();
      const first = await waitForEmail(email, { subject: INVITE_SUBJECT });
      const firstLink = toBaseURL(extractLink(first), origin);
      await expect(teamRow(page, PERSON_NAME)).toContainText(
        "Invitación pendiente",
      );

      // --- Reenviar invitación: un segundo email, y el primer link deja de servir. ---
      await press(
        page.getByRole("button", {
          name: `Reenviar invitación a ${PERSON_NAME}`,
        }),
      );
      await expect(
        page.getByText(
          `Le reenviamos la invitación a ${email}. El link anterior ya no sirve.`,
        ),
      ).toBeVisible();
      await expect.poll(async () => (await findEmails(email)).length).toBe(2);
      const resent = (await findEmails(email)).find(
        (message) => message.id !== first.id,
      );
      if (resent === undefined) throw new Error("Falta el segundo email.");
      const lastLink = toBaseURL(extractLink(resent), origin);
      expect(lastLink).not.toBe(firstLink);

      const personPage = await personContext.newPage();
      await openEmailLinkAndContinue(personPage, firstLink);
      await expect(personPage).toHaveURL("/recuperar-contrasena?error=link");
      await expect(recoveryNotices(personPage).invalidLink).toHaveText(
        INVALID_LINK_MESSAGE,
      );

      // --- Con el último link define la contraseña y entra a su local. ---
      await openEmailLinkAndContinue(personPage, lastLink);
      await expect(personPage).toHaveURL("/actualizar-contrasena");
      const password = `Nueva-${randomUUID()}`;
      await submitNewPassword(personPage, { password });
      await expect(personPage).toHaveURL("/login?aviso=contrasena-actualizada");
      await submitLogin(personPage, { email, password });
      await expect(personPage).toHaveURL(/\/l\/[0-9a-f-]{36}$/);
      await expect(shellText(personPage, PERSON_NAME)).toBeVisible();
      const homePath = new URL(personPage.url()).pathname;
      await expect(
        personPage.getByRole("heading", { level: 1, name: LOCATION_NAME }),
      ).toBeVisible();

      // En el equipo ya no hay nada que reenviar.
      await page.reload();
      await expect(teamRow(page, PERSON_NAME)).toBeVisible();
      await expect(teamRow(page, PERSON_NAME)).not.toContainText(
        "Invitación pendiente",
      );
      await expect(
        page.getByRole("button", { name: /^Reenviar invitación/ }),
      ).toHaveCount(0);

      // --- Segunda organización: la cuenta ya existe, no llega otro email. ---
      await tenant.addLocation("Local Este");
      await page.goto(`/admin/organizaciones/${tenant.organization.id}`);
      await inviteThroughUi(page, person, "Local Este");
      await expect(
        page.getByText(
          `Ya tenía cuenta: ahora también es parte de ${tenant.organization.name}.`,
        ),
      ).toBeVisible();
      expect(await findEmails(email)).toHaveLength(2);
      await personPage.goto("/");
      await expect(personPage).toHaveURL("/locales");
      await expect(
        personPage.getByRole("heading", { level: 1, name: "Elegí un local" }),
      ).toBeVisible();

      // --- Deshabilitar en la primera: en su próximo toque no entra ahí. ---
      await page.goto(detailPath);
      await confirmMemberAction(
        page,
        `Deshabilitar a ${PERSON_NAME}`,
        "Deshabilitar",
      );
      await expect(
        page.getByRole("button", { name: `Reactivar a ${PERSON_NAME}` }),
      ).toBeVisible();
      const response = await personPage.goto(homePath);
      expect(response?.status()).toBe(404);
      await expect(
        personPage.getByRole("heading", { level: 1, name: NOT_FOUND_TITLE }),
      ).toBeVisible();

      // --- Reactivar: en su próximo toque vuelve a entrar a su local. ---
      await confirmMemberAction(
        page,
        `Reactivar a ${PERSON_NAME}`,
        "Reactivar",
      );
      await expect(
        page.getByRole("button", { name: `Deshabilitar a ${PERSON_NAME}` }),
      ).toBeVisible();
      await personPage.goto(homePath);
      await expect(personPage).toHaveURL(homePath);
      await expect(
        personPage.getByRole("heading", { level: 1, name: LOCATION_NAME }),
      ).toBeVisible();
    } finally {
      await personContext.close();
      const created = await findUserByEmail(admin, email);
      if (created !== null) await retireUser(admin, created.id);
    }
  });

  test("el listado muestra la organización: tarjetas en celular, tabla en PC", async ({
    page,
    isMobile,
    tenant,
  }) => {
    const { name, id } = tenant.organization;
    await page.goto("/admin/organizaciones");
    await expect(
      page.getByRole("heading", { level: 1, name: "Organizaciones" }),
    ).toBeVisible();

    // Los dos dibujos están en el DOM y el CSS muestra uno solo.
    const cards = page.getByRole("list", { name: "Organizaciones" });
    const table = page.getByRole("table");
    if (isMobile) {
      await expect(cards.getByRole("link", { name })).toBeVisible();
      await expect(table).toHaveCount(0);
    } else {
      await expect(
        table.getByRole("row").filter({ hasText: name }),
      ).toBeVisible();
      await expect(cards).toHaveCount(0);
    }

    await press(page.getByRole("link", { name }));
    await expect(page).toHaveURL(`/admin/organizaciones/${id}`);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  });
});

test.describe("owner.norte (dueño, no es super-admin)", () => {
  test.use({ storageState: storageStateFor("owner.norte") });

  test("/admin/organizaciones responde 404", async ({ page }) => {
    const response = await page.goto("/admin/organizaciones");

    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { level: 1, name: NOT_FOUND_TITLE }),
    ).toBeVisible();
  });
});
