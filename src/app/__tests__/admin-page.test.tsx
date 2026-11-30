import { beforeEach, describe, expect, it, vi } from "vitest";

import AdminPage from "@/app/(app)/admin/page";
import { requirePlatformAdmin } from "@/features/tenancy/server";

// Spec platform-admin-area "El inicio del admin": `/admin` lleva a
// `/admin/organizaciones`, y solo si la guarda deja pasar (la página no se apoya
// en el layout: Next puede no volver a renderizarlo).

vi.mock("@/features/tenancy/server", () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock("next/navigation", () => ({
  // Como el real, `redirect` no vuelve: lanza para cortar el render.
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

beforeEach(() => {
  vi.mocked(requirePlatformAdmin).mockReset();
});

describe("página /admin", () => {
  it("llama a la guarda y redirige a /admin/organizaciones", async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue({} as never);

    await expect(AdminPage()).rejects.toThrow(
      "NEXT_REDIRECT:/admin/organizaciones",
    );
    expect(requirePlatformAdmin).toHaveBeenCalledTimes(1);
  });

  it("si la guarda corta (no es admin: 404), no redirige a ningún lado", async () => {
    vi.mocked(requirePlatformAdmin).mockRejectedValue(
      new Error("NEXT_NOT_FOUND"),
    );

    await expect(AdminPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
