import type { SupabaseClient } from "@supabase/supabase-js";

import { newSaleId } from "@/shared/lib/ids";

import { createPublishableClient } from "./support/supabase-admin";
import type { Tenant } from "./support/tenant-fixture";
import { expect, test } from "./support/tenant-fixture";

// `register_sale` por la Data API con pedidos en paralelo de verdad (C-16, D12): pgTAP
// tiene una sola conexión. Un doble toque en "Cobrar" o un reintento no pueden dejar dos
// ventas, y dos celulares a la vez no pueden repetir ni saltear un número.

const PARALLEL = 8;

type Till = {
  client: SupabaseClient;
  locationId: string;
  sessionId: string;
  cashMethodId: string;
};

/** Un empleado que ingresó y abrió la caja de su local, todo con sus permisos. */
async function openTill(tenant: Tenant): Promise<Till> {
  const location = await tenant.addLocation("Local Centro");
  const employee = await tenant.addMember({
    role: "employee",
    locations: [location],
  });
  const client = createPublishableClient();
  const signIn = await client.auth.signInWithPassword({
    email: employee.email,
    password: employee.password,
  });
  expect(signIn.error).toBeNull();

  const register = await client
    .from("cash_registers")
    .select("id")
    .eq("location_id", location.id)
    .single();
  expect(register.error).toBeNull();
  const session = await client
    .from("cash_sessions")
    .insert({
      organization_id: tenant.organization.id,
      location_id: location.id,
      register_id: register.data?.id,
      opening_float: 1000,
    })
    .select("id")
    .single();
  expect(session.error).toBeNull();
  const method = await client
    .from("payment_methods")
    .select("id")
    .eq("kind", "cash")
    .single();
  expect(method.error).toBeNull();

  return {
    client,
    locationId: location.id,
    sessionId: String(session.data?.id),
    cashMethodId: String(method.data?.id),
  };
}

function payloadFor(till: Till) {
  return {
    version: 1,
    id: newSaleId(),
    cash_session_id: till.sessionId,
    sold_at: new Date().toISOString(),
    total_cents: 150_000,
    items: [
      {
        line_no: 1,
        item_type: "manual",
        description: "Fotocopias",
        quantity_milli: 1_000,
        unit_price_cents: 150_000,
      },
    ],
    payments: [
      {
        payment_method_id: till.cashMethodId,
        method_kind: "cash",
        amount_cents: 150_000,
        cash_received_cents: 200_000,
      },
    ],
  };
}

async function savedNumbers(till: Till): Promise<number[]> {
  const { data, error } = await till.client
    .from("sales")
    .select("sale_number")
    .eq("location_id", till.locationId)
    .order("sale_number");
  expect(error).toBeNull();
  return (data ?? []).map((row) => Number(row.sale_number));
}

test.describe("register_sale en paralelo por la Data API", () => {
  test("ocho envíos de la misma venta dejan una venta y todos reciben su número", async ({
    tenant,
  }) => {
    const till = await openTill(tenant);
    const payload = payloadFor(till);

    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () =>
        till.client.rpc("register_sale", {
          p_location_id: till.locationId,
          p_payload: payload,
        }),
      ),
    );

    expect(responses.map((r) => r.error)).toEqual(
      Array.from({ length: PARALLEL }, () => null),
    );
    const results = responses.map((r) => r.data);
    expect(results.every((r) => r.id === payload.id)).toBe(true);
    expect(results.map((r) => r.sale_number)).toEqual(
      Array.from({ length: PARALLEL }, () => 1),
    );
    expect(results.filter((r) => r.already_registered === false)).toHaveLength(
      1,
    );
    expect(await savedNumbers(till)).toEqual([1]);
  });

  test("ocho ventas distintas a la vez toman números seguidos, sin repetir ni saltear", async ({
    tenant,
  }) => {
    const till = await openTill(tenant);

    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () =>
        till.client.rpc("register_sale", {
          p_location_id: till.locationId,
          p_payload: payloadFor(till),
        }),
      ),
    );

    expect(responses.map((r) => r.error)).toEqual(
      Array.from({ length: PARALLEL }, () => null),
    );
    const expected = Array.from({ length: PARALLEL }, (_, i) => i + 1);
    expect(
      responses.map((r) => Number(r.data.sale_number)).sort((x, y) => x - y),
    ).toEqual(expected);
    expect(await savedNumbers(till)).toEqual(expected);
  });

  test("sin sesión no se puede llamar", async ({ tenant }) => {
    const till = await openTill(tenant);

    const { data, error } = await createPublishableClient().rpc(
      "register_sale",
      { p_location_id: till.locationId, p_payload: payloadFor(till) },
    );

    expect(data).toBeNull();
    expect(error?.code).toBe("42501");
    expect(await savedNumbers(till)).toEqual([]);
  });
});
