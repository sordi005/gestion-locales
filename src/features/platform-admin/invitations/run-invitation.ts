import { CALLBACK_PATH } from "@/features/auth/routing";
import { parseInviteDelivery, type InviteDelivery } from "@/shared/lib/env";
import { err, ok, type Result } from "@/shared/lib/result";

import {
  AUDIT_NOT_RECORDED_MESSAGE,
  INVALID_DELIVERY_CONFIG_MESSAGE,
  PREVIOUS_LINK_INVALID_MESSAGE,
  errorLogFields,
  errorSqlState,
  mapAdminDbError,
  mapAuthFailure,
  pendingDeliveryFailureMessage,
  resendDecisionMessage,
  type AuthFailureReason,
} from "../domain/errors";
import { buildInviteLink } from "../domain/invite-link";
import { decideInvitationPlan, decideResend } from "../domain/invitation-plan";
import type {
  AdminError,
  AdminResult,
  InviteOutcome,
  ResendOutcome,
} from "../domain/results";
import type {
  InviteMemberInput,
  ResendInvitationInput,
} from "../domain/schemas";
import type {
  DeleteUserResult,
  GenerateInviteLinkResult,
  InviteByEmailResult,
  InviteDeliveryInput,
} from "./auth-admin";

// Flujo de invitación (design D4/D5) y reenvío. Recibe TODO inyectado: las RPCs con
// la sesión del admin (`InvitationDb`), el puerto de Auth admin (único que toca la
// secret key) y el origen. No importa Next ni Supabase, así se prueba sin base.
// El link y el `hashed_token` solo viajan en el valor devuelto: nunca se loguean,
// ni se guardan, ni van a la auditoría. Lo único que se loguea de una falla es su
// tipo, su código y su estado.

type RpcResponse<R> = {
  readonly data: R | null;
  readonly error: unknown;
};

export type FoundAccountRow = {
  readonly user_id: string;
  readonly email_confirmed: boolean;
};

export type MemberRow = {
  readonly membership_id: string;
  readonly full_name: string;
  readonly email: string;
  readonly status: string;
  readonly invitation_pending: boolean;
};

/** Lo que hay que saber de la organización y los locales antes de invitar. */
export type InviteTarget = {
  /** `null` si la organización no existe (o el admin no la ve). */
  readonly organizationStatus: string | null;
  /** De los locales pedidos, los que son de esa organización y están activos. */
  readonly activeLocationIds: readonly string[];
};

export type InvitationDb = {
  /** Lectura con la sesión del admin, para frenar antes de cualquier llamada a Auth. */
  checkTarget(args: {
    readonly organizationId: string;
    readonly locationIds: readonly string[];
  }): PromiseLike<RpcResponse<InviteTarget>>;
  findUserByEmail(
    email: string,
  ): PromiseLike<RpcResponse<ReadonlyArray<FoundAccountRow>>>;
  addMembership(args: {
    readonly organizationId: string;
    readonly userId: string;
    readonly role: string;
    readonly locationIds: readonly string[];
  }): PromiseLike<RpcResponse<{ readonly id: string }>>;
  listMembers(
    organizationId: string,
  ): PromiseLike<RpcResponse<ReadonlyArray<MemberRow>>>;
  recordInvitation(args: {
    readonly membershipId: string;
    readonly delivery: InviteDelivery;
    readonly account: "new" | "pending";
    /** Solo en un reenvío (`invitations.resent`); sin la clave es `invitations.sent`. */
    readonly resend?: true;
  }): PromiseLike<{ readonly error: unknown }>;
};

export type AuthAdminPort = {
  readonly inviteByEmail: (
    input: InviteDeliveryInput,
  ) => Promise<InviteByEmailResult>;
  readonly generateInviteLink: (
    input: InviteDeliveryInput,
  ) => Promise<GenerateInviteLinkResult>;
  readonly deleteUser: (userId: string) => Promise<DeleteUserResult>;
};

