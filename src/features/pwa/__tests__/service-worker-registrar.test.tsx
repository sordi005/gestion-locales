import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ServiceWorkerRegistrar } from "../components/service-worker-registrar";

// Spec pwa-install "Registro del service worker" y "Almacenamiento persistente".

const register = vi.fn(async () => ({}));
const persisted = vi.fn(async () => false);
const persist = vi.fn(async () => true);

function setNavigator(key: string, value: unknown) {
  Object.defineProperty(navigator, key, { configurable: true, value });
}

function setStandalone(standalone: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: standalone && query === "(display-mode: standalone)",
      }) as MediaQueryList,
  );
}

beforeEach(() => {
  register.mockClear();
  persisted.mockClear().mockResolvedValue(false);
  persist.mockClear();
  setNavigator("serviceWorker", { register });
  setNavigator("storage", { persisted, persist });
  setStandalone(false);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(navigator, "storage");
  Reflect.deleteProperty(navigator, "standalone");
});

describe("ServiceWorkerRegistrar — registro", () => {
  it("en producción registra /sw.js sin caché de actualización", () => {
    vi.stubEnv("NODE_ENV", "production");

    render(<ServiceWorkerRegistrar />);

    expect(register).toHaveBeenCalledWith("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
  });

  it("en desarrollo lo registra en modo solo paso", () => {
    vi.stubEnv("NODE_ENV", "development");

    render(<ServiceWorkerRegistrar />);

    expect(register).toHaveBeenCalledWith("/sw.js?cache=off", {
      scope: "/",
      updateViaCache: "none",
    });
  });

  it("sin service workers no hace nada", () => {
    Reflect.deleteProperty(navigator, "serviceWorker");

    const { container } = render(<ServiceWorkerRegistrar />);

    expect(container).toBeEmptyDOMElement();
    expect(register).not.toHaveBeenCalled();
  });

  it("si el registro falla, loguea solo el tipo de error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    register.mockRejectedValueOnce(new TypeError("dato que no va al log"));

    render(<ServiceWorkerRegistrar />);

    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith(
        "pwa: no se pudo registrar el service worker",
        "TypeError",
      ),
    );
  });
});

describe("ServiceWorkerRegistrar — almacenamiento persistente", () => {
  it("instalada y sin permiso, lo pide una vez", async () => {
    setStandalone(true);

    render(<ServiceWorkerRegistrar />);

    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
  });

  it("instalada en iPhone (navigator.standalone), también", async () => {
    setNavigator("standalone", true);

    render(<ServiceWorkerRegistrar />);

    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
  });

  it("si ya es persistente, no lo pide", async () => {
    setStandalone(true);
    persisted.mockResolvedValue(true);

    render(<ServiceWorkerRegistrar />);

    await vi.waitFor(() => expect(persisted).toHaveBeenCalled());
    expect(persist).not.toHaveBeenCalled();
  });

  it("en una pestaña común no consulta ni pide nada", () => {
    render(<ServiceWorkerRegistrar />);

    expect(persisted).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
  });
});
