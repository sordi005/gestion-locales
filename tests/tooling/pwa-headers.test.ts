import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

// Spec pwa-install "Cabeceras del service worker".

describe("next.config — cabeceras de /sw.js", () => {
  it("lo sirve como JavaScript, sin caché y con su propia CSP", async () => {
    expect(await nextConfig.headers?.()).toContainEqual({
      source: "/sw.js",
      headers: [
        {
          key: "Content-Type",
          value: "application/javascript; charset=utf-8",
        },
        {
          key: "Cache-Control",
          value: "no-cache, no-store, must-revalidate",
        },
        {
          key: "Content-Security-Policy",
          value: "default-src 'self'; script-src 'self'",
        },
      ],
    });
  });
});
