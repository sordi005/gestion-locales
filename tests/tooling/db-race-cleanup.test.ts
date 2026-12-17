import { describe, expect, it } from "vitest";

import { releaseRaceResources, type RaceResources } from "../db/cleanup";

// Limpieza de los tests de carrera (C-17): borra como superusuario lo que el
// test confirmó. Tiene que llegar SIEMPRE a borrar el fixture, aunque el
// beforeEach se haya cortado a mitad o un paso de la limpieza falle.
// Corre en `pnpm test`, sin Docker.

type Conn = { name: string };
type Fixture = { orgId: string };

function recorder(
  fail: Partial<Record<"terminate" | "end" | "drop", true>> = {},
) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      terminate: async (observer: Conn, pids: readonly number[]) => {
        calls.push(`terminate:${observer.name}:${pids.join(",")}`);
        if (fail.terminate) throw new Error("terminate falló");
      },
      end: async (client: Conn) => {
        calls.push(`end:${client.name}`);
        if (fail.end) throw new Error("end falló");
      },
      drop: async (fixture: Fixture) => {
        calls.push(`drop:${fixture.orgId}`);
        if (fail.drop) throw new Error("drop falló");
      },
    },
  };
}

const full: RaceResources<Conn, Fixture> = {
  fixture: { orgId: "org" },
  clients: [{ name: "a" }, { name: "b" }, { name: "observer" }],
  observer: { name: "observer" },
  pids: [11, 22],
};

describe("releaseRaceResources", () => {
  it("con todo armado: corta las conexiones, las cierra y borra el fixture, en ese orden", async () => {
    const { calls, deps } = recorder();
    await releaseRaceResources(full, deps);
    expect(calls).toEqual([
      "terminate:observer:11,22",
      "end:a",
      "end:b",
      "end:observer",
      "drop:org",
    ]);
  });

  it("si connect() falló antes de abrir conexiones, igual borra el fixture", async () => {
    const { calls, deps } = recorder();
    await releaseRaceResources(
      { fixture: { orgId: "org" }, clients: [], observer: undefined, pids: [] },
      deps,
    );
    expect(calls).toEqual(["drop:org"]);
  });

  it("si falta el observer o los pids, no intenta cortar y cierra lo que abrió", async () => {
    const { calls, deps } = recorder();
    await releaseRaceResources(
      {
        fixture: { orgId: "org" },
        clients: [{ name: "a" }],
        observer: undefined,
        pids: [],
      },
      deps,
    );
    expect(calls).toEqual(["end:a", "drop:org"]);
  });

  it("si createCashFixture falló, no hay nada que borrar ni rompe", async () => {
    const { calls, deps } = recorder();
    await releaseRaceResources(
      { fixture: undefined, clients: [], observer: undefined, pids: [] },
      deps,
    );
    expect(calls).toEqual([]);
  });

  it("si cortar las conexiones falla, igual cierra y borra, y avisa el error", async () => {
    const { calls, deps } = recorder({ terminate: true });
    await expect(releaseRaceResources(full, deps)).rejects.toThrow(
      "terminate falló",
    );
    expect(calls).toContain("drop:org");
    expect(calls.filter((c) => c.startsWith("end:"))).toHaveLength(3);
  });

  it("si cerrar una conexión falla, igual borra el fixture", async () => {
    const { calls, deps } = recorder({ end: true });
    await releaseRaceResources(full, deps);
    expect(calls.at(-1)).toBe("drop:org");
  });

  it("si borrar falla, el test se entera", async () => {
    const { deps } = recorder({ drop: true });
    await expect(releaseRaceResources(full, deps)).rejects.toThrow(
      "drop falló",
    );
  });
});
