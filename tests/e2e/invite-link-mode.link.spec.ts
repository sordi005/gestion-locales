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
import { findEmails } from "./support/mailpit";
import { shellText } from "./support/shell-ui";
import { storageStateFor } from "./support/storage-state";
import {
  findUserByEmail,
  isolatedEmail,
  retireUser,
} from "./support/supabase-admin";
import { test } from "./support/tenant-fixture";

// Specs member-invitations "Entrega por link" y auth-password-links "Invitación
// recibida", de punta a punta con la APP corriendo en modo `link` (staging): el
// proyecto `link-mode` apunta a un segundo servidor, arrancado con
// `INVITE_DELIVERY=link` (ver `playwright.config.ts`). El super-admin da de alta una
// organización y un local, invita por link, copia el link, y la persona lo abre en otro
// navegador. Lo que se verifica además: no sale ningún email, el link no queda en la
// auditoría ni en el almacenamiento del navegador, y el diálogo no lo vuelve a mostrar.
// El email es `e2e-<aleatorio>@e2e.test`; a la persona se la bloquea al terminar.

const PERSON_NAME = "Ana Link";
const LOCATION_NAME = "Local Centro";
const PREVIOUS_LINK_NOTICE = "El link anterior ya no sirve.";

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

/** El diálogo con el link y el link que muestra. */
async function readLinkDialog(page: Page, origin: string) {
  const dialog = page.getByRole("dialog", { name: "Link de invitación" });
  await expect(dialog).toBeVisible();
  const field = dialog.getByLabel("Link para copiar");
  const link = toBaseURL(await field.inputValue(), origin);
  return { dialog, link };
}

/** Todo lo que el navegador guarda en `localStorage` y `sessionStorage`, en un texto. */
function browserStorage(page: Page): Promise<string> {
  return page.evaluate(() =>
    JSON.stringify([
      Object.entries(window.localStorage),
      Object.entries(window.sessionStorage),
    ]),
  );
}

