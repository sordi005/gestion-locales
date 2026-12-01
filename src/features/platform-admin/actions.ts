"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import type { z } from "zod";

import { resolveRedirectOrigin } from "@/features/auth/routing";
import { requirePlatformAdmin } from "@/features/tenancy/server";
import { createClient } from "@/shared/db/server";
import { readPublicEnv } from "@/shared/lib/env";
import { err, ok, type Result } from "@/shared/lib/result";

import {
  MEMBERSHIP_ALREADY_ACTIVE_MESSAGE,
  MEMBERSHIP_ALREADY_DISABLED_MESSAGE,
  errorLogFields,
  mapAdminDbError,
  type DbOperation,
} from "./domain/errors";
import { ORGANIZATIONS_PATH, organizationDetailPath } from "./domain/paths";
import type {
  AdminError,
  AdminResult,
  CreateLocationState,
  CreateOrganizationState,
  InviteMemberState,
  ResendOutcome,
} from "./domain/results";
import {
  createLocationSchema,
  createOrganizationSchema,
  fieldErrorsFromZod,
  inviteMemberSchema,
  membershipActionSchema,
  resendInvitationSchema,
} from "./domain/schemas";
import {
  deleteUser,
  generateInviteLink,
  inviteByEmail,
} from "./invitations/auth-admin";
import { createInvitationDb } from "./invitations/invitation-db";
import {
  runInvitation,
  runResendInvitation,
  type InvitationDeps,
} from "./invitations/run-invitation";

// Acciones del super-admin sobre organizaciones, locales y equipo (design D3/D4).
// Cada una abre con `requirePlatformAdmin()`, escrita LITERAL en su cuerpo y antes de
// abrir la base (la convención de guardas la busca ahí); sigue con Zod (nada inválido
// toca Supabase) y escribe con la SESIÓN DEL ADMIN (`createClient`): la base sigue
// siendo la frontera. Auth admin entra solo por el puerto de `invitations/`. Los
// formularios usan `(prevState, formData)` por `useActionState`; los botones de fila,
// `(input: unknown) => AdminResult<T>`. Nunca viaja texto de Postgres ni de Auth. El
// link de invitación sale solo en la respuesta de la acción. Un archivo `"use server"`
// solo exporta funciones: tipos y esquemas viven en `domain/`.

const GENERIC_INVALID_MESSAGE = "Los datos no son válidos.";

type FormErrorState = {
  readonly message?: string;
  readonly fieldErrors?: AdminError["fieldErrors"];
};

function formError(error: AdminError): FormErrorState {
  return error.fieldErrors === undefined
    ? { message: error.message }
    : { message: error.message, fieldErrors: error.fieldErrors };
}

/** Entrada inválida de un botón de fila: el primer mensaje y los campos con error. */
function invalidInput(error: z.ZodError): AdminError {
  const fieldErrors = fieldErrorsFromZod(error);
  return {
    message: Object.values(fieldErrors)[0] ?? GENERIC_INVALID_MESSAGE,
    fieldErrors,
  };
}

/** Un `redirect` o `notFound` lanza: por eso nada de esto envuelve a esas llamadas. */
async function createdId(
  operation: DbOperation,
  call: () => PromiseLike<{
    readonly data: { readonly id: string } | null;
    readonly error: unknown;
  }>,
): Promise<Result<string, AdminError>> {
  try {
    const { data, error } = await call();
    if (error !== null && error !== undefined) {
      console.error(
        `[platform-admin] la escritura de ${operation} falló`,
        errorLogFields(error),
      );
      return err(mapAdminDbError(error, operation));
    }
    if (typeof data?.id !== "string") {
      return err(mapAdminDbError(null, operation));
    }
    return ok(data.id);
  } catch (error) {
    console.error(
      `[platform-admin] la escritura de ${operation} lanzó`,
      errorLogFields(error),
    );
    return err(mapAdminDbError(error, operation));
  }
}

type SupabaseSession = Awaited<ReturnType<typeof createClient>>;

async function invitationDeps(
  client: SupabaseSession,
): Promise<InvitationDeps> {
  const origin = resolveRedirectOrigin({
    originHeader: (await headers()).get("origin"),
    siteUrl: readPublicEnv().siteUrl,
  });
  return {
    db: createInvitationDb(client),
    auth: { inviteByEmail, generateInviteLink, deleteUser },
    origin,
    inviteDelivery: process.env.INVITE_DELIVERY,
  };
}

type MembershipStatus = "active" | "disabled";

