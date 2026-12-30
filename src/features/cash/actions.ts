"use server";

import { revalidatePath } from "next/cache";

import { requireLocationContext } from "@/features/tenancy/server";
import { createClient } from "@/shared/db/server";
import { dbErrorLogFields, readDbError } from "@/shared/lib/db-errors";
import { fromCents } from "@/shared/lib/money";
import { domainError, err, ok } from "@/shared/lib/result";
import type { ActionResult, DomainErrorCode } from "@/shared/lib/result";

import { canSeeCloseSummary, closeSessionArgs } from "./domain/close";
import type { CloseCashResult } from "./domain/close";
import { mapCashError } from "./domain/cash-errors";
import { canSeeCash } from "./domain/live-cash";
import { isSameMovement } from "./domain/movements";
import { numericText } from "./domain/numeric";
import { cashOpenHref } from "./domain/open-href";
import type { OpenCashResult } from "./domain/open-result";
import {
  cashFieldError,
  closeCashSessionSchema,
  createSupplierSchema,
  openCashSessionSchema,
  registerMovementSchema,
  voidMovementSchema,
} from "./domain/schemas";
import type {
  CloseCashSessionInput,
  CreateSupplierInput,
  OpenCashSessionInput,
  RegisterMovementInput,
  VoidMovementInput,
} from "./domain/schemas";
import { readSessionState } from "./close-queries";
import {
  isSessionForgotten,
  readActiveRegisterId,
  readMovementState,
  readProfileNames,
  readRegisterSession,
  readSavedMovement,
  readSupplierByName,
} from "./queries";
import type { SupplierOption } from "./queries";

// Las escrituras de la pantalla de caja (C-22). Cada una pasa por la guarda del local,
// corta sola con el comercio suspendido y valida con Zod antes de tocar la base.
// `CJ-E10` quiere decir "no sé si se guardó": reintentar lo mismo es seguro.

/** Solo paso, tipo de error, código y restricción (regla dura 15). */
function logFailure(action: string, step: string, error: unknown): void {
  console.error("[cash]", { action, step, ...dbErrorLogFields(error) });
}

const fail = (code: DomainErrorCode) => err(domainError(code));
const invalidField = (field: string) => err(domainError("CJ-E06", { field }));

/** Un error de la base, traducido; al log solo va lo que no se reconoce. */
function rejected(action: string, step: string, error: unknown) {
  const mapped = mapCashError(error);
  if (mapped.code === "CJ-E10") logFailure(action, step, error);
  return err(mapped);
}

/**
 * Abre la caja del local (D4). Que otra persona la haya abierto antes no es un error:
 * hay una caja abierta, que era el objetivo, y la respuesta dice quién y con cuánto.
 */
export async function openCashSession(
  locationId: string,
  input: OpenCashSessionInput,
): Promise<ActionResult<OpenCashResult>> {
  const { organization, user } = await requireLocationContext(locationId);
  if (!organization.writable) return fail("CJ-E07");
  const parsed = openCashSessionSchema.safeParse(input);
  if (!parsed.success) return fail("CJ-E03");
  const { openingFloatCents } = parsed.data;

  let step = "register";
  try {
    const client = await createClient();
    const registerId = await readActiveRegisterId(client, {
      organizationId: organization.id,
      locationId,
    });
    if (registerId === null) return fail("CJ-E07");

    step = "open_cash_session";
    const { error } = await client.rpc("open_cash_session", {
      p_register_id: registerId,
      p_opening_float: numericText(fromCents(openingFloatCents)),
    });
    if (error === null) {
      revalidatePath(cashOpenHref(locationId));
      return ok({ status: "opened" });
    }
    const mapped = mapCashError(error);
    if (mapped.code !== "CJ-E01" && mapped.code !== "CJ-E02") {
      return rejected("openCashSession", step, error);
    }

    step = "already_open";
    revalidatePath(cashOpenHref(locationId));
    const session = await readRegisterSession(client, registerId);
    // Se cerró entre el rechazo y esta lectura: reintentar la abre.
    if (session === null) return fail("CJ-E10");
    const [forgotten, names] = await Promise.all([
      isSessionForgotten(client, session.id),
      readProfileNames(client, [session.openedBy]),
    ]);
    const isRetry =
      !forgotten &&
      session.openedBy === user.id &&
      session.openingFloatCents === openingFloatCents;
    if (isRetry) return ok({ status: "opened" });
    return ok({
      status: "already_open",
      openedByName:
        session.openedBy === null
          ? null
          : (names.get(session.openedBy) ?? null),
      openingFloatCents: session.openingFloatCents,
      forgotten,
    });
  } catch (error) {
    logFailure("openCashSession", step, error);
    return fail("CJ-E10");
  }
}