export type InvitationDeps = {
  readonly db: InvitationDb;
  readonly auth: AuthAdminPort;
  /** Origen de la request (o `NEXT_PUBLIC_SITE_URL`), ya normalizado. */
  readonly origin: string;
  /** `INVITE_DELIVERY` tal cual está en el entorno (puede faltar o ser inválida). */
  readonly inviteDelivery: string | undefined;
};

const SCOPE = "[platform-admin/invitations]";

function logFailure(what: string, error: unknown): void {
  console.error(`${SCOPE} ${what}`, errorLogFields(error));
}

/** Cerrado: una configuración inválida no manda nada. Nunca se loguea su valor. */
function readDelivery(raw: string | undefined): InviteDelivery | null {
  try {
    return parseInviteDelivery({ INVITE_DELIVERY: raw });
  } catch {
    console.error(`${SCOPE} INVITE_DELIVERY es inválida: no se manda nada.`);
    return null;
  }
}

function withWarning<T extends object>(
  outcome: T,
  warning: string | undefined,
): T {
  return warning === undefined ? outcome : { ...outcome, warning };
}

type Account = { readonly userId: string; readonly emailConfirmed: boolean };

async function lookupAccount(
  db: InvitationDb,
  email: string,
): Promise<Result<Account | null, AdminError>> {
  try {
    const { data, error } = await db.findUserByEmail(email);
    if (error !== null && error !== undefined) {
      logFailure("la búsqueda de la cuenta falló", error);
      return err(mapAdminDbError(error, "membership"));
    }
    const row = data?.[0];
    return ok(
      row === undefined
        ? null
        : { userId: row.user_id, emailConfirmed: row.email_confirmed },
    );
  } catch (error) {
    logFailure("la búsqueda de la cuenta lanzó", error);
    return err(mapAdminDbError(error, "membership"));
  }
}

type MembershipFailure = {
  readonly error: AdminError;
  /** SQLSTATE de la falla (o `null`): decide si se puede compensar. */
  readonly code: string | null;
};

const ALREADY_MEMBER_CODE = "23505";

async function createMembership(
  db: InvitationDb,
  input: InviteMemberInput,
  userId: string,
): Promise<Result<string, MembershipFailure>> {
  try {
    const { data, error } = await db.addMembership({
      organizationId: input.organizationId,
      userId,
      role: input.role,
      locationIds: input.locationIds,
    });
    if (error !== null && error !== undefined) {
      logFailure("la membresía falló", error);
      return err({
        error: mapAdminDbError(error, "invitation"),
        code: errorSqlState(error),
      });
    }
    if (typeof data?.id !== "string") {
      return err({ error: mapAdminDbError(null, "invitation"), code: null });
    }
    return ok(data.id);
  } catch (error) {
    logFailure("la membresía lanzó", error);
    return err({
      error: mapAdminDbError(error, "invitation"),
      code: errorSqlState(error),
    });
  }
}

/**
 * Antes de cualquier llamada a Auth: la organización existe y está activa y cada local
 * pedido es de ella y está activo. Devuelve el mismo mensaje que daría la RPC; la RPC
 * sigue siendo la última guarda. Así no sale un email cuyo link quedaría muerto.
 */
async function checkTarget(
  db: InvitationDb,
  input: {
    readonly organizationId: string;
    readonly locationIds: readonly string[];
  },
): Promise<AdminError | null> {
  try {
    const { data, error } = await db.checkTarget({
      organizationId: input.organizationId,
      locationIds: input.locationIds,
    });
    if (error !== null && error !== undefined) {
      logFailure("la lectura del comercio falló", error);
      return mapAdminDbError(error, "invitation");
    }
    if (data === null || data === undefined) {
      return mapAdminDbError(null, "invitation");
    }
    if (data.organizationStatus === null) {
      return mapAdminDbError({ code: "P0002" }, "invitation");
    }
    if (data.organizationStatus !== "active") {
      return mapAdminDbError({ code: "55000" }, "invitation");
    }
    const active = new Set(data.activeLocationIds);
    if (!input.locationIds.every((id) => active.has(id))) {
      return mapAdminDbError({ code: "23503" }, "invitation");
    }
    return null;
  } catch (error) {
    logFailure("la lectura del comercio lanzó", error);
    return mapAdminDbError(error, "invitation");
  }
}

