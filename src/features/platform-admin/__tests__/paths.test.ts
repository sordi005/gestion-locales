import { describe, expect, it } from "vitest";

import { ORGANIZATIONS_PATH, organizationDetailPath } from "../domain/paths";

describe("paths", () => {
  it("el listado es /admin/organizaciones", () => {
    expect(ORGANIZATIONS_PATH).toBe("/admin/organizaciones");
  });

  it.each(["0b1b3a52-0d6e-4f3d-9a0e-111111111111", "abc"])(
    "el detalle de %s cuelga del listado",
    (id) => {
      expect(organizationDetailPath(id)).toBe(`/admin/organizaciones/${id}`);
    },
  );
});
