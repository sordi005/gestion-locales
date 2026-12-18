"use server";

import { requireLocationContext } from "@/features/tenancy/server";
import { createClient } from "@/shared/db/server";
import { dbErrorLogFields } from "@/shared/lib/db-errors";
import { domainError, err, ok } from "@/shared/lib/result";
import type { ActionResult } from "@/shared/lib/result";

import {
  mapRegisterSaleError,
  parseRegisteredSale,
} from "./domain/register-sale-result";
import type { RegisteredSale } from "./domain/register-sale-result";
import {
  checkSalePayload,
  salePayloadSchema,
  salePayloadShapeError,
} from "./domain/sale-payload";
import type { SalePayload } from "./domain/sale-payload";
import { readPaymentMethods } from "./queries";

/**
 * Dependen de la configuración del momento y no del payload: si la venta se registró,
 * se perdió la respuesta y después cambió el medio, cortar acá diría "rechazada" sobre
 * una venta que existe. Los decide la RPC, que primero busca la venta (D5).
 */
const DECIDED_BY_DATABASE: ReadonlySet<string> = new Set(["PA-E05", "PA-E06"]);

/** Solo tipo de error, código y restricción: nunca el payload ni texto de la base. */
function logFailure(step: string, error: unknown): void {
  console.error("[pos] registerSale", { step, ...dbErrorLogFields(error) });
}

/**
 * Registra una venta (C-16, D5). Reenviar el MISMO payload es seguro: si ya estaba,
 * devuelve la registrada con `alreadyRegistered`. `VT-E13` quiere decir "no sé si se
 * registró" y es lo único que se reintenta tal cual; tras `VT-E06`, se reintenta con
 * `withCashSession`. Un comercio suspendido no se corta acá: lo rechaza la RLS,
 * después de buscar la venta.
 */
export async function registerSale(
  locationId: string,
  payload: SalePayload,
): Promise<ActionResult<RegisteredSale>> {
  const { organization } = await requireLocationContext(locationId);

  const parsed = salePayloadSchema.safeParse(payload);
  if (!parsed.success) return err(salePayloadShapeError(parsed.error));
  const sale = parsed.data;

  let step = "payment_methods";
  try {
    const client = await createClient();
    const methods = await readPaymentMethods(client, organization.id);
    const checked = checkSalePayload(sale, methods);
    if (!checked.ok && !DECIDED_BY_DATABASE.has(checked.error.code)) {
      return checked;
    }

    step = "register_sale";
    const { data, error } = await client.rpc("register_sale", {
      p_location_id: locationId,
      p_payload: sale,
    });
    if (error !== null) {
      const mapped = mapRegisterSaleError(error);
      if (mapped.code === "VT-E13") logFailure(step, error);
      return err(mapped);
    }

    const registered = parseRegisteredSale(data, sale.id);
    if (registered === null) {
      logFailure("register_sale_response", null);
      return err(domainError("VT-E13"));
    }
    return ok(registered);
  } catch (error) {
    logFailure(step, error);
    return err(domainError("VT-E13"));
  }
}
