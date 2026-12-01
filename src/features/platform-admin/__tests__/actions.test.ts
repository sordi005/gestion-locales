import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requirePlatformAdmin } from "@/features/tenancy/server";
import { createClient } from "@/shared/db/server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  createLocation,
  createOrganization,
  disableMembership,
  inviteMember,
  reactivateMembership,
  resendInvitation,
} from "../actions";
import {
  AUDIT_NOT_RECORDED_MESSAGE,
  INVALID_DELIVERY_CONFIG_MESSAGE,
  MEMBERSHIP_ALREADY_ACTIVE_MESSAGE,
  MEMBERSHIP_ALREADY_DISABLED_MESSAGE,
  PREVIOUS_LINK_INVALID_MESSAGE,
} from "../domain/errors";
import {
  deleteUser,
  generateInviteLink,
  inviteByEmail,
} from "../invitations/auth-admin";

// Spec platform-admin-area / org-provisioning / member-invitations: cada acción
// abre con `requirePlatformAdmin()` (si corta, no se toca nada), valida con Zod
// antes de tocar Supabase, escribe con la sesión del admin (`createClient`), traduce
// los errores y revalida la ruta concreta. Auth admin entra solo por el puerto.

vi.mock("server-only", () => ({}));
vi.mock("@/features/tenancy/server", () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock("@/shared/db/server", () => ({ createClient: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/shared/lib/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/env")>()),
  readPublicEnv: () => ({
    supabaseUrl: "http://localhost:54321",
    supabasePublishableKey: "pk",
    siteUrl: "https://site.example.com",
  }),
}));
vi.mock("../invitations/auth-admin", () => ({
  inviteByEmail: vi.fn(),
  generateInviteLink: vi.fn(),
  deleteUser: vi.fn(),
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const LOCATION = "22222222-2222-4222-8222-222222222222";
const LOCATION_2 = "55555555-5555-4555-8555-555555555555";
const USER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBERSHIP = "44444444-4444-4444-8444-444444444444";
const HASHED_TOKEN = "hashed-token-DO_NOT_LEAK-0123456789abcdef";
const ORIGIN = "https://app.example.com";
const ORG_PATH = `/admin/organizaciones/${ORG}`;

const rpcResponses = new Map<string, unknown>();
const rpc = vi.fn((name: string) =>
  Promise.resolve(rpcResponses.get(name) ?? { data: null, error: null }),
);
const maybeSingle = vi.fn();
const select = vi.fn(() => ({ maybeSingle }));
const eqStatus = vi.fn(() => ({ select }));
const eqId = vi.fn(() => ({ eq: eqStatus }));
const update = vi.fn(() => ({ eq: eqId }));
// Lecturas previas a invitar (organización y locales); el `update` es el de las membresías.
const orgMaybeSingle = vi.fn();
const locationsIn = vi.fn();
const from = vi.fn((table: string) => {
  if (table === "organizations") {
    return {
      select: () => ({ eq: () => ({ maybeSingle: orgMaybeSingle }) }),
    };
  }
  if (table === "locations") {
    return {
      select: () => ({ eq: () => ({ eq: () => ({ in: locationsIn }) }) }),
    };
  }
  return { update };
});

const REDIRECT = new Error("NEXT_REDIRECT");

let logSpies: ReturnType<typeof vi.spyOn>[];
const originalDelivery = process.env.INVITE_DELIVERY;

beforeEach(async () => {
  rpcResponses.clear();
  for (const fn of [
    rpc,
    maybeSingle,
    select,
    eqStatus,
    eqId,
    update,
    from,
    orgMaybeSingle,
    locationsIn,
  ]) {
    fn.mockClear();
  }
  orgMaybeSingle.mockResolvedValue({
    data: { status: "active" },
    error: null,
  });
  locationsIn.mockResolvedValue({
    data: [{ id: LOCATION }, { id: LOCATION_2 }],
    error: null,
  });
  maybeSingle.mockResolvedValue({
    data: { id: MEMBERSHIP, organization_id: ORG },
    error: null,
  });
  vi.mocked(requirePlatformAdmin).mockReset();
  vi.mocked(requirePlatformAdmin).mockResolvedValue({} as never);
  vi.mocked(createClient).mockReset();
  vi.mocked(createClient).mockResolvedValue({ rpc, from } as never);
  vi.mocked(revalidatePath).mockReset();
  vi.mocked(redirect).mockReset();
  vi.mocked(redirect).mockImplementation(() => {
    throw REDIRECT;
  });
  const { headers } = await import("next/headers");
  vi.mocked(headers).mockResolvedValue({
    get: (name: string) => (name === "origin" ? ORIGIN : null),
  } as never);
  vi.mocked(inviteByEmail).mockReset();
  vi.mocked(inviteByEmail).mockResolvedValue({ ok: true, userId: USER_ID });
  vi.mocked(generateInviteLink).mockReset();
  vi.mocked(generateInviteLink).mockResolvedValue({
    ok: true,
    userId: USER_ID,
    hashedToken: HASHED_TOKEN,
  });
  vi.mocked(deleteUser).mockReset();
  vi.mocked(deleteUser).mockResolvedValue({ ok: true });
  delete process.env.INVITE_DELIVERY;
  logSpies = (["log", "info", "warn", "error", "debug"] as const).map(
    (method) => vi.spyOn(console, method).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  if (originalDelivery === undefined) delete process.env.INVITE_DELIVERY;
  else process.env.INVITE_DELIVERY = originalDelivery;
});

function form(entries: Record<string, string | readonly string[]>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) {
    for (const item of typeof value === "string" ? [value] : value) {
      data.append(key, item);
    }
  }
  return data;
}

const EMPTY = {};

const orgForm = () =>
  form({
    name: "  Kiosco  Norte ",
    slug: "kiosco-norte",
    timezone: "America/Argentina/Mendoza",
  });
const locationForm = () =>
  form({
    organizationId: ORG,
    name: "Sucursal Centro",
    address: "San Martín 100",
  });
const inviteForm = (over: Record<string, string | readonly string[]> = {}) =>
  form({
    organizationId: ORG,
    email: " Ana@Example.com ",
    fullName: "Ana Pérez",
    role: "employee",
    locationIds: [LOCATION],
    ...over,
  });

const allCalls: ReadonlyArray<[string, () => Promise<unknown>]> = [
  ["createOrganization", () => createOrganization(EMPTY, orgForm())],
  ["createLocation", () => createLocation(EMPTY, locationForm())],
  ["inviteMember", () => inviteMember(EMPTY, inviteForm())],
  ["disableMembership", () => disableMembership({ membershipId: MEMBERSHIP })],
  [
    "reactivateMembership",
    () => reactivateMembership({ membershipId: MEMBERSHIP }),
  ],
  [
    "resendInvitation",
    () => resendInvitation({ organizationId: ORG, membershipId: MEMBERSHIP }),
  ],
];

describe("guarda: requirePlatformAdmin primero", () => {
  it.each(allCalls)(
    "%s: si la guarda corta (404), no abre la base ni Auth ni revalida",
    async (_name, run) => {
      vi.mocked(requirePlatformAdmin).mockRejectedValue(
        new Error("NEXT_NOT_FOUND"),
      );

      await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");

      expect(createClient).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
      expect(from).not.toHaveBeenCalled();
      expect(inviteByEmail).not.toHaveBeenCalled();
      expect(generateInviteLink).not.toHaveBeenCalled();
      expect(deleteUser).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
      expect(redirect).not.toHaveBeenCalled();
    },
  );

  it.each(allCalls)(
    "%s: la guarda corre antes de abrir la base",
    async (_name, run) => {
      await run().catch(() => undefined);

      expect(
        vi.mocked(requirePlatformAdmin).mock.invocationCallOrder[0],
      ).toBeLessThan(vi.mocked(createClient).mock.invocationCallOrder[0] ?? 0);
    },
  );
});

describe("Zod inválido no toca Supabase", () => {
  const invalid: ReadonlyArray<[string, () => Promise<unknown>]> = [
    ["createOrganization", () => createOrganization(EMPTY, form({ name: "" }))],
    [
      "createLocation",
      () => createLocation(EMPTY, form({ organizationId: "x" })),
    ],
    [
      "inviteMember",
      () => inviteMember(EMPTY, inviteForm({ email: "no-es-email" })),
    ],
    ["disableMembership", () => disableMembership({ membershipId: "x" })],
    ["disableMembership (sin objeto)", () => disableMembership(null)],
    ["reactivateMembership", () => reactivateMembership({})],
    [
      "resendInvitation",
      () => resendInvitation({ organizationId: ORG, membershipId: 7 }),
    ],
  ];

  it.each(invalid)("%s", async (_name, run) => {
    await run();

    expect(requirePlatformAdmin).toHaveBeenCalledOnce();
    expect(createClient).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    expect(inviteByEmail).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("los formularios devuelven el error por campo", async () => {
    expect(await createOrganization(EMPTY, form({ name: "" }))).toEqual({
      fieldErrors: {
        name: "Escribí el nombre del comercio.",
        slug: "Escribí el slug del comercio.",
        timezone: "Elegí una zona horaria de Argentina.",
      },
    });
    expect(await inviteMember(EMPTY, inviteForm({ role: "owner" }))).toEqual({
      fieldErrors: {
        locationIds:
          "El dueño accede a todos los locales: no hace falta elegir ninguno.",
      },
    });
  });

  it("los botones de fila devuelven un error con mensaje", async () => {
    expect(await disableMembership({ membershipId: "x" })).toEqual({
      ok: false,
      error: {
        message: "La membresía no es válida.",
        fieldErrors: { membershipId: "La membresía no es válida." },
      },
    });
  });
});

describe("createOrganization", () => {
  it("llama a la RPC con la sesión del admin, revalida el listado y redirige al detalle", async () => {
    rpcResponses.set("create_organization", {
      data: { id: ORG },
      error: null,
    });

    await expect(createOrganization(EMPTY, orgForm())).rejects.toBe(REDIRECT);

    expect(rpc).toHaveBeenCalledExactlyOnceWith("create_organization", {
      p_name: "Kiosco Norte",
      p_slug: "kiosco-norte",
      p_timezone: "America/Argentina/Mendoza",
    });
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith(
      "/admin/organizaciones",
    );
    expect(redirect).toHaveBeenCalledExactlyOnceWith(ORG_PATH);
    expect(vi.mocked(revalidatePath).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(redirect).mock.invocationCallOrder[0] ?? 0,
    );
  });

  it.each([
    [
      "23505",
      {
        fieldErrors: { slug: "Ese slug ya está en uso." },
        message: "Ese slug ya está en uso.",
      },
    ],
    [
      "22023",
      {
        fieldErrors: { timezone: "La zona horaria no es válida." },
        message: "La zona horaria no es válida.",
      },
    ],
    ["42501", { message: "No tenés permiso para hacer esto." }],
    [
      "XX000",
      { message: "No se pudo completar. Probá de nuevo en un momento." },
    ],
  ])(
    "error %s: devuelve el mensaje traducido, sin revalidar ni redirigir",
    async (code, expected) => {
      rpcResponses.set("create_organization", {
        data: null,
        error: { code, message: "texto interno SECRETO" },
      });

      const state = await createOrganization(EMPTY, orgForm());

      expect(state).toEqual(expected);
      expect(revalidatePath).not.toHaveBeenCalled();
      expect(redirect).not.toHaveBeenCalled();
      expect(
        JSON.stringify(logSpies.flatMap((s) => s.mock.calls)),
      ).not.toContain("SECRETO");
    },
  );

  it("si la RPC lanza: mensaje genérico, sin redirigir", async () => {
    rpc.mockRejectedValueOnce(new Error("SECRETO"));

    const state = await createOrganization(EMPTY, orgForm());

    expect(state).toEqual({
      message: "No se pudo completar. Probá de nuevo en un momento.",
    });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("si la RPC no devuelve id: mensaje genérico, sin redirigir", async () => {
    rpcResponses.set("create_organization", { data: null, error: null });

    const state = await createOrganization(EMPTY, orgForm());

    expect(state.message).toBe(
      "No se pudo completar. Probá de nuevo en un momento.",
    );
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("createLocation", () => {
  it("llama a la RPC, revalida el detalle concreto y devuelve el id", async () => {
    rpcResponses.set("create_location", {
      data: { id: LOCATION },
      error: null,
    });

    const state = await createLocation(EMPTY, locationForm());

    expect(state).toEqual({ result: { locationId: LOCATION } });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("create_location", {
      p_organization_id: ORG,
      p_name: "Sucursal Centro",
      p_address: "San Martín 100",
    });
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith(ORG_PATH);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("sin dirección no manda p_address", async () => {
    rpcResponses.set("create_location", {
      data: { id: LOCATION },
      error: null,
    });

    await createLocation(
      EMPTY,
      form({ organizationId: ORG, name: "Sucursal Centro" }),
    );

    expect(rpc).toHaveBeenCalledWith("create_location", {
      p_organization_id: ORG,
      p_name: "Sucursal Centro",
      p_address: undefined,
    });
  });

  it.each([
    [
      "23505",
      {
        fieldErrors: {
          name: "Ya existe un local con ese nombre en este comercio.",
        },
        message: "Ya existe un local con ese nombre en este comercio.",
      },
    ],
    ["42501", { message: "No tenés permiso para hacer esto." }],
  ])("error %s: mensaje traducido y sin revalidar", async (code, expected) => {
    rpcResponses.set("create_location", {
      data: null,
      error: { code, message: "texto interno SECRETO" },
    });

    expect(await createLocation(EMPTY, locationForm())).toEqual(expected);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("inviteMember", () => {
  function accountLookup(account: "none" | "pending" | "confirmed") {
    rpcResponses.set("admin_find_user_by_email", {
      data:
        account === "none"
          ? []
          : [{ user_id: USER_ID, email_confirmed: account === "confirmed" }],
      error: null,
    });
    rpcResponses.set("admin_add_membership", {
      data: { id: MEMBERSHIP },
      error: null,
    });
  }

  it("modo email (por defecto): cuenta nueva, con el origen del request y el email normalizado", async () => {
    accountLookup("none");

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state).toEqual({ result: { kind: "email" } });
    expect(rpc).toHaveBeenCalledWith("admin_find_user_by_email", {
      p_email: "ana@example.com",
    });
    expect(inviteByEmail).toHaveBeenCalledWith({
      email: "ana@example.com",
      fullName: "Ana Pérez",
      redirectTo: `${ORIGIN}/auth/callback`,
    });
    expect(rpc).toHaveBeenCalledWith("admin_add_membership", {
      p_organization_id: ORG,
      p_user_id: USER_ID,
      p_role: "employee",
      p_location_ids: [LOCATION],
    });
    expect(rpc).toHaveBeenCalledWith("admin_record_invitation", {
      p_membership_id: MEMBERSHIP,
      p_delivery: "email",
      p_account: "new",
    });
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith(ORG_PATH);
    expect(requirePlatformAdmin).toHaveBeenCalledOnce();
  });

  it("varios locales: se leen con getAll", async () => {
    accountLookup("confirmed");

    await inviteMember(
      EMPTY,
      inviteForm({ locationIds: [LOCATION, LOCATION_2] }),
    );

    expect(rpc).toHaveBeenCalledWith(
      "admin_add_membership",
      expect.objectContaining({ p_location_ids: [LOCATION, LOCATION_2] }),
    );
  });

  it("cuenta existente: solo membresía, sin Auth", async () => {
    accountLookup("confirmed");

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state).toEqual({ result: { kind: "added-existing" } });
    expect(inviteByEmail).not.toHaveBeenCalled();
    expect(generateInviteLink).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith(ORG_PATH);
  });

  it("sin header Origin usa NEXT_PUBLIC_SITE_URL", async () => {
    accountLookup("none");
    const { headers } = await import("next/headers");
    vi.mocked(headers).mockResolvedValue({ get: () => null } as never);

    await inviteMember(EMPTY, inviteForm());

    expect(inviteByEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        redirectTo: "https://site.example.com/auth/callback",
      }),
    );
  });

  it("modo link: el link vuelve solo en la respuesta; no se loguea ni se revalida", async () => {
    process.env.INVITE_DELIVERY = "link";
    accountLookup("none");

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state).toEqual({
      result: {
        kind: "link",
        url: `${ORIGIN}/auth/confirm?token_hash=${HASHED_TOKEN}&type=invite`,
      },
    });
    expect(inviteByEmail).not.toHaveBeenCalled();
    const everythingElse = JSON.stringify([
      logSpies.flatMap((s) => s.mock.calls),
      vi.mocked(revalidatePath).mock.calls,
      vi.mocked(redirect).mock.calls,
      rpc.mock.calls,
    ]);
    expect(everythingElse).not.toContain(HASHED_TOKEN);
    expect(everythingElse).not.toContain("token_hash");
  });

  it("INVITE_DELIVERY inválida: el mensaje configurado y nada enviado", async () => {
    process.env.INVITE_DELIVERY = "sms";
    accountLookup("none");

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state).toEqual({ message: INVALID_DELIVERY_CONFIG_MESSAGE });
    expect(inviteByEmail).not.toHaveBeenCalled();
    expect(generateInviteLink).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("la falla del registro viaja como advertencia y la acción igual revalida", async () => {
    accountLookup("none");
    rpcResponses.set("admin_record_invitation", {
      data: null,
      error: { code: "42501", message: "SECRETO" },
    });

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state).toEqual({
      result: { kind: "email", warning: AUDIT_NOT_RECORDED_MESSAGE },
    });
    expect(revalidatePath).toHaveBeenCalledWith(ORG_PATH);
  });

  it("error de la membresía (ya es parte): mensaje, sin revalidar", async () => {
    accountLookup("confirmed");
    rpcResponses.set("admin_add_membership", {
      data: null,
      error: { code: "23505", message: "SECRETO" },
    });

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state).toEqual({
      message:
        "Esa persona ya es parte de este comercio. Si está deshabilitada, reactivala desde el equipo.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("falla la entrega a una cuenta pendiente: la membresía quedó, así que revalida el detalle y no manda la marca al cliente", async () => {
    accountLookup("pending");
    vi.mocked(inviteByEmail).mockResolvedValue({
      ok: false,
      reason: "failed",
      code: null,
      status: null,
    });

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state.message).toContain("Reenviar invitación");
    expect(state).not.toHaveProperty("membershipCreated");
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith(ORG_PATH);
  });

  it.each([
    ["organización inexistente", { status: null }, "El comercio no existe."],
    [
      "organización suspendida",
      { status: "suspended" },
      "El comercio no está activo: no se puede sumar gente.",
    ],
  ])(
    "%s: frena antes de Auth y de la membresía, sin revalidar",
    async (_label, org, message) => {
      accountLookup("none");
      orgMaybeSingle.mockResolvedValue({
        data: org.status === null ? null : org,
        error: null,
      });

      const state = await inviteMember(EMPTY, inviteForm());

      expect(state).toEqual({ message });
      expect(inviteByEmail).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalledWith(
        "admin_add_membership",
        expect.anything(),
      );
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  it("un local desactivado entre medio: frena antes de Auth con el mensaje de locales", async () => {
    accountLookup("none");
    locationsIn.mockResolvedValue({ data: [], error: null });

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state.message).toBe(
      "Alguno de los locales no es de este comercio o no está activo.",
    );
    expect(inviteByEmail).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("compensación: la cuenta nueva se borra con el puerto si la membresía falla", async () => {
    accountLookup("none");
    rpcResponses.set("admin_add_membership", {
      data: null,
      error: { code: "23503", message: "SECRETO" },
    });
    // La búsqueda de la compensación ya ve la cuenta recién creada, sin confirmar.
    let lookups = 0;
    rpc.mockImplementation((name: string) => {
      if (name === "admin_find_user_by_email") {
        lookups += 1;
        return Promise.resolve({
          data:
            lookups === 1 ? [] : [{ user_id: USER_ID, email_confirmed: false }],
          error: null,
        });
      }
      return Promise.resolve(
        rpcResponses.get(name) ?? { data: null, error: null },
      );
    });

    const state = await inviteMember(EMPTY, inviteForm());

    expect(state.message).toBe(
      "Alguno de los locales no es de este comercio o no está activo.",
    );
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith(USER_ID);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe.each([
  {
    name: "disableMembership",
    run: (input: unknown) => disableMembership(input),
    from: "active",
    to: "disabled",
    noRowMessage: MEMBERSHIP_ALREADY_DISABLED_MESSAGE,
  },
  {
    name: "reactivateMembership",
    run: (input: unknown) => reactivateMembership(input),
    from: "disabled",
    to: "active",
    noRowMessage: MEMBERSHIP_ALREADY_ACTIVE_MESSAGE,
  },
])("$name", ({ run, from: fromStatus, to, noRowMessage }) => {
  it("actualiza con la sesión del admin solo si estaba en el estado de origen y revalida el detalle de SU organización", async () => {
    const result = await run({ membershipId: MEMBERSHIP });

    expect(result).toEqual({ ok: true, value: { membershipId: MEMBERSHIP } });
    expect(from).toHaveBeenCalledExactlyOnceWith("memberships");
    expect(update).toHaveBeenCalledExactlyOnceWith({ status: to });
    expect(eqId).toHaveBeenCalledExactlyOnceWith("id", MEMBERSHIP);
    expect(eqStatus).toHaveBeenCalledExactlyOnceWith("status", fromStatus);
    expect(select).toHaveBeenCalledOnce();
    expect(maybeSingle).toHaveBeenCalledOnce();
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith(ORG_PATH);
    expect(rpc).not.toHaveBeenCalled();
    expect(inviteByEmail).not.toHaveBeenCalled();
  });

  it("sin fila: su mensaje y sin revalidar", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });

    expect(await run({ membershipId: MEMBERSHIP })).toEqual({
      ok: false,
      error: { message: noRowMessage },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    ["42501", "No tenés permiso para hacer esto."],
    ["XX000", "No se pudo completar. Probá de nuevo en un momento."],
  ])("error %s: traducido y sin texto de Postgres", async (code, message) => {
    maybeSingle.mockResolvedValue({
      data: null,
      error: { code, message: "texto interno SECRETO" },
    });

    expect(await run({ membershipId: MEMBERSHIP })).toEqual({
      ok: false,
      error: { message },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(JSON.stringify(logSpies.flatMap((s) => s.mock.calls))).not.toContain(
      "SECRETO",
    );
  });

  it("si la consulta lanza: mensaje genérico", async () => {
    maybeSingle.mockRejectedValue(new Error("SECRETO"));

    expect(await run({ membershipId: MEMBERSHIP })).toEqual({
      ok: false,
      error: { message: "No se pudo completar. Probá de nuevo en un momento." },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("resendInvitation", () => {
  const MEMBER = {
    membership_id: MEMBERSHIP,
    user_id: USER_ID,
    full_name: "Ana Pérez",
    email: "ana@example.com",
    role: "employee",
    status: "active",
    location_ids: [LOCATION],
    invitation_pending: true,
    created_at: "2026-11-25T00:00:00Z",
  };

  beforeEach(() => {
    rpcResponses.set("admin_list_members", { data: [MEMBER], error: null });
  });

  it("modo email: delega en runResendInvitation con el email de la base y revalida el detalle", async () => {
    const result = await resendInvitation({
      organizationId: ORG,
      membershipId: MEMBERSHIP,
    });

    expect(result).toEqual({
      ok: true,
      value: {
        kind: "email",
        email: "ana@example.com",
        notice: PREVIOUS_LINK_INVALID_MESSAGE,
      },
    });
    expect(rpc).toHaveBeenCalledWith("admin_list_members", {
      p_organization_id: ORG,
    });
    expect(inviteByEmail).toHaveBeenCalledWith({
      email: "ana@example.com",
      fullName: "Ana Pérez",
      redirectTo: `${ORIGIN}/auth/callback`,
    });
    expect(rpc).toHaveBeenCalledWith("admin_record_invitation", {
      p_membership_id: MEMBERSHIP,
      p_delivery: "email",
      p_account: "pending",
      p_resend: true,
    });
    expect(rpc).not.toHaveBeenCalledWith(
      "admin_add_membership",
      expect.anything(),
    );
    expect(deleteUser).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith(ORG_PATH);
  });

  it("ignora un email o un nombre que venga en la entrada", async () => {
    await resendInvitation({
      organizationId: ORG,
      membershipId: MEMBERSHIP,
      email: "otra@example.com",
      fullName: "Otra",
    });

    expect(inviteByEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "ana@example.com",
        fullName: "Ana Pérez",
      }),
    );
  });

  it("modo link: el link vuelve solo en la respuesta", async () => {
    process.env.INVITE_DELIVERY = "link";

    const result = await resendInvitation({
      organizationId: ORG,
      membershipId: MEMBERSHIP,
    });

    expect(result).toEqual({
      ok: true,
      value: {
        kind: "link",
        url: `${ORIGIN}/auth/confirm?token_hash=${HASHED_TOKEN}&type=invite`,
        notice: PREVIOUS_LINK_INVALID_MESSAGE,
      },
    });
    const everythingElse = JSON.stringify([
      logSpies.flatMap((s) => s.mock.calls),
      vi.mocked(revalidatePath).mock.calls,
      rpc.mock.calls,
    ]);
    expect(everythingElse).not.toContain(HASHED_TOKEN);
    expect(everythingElse).not.toContain("token_hash");
  });

  it("ya aceptó: su mensaje, sin Auth y sin revalidar", async () => {
    rpcResponses.set("admin_list_members", {
      data: [{ ...MEMBER, invitation_pending: false }],
      error: null,
    });

    const result = await resendInvitation({
      organizationId: ORG,
      membershipId: MEMBERSHIP,
    });

    expect(result.ok).toBe(false);
    expect(inviteByEmail).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("configuración inválida: nada enviado", async () => {
    process.env.INVITE_DELIVERY = "sms";

    const result = await resendInvitation({
      organizationId: ORG,
      membershipId: MEMBERSHIP,
    });

    expect(result).toEqual({
      ok: false,
      error: { message: INVALID_DELIVERY_CONFIG_MESSAGE },
    });
    expect(inviteByEmail).not.toHaveBeenCalled();
  });

  it("la advertencia del registro viaja en el valor", async () => {
    rpcResponses.set("admin_record_invitation", {
      data: null,
      error: { code: "P0002", message: "SECRETO" },
    });

    const result = await resendInvitation({
      organizationId: ORG,
      membershipId: MEMBERSHIP,
    });

    expect(result).toMatchObject({
      ok: true,
      value: { warning: AUDIT_NOT_RECORDED_MESSAGE },
    });
    expect(revalidatePath).toHaveBeenCalledWith(ORG_PATH);
  });
});
