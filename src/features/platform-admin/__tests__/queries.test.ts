import { beforeEach, describe, expect, it, vi } from "vitest";

import { notFound } from "next/navigation";

import { createClient } from "@/shared/db/server";

import {
  AdminReadError,
  getOrganizationDetail,
  listOrganizations,
} from "../queries";

// Spec platform-admin-area "Listado y alta de organizaciones", "Detalle de la
// organización con sus locales" y "Equipo de la organización": las lecturas van con
// la SESIÓN del super-admin (`createClient`), el `orgId` se valida con Zod y un id
// mal formado o inexistente es el 404 uniforme (`notFound()`).

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const ORG = "11111111-1111-4111-8111-111111111111";

type Reply = { data?: unknown; error?: { code?: string; message: string } };

type Call = {
  kind: string;
  target: string;
  columns?: string;
  filters: unknown[];
  order: unknown[];
  args?: unknown;
};

/** Cliente simulado: responde por tabla y por RPC, y anota cada consulta. */
function fakeClient(replies: {
  organizations?: Reply;
  locations?: Reply;
  members?: Reply;
}) {
  const calls: Call[] = [];
  const answer = (reply: Reply | undefined) =>
    Promise.resolve({
      data: reply?.error ? null : (reply?.data ?? null),
      error: reply?.error ?? null,
    });

  const from = vi.fn((table: string) => {
    const call: Call = { kind: "from", target: table, filters: [], order: [] };
    calls.push(call);
    const reply =
      table === "organizations" ? replies.organizations : replies.locations;
    const builder = {
      select(columns: string) {
        call.columns = columns;
        return builder;
      },
      eq(column: string, value: unknown) {
        call.filters.push([column, value]);
        return builder;
      },
      order(column: string, options?: unknown) {
        call.order.push([column, options]);
        return builder;
      },
      maybeSingle: () => answer(reply),
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => answer(reply).then(onFulfilled, onRejected),
    };
    return builder;
  });
  const rpc = vi.fn((fn: string, args: unknown) => {
    calls.push({ kind: "rpc", target: fn, filters: [], order: [], args });
    return answer(replies.members);
  });
  return { client: { from, rpc }, calls };
}

const ORG_ROW = {
  id: ORG,
  name: "Kiosco El Sol",
  slug: "kiosco-el-sol",
  status: "active",
  timezone: "America/Argentina/Mendoza",
};

const MEMBER_ROW = {
  membership_id: "m-1",
  user_id: "u-1",
  full_name: "Ana Pérez",
  email: "ana@ejemplo.com",
  role: "employee",
  status: "active",
  location_ids: ["l-1"],
  invitation_pending: true,
  created_at: "2026-11-01T10:00:00Z",
};

