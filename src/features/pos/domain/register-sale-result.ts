import { z } from "zod";

import { MAX_CENTS } from "@/shared/lib/money";
import { domainError, isDomainErrorCode } from "@/shared/lib/result";
import type { DomainError, DomainErrorDetails } from "@/shared/lib/result";

// Lo que responde la RPC `register_sale` (C-16, D9), bien o mal. Puro. Nunca deja
// pasar texto de la base: un error puede traer la referencia de un fiado, que es un
// dato personal (regla dura 15).

/** La venta registrada, como la necesita la pantalla de cobro. */
export type RegisteredSale = {
  readonly id: string;
  readonly saleNumber: number;
  /** `voided` si se reintenta una venta que ya se anuló. */
  readonly status: "completed" | "voided";
  /** ISO 8601 con zona: puede no ser la hora del dispositivo (RN-OF-02). */
  readonly soldAt: string;
  readonly totalCents: number;
  readonly changeCents: number;
  /** `true` si la venta ya estaba: este envío no guardó nada. */
  readonly alreadyRegistered: boolean;
};

const centsSchema = z.number().int().min(0).max(MAX_CENTS);

const registeredSaleSchema = z.object({
  id: z.string(),
  sale_number: z.number().int().min(1),
  status: z.enum(["completed", "voided"]),
  sold_at: z.iso.datetime({ offset: true }),
  total_cents: centsSchema,
  change_cents: centsSchema,
  already_registered: z.boolean(),
});

/** La respuesta de la RPC, o `null` si no tiene la forma esperada o es de otra venta. */
export function parseRegisteredSale(
  data: unknown,
  saleId: string,
): RegisteredSale | null {
  const parsed = registeredSaleSchema.safeParse(data);
  if (!parsed.success || parsed.data.id !== saleId) return null;
  return {
    id: parsed.data.id,
    saleNumber: parsed.data.sale_number,
    status: parsed.data.status,
    soldAt: parsed.data.sold_at,
    totalCents: parsed.data.total_cents,
    changeCents: parsed.data.change_cents,
    alreadyRegistered: parsed.data.already_registered,
  };
}

const countSchema = z.number().int().min(0);

/**
 * Claves que puede traer el DETAIL de la RPC y sus valores posibles. Los textos son
 * listas cerradas: ningún texto libre llega a la respuesta.
 */
const DETAIL_SCHEMAS = {
  line_no: countSchema,
  index: countSchema,
  sale_number: countSchema,
  reason: z.enum([
    "invalid_shape",
    "not_positive",
    "not_whole_unit",
    "out_of_range",
    "zero_total",
  ]),
  field: z.enum([
    "payload",
    "version",
    "id",
    "cash_session_id",
    "sold_at",
    "total_cents",
    "items",
    "payments",
    "line_no",
    "item_type",
    "product_id",
    "price_source",
    "quantity_milli",
    "unit_price_cents",
    "description",
    "payment_method_id",
    "method_kind",
    "amount_cents",
    "cash_received_cents",
    "reference",
  ]),
} as const;

function parseDetails(detail: unknown): DomainErrorDetails | undefined {
  if (typeof detail !== "string") return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(detail);
  } catch {
    return undefined;
  }
  if (typeof raw !== "object" || raw === null) return undefined;
  const values = new Map(Object.entries(raw));
  const allowed = Object.entries(DETAIL_SCHEMAS).flatMap(([key, schema]) => {
    const value = schema.safeParse(values.get(key));
    return value.success ? [[key, value.data] as const] : [];
  });
  return allowed.length === 0 ? undefined : Object.fromEntries(allowed);
}

/**
 * Traduce un error de `register_sale`: el código del `hint`, `VT-E14` si la base negó
 * el permiso, y `VT-E13` ("no sé si se registró") para todo lo demás, que es lo único
 * que se puede reintentar tal cual. No lanza con ninguna entrada.
 */
export function mapRegisterSaleError(error: unknown): DomainError {
  if (typeof error !== "object" || error === null) return domainError("VT-E13");
  const { code, hint, details } = error as Readonly<Record<string, unknown>>;
  if (isDomainErrorCode(hint) && /^(VT|PA)-/.test(hint)) {
    return domainError(hint, parseDetails(details));
  }
  return domainError(code === "42501" ? "VT-E14" : "VT-E13");
}
