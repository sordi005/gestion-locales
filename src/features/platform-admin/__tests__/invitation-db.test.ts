import { describe, expect, it, vi } from "vitest";

import { createInvitationDb } from "../invitations/invitation-db";

const ORG = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const MEMBERSHIP = "33333333-3333-4333-8333-333333333333";
const LOCATION = "44444444-4444-4444-8444-444444444444";

function setup(response: unknown = { data: [], error: null }) {
  const rpc = vi.fn().mockResolvedValue(response);
  const db = createInvitationDb({ rpc } as never);
  return { rpc, db };
}

describe("createInvitationDb: nombres de RPC y de parámetros de la base", () => {
  it("findUserByEmail", async () => {
    const { rpc, db } = setup({ data: [{ user_id: USER }], error: null });

    const response = await db.findUserByEmail("ana@example.com");

    expect(rpc).toHaveBeenCalledExactlyOnceWith("admin_find_user_by_email", {
      p_email: "ana@example.com",
    });
    expect(response.data).toEqual([{ user_id: USER }]);
  });

  it("addMembership", async () => {
    const { rpc, db } = setup({ data: { id: MEMBERSHIP }, error: null });

    const response = await db.addMembership({
      organizationId: ORG,
      userId: USER,
      role: "employee",
      locationIds: [LOCATION],
    });

    expect(rpc).toHaveBeenCalledExactlyOnceWith("admin_add_membership", {
      p_organization_id: ORG,
      p_user_id: USER,
      p_role: "employee",
      p_location_ids: [LOCATION],
    });
    expect(response.data).toEqual({ id: MEMBERSHIP });
  });

  it("listMembers", async () => {
    const { rpc, db } = setup();

    await db.listMembers(ORG);

    expect(rpc).toHaveBeenCalledExactlyOnceWith("admin_list_members", {
      p_organization_id: ORG,
    });
  });

  it.each([
    [
      "invitación nueva: sin p_resend",
      { membershipId: MEMBERSHIP, delivery: "email", account: "new" },
      {
        p_membership_id: MEMBERSHIP,
        p_delivery: "email",
        p_account: "new",
      },
    ],
    [
      "reenvío: p_resend en true",
      {
        membershipId: MEMBERSHIP,
        delivery: "link",
        account: "pending",
        resend: true,
      },
      {
        p_membership_id: MEMBERSHIP,
        p_delivery: "link",
        p_account: "pending",
        p_resend: true,
      },
    ],
  ] as const)("recordInvitation, %s", async (_label, args, expected) => {
    const { rpc, db } = setup({ data: null, error: { code: "42501" } });

    const response = await db.recordInvitation(args);

    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      "admin_record_invitation",
      expected,
    );
    expect(response.error).toEqual({ code: "42501" });
  });
});

describe("createInvitationDb.checkTarget", () => {
  function setupFrom(
    org: { data: unknown; error: unknown },
    locations: { data: unknown; error: unknown } = { data: [], error: null },
  ) {
    const orgMaybeSingle = vi.fn().mockResolvedValue(org);
    const orgEq = vi.fn(() => ({ maybeSingle: orgMaybeSingle }));
    const locIn = vi.fn().mockResolvedValue(locations);
    const locEqStatus = vi.fn(() => ({ in: locIn }));
    const locEqOrg = vi.fn(() => ({ eq: locEqStatus }));
    const select = vi.fn((columns: string) =>
      columns === "status" ? { eq: orgEq } : { eq: locEqOrg },
    );
    const from = vi.fn(() => ({ select }));
    const db = createInvitationDb({ rpc: vi.fn(), from } as never);
    return { db, from, orgEq, locEqOrg, locEqStatus, locIn };
  }

  it("organización activa y locales activos: devuelve el estado y los ids", async () => {
    const t = setupFrom(
      { data: { status: "active" }, error: null },
      { data: [{ id: LOCATION }], error: null },
    );

    const response = await t.db.checkTarget({
      organizationId: ORG,
      locationIds: [LOCATION, USER],
    });

    expect(response).toEqual({
      data: { organizationStatus: "active", activeLocationIds: [LOCATION] },
      error: null,
    });
    expect(t.from).toHaveBeenNthCalledWith(1, "organizations");
    expect(t.from).toHaveBeenNthCalledWith(2, "locations");
    expect(t.orgEq).toHaveBeenCalledWith("id", ORG);
    expect(t.locEqOrg).toHaveBeenCalledWith("organization_id", ORG);
    expect(t.locEqStatus).toHaveBeenCalledWith("status", "active");
    expect(t.locIn).toHaveBeenCalledWith("id", [LOCATION, USER]);
  });

  it("organización inexistente: estado null y no mira los locales", async () => {
    const t = setupFrom({ data: null, error: null });

    const response = await t.db.checkTarget({
      organizationId: ORG,
      locationIds: [LOCATION],
    });

    expect(response.data).toEqual({
      organizationStatus: null,
      activeLocationIds: [],
    });
    expect(t.from).toHaveBeenCalledTimes(1);
  });

  it("dueño (sin locales): no consulta locales", async () => {
    const t = setupFrom({ data: { status: "suspended" }, error: null });

    const response = await t.db.checkTarget({
      organizationId: ORG,
      locationIds: [],
    });

    expect(response.data).toEqual({
      organizationStatus: "suspended",
      activeLocationIds: [],
    });
    expect(t.from).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["la organización", { data: null, error: { code: "42501" } }, undefined],
    [
      "los locales",
      { data: { status: "active" }, error: null },
      { data: null, error: { code: "42501" } },
    ],
  ])("si falla la lectura de %s, devuelve el error", async (_l, org, locs) => {
    const t = setupFrom(org, locs);

    const response = await t.db.checkTarget({
      organizationId: ORG,
      locationIds: [LOCATION],
    });

    expect(response).toEqual({ data: null, error: { code: "42501" } });
  });
});
