import "server-only";

import { z } from "zod";

import { PAYMENT_METHOD_KINDS } from "@/features/payments";
import type { LocationContext } from "@/features/tenancy";
import { createClient } from "@/shared/db/server";
import { DEFAULT_TIME_ZONE } from "@/shared/lib/dates";
import { toCents } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";

import { CASH_MOVEMENT_TYPES } from "./domain/cash";
import type { CashBreakdown, PreviousClose } from "./domain/cash";
import type { MovementContent } from "./domain/movements";
import { canSeeCloseSummary } from "./domain/close";
import { buildLiveCash, canSeeCash, cashMomentLabel } from "./domain/live-cash";
import type { LiveCash, LiveCashInput } from "./domain/live-cash";

// Lecturas de la caja (C-22), siempre con la sesión de la persona (RLS). Una lectura
// que falla LANZA: nunca se confunde con "no hay caja abierta".

export type ServerClient = Awaited<ReturnType<typeof createClient>>;

/** Solo qué se leía y el código: el texto de la base puede traer datos. */
export class CashReadError extends Error {
  constructor(source: string, code: string | undefined) {
    super(`Could not read ${source} (${code ?? "unknown"})`);
    this.name = "CashReadError";
  }
}

type Outcome = {
  readonly data: unknown;
  readonly error: { readonly code?: string } | null;
};

export function read<T>(
  source: string,
  schema: z.ZodType<T>,
  outcome: Outcome,
): T {
  if (outcome.error !== null) {
    throw new CashReadError(source, outcome.error.code);
  }
  const parsed = schema.safeParse(outcome.data);
  if (!parsed.success) throw new CashReadError(source, "invalid_shape");
  return parsed.data;
}

/** La Data API corta en 1000 filas sin avisar (`max_rows`): se pide de a páginas. */
const PAGE_SIZE = 1000;

async function readAllPages<T>(
  source: string,
  row: z.ZodType<T>,
  page: (from: number, to: number) => PromiseLike<Outcome>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const chunk = read(
      source,
      z.array(row),
      await page(from, from + PAGE_SIZE - 1),
    );
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) return rows;
  }
}

export const numericSchema = z
  .union([z.number(), z.string()])
  .transform((value): Cents => toCents(value));

// --- Caja y sesión ------------------------------------------------------------

/** La caja activa más antigua del local (hoy hay una, DD-16), o `null`. */
export async function readActiveRegisterId(
  client: ServerClient,
  { organizationId, locationId }: LocationRef,
): Promise<string | null> {
  const row = read(
    "cash_registers",
    z.object({ id: z.string() }).nullable(),
    await client
      .from("cash_registers")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("location_id", locationId)
      .eq("status", "active")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
  );
  return row?.id ?? null;
}

export type LocationRef = {
  readonly organizationId: string;
  readonly locationId: string;
};

/**
 * La sesión de caja abierta del local, o `null` (contrato compartido con la pantalla de
 * venta, C-19). Si hubiera más de una, la última que se abrió.
 */
