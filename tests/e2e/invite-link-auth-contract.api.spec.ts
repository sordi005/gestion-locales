import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { buildInviteLink } from "@/features/platform-admin/domain/invite-link";

import {
  INVALID_LINK_MESSAGE,
  openEmailLinkAndContinue,
  recoveryNotices,
  submitLogin,
  submitNewPassword,
} from "./support/auth-ui";
import { findEmails } from "./support/mailpit";
import { shellText } from "./support/shell-ui";
import { isolatedEmail, retireUser } from "./support/supabase-admin";
import { expect, giveHome, test } from "./support/tenant-fixture";

// CONTRATO DE AUTH del modo `link` (C-07), a nivel de API: `generateLink({ type:
// "invite" })` con la secret key no manda ningún email, `buildInviteLink` arma un link a
// `/auth/confirm` que completa el alta, y un segundo `generateLink` para la misma cuenta
// pendiente anula el primer link. NO prueba la app: ese recorrido (pantalla del admin,
// diálogo del link, auditoría, reenvío) lo hace `invite-link-mode.link.spec.ts` contra la
// app corriendo con `INVITE_DELIVERY=link`. Cada test usa su propio
// `e2e-<aleatorio>@e2e.test`.

const FULL_NAME = "Invitada Por Link";

type Pending = { id: string; email: string };

/** Una entrega por link: lo que hace el servidor, con el `baseURL` como origen. */
async function deliverLink(
  admin: SupabaseClient,
  email: string,
  origin: string,
): Promise<{ userId: string; link: string }> {
  const { data, error } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
    options: { data: { full_name: FULL_NAME } },
  });
  if (error !== null) {
    throw new Error(
      `No se pudo generar el link para ${email}: ${error.message}.`,
    );
  }
  const link = buildInviteLink(origin, data.properties.hashed_token);
  if (!link.ok) {
    throw new Error(`No se pudo armar el link de invitación: ${link.error}.`);
  }
  return { userId: data.user.id, link: link.value };
}

function newPassword(): string {
  return `Nueva-${randomUUID()}`;
}

test.describe("contrato de Auth de la invitación por link", () => {
  test("generateLink + buildInviteLink: el link abre Continuar, define la contraseña e ingresa, sin ningún email", async ({
    page,
    admin,
    baseURL,
    tenant,
  }) => {
    const email = isolatedEmail();
    const { userId, link } = await deliverLink(admin, email, baseURL ?? "");
    const person: Pending = { id: userId, email };
    try {
      const url = new URL(link);
      expect(url.pathname).toBe("/auth/confirm");
      expect(url.searchParams.get("type")).toBe("invite");

      // Todavía sin aceptar, con el nombre ya cargado desde `data.full_name`.
      const pending = await admin.auth.admin.getUserById(userId);
      expect(pending.data.user?.email_confirmed_at ?? null).toBeNull();
      const profile = await admin
        .from("profiles")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle();
      expect(profile.data).toEqual({ full_name: FULL_NAME });

      // La membresía que la pantalla del admin habría creado.
      const { location } = await giveHome(tenant, person);

      await openEmailLinkAndContinue(page, link);
      await expect(page).toHaveURL("/actualizar-contrasena");

      const password = newPassword();
      await submitNewPassword(page, { password });
      await expect(page).toHaveURL("/login?aviso=contrasena-actualizada");

      await submitLogin(page, { email, password });
      await expect(page).toHaveURL(`/l/${location.id}/vender`);
      await expect(shellText(page, FULL_NAME)).toBeVisible();

      // La entrega por link no manda nada por correo.
      expect(await findEmails(email)).toEqual([]);
    } finally {
      await retireUser(admin, userId);
    }
  });

  test("reenvío: un segundo generateLink para la cuenta pendiente anula el primer link y el nuevo completa el ingreso", async ({
    page,
    admin,
    baseURL,
    tenant,
  }) => {
    const email = isolatedEmail();
    const first = await deliverLink(admin, email, baseURL ?? "");
    try {
      const second = await deliverLink(admin, email, baseURL ?? "");
      // Es la misma cuenta pendiente: la entrega nueva no crea otra.
      expect(second.userId).toBe(first.userId);
      expect(second.link).not.toBe(first.link);

      const { location } = await giveHome(tenant, {
        id: first.userId,
        email,
      });

      // El primer link ya no sirve: da el aviso de link inválido.
      await openEmailLinkAndContinue(page, first.link);
      await expect(page).toHaveURL("/recuperar-contrasena?error=link");
      await expect(recoveryNotices(page).invalidLink).toHaveText(
        INVALID_LINK_MESSAGE,
      );

      // El nuevo sí.
      await openEmailLinkAndContinue(page, second.link);
      await expect(page).toHaveURL("/actualizar-contrasena");
      const password = newPassword();
      await submitNewPassword(page, { password });
      await expect(page).toHaveURL("/login?aviso=contrasena-actualizada");

      await submitLogin(page, { email, password });
      await expect(page).toHaveURL(`/l/${location.id}/vender`);
      await expect(shellText(page, FULL_NAME)).toBeVisible();

      expect(await findEmails(email)).toEqual([]);
    } finally {
      await retireUser(admin, first.userId);
    }
  });
});
