import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// El registrador no dibuja nada: ningún test de pantalla notaría que falta.

describe("registro del service worker", () => {
  it("está montado en el layout raíz", () => {
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain(
      "<ServiceWorkerRegistrar />",
    );
  });
});