/** `update … set status = to where id = … and status = from`, con la sesión del admin. */
async function changeMembershipStatus(
  input: unknown,
  change: {
    readonly from: MembershipStatus;
    readonly to: MembershipStatus;
    readonly noRowMessage: string;
  },
): Promise<AdminResult<{ readonly membershipId: string }>> {
  const parsed = membershipActionSchema.safeParse(input);
  if (!parsed.success) return err(invalidInput(parsed.error));

  const client = await createClient();
  try {
    const { data, error } = await client
      .from("memberships")
      .update({ status: change.to })
      .eq("id", parsed.data.membershipId)
      .eq("status", change.from)
      .select("id, organization_id")
      .maybeSingle();
    if (error !== null && error !== undefined) {
      console.error(
        "[platform-admin] el cambio de estado falló",
        errorLogFields(error),
      );
      return err(mapAdminDbError(error, "membership"));
    }
    if (data === null) return err({ message: change.noRowMessage });
    revalidatePath(organizationDetailPath(data.organization_id));
    return ok({ membershipId: data.id });
  } catch (error) {
    console.error(
      "[platform-admin] el cambio de estado lanzó",
      errorLogFields(error),
    );
    return err(mapAdminDbError(error, "membership"));
  }
}

/** Crea la organización y redirige a su detalle (después de revalidar el listado). */
export async function createOrganization(
  _previousState: CreateOrganizationState,
  formData: FormData,
): Promise<CreateOrganizationState> {
  await requirePlatformAdmin();
  const parsed = createOrganizationSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
    timezone: formData.get("timezone"),
  });
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const client = await createClient();
  const created = await createdId("organization", () =>
    client.rpc("create_organization", {
      p_name: parsed.data.name,
      p_slug: parsed.data.slug,
      p_timezone: parsed.data.timezone,
    }),
  );
  if (!created.ok) return formError(created.error);

  revalidatePath(ORGANIZATIONS_PATH);
  // Fuera de cualquier try/catch: `redirect` lanza y Next lo necesita así.
  redirect(organizationDetailPath(created.value));
}

/** Agrega un local a una organización y refresca su detalle. */
export async function createLocation(
  _previousState: CreateLocationState,
  formData: FormData,
): Promise<CreateLocationState> {
  await requirePlatformAdmin();
  const parsed = createLocationSchema.safeParse({
    organizationId: formData.get("organizationId"),
    name: formData.get("name"),
    address: formData.get("address") ?? undefined,
  });
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const client = await createClient();
  const created = await createdId("location", () =>
    client.rpc("create_location", {
      p_organization_id: parsed.data.organizationId,
      p_name: parsed.data.name,
      p_address: parsed.data.address,
    }),
  );
  if (!created.ok) return formError(created.error);

  revalidatePath(organizationDetailPath(parsed.data.organizationId));
  return { result: { locationId: created.value } };
}

/** Invita a una persona al equipo (cuenta nueva, pendiente o existente). */
export async function inviteMember(
  _previousState: InviteMemberState,
  formData: FormData,
): Promise<InviteMemberState> {
  await requirePlatformAdmin();
  const parsed = inviteMemberSchema.safeParse({
    organizationId: formData.get("organizationId"),
    email: formData.get("email"),
    fullName: formData.get("fullName"),
    role: formData.get("role"),
    locationIds: formData.getAll("locationIds"),
  });
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const client = await createClient();
  const result = await runInvitation(await invitationDeps(client), parsed.data);
  if (!result.ok) {
    // La membresía puede haber quedado creada (la entrega a una cuenta pendiente falló):
    // el equipo se refresca para que aparezca la fila con "Reenviar invitación".
    if (result.error.membershipCreated === true) {
      revalidatePath(organizationDetailPath(parsed.data.organizationId));
    }
    return formError(result.error);
  }

  revalidatePath(organizationDetailPath(parsed.data.organizationId));
  return { result: result.value };
}

/** Deshabilita una membresía activa: la persona deja de entrar en su próximo toque. */
export async function disableMembership(
  input: unknown,
): Promise<AdminResult<{ readonly membershipId: string }>> {
  await requirePlatformAdmin();
  return changeMembershipStatus(input, {
    from: "active",
    to: "disabled",
    noRowMessage: MEMBERSHIP_ALREADY_DISABLED_MESSAGE,
  });
}

/** Reactiva una membresía deshabilitada, con el mismo rol y los mismos locales. */
export async function reactivateMembership(
  input: unknown,
): Promise<AdminResult<{ readonly membershipId: string }>> {
  await requirePlatformAdmin();
  return changeMembershipStatus(input, {
    from: "disabled",
    to: "active",
    noRowMessage: MEMBERSHIP_ALREADY_ACTIVE_MESSAGE,
  });
}

/** Reenvía la invitación de una membresía pendiente; el link nuevo anula el anterior. */
export async function resendInvitation(
  input: unknown,
): Promise<AdminResult<ResendOutcome>> {
  await requirePlatformAdmin();
  const parsed = resendInvitationSchema.safeParse(input);
  if (!parsed.success) return err(invalidInput(parsed.error));

  const client = await createClient();
  const result = await runResendInvitation(
    await invitationDeps(client),
    parsed.data,
  );
  if (result.ok) {
    revalidatePath(organizationDetailPath(parsed.data.organizationId));
  }
  return result;
}
