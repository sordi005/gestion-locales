import { afterEach, describe, expect, it, vi } from "vitest";

import { readDeliveryMode } from "../delivery-mode";

// Spec member-invitations "Entrega de la invitación según el entorno": la pantalla
// lee `INVITE_DELIVERY` en el servidor para decir en el botón lo que va a pasar. Vacía
// o ausente vale `email`; un valor inválido no rompe la página (el botón queda
// genérico y la acción falla cerrada con su propio mensaje).

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("readDeliveryMode", () => {
  it.each([
    [undefined, "email"],
    ["", "email"],
    ["  ", "email"],
    ["email", "email"],
    ["link", "link"],
    [" link ", "link"],
  ])("INVITE_DELIVERY=%j → %s", (value, expected) => {
    if (value === undefined) vi.stubEnv("INVITE_DELIVERY", undefined);
    else vi.stubEnv("INVITE_DELIVERY", value);

    expect(readDeliveryMode()).toBe(expected);
  });

  it("un valor inválido devuelve null en vez de romper la pantalla", () => {
    vi.stubEnv("INVITE_DELIVERY", "whatsapp");

    expect(readDeliveryMode()).toBeNull();
  });
});