/**
 * Carga un gasto, un pago a proveedor, un retiro o un aporte (D7). Reenviar lo MISMO es
 * seguro: se busca el id antes de insertar y otra vez si la base lo rechaza, para que el
 * reintento de algo que sí entró no conteste "la caja no está abierta".
 */
export async function registerCashMovement(
  locationId: string,
  input: RegisterMovementInput,
): Promise<ActionResult<{ readonly id: string }>> {
  const { organization } = await requireLocationContext(locationId);
  if (!organization.writable) return fail("CJ-E07");
  const parsed = registerMovementSchema.safeParse(input);
  if (!parsed.success) return invalidField(cashFieldError(parsed.error));
  const movement = parsed.data;

  let step = "find";
  try {
    const client = await createClient();
    const answerIfSaved = async () => {
      const saved = await readSavedMovement(client, locationId, movement.id);
      if (saved === null) return null;
      if (!isSameMovement(saved, movement)) return invalidField("id");
      revalidatePath(cashOpenHref(locationId));
      return ok({ id: movement.id });
    };

    const before = await answerIfSaved();
    if (before !== null) return before;

    step = "insert";
    const { error } = await client.from("cash_movements").insert({
      id: movement.id,
      organization_id: organization.id,
      location_id: locationId,
      cash_session_id: movement.sessionId,
      type: movement.type,
      amount: numericText(fromCents(movement.amountCents)),
      description: movement.description,
      supplier_id: movement.supplierId,
    });
    if (error !== null) {
      step = "find_after_rejection";
      const after = await answerIfSaved();
      if (after !== null) return after;
    }
    // También si se rechazó: la caja pudo cerrarse y la pantalla tiene que mostrarlo.
    revalidatePath(cashOpenHref(locationId));
    return error === null
      ? ok({ id: movement.id })
      : rejected("registerCashMovement", "insert", error);
  } catch (error) {
    logFailure("registerCashMovement", step, error);
    return fail("CJ-E10");
  }
}

/**
 * Anula un movimiento, solo `owner` y `manager` (D8). Si la caja se cerró o no hay
 * permiso, RLS no da error: cambia 0 filas. Por eso se pide la fila de vuelta y, si no
 * vino, se averigua por qué. Nunca se dice "listo" con 0 filas.
 */
export async function voidCashMovement(
  locationId: string,
  input: VoidMovementInput,
): Promise<ActionResult<{ readonly id: string }>> {
  const { organization, role } = await requireLocationContext(locationId);
  if (!organization.writable || !canSeeCash(role)) return fail("CJ-E07");
  const parsed = voidMovementSchema.safeParse(input);
  if (!parsed.success) return invalidField(cashFieldError(parsed.error));
  const { movementId, reason } = parsed.data;

  let step = "update";
  try {
    const client = await createClient();
    const { data, error } = await client
      .from("cash_movements")
      .update({ status: "voided", void_reason: reason })
      .eq("id", movementId)
      .eq("location_id", locationId)
      .eq("status", "registered")
      .neq("type", "refund")
      .select("id");
    revalidatePath(cashOpenHref(locationId));
    if (error !== null) return rejected("voidCashMovement", step, error);
    if (data.length > 0) return ok({ id: movementId });

    step = "why_no_rows";
    const state = await readMovementState(client, locationId, movementId);
    if (state?.status === "voided") return ok({ id: movementId });
    return fail(state?.sessionStatus === "closed" ? "CJ-E04" : "CJ-E07");
  } catch (error) {
    logFailure("voidCashMovement", step, error);
    return fail("CJ-E10");
  }
}