/**
 * Compensación: borra la cuenta recién creada, solo si sigue siendo suya. Otra request
 * puede haberla usado entre medio (la misma persona invitada a la vez), y ahí borrarla
 * le rompería el alta. Ante la duda no se borra: se loguea el motivo, nunca datos.
 */
async function deleteCreatedAccount(
  deps: InvitationDeps,
  userId: string,
  email: string,
  membershipCode: string | null,
): Promise<void> {
  if (membershipCode === ALREADY_MEMBER_CODE) {
    console.error(
      `${SCOPE} no se borra la cuenta: ya era parte del comercio.`,
      {
        code: membershipCode,
      },
    );
    return;
  }
  const { auth } = deps;
  try {
    const still = await lookupAccount(deps.db, email);
    if (
      !still.ok ||
      still.value === null ||
      still.value.userId !== userId ||
      still.value.emailConfirmed
    ) {
      console.error(`${SCOPE} no se borra la cuenta: ya no es seguro.`, {
        reason: !still.ok
          ? "lookup-failed"
          : still.value === null
            ? "not-found"
            : still.value.userId !== userId
              ? "other-account"
              : "confirmed",
      });
      return;
    }
    const result = await auth.deleteUser(userId);
    if (!result.ok) {
      console.error(`${SCOPE} no se pudo borrar la cuenta nueva.`, {
        code: result.code,
        status: result.status,
      });
    }
  } catch (error) {
    logFailure("el borrado de la cuenta nueva lanzó", error);
  }
}

/** Registra la entrega; si no queda, la invitación igual salió: se avisa. */
async function recordDelivery(
  db: InvitationDb,
  args: Parameters<InvitationDb["recordInvitation"]>[0],
): Promise<string | undefined> {
  try {
    const { error } = await db.recordInvitation(args);
    if (error !== null && error !== undefined) {
      logFailure("el registro de la invitación falló", error);
      return AUDIT_NOT_RECORDED_MESSAGE;
    }
    return undefined;
  } catch (error) {
    logFailure("el registro de la invitación lanzó", error);
    return AUDIT_NOT_RECORDED_MESSAGE;
  }
}

type DeliveryOutcome =
  { readonly kind: "email" } | { readonly kind: "link"; readonly url: string };

type DeliveryFailure = {
  readonly reason: AuthFailureReason;
  /** Cuenta que Auth llegó a crear aunque el link no sirva (para compensarla). */
  readonly createdUserId?: string;
};

/** La misma entrega para cuenta nueva, pendiente y reenvío (D5). */
async function deliver(
  deps: InvitationDeps,
  delivery: InviteDelivery,
  who: { readonly email: string; readonly fullName?: string },
): Promise<
  Result<
    { readonly userId: string; readonly outcome: DeliveryOutcome },
    DeliveryFailure
  >
> {
  // Sin nombre no se manda `data.full_name`: así no se pisa el que la cuenta ya tiene.
  const input: InviteDeliveryInput = {
    email: who.email,
    ...(who.fullName === undefined || who.fullName === ""
      ? {}
      : { fullName: who.fullName }),
    redirectTo: `${deps.origin}${CALLBACK_PATH}`,
  };

  if (delivery === "email") {
    const sent = await deps.auth.inviteByEmail(input);
    if (!sent.ok) {
      console.error(`${SCOPE} Auth no mandó la invitación.`, {
        reason: sent.reason,
        code: sent.code,
        status: sent.status,
      });
      return err({ reason: sent.reason });
    }
    return ok({ userId: sent.userId, outcome: { kind: "email" } });
  }

  const generated = await deps.auth.generateInviteLink(input);
  if (!generated.ok) {
    console.error(`${SCOPE} Auth no generó el link.`, {
      reason: generated.reason,
      code: generated.code,
      status: generated.status,
    });
    return err({ reason: generated.reason });
  }
  const link = buildInviteLink(deps.origin, generated.hashedToken);
  if (!link.ok) {
    console.error(`${SCOPE} el link generado no es válido.`, {
      reason: link.error,
    });
    return err({ reason: "failed", createdUserId: generated.userId });
  }
  return ok({
    userId: generated.userId,
    outcome: { kind: "link", url: link.value },
  });
}

