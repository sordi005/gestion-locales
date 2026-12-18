import { describe, expect, it } from "vitest";

import { decideInstallHelp } from "../install-help";

// Spec pwa-install "Ayuda para instalar según el dispositivo".

const UA = {
  android:
    "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  firefox:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0",
};

describe("decideInstallHelp", () => {
  it.each([
    ["Chrome en Android con aviso", UA.android, 5, true, "native"],
    ["Edge en Windows con aviso", UA.edge, 0, true, "native"],
    ["Safari en iPhone", UA.iphone, 5, false, "ios"],
    ["iPad que se presenta como Mac", UA.mac, 5, false, "ios"],
    ["Safari en una Mac", UA.mac, 0, false, "manual"],
    ["Firefox de escritorio", UA.firefox, 0, false, "manual"],
    ["Chrome sin aviso todavía", UA.android, 5, false, "manual"],
  ])("%s", (_name, userAgent, maxTouchPoints, hasNativePrompt, expected) => {
    expect(
      decideInstallHelp({
        userAgent,
        maxTouchPoints,
        hasNativePrompt,
        isStandalone: false,
      }),
    ).toBe(expected);
  });

  it.each(Object.values(UA))("instalada gana siempre (%s)", (userAgent) => {
    expect(
      decideInstallHelp({
        userAgent,
        maxTouchPoints: 5,
        hasNativePrompt: true,
        isStandalone: true,
      }),
    ).toBe("installed");
  });
});