export async function readOpenCashSession(
  client: ServerClient,
  { organizationId, locationId }: LocationRef,
): Promise<{ readonly id: string; readonly openedAt: string } | null> {
  const row = read(
    "cash_sessions",
    z.object({ id: z.string(), opened_at: z.string() }).nullable(),
    await client
      .from("cash_sessions")
      .select("id, opened_at")
      .eq("organization_id", organizationId)
      .eq("location_id", locationId)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  return row === null ? null : { id: row.id, openedAt: row.opened_at };
}

const openSessionSchema = z
  .object({
    id: z.string(),
    opened_at: z.string(),
    opened_by: z.string().nullable(),
    opening_float: numericSchema,
    opening_difference: numericSchema.nullable(),
  })
  .transform((row) => ({
    id: row.id,
    openedAt: row.opened_at,
    openedBy: row.opened_by,
    openingFloatCents: row.opening_float,
    openingDifferenceCents: row.opening_difference,
  }));

export type OpenRegisterSession = z.output<typeof openSessionSchema>;

/** La sesión abierta de UNA caja (la base garantiza que hay como mucho una). */
export async function readRegisterSession(
  client: ServerClient,
  registerId: string,
): Promise<OpenRegisterSession | null> {
  return read(
    "cash_sessions",
    openSessionSchema.nullable(),
    await client
      .from("cash_sessions")
      .select("id, opened_at, opened_by, opening_float, opening_difference")
      .eq("register_id", registerId)
      .eq("status", "open")
      .maybeSingle(),
  );
}

export async function isSessionForgotten(
  client: ServerClient,
  sessionId: string,
): Promise<boolean> {
  // NULL: la sesión dejó de verse. No es motivo para avisar que está olvidada.
  const forgotten = read(
    "cash_session_is_forgotten",
    z.boolean().nullable(),
    await client.rpc("cash_session_is_forgotten", { p_session_id: sessionId }),
  );
  return forgotten ?? false;
}

/** Nombres por id. Falta quien no tenga nombre o cuyo perfil no se pueda leer. */
export async function readProfileNames(
  client: ServerClient,
  ids: ReadonlyArray<string | null>,
): Promise<ReadonlyMap<string, string>> {
  const unique = [...new Set(ids.filter((id) => id !== null))];
  if (unique.length === 0) return new Map();
  const rows = read(
    "profiles",
    z.array(z.object({ id: z.string(), full_name: z.string().nullable() })),
    await client.from("profiles").select("id, full_name").in("id", unique),
  );
  return new Map(
    rows.flatMap((row) =>
      row.full_name === null ? [] : [[row.id, row.full_name] as const],
    ),
  );
}

// --- Movimientos --------------------------------------------------------------

const savedMovementSchema = z
  .object({
    cash_session_id: z.string(),
    type: z.enum(CASH_MOVEMENT_TYPES),
    amount: numericSchema,
    description: z.string().nullable(),
    supplier_id: z.string().nullable(),
  })
  .transform((row) => ({
    sessionId: row.cash_session_id,
    type: row.type,
    amountCents: row.amount,
    description: row.description,
    supplierId: row.supplier_id,
  }));

/** El movimiento guardado con ese id en el local, o `null` (reintentos, D7). */
export async function readSavedMovement(
  client: ServerClient,
  locationId: string,
  movementId: string,
): Promise<MovementContent | null> {
  return read(
    "cash_movements",
    savedMovementSchema.nullable(),
    await client
      .from("cash_movements")
      .select("cash_session_id, type, amount, description, supplier_id")
      .eq("id", movementId)
      .eq("location_id", locationId)
      .maybeSingle(),
  );
}

/** Por qué una anulación no cambió nada: el movimiento y su caja, o `null` (D8). */
export async function readMovementState(
  client: ServerClient,
  locationId: string,
  movementId: string,
): Promise<{
  readonly status: "registered" | "voided";
  readonly sessionStatus: "open" | "closed";
} | null> {
  const row = read(
    "cash_movements",
    z
      .object({
        status: z.enum(["registered", "voided"]),
        cash_sessions: z.object({ status: z.enum(["open", "closed"]) }),
      })
      .nullable(),
    await client
      .from("cash_movements")
      .select("status, cash_sessions(status)")
      .eq("id", movementId)
      .eq("location_id", locationId)
      .maybeSingle(),
  );
  return row === null
    ? null
    : { status: row.status, sessionStatus: row.cash_sessions.status };
}

const movementRowSchema = z.object({
  id: z.string(),
  type: z.enum(CASH_MOVEMENT_TYPES),
  status: z.enum(["registered", "voided"]),
  amount: numericSchema,
  description: z.string().nullable(),
  occurred_at: z.string(),
  created_by: z.string().nullable(),
  void_reason: z.string().nullable(),
  voided_by: z.string().nullable(),
  suppliers: z.object({ name: z.string() }).nullable(),
});

type MovementRow = z.output<typeof movementRowSchema>;

export const readMovements = (client: ServerClient, sessionId: string) =>
  readAllPages("cash_movements", movementRowSchema, (from, to) =>
    client
      .from("cash_movements")
      .select(
        "id, type, status, amount, description, occurred_at, created_by, void_reason, voided_by, suppliers(name)",
      )
      .eq("cash_session_id", sessionId)
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
  );

/** Los movimientos con los nombres que la persona puede ver, y su forma de mostrarse. */
export function movementInputs(
  rows: readonly MovementRow[],
  nameOf: (id: string | null) => string | null,
): LiveCashInput["movements"] {
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    status: row.status,
    amountCents: row.amount,
    description: row.description,
    supplierName: row.suppliers?.name ?? null,
    occurredAt: row.occurred_at,
    authorName: nameOf(row.created_by),
    voidReason: row.void_reason,
    voidedByName: nameOf(row.voided_by),
  }));
}

