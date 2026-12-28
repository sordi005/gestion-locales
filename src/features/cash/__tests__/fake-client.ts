import type { createClient } from "@/shared/db/server";

// Supabase simulado en el borde: cada consulta es una cadena que anota sus pasos y, al
// esperarla, contesta lo que diga `respond`. Así un test mira QUÉ se pidió, con qué
// filtros y en qué orden, sin repetir la forma de la cadena.

export type Response = { data: unknown; error: unknown };

export type Query = {
  /** Tabla o vista, o `rpc:<función>`. */
  readonly target: string;
  readonly steps: ReadonlyArray<readonly [method: string, ...unknown[]]>;
};

type Client = Awaited<ReturnType<typeof createClient>>;

const METHODS = [
  "select",
  "insert",
  "update",
  "eq",
  "in",
  "neq",
  "ilike",
  "order",
  "limit",
  "range",
  "maybeSingle",
  "single",
] as const;

export function fakeClient(
  respond: (query: Query) => Response | Promise<Response>,
): { client: Client; queries: Query[] } {
  const queries: Query[] = [];
  const start = (target: string, first: readonly unknown[] = []) => {
    const steps: [string, ...unknown[]][] =
      first.length > 0 ? [["args", ...first]] : [];
    const query: Query = { target, steps };
    queries.push(query);
    const chain: Record<string, unknown> = {
      then: (
        resolve: (value: Response) => unknown,
        reject: (reason: unknown) => unknown,
      ) =>
        Promise.resolve()
          .then(() => respond(query))
          .then(resolve, reject),
    };
    for (const method of METHODS) {
      chain[method] = (...args: unknown[]) => {
        steps.push([method, ...args]);
        return chain;
      };
    }
    return chain;
  };
  const client = {
    from: (table: string) => start(table),
    rpc: (fn: string, args: unknown) => start(`rpc:${fn}`, [args]),
  };
  return { client: client as unknown as Client, queries };
}

export const has = (query: Query, method: string, ...args: unknown[]) =>
  query.steps.some(
    ([name, ...rest]) =>
      name === method && JSON.stringify(rest) === JSON.stringify(args),
  );

export const did = (query: Query, method: string) =>
  query.steps.some(([name]) => name === method);