test.describe("super-admin (la app en modo link)", () => {
  test.use({
    storageState: storageStateFor("admin"),
    permissions: ["clipboard-read", "clipboard-write"],
  });

  test("invitar por link: se ve y se copia una vez, no sale email ni queda rastro, el reenvío anula el link anterior", async ({
    page,
    browser,
    baseURL,
    admin,
  }) => {
    const origin = baseURL ?? "";
    const email = isolatedEmail();
    const personContext = await browser.newContext({
      baseURL,
      storageState: { cookies: [], origins: [] },
    });
    try {
      // --- Alta de la organización y de su local. ---
      await page.goto("/admin/organizaciones/nueva");
      await enter(page.getByLabel("Nombre del comercio"), orgName());
      await press(page.getByRole("button", { name: "Crear organización" }));
      await expect(page).toHaveURL(/\/admin\/organizaciones\/[0-9a-f-]{36}$/);
      const organizationId = new URL(page.url()).pathname.split("/").pop();
      await enter(page.getByLabel("Nombre del local"), LOCATION_NAME);
      await press(
        page
          .getByRole("form", { name: "Agregar local" })
          .getByRole("button", { name: "Agregar local" }),
      );
      await expect(page.getByText("Agregamos el local.")).toBeVisible();

      // --- Invitación: el botón dice que genera un link, no que manda un email. ---
      await press(page.getByRole("button", { name: "Invitar", exact: true }));
      const form = page.getByRole("dialog", { name: "Invitar a una persona" });
      await enter(form.getByLabel("Email", { exact: true }), email);
      await enter(
        form.getByLabel("Nombre y apellido", { exact: true }),
        PERSON_NAME,
      );
      const checkbox = form.getByRole("checkbox", { name: LOCATION_NAME });
      await press(checkbox);
      await expect(checkbox).toBeChecked();
      await press(
        form.getByRole("button", {
          name: "Invitar y generar link",
          exact: true,
        }),
      );

      // --- El link aparece, se copia y es el que va a abrir la persona. ---
      const first = await readLinkDialog(page, origin);
      expect(new URL(first.link).pathname).toBe("/auth/confirm");
      await expect(first.dialog).toContainText(
        `mandáselo solo a ${PERSON_NAME}`,
      );
      await press(first.dialog.getByRole("button", { name: "Copiar" }));
      await expect(
        first.dialog.getByRole("button", { name: "Copiado" }),
      ).toBeVisible();
      // `readText` espera a que la página tenga el foco.
      await page.bringToFront();
      const copied = await page.evaluate(() =>
        window.navigator.clipboard.readText(),
      );
      expect(toBaseURL(copied, origin)).toBe(first.link);

      // --- No queda rastro: ni en la auditoría ni en el navegador. ---
      const token = new URL(first.link).searchParams.get("token_hash");
      if (token === null) throw new Error("El link no trae token_hash.");
      const person = await findUserByEmail(admin, email);
      if (person === null) throw new Error("No se creó la cuenta invitada.");
      const membership = await admin
        .from("memberships")
        .select("id")
        .eq("user_id", person.id)
        .single();
      expect(membership.error).toBeNull();
      const membershipId = membership.data?.id as string;
      const audit = await admin
        .from("audit_events")
        .select("action, payload")
        .eq("entity_id", membershipId)
        .eq("action", "invitations.sent");
      expect(audit.data).toEqual([
        {
          action: "invitations.sent",
          payload: { delivery: "link", account: "new" },
        },
      ]);
      const everyAudit = await admin
        .from("audit_events")
        .select("*")
        .eq("organization_id", organizationId);
      expect(JSON.stringify(everyAudit.data)).not.toContain(token);
      expect(JSON.stringify(everyAudit.data)).not.toContain("token_hash");
      const stored = await browserStorage(page);
      expect(stored).not.toContain(token);
      expect(stored).not.toContain("token_hash");

      // --- "Listo" lo borra: ni en pantalla ni después de recargar. ---
      await press(first.dialog.getByRole("button", { name: "Listo" }));
      await expect(first.dialog).toHaveCount(0);
      await page.reload();
      await expect(teamRow(page, PERSON_NAME)).toContainText(
        "Invitación pendiente",
      );
      await expect(page.getByLabel("Link para copiar")).toHaveCount(0);
      expect(await page.content()).not.toContain(token);
      expect(await browserStorage(page)).not.toContain(token);

      // --- Reenviar: un link nuevo, sin email, y el anterior deja de servir. ---
      await press(
        page.getByRole("button", {
          name: `Reenviar invitación a ${PERSON_NAME}`,
        }),
      );
      const second = await readLinkDialog(page, origin);
      await expect(second.dialog).toContainText(PREVIOUS_LINK_NOTICE);
      expect(second.link).not.toBe(first.link);
      const resent = await admin
        .from("audit_events")
        .select("payload")
        .eq("entity_id", membershipId)
        .eq("action", "invitations.resent");
      expect(resent.data).toEqual([
        { payload: { delivery: "link", account: "pending" } },
      ]);
      await press(second.dialog.getByRole("button", { name: "Listo" }));

      // --- La persona abre el primer link: vencido. El segundo completa el alta. ---
      const personPage = await personContext.newPage();
      await openEmailLinkAndContinue(personPage, first.link);
      await expect(personPage).toHaveURL("/recuperar-contrasena?error=link");
      await expect(recoveryNotices(personPage).invalidLink).toHaveText(
        INVALID_LINK_MESSAGE,
      );

      await openEmailLinkAndContinue(personPage, second.link);
      await expect(personPage).toHaveURL("/actualizar-contrasena");
      const password = `Nueva-${randomUUID()}`;
      await submitNewPassword(personPage, { password });
      await expect(personPage).toHaveURL("/login?aviso=contrasena-actualizada");
      await submitLogin(personPage, { email, password });
      await expect(personPage).toHaveURL(/\/l\/[0-9a-f-]{36}\/vender$/);
      await expect(shellText(personPage, PERSON_NAME)).toBeVisible();
      // Recién acá se afirma que nunca salió un email: la entrega es asíncrona y un
      // chequeo antes no probaría nada.
      expect(await findEmails(email)).toEqual([]);
    } finally {
      await personContext.close();
      const created = await findUserByEmail(admin, email);
      if (created !== null) await retireUser(admin, created.id);
    }
  });
});