/** Los nombres de quienes figuran en una caja: quien abrió, cargó, anuló o cerró. */
export async function readNameOf(
  client: ServerClient,
  people: ReadonlyArray<string | null>,
  movements: readonly MovementRow[],
): Promise<(id: string | null) => string | null> {
  const names = await readProfileNames(client, [
    ...people,
    ...movements.flatMap((row) => [row.created_by, row.voided_by]),
  ]);
  return (id) => (id === null ? null : (names.get(id) ?? null));
}

// --- Proveedores --------------------------------------------------------------

export type SupplierOption = { readonly id: string; readonly name: string };

const supplierSchema = z.object({ id: z.string(), name: z.string() });

/** Solo id y nombre: el teléfono y las notas no salen del servidor (D9). */
const readSuppliers = (client: ServerClient, organizationId: string) =>
  readAllPages("suppliers", supplierSchema, (from, to) =>
    client
      .from("suppliers")
      .select("id, name")
      .eq("organization_id", organizationId)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );

/** El proveedor con ese nombre, sin distinguir mayúsculas (el índice único). */
export async function readSupplierByName(
  client: ServerClient,
  organizationId: string,
  name: string,
): Promise<SupplierOption | null> {
  const rows = read(
    "suppliers",
    z.array(supplierSchema),
    await client
      .from("suppliers")
      .select("id, name")
      .eq("organization_id", organizationId)
      .ilike("name", name.replace(/[\\%_]/g, "\\$&")),
  );
  // PostgREST lee `*` como comodín y no se puede escapar: se confirma acá.
  const wanted = name.toLowerCase();
  return rows.find((row) => row.name.toLowerCase() === wanted) ?? null;
}

// --- La pantalla --------------------------------------------------------------

export type LastClose = PreviousClose & {
  readonly closedAtLabel: string;
  /** La sesión, si fue un cierre contado y la persona puede ver su resumen. */
  readonly summarySessionId: string | null;
};

export type CashScreen = {
  /** `false` con el comercio suspendido: solo lectura. */
  readonly writable: boolean;
  /** Hora del local en que se leyeron los datos, `HH:mm`. */
  readonly updatedAtLabel: string;
} & (
  | { readonly status: "no_register" }
  | { readonly status: "closed"; readonly lastClose: LastClose | null }
  | {
      readonly status: "open";
      readonly live: LiveCash;
      readonly suppliers: readonly SupplierOption[];
    }
);

/** La zona del local o, si no tiene una propia, la de su organización. */
export async function readTimeZone(
  client: ServerClient,
  locationId: string,
): Promise<string> {
  const row = read(
    "locations",
    z.object({
      timezone: z.string().nullable(),
      organizations: z.object({ timezone: z.string() }).nullable(),
    }),
    await client
      .from("locations")
      .select("timezone, organizations(timezone)")
      .eq("id", locationId)
      .maybeSingle(),
  );
  return row.timezone ?? row.organizations?.timezone ?? DEFAULT_TIME_ZONE;
}