beforeEach(() => {
  vi.mocked(notFound).mockClear();
  vi.mocked(createClient).mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("listOrganizations", () => {
  it("lee con la sesión del admin y devuelve nombre, slug, estado y cantidad de locales", async () => {
    const { client, calls } = fakeClient({
      organizations: {
        data: [
          {
            id: ORG,
            name: "Kiosco El Sol",
            slug: "kiosco-el-sol",
            status: "active",
            locations: [{ count: 2 }],
          },
          {
            id: "o-2",
            name: "Almacén Rosa",
            slug: "almacen-rosa",
            status: "suspended",
            locations: [{ count: 0 }],
          },
        ],
      },
    });
    vi.mocked(createClient).mockResolvedValue(client as never);

    const list = await listOrganizations();

    expect(list).toEqual([
      {
        id: ORG,
        name: "Kiosco El Sol",
        slug: "kiosco-el-sol",
        status: "active",
        locationCount: 2,
      },
      {
        id: "o-2",
        name: "Almacén Rosa",
        slug: "almacen-rosa",
        status: "suspended",
        locationCount: 0,
      },
    ]);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(calls[0]).toMatchObject({ kind: "from", target: "organizations" });
    expect(calls[0]?.columns).not.toContain("*");
  });

  it("una organización sin fila de conteo cuenta 0 locales", async () => {
    const { client } = fakeClient({
      organizations: {
        data: [
          { id: ORG, name: "A", slug: "a", status: "active", locations: [] },
        ],
      },
    });
    vi.mocked(createClient).mockResolvedValue(client as never);

    expect((await listOrganizations())[0]?.locationCount).toBe(0);
  });

  it("si la lectura falla lanza AdminReadError y loguea solo el código", async () => {
    const { client } = fakeClient({
      organizations: {
        error: { code: "42501", message: "texto de Postgres SECRETO" },
      },
    });
    vi.mocked(createClient).mockResolvedValue(client as never);

    await expect(listOrganizations()).rejects.toBeInstanceOf(AdminReadError);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "SECRETO",
    );
  });
});

describe("getOrganizationDetail", () => {
  it.each(["no-es-uuid", "", "123"])(
    "un orgId mal formado (%j) es notFound sin tocar Supabase",
    async (orgId) => {
      await expect(getOrganizationDetail(orgId)).rejects.toThrow(
        "NEXT_NOT_FOUND",
      );
      expect(createClient).not.toHaveBeenCalled();
    },
  );

  it("una organización inexistente es notFound", async () => {
    const { client } = fakeClient({ organizations: { data: null } });
    vi.mocked(createClient).mockResolvedValue(client as never);

    await expect(getOrganizationDetail(ORG)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("devuelve los datos, los locales y el equipo (admin_list_members) con la sesión del admin", async () => {
    const { client, calls } = fakeClient({
      organizations: { data: ORG_ROW },
      locations: {
        data: [
          {
            id: "l-1",
            name: "Centro",
            address: "San Martín 100",
            status: "active",
          },
          { id: "l-2", name: "Este", address: null, status: "inactive" },
        ],
      },
      members: { data: [MEMBER_ROW] },
    });
    vi.mocked(createClient).mockResolvedValue(client as never);

    const detail = await getOrganizationDetail(ORG);

    expect(detail.organization).toEqual(ORG_ROW);
    expect(detail.locations).toEqual([
      {
        id: "l-1",
        name: "Centro",
        address: "San Martín 100",
        status: "active",
      },
      { id: "l-2", name: "Este", address: null, status: "inactive" },
    ]);
    expect(detail.members).toEqual([
      {
        membershipId: "m-1",
        userId: "u-1",
        fullName: "Ana Pérez",
        email: "ana@ejemplo.com",
        role: "employee",
        status: "active",
        locationIds: ["l-1"],
        invitationPending: true,
      },
    ]);
    expect(createClient).toHaveBeenCalledTimes(1);
    const rpc = calls.find((call) => call.kind === "rpc");
    expect(rpc).toMatchObject({
      target: "admin_list_members",
      args: { p_organization_id: ORG },
    });
    const locations = calls.find((call) => call.target === "locations");
    expect(locations?.filters).toContainEqual(["organization_id", ORG]);
  });

  it.each([
    ["rol desconocido", { ...MEMBER_ROW, role: "dios" }],
    ["estado desconocido", { ...MEMBER_ROW, status: "raro" }],
  ])("una fila del equipo con %s lanza AdminReadError", async (_name, row) => {
    const { client } = fakeClient({
      organizations: { data: ORG_ROW },
      locations: { data: [] },
      members: { data: [row] },
    });
    vi.mocked(createClient).mockResolvedValue(client as never);

    await expect(getOrganizationDetail(ORG)).rejects.toBeInstanceOf(
      AdminReadError,
    );
  });

  it.each(["organizations", "locations", "members"] as const)(
    "si falla la lectura de %s lanza AdminReadError",
    async (failing) => {
      const boom = { error: { code: "XX000", message: "boom" } };
      const { client } = fakeClient({
        organizations: failing === "organizations" ? boom : { data: ORG_ROW },
        locations: failing === "locations" ? boom : { data: [] },
        members: failing === "members" ? boom : { data: [] },
      });
      vi.mocked(createClient).mockResolvedValue(client as never);

      await expect(getOrganizationDetail(ORG)).rejects.toBeInstanceOf(
        AdminReadError,
      );
    },
  );
});