/** Cuenta existente, o carrera en la que la pendiente aceptó: solo la membresía. */
async function joinExisting(
  deps: InvitationDeps,
  input: InviteMemberInput,
  account: Account,
): Promise<AdminResult<InviteOutcome>> {
  const membership = await createMembership(deps.db, input, account.userId);
  if (!membership.ok) return err(membership.error.error);
  return ok({ kind: "added-existing" });
}

/** Nombre que la cuenta ya tiene guardado (vía el equipo); vacío si no se pudo leer. */
async function storedName(
  db: InvitationDb,
  organizationId: string,
  membershipId: string,
): Promise<string> {
  try {
    const { data, error } = await db.listMembers(organizationId);
    if (error !== null && error !== undefined) {
      logFailure("la lectura del nombre guardado falló", error);
      return "";
    }
    return data?.find((m) => m.membership_id === membershipId)?.full_name ?? "";
  } catch (error) {
    logFailure("la lectura del nombre guardado lanzó", error);
    return "";
  }
}

/** Cuenta pendiente: membresía primero y después se vuelve a entregar la invitación. */
async function joinPending(
  deps: InvitationDeps,
  delivery: InviteDelivery,
  input: InviteMemberInput,
  account: Account,
): Promise<AdminResult<InviteOutcome>> {
  const membership = await createMembership(deps.db, input, account.userId);
  if (!membership.ok) return err(membership.error.error);

  // El nombre que se escribió ahora no pisa el que la cuenta pendiente ya tenía;
  // si no tenía ninguno, se usa el que escribió el admin.
  const stored = await storedName(
    deps.db,
    input.organizationId,
    membership.value,
  );
  const fullName = stored === "" ? input.fullName : stored;
  const delivered = await deliver(deps, delivery, {
    email: input.email,
    fullName,
  });
  if (!delivered.ok) {
    // Aceptó entre la búsqueda y la entrega: ya es una cuenta existente.
    if (delivered.error.reason === "email_exists") {
      return ok({ kind: "added-existing" });
    }
    // La membresía ya existe: la acción refresca el equipo para que se vea "Reenviar".
    return err({
      message: pendingDeliveryFailureMessage(delivered.error.reason),
      membershipCreated: true,
    });
  }

  const warning = await recordDelivery(deps.db, {
    membershipId: membership.value,
    delivery,
    account: "pending",
  });
  return ok(withWarning(delivered.value.outcome, warning));
}

/** Cuenta nueva: entrega (crea la cuenta) y después la membresía, con compensación. */
async function inviteNew(
  deps: InvitationDeps,
  delivery: InviteDelivery,
  input: InviteMemberInput,
): Promise<Result<InviteOutcome, AdminError | "race">> {
  const delivered = await deliver(deps, delivery, input);
  if (!delivered.ok) {
    const { reason, createdUserId } = delivered.error;
    if (createdUserId !== undefined) {
      await deleteCreatedAccount(deps, createdUserId, input.email, null);
    }
    return reason === "email_exists"
      ? err("race")
      : err({ message: mapAuthFailure(reason, "invite") });
  }

  const { userId, outcome } = delivered.value;
  const membership = await createMembership(deps.db, input, userId);
  if (!membership.ok) {
    await deleteCreatedAccount(
      deps,
      userId,
      input.email,
      membership.error.code,
    );
    return err(membership.error.error);
  }

  const warning = await recordDelivery(deps.db, {
    membershipId: membership.value,
    delivery,
    account: "new",
  });
  return ok(withWarning(outcome, warning));
}