// El mismo orden que el trigger que completa `opening_difference` (C-14): lo que se
// propone y lo que la base compara es el mismo cierre.
export async function readLastClose(
  client: ServerClient,
  { role, user }: LocationContext,
  registerId: string,
  clock: Clock,
): Promise<LastClose | null> {
  const row = read(
    "cash_sessions",
    z
      .object({
        id: z.string(),
        closed_at: z.string(),
        closed_by: z.string().nullable(),
        close_kind: z.enum(["counted", "forced"]),
        counted_cash: numericSchema.nullable(),
      })
      .nullable(),
    await client
      .from("cash_sessions")
      .select("id, closed_at, closed_by, close_kind, counted_cash")
      .eq("register_id", registerId)
      .eq("status", "closed")
      .order("closed_at", { ascending: false })
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  return row === null
    ? null
    : {
        closedAtLabel: cashMomentLabel(
          new Date(row.closed_at),
          clock.now,
          clock.timeZone,
        ),
        closeKind: row.close_kind,
        countedCashCents: row.counted_cash,
        summarySessionId:
          row.close_kind === "counted" &&
          canSeeCloseSummary({ role, userId: user.id, closedBy: row.closed_by })
            ? row.id
            : null,
      };
}

export const breakdownSchema = z
  .object({
    cash_sales: numericSchema,
    deposits: numericSchema,
    expenses: numericSchema,
    supplier_payments: numericSchema,
    withdrawals: numericSchema,
    refunds: numericSchema,
    expected_cash: numericSchema,
  })
  .transform((row): CashBreakdown => ({
    cashSalesCents: row.cash_sales,
    depositsCents: row.deposits,
    expensesCents: row.expenses,
    supplierPaymentsCents: row.supplier_payments,
    withdrawalsCents: row.withdrawals,
    refundsCents: row.refunds,
    expectedCashCents: row.expected_cash,
  }));

async function readBreakdown(
  client: ServerClient,
  sessionId: string,
): Promise<CashBreakdown | null> {
  return read(
    "cash_session_balances",
    breakdownSchema.nullable(),
    await client
      .from("cash_session_balances")
      .select(
        "cash_sales, deposits, expenses, supplier_payments, withdrawals, refunds, expected_cash",
      )
      .eq("cash_session_id", sessionId)
      .maybeSingle(),
  );
}

async function readMethodTotals(client: ServerClient, sessionId: string) {
  const rows = read(
    "cash_session_live_method_totals",
    z.array(
      z.object({
        payment_method_id: z.string(),
        method_kind: z.enum(PAYMENT_METHOD_KINDS),
        method_name: z.string(),
        amount: numericSchema,
      }),
    ),
    await client
      .from("cash_session_live_method_totals")
      .select("payment_method_id, method_kind, method_name, amount")
      .eq("cash_session_id", sessionId)
      .order("method_name", { ascending: true }),
  );
  return rows.map((row) => ({
    id: row.payment_method_id,
    kind: row.method_kind,
    name: row.method_name,
    amountCents: row.amount,
  }));
}

export type Clock = { readonly now: Date; readonly timeZone: string };

/** La caja en vivo, o `null` si se cerró mientras se leía. */
async function readLiveCash(
  client: ServerClient,
  { role, organization }: LocationContext,
  registerId: string,
  session: OpenRegisterSession,
  clock: Clock,
): Promise<LiveCash | null> {
  const [forgotten, methodTotals, breakdown, movements] = await Promise.all([
    isSessionForgotten(client, session.id),
    readMethodTotals(client, session.id),
    // Al employee ni se le consulta (D3): la base igual le daría cero filas.
    canSeeCash(role) ? readBreakdown(client, session.id) : null,
    readMovements(client, session.id),
  ]);
  if (canSeeCash(role) && breakdown === null) {
    if ((await readRegisterSession(client, registerId)) === null) return null;
    throw new CashReadError("cash_session_balances", "missing_row");
  }

  const nameOf = await readNameOf(client, [session.openedBy], movements);

  return buildLiveCash({
    role,
    writable: organization.writable,
    ...clock,
    forgotten,
    session: { ...session, openedByName: nameOf(session.openedBy) },
    methodTotals,
    breakdown,
    movements: movementInputs(movements, nameOf),
  });
}

/** Todo lo que muestra `/l/[locationId]/caja`, según el estado de la caja y el rol. */
export async function getCashScreen(
  context: LocationContext,
): Promise<CashScreen> {
  const client = await createClient();
  const { organization, location } = context;
  const [registerId, timeZone] = await Promise.all([
    readActiveRegisterId(client, {
      organizationId: organization.id,
      locationId: location.id,
    }),
    readTimeZone(client, location.id),
  ]);
  const clock: Clock = { now: new Date(), timeZone };
  const common = {
    writable: organization.writable,
    updatedAtLabel: cashMomentLabel(clock.now, clock.now, timeZone).slice(-5),
  };
  if (registerId === null) return { ...common, status: "no_register" };

  const session = await readRegisterSession(client, registerId);
  if (session !== null) {
    const [live, suppliers] = await Promise.all([
      readLiveCash(client, context, registerId, session, clock),
      organization.writable ? readSuppliers(client, organization.id) : [],
    ]);
    if (live !== null) return { ...common, status: "open", live, suppliers };
  }
  return {
    ...common,
    status: "closed",
    lastClose: await readLastClose(client, context, registerId, clock),
  };
}
