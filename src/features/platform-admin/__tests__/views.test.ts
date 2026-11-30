import { describe, expect, it } from "vitest";

import {
  hasActiveLocation,
  memberActions,
  memberDisplayName,
  memberLocationsLabel,
  toMemberView,
  type MemberRow,
} from "../domain/views";

// Spec platform-admin-area "Equipo de la organización": las acciones de cada fila
// dependen de su estado, el dueño ve "Todos los locales", el nombre cae al email, y
// "Invitar" necesita al menos un local activo.

const ROW: MemberRow = {
  membership_id: "m-1",
  user_id: "u-1",
  full_name: "Ana Pérez",
  email: "ana@ejemplo.com",
  role: "manager",
  status: "active",
  location_ids: ["l-1"],
  invitation_pending: false,
};

describe("memberActions", () => {
  it.each([
    [
      "activa + pendiente",
      "active",
      true,
      { resend: true, disable: true, reactivate: false },
    ],
    [
      "activa + aceptada",
      "active",
      false,
      { resend: false, disable: true, reactivate: false },
    ],
    [
      "deshabilitada + pendiente",
      "disabled",
      true,
      { resend: false, disable: false, reactivate: true },
    ],
    [
      "deshabilitada + aceptada",
      "disabled",
      false,
      { resend: false, disable: false, reactivate: true },
    ],
  ] as const)("%s", (_name, status, invitationPending, expected) => {
    expect(memberActions({ status, invitationPending })).toEqual(expected);
  });
});

describe("toMemberView", () => {
  it("pasa la fila a un DTO con nombres propios", () => {
    expect(toMemberView(ROW)).toEqual({
      membershipId: "m-1",
      userId: "u-1",
      fullName: "Ana Pérez",
      email: "ana@ejemplo.com",
      role: "manager",
      status: "active",
      locationIds: ["l-1"],
      invitationPending: false,
    });
  });

  it.each([
    ["rol", { ...ROW, role: "root" }],
    ["estado", { ...ROW, status: "borrada" }],
  ])("devuelve null con %s desconocido", (_name, row) => {
    expect(toMemberView(row)).toBeNull();
  });
});

describe("memberDisplayName", () => {
  it.each([
    ["Ana Pérez", "ana@ejemplo.com", "Ana Pérez"],
    ["", "ana@ejemplo.com", "ana@ejemplo.com"],
    ["   ", "ana@ejemplo.com", "ana@ejemplo.com"],
  ])("%j + %s → %s", (fullName, email, expected) => {
    expect(memberDisplayName({ fullName, email })).toBe(expected);
  });
});

describe("memberLocationsLabel", () => {
  const locations = [
    { id: "l-1", name: "Centro" },
    { id: "l-2", name: "Este" },
  ];

  it.each([
    ["owner", [], "Todos los locales"],
    ["owner", ["l-1"], "Todos los locales"],
    ["employee", ["l-1"], "Centro"],
    ["manager", ["l-1", "l-2"], "Centro, Este"],
    ["employee", ["l-desconocido"], "Sin locales"],
    ["employee", [], "Sin locales"],
  ] as const)("%s con %j → %s", (role, locationIds, expected) => {
    expect(memberLocationsLabel({ role, locationIds }, locations)).toBe(
      expected,
    );
  });
});

describe("hasActiveLocation", () => {
  it.each([
    [[], false],
    [[{ status: "inactive" }], false],
    [[{ status: "inactive" }, { status: "active" }], true],
  ])("%j → %s", (locations, expected) => {
    expect(hasActiveLocation(locations)).toBe(expected);
  });
});