export async function runInvitation(
  deps: InvitationDeps,
  input: InviteMemberInput,
): Promise<AdminResult<InviteOutcome>> {
  const delivery = readDelivery(deps.inviteDelivery);
  if (delivery === null) {
    return err({ message: INVALID_DELIVERY_CONFIG_MESSAGE });
  }

  const blocked = await checkTarget(deps.db, input);
  if (blocked !== null) return err(blocked);

  const found = await lookupAccount(deps.db, input.email);
  if (!found.ok) return found;

  let account = found.value;
  if (decideInvitationPlan(account) === "new") {
    const invited = await inviteNew(deps, delivery, input);
    if (invited.ok) return invited;
    if (invited.error !== "race") return err(invited.error);

    // Carrera: Auth dice que la cuenta existe aunque la búsqueda no la vio.
    const again = await lookupAccount(deps.db, input.email);
    if (!again.ok) return again;
    if (again.value === null) {
      return err({ message: mapAuthFailure("email_exists", "invite") });
    }
    account = again.value;
  }

  return decideInvitationPlan(account) === "existing"
    ? joinExisting(deps, input, account as Account)
    : joinPending(deps, delivery, input, account as Account);
}

async function findMember(
  db: InvitationDb,
  input: ResendInvitationInput,
): Promise<Result<MemberRow | null, AdminError>> {
  try {
    const { data, error } = await db.listMembers(input.organizationId);
    if (error !== null && error !== undefined) {
      logFailure("la lectura del equipo falló", error);
      return err(mapAdminDbError(error, "membership"));
    }
    const row = data?.find((m) => m.membership_id === input.membershipId);
    return ok(row ?? null);
  } catch (error) {
    logFailure("la lectura del equipo lanzó", error);
    return err(mapAdminDbError(error, "membership"));
  }
}

/**
 * Reenvía la invitación de una membresía pendiente. El email y el nombre salen de
 * `admin_list_members`, nunca de la entrada. No crea ni borra nada: la entrega nueva
 * anula el link anterior.
 */
export async function runResendInvitation(
  deps: InvitationDeps,
  input: ResendInvitationInput,
): Promise<AdminResult<ResendOutcome>> {
  const delivery = readDelivery(deps.inviteDelivery);
  if (delivery === null) {
    return err({ message: INVALID_DELIVERY_CONFIG_MESSAGE });
  }

  // Antes de cualquier llamada a Auth: un comercio suspendido no recibe invitaciones.
  const blocked = await checkTarget(deps.db, {
    organizationId: input.organizationId,
    locationIds: [],
  });
  if (blocked !== null) return err(blocked);

  const found = await findMember(deps.db, input);
  if (!found.ok) return found;
  const member = found.value;

  const decision = decideResend(
    member === null
      ? null
      : {
          status: member.status === "disabled" ? "disabled" : "active",
          invitationPending: member.invitation_pending,
        },
  );
  if (decision !== "resend" || member === null) {
    return err({
      message: resendDecisionMessage(
        decision === "resend" ? "not-found" : decision,
      ),
    });
  }

  const delivered = await deliver(deps, delivery, {
    email: member.email,
    fullName: member.full_name,
  });
  if (!delivered.ok) {
    return err({ message: mapAuthFailure(delivered.error.reason, "resend") });
  }

  const warning = await recordDelivery(deps.db, {
    membershipId: input.membershipId,
    delivery,
    account: "pending",
    resend: true,
  });
  const { outcome } = delivered.value;
  const base: ResendOutcome =
    outcome.kind === "email"
      ? {
          kind: "email",
          email: member.email,
          notice: PREVIOUS_LINK_INVALID_MESSAGE,
        }
      : {
          kind: "link",
          url: outcome.url,
          notice: PREVIOUS_LINK_INVALID_MESSAGE,
        };
  return ok(withWarning(base, warning));
}