/**
 * Cierra la caja con lo contado (C-23, D4). La fila que devuelve la base trae el esperado
 * y la diferencia: acá se descarta, y los números los lee la página del resumen. `CJ-E05`
 * vuelve sin montos ni signo (DD-40).
 */
export async function closeCashSession(
  locationId: string,
  input: CloseCashSessionInput,
): Promise<ActionResult<CloseCashResult>> {
  const { organization, role, user } = await requireLocationContext(locationId);
  if (!organization.writable) return fail("CJ-E07");
  const parsed = closeCashSessionSchema.safeParse(input);
  if (!parsed.success) {
    return err(domainError("CJ-E09", { field: cashFieldError(parsed.error) }));
  }
  const close = parsed.data;
  const { sessionId } = close;

  let step = "find";
  try {
    const client = await createClient();
    // La base deja cerrar en cualquier local de la persona: acá, solo en este.
    if ((await readSessionState(client, locationId, sessionId)) === null) {
      return fail("CJ-E07");
    }

    step = "close_cash_session";
    const { error } = await client.rpc(
      "close_cash_session",
      closeSessionArgs(close),
    );
    if (error === null) {
      revalidatePath(cashOpenHref(locationId));
      return ok({ status: "closed", sessionId });
    }
    if (mapCashError(error).code !== "CJ-E04") {
      return rejected("closeCashSession", step, error);
    }

    step = "already_closed";
    revalidatePath(cashOpenHref(locationId));
    const session = await readSessionState(client, locationId, sessionId);
    if (session === null || session.status === "open") return fail("CJ-E10");
    const closedByYou = session.closedBy === user.id;
    // Lo mismo contado por la misma persona: es el reintento de un cierre que sí entró.
    if (closedByYou && session.countedCents === close.countedCents) {
      return ok({ status: "closed", sessionId });
    }
    const names = await readProfileNames(client, [
      closedByYou ? null : session.closedBy,
    ]);
    return ok({
      status: "already_closed",
      sessionId,
      closedByYou,
      closedByName: names.get(session.closedBy ?? "") ?? null,
      canSeeSummary:
        session.countedCents !== null &&
        canSeeCloseSummary({
          role,
          userId: user.id,
          closedBy: session.closedBy,
        }),
    });
  } catch (error) {
    logFailure("closeCashSession", step, error);
    return fail("CJ-E10");
  }
}

/** Agrega un proveedor por su nombre; si ya estaba, devuelve ese (D9, RN-PR-01). */
export async function createCashSupplier(
  locationId: string,
  input: CreateSupplierInput,
): Promise<ActionResult<SupplierOption>> {
  const { organization } = await requireLocationContext(locationId);
  if (!organization.writable) return fail("CJ-E07");
  const parsed = createSupplierSchema.safeParse(input);
  if (!parsed.success) return invalidField(cashFieldError(parsed.error));
  const { name } = parsed.data;

  let step = "insert";
  try {
    const client = await createClient();
    const { data, error } = await client
      .from("suppliers")
      .insert({ organization_id: organization.id, name })
      .select("id, name")
      .single();
    if (error === null) {
      revalidatePath(cashOpenHref(locationId));
      return ok({ id: data.id, name: data.name });
    }
    if (readDbError(error).code !== "23505") {
      return rejected("createCashSupplier", step, error);
    }

    step = "find_existing";
    const existing = await readSupplierByName(client, organization.id, name);
    if (existing === null) return rejected("createCashSupplier", step, error);
    revalidatePath(cashOpenHref(locationId));
    return ok(existing);
  } catch (error) {
    logFailure("createCashSupplier", step, error);
    return fail("CJ-E10");
  }
}
