import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

import { describe, expect, it, vi } from "vitest";

// Spec pwa-install "Service worker que solo guarda archivos estáticos públicos".
// `public/sw.js` es JavaScript plano que corre en otro contexto: se carga con
// `node:vm` y un `self`/`caches`/`fetch` falsos.

const ORIGIN = "https://vendi.test";
const SOURCE = readFileSync("public/sw.js", "utf8");

type FakeRequest = { method: string; url: string; mode: string };
type FakeResponse = { status: number; type: string; clone: () => FakeResponse };

function response(status = 200, type = "basic"): FakeResponse {
  const value: FakeResponse = { status, type, clone: () => value };
  return value;
}

function loadWorker(search = "", existingCaches: string[] = []) {
  const listeners = new Map<string, (event: unknown) => void>();
  const stores = new Map<string, Map<string, FakeResponse>>(
    existingCaches.map((name) => [name, new Map()]),
  );
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, FakeResponse>();
      stores.set(name, store);
      return {
        match: async (request: FakeRequest) => store.get(request.url),
        put: async (request: FakeRequest, value: FakeResponse) => {
          store.set(request.url, value);
        },
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const self = {
    location: { origin: ORIGIN, search },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
  };
  const fetch = vi.fn(async (): Promise<FakeResponse> => response());

  runInContext(
    SOURCE,
    createContext({ self, caches, fetch, URL, URLSearchParams }),
  );

  /** `undefined` = el worker no respondió: el pedido sigue como si no existiera. */
  function request(path: string, init: Partial<FakeRequest> = {}) {
    let answer: Promise<FakeResponse> | undefined;
    listeners.get("fetch")?.({
      request: {
        method: "GET",
        mode: "cors",
        url: new URL(path, ORIGIN).href,
        ...init,
      },
      respondWith: (value: Promise<FakeResponse>) => {
        answer = value;
      },
    });
    return answer;
  }

  async function dispatch(type: "install" | "activate") {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)?.({
      waitUntil: (value: Promise<unknown>) => waits.push(value),
    });
    await Promise.all(waits);
  }

  const cached = () =>
    [...stores.values()].flatMap((store) => [...store.keys()]);

  return { self, fetch, stores, request, dispatch, cached };
}

describe("sw.js — qué guarda", () => {
  it.each(["/_next/static/chunks/app-abc123.js", "/icons/icon-192.png"])(
    "guarda %s y después lo responde sin ir a la red",
    async (path) => {
      const worker = loadWorker();

      await worker.request(path);
      await worker.request(path);

      expect(worker.fetch).toHaveBeenCalledTimes(1);
      expect(worker.cached()).toEqual([`${ORIGIN}${path}`]);
    },
  );

  it.each([
    [404, "basic"],
    [200, "opaque"],
  ])("no guarda una respuesta %i de tipo %s", async (status, type) => {
    const worker = loadWorker();
    worker.fetch.mockResolvedValue(response(status, type));

    await worker.request("/_next/static/x.js");

    expect(worker.cached()).toEqual([]);
  });

  it.each<[string, string, Partial<FakeRequest>]>([
    ["una navegación", "/l/1/vender", { mode: "navigate" }],
    ["una navegación a un ícono", "/icons/icon.svg", { mode: "navigate" }],
    ["una Server Action", "/_next/static/x.js", { method: "POST" }],
    ["la API", "/api/catalog/delta", {}],
    ["el ingreso", "/auth/callback", {}],
    ["un pedido RSC", "/l/1?_rsc=abc", {}],
    ["otro origen", "https://db.supabase.co/icons/x.png", {}],
  ])("no toca %s", (_name, path, init) => {
    const worker = loadWorker();

    expect(worker.request(path, init)).toBeUndefined();
  });

  it("con ?cache=off (desarrollo) no toca nada", () => {
    const worker = loadWorker("?cache=off");

    expect(worker.request("/_next/static/x.js")).toBeUndefined();
  });
});

describe("sw.js — ciclo de vida", () => {
  it("al instalarse no espera a las pestañas abiertas", async () => {
    const worker = loadWorker();

    await worker.dispatch("install");

    expect(worker.self.skipWaiting).toHaveBeenCalled();
  });

  it("al activarse borra las cachés viejas y toma las pestañas", async () => {
    const worker = loadWorker("", ["vendi-static-v1", "vendi-static-v2"]);

    await worker.dispatch("activate");

    expect([...worker.stores.keys()]).toEqual(["vendi-static-v2"]);
    expect(worker.self.clients.claim).toHaveBeenCalled();
  });
});
