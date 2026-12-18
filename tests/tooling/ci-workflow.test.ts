import { existsSync, readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Tests de estructura de los workflows (D13): protegen los nombres de los checks
// requeridos por la protección de `main` y el aislamiento de secretos ante un
// refactor del YAML. La prueba real es la corrida en GitHub.

type Step = {
  id?: string;
  name?: string;
  if?: string;
  "continue-on-error"?: boolean;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
};

type Job = {
  if?: string;
  environment?: string;
  env?: Record<string, string>;
  "timeout-minutes"?: number;
  steps?: Step[];
};

type Workflow = {
  name?: string;
  on?: Record<string, Record<string, unknown> | null>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; "cancel-in-progress"?: boolean };
  env?: Record<string, string>;
  jobs?: Record<string, Job>;
};

type CompositeAction = { runs?: { using?: string; steps?: Step[] } };

const ROOT = new URL("../../", import.meta.url);
const WORKFLOWS_DIR = new URL(".github/workflows/", ROOT);
const SETUP_ACTION = new URL(".github/actions/setup/action.yml", ROOT);

function readText(url: URL): string {
  return readFileSync(url, "utf8");
}

function readWorkflow(name: string): { text: string; workflow: Workflow } {
  const text = readText(new URL(name, WORKFLOWS_DIR));
  return { text, workflow: parse(text) as Workflow };
}

/** Texto del YAML sin comentarios: un comentario no puede activar ni romper un chequeo. */
function withoutComments(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, ""))
    .join("\n");
}

function job(workflow: Workflow, id: string): Job {
  const found = workflow.jobs?.[id];
  if (found === undefined) throw new Error(`No existe el job "${id}"`);
  return found;
}

function runLines(jobDef: Job): string[] {
  return (jobDef.steps ?? [])
    .flatMap((step) => (step.run === undefined ? [] : step.run.split("\n")))
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function stepIndex(jobDef: Job, predicate: (step: Step) => boolean): number {
  return (jobDef.steps ?? []).findIndex(predicate);
}

/**
 * Servicios que la CLI de Supabase (2.119) acepta en `supabase start -x`, verificados
 * con `supabase start --help` en C-05 (0.3). Un nombre que no esté acá es un typo:
 * la CLI lo rechazaría y el job fallaría recién en GitHub.
 */
const SUPABASE_CLI_SERVICES = [
  "gotrue",
  "realtime",
  "storage-api",
  "imgproxy",
  "kong",
  "mailpit",
  "postgrest",
  "postgres-meta",
  "studio",
  "edge-runtime",
  "logflare",
  "vector",
  "supavisor",
];

/** Los servicios que excluye una línea `supabase start -x a,b,c` (o `--exclude a,b,c`). */
function excludedServices(line: string): string[] {
  const match = /\s(?:-x|--exclude)[\s=]+(\S+)/.exec(line);
  return match?.[1]?.split(",").filter((name) => name !== "") ?? [];
}

const REQUIRED_JOBS = ["db", "e2e", "lint", "typecheck", "unit"];

describe("excludedServices (lector de supabase start -x)", () => {
  it("lee la lista de -x", () => {
    expect(
      excludedServices("pnpm exec supabase start -x studio,vector,realtime"),
    ).toEqual(["studio", "vector", "realtime"]);
  });

  it("lee --exclude, con espacio o con =", () => {
    expect(
      excludedServices("pnpm exec supabase start --exclude studio,vector"),
    ).toEqual(["studio", "vector"]);
    expect(
      excludedServices("pnpm exec supabase start --exclude=studio"),
    ).toEqual(["studio"]);
  });

  it("sin -x no excluye nada", () => {
    expect(excludedServices("pnpm exec supabase start")).toEqual([]);
  });
});

describe("ci.yml", () => {
  const { text, workflow } = readWorkflow("ci.yml");

  it("se dispara en pull_request y push hacia main", () => {
    expect(workflow.on?.pull_request?.branches).toEqual(["main"]);
    expect(workflow.on?.push?.branches).toEqual(["main"]);
    expect(Object.keys(workflow.on ?? {}).sort()).toEqual([
      "pull_request",
      "push",
    ]);
  });

  it("tiene exactamente los cinco jobs de los checks requeridos", () => {
    expect(Object.keys(workflow.jobs ?? {}).sort()).toEqual(REQUIRED_JOBS);
  });

  it("no usa filtros de rutas que dejen un check requerido sin correr", () => {
    expect(withoutComments(text)).not.toMatch(/^\s*paths(-ignore)?\s*:/m);
  });

  it("declara permisos mínimos: solo lectura del contenido", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
  });

  it("no referencia secretos ni claves de Supabase", () => {
    const active = withoutComments(text);
    expect(active).not.toMatch(/secrets\./);
    expect(active).not.toMatch(/SUPABASE_[A-Z_]*(KEY|TOKEN|PASSWORD)/);
  });

  it("cancela las corridas anteriores del mismo PR", () => {
    expect(workflow.concurrency?.["cancel-in-progress"]).toBe(true);
    expect(workflow.concurrency?.group).toContain("github.workflow");
    expect(workflow.concurrency?.group).toContain("pull_request.number");
  });

  it("cada job tiene timeout-minutes", () => {
    for (const id of REQUIRED_JOBS) {
      const timeout = job(workflow, id)["timeout-minutes"];
      expect(timeout, `timeout-minutes de ${id}`).toBeGreaterThan(0);
    }
  });

  it("desactiva la telemetría de Next.js", () => {
    expect(workflow.env?.NEXT_TELEMETRY_DISABLED).toBe("1");
  });

  it("todos los jobs arman el entorno con la acción compuesta local", () => {
    for (const id of REQUIRED_JOBS) {
      const uses = (job(workflow, id).steps ?? []).map((step) => step.uses);
      expect(uses, `setup de ${id}`).toContain("./.github/actions/setup");
    }
  });

  it("lint corre ESLint y Prettier; typecheck y unit sus scripts", () => {
    expect(runLines(job(workflow, "lint"))).toEqual(
      expect.arrayContaining(["pnpm lint", "pnpm format:check"]),
    );
    expect(runLines(job(workflow, "typecheck"))).toContain("pnpm typecheck");
    expect(runLines(job(workflow, "unit"))).toContain("pnpm test");
  });

  describe("job db", () => {
    const db = job(workflow, "db");

    it("levanta Supabase local y corre pgTAP y los tipos con la CLI fijada", () => {
      const lines = runLines(db);
      expect(
        lines.some((line) => line.startsWith("pnpm exec supabase start")),
      ).toBe(true);
      expect(lines).toContain("pnpm test:db");
      expect(lines).toContain("pnpm db:types");
    });

    it("el paso de tipos corre aunque pgTAP falle, si Supabase arrancó", () => {
      const start = stepIndex(db, (s) => s.id === "start");
      const tests = stepIndex(
        db,
        (s) => s.run?.includes("pnpm test:db") === true,
      );
      const types = stepIndex(
        db,
        (s) => s.run?.includes("pnpm db:types") === true,
      );

      expect(start).toBeGreaterThanOrEqual(0);
      expect(tests).toBeGreaterThan(start);
      expect(types).toBeGreaterThan(tests);

      const condition = db.steps?.[types]?.if ?? "";
      expect(condition).toContain("!cancelled()");
      expect(condition).toContain("steps.start.outcome == 'success'");
    });

    it("corre supabase db advisors después de pgTAP, informativo y aunque pgTAP falle", () => {
      const tests = stepIndex(
        db,
        (s) => s.run?.includes("pnpm test:db") === true,
      );
      const advisors = stepIndex(
        db,
        (s) => s.run?.includes("supabase db advisors") === true,
      );

      expect(advisors).toBeGreaterThan(tests);

      const step = db.steps?.[advisors];
      expect(step?.["continue-on-error"]).toBe(true);
      expect(step?.if ?? "").toContain("!cancelled()");
      expect(step?.if ?? "").toContain("steps.start.outcome == 'success'");
    });

    // C-17 (D10): las carreras con dos conexiones corren después de pgTAP y nunca
    // fallan en silencio. Se busca la línea exacta: `includes("pnpm test:db")`
    // también matchea `pnpm test:db:race`.
    it("corre test:db:race después de pgTAP, sin continue-on-error", () => {
      const lines = (s: Step) =>
        (s.run ?? "").split("\n").map((line) => line.trim());
      const pgtap = stepIndex(db, (s) => lines(s).includes("pnpm test:db"));
      const race = stepIndex(db, (s) => lines(s).includes("pnpm test:db:race"));

      expect(pgtap).toBeGreaterThanOrEqual(0);
      expect(race).toBeGreaterThan(pgtap);

      const step = db.steps?.[race];
      expect(step?.["continue-on-error"]).toBeUndefined();
      expect(step?.if ?? "").toContain("steps.start.outcome == 'success'");
    });

    it("falla si los tipos generados tienen cambios o quedan sin trackear", () => {
      const typesStep = db.steps?.find((s) => s.run?.includes("pnpm db:types"));
      expect(typesStep?.run).toContain(
        "git status --porcelain -- src/shared/db/types.ts",
      );
      expect(typesStep?.run).toContain("exit 1");
    });
  });

  describe("job e2e", () => {
    const e2e = job(workflow, "e2e");

    it("instala solo Chromium, compila y corre Playwright sobre el build", () => {
      const lines = runLines(e2e);
      const install = lines.findIndex((l) => l.includes("playwright install"));
      const build = lines.indexOf("pnpm build");
      const run = lines.indexOf("pnpm test:e2e");

      expect(lines[install]).toContain("--with-deps chromium");
      expect(build).toBeGreaterThan(-1);
      expect(run).toBeGreaterThan(build);
    });

    it("el paso de Playwright nombra todos los proyectos, también link-mode", () => {
      const step = (e2e.steps ?? []).find((s) => s.run === "pnpm test:e2e");

      expect(step?.name).toContain("link-mode");
    });

    // El job levanta el Supabase local que necesitan los E2E (D15): Postgres, Auth,
    // la Data API y Mailpit; el resto se excluye con `-x` para que arranque rápido.
    const START_PREFIX = "pnpm exec supabase start";
    const ENV_SCRIPT_LINE =
      "pnpm exec supabase status -o json | node scripts/ci/local-supabase-env.ts > .env.local";

    it("levanta Supabase, arma .env.local y recién después compila y corre Playwright", () => {
      const lines = runLines(e2e);
      const start = lines.findIndex((l) => l.startsWith(START_PREFIX));
      const env = lines.indexOf(ENV_SCRIPT_LINE);
      const build = lines.indexOf("pnpm build");
      const run = lines.indexOf("pnpm test:e2e");

      expect(start, "arranque de Supabase").toBeGreaterThanOrEqual(0);
      expect(env, "script de entorno").toBeGreaterThan(start);
      // Las variables NEXT_PUBLIC_* se fijan al compilar: el entorno va antes del build.
      expect(build, "pnpm build").toBeGreaterThan(env);
      expect(run, "pnpm test:e2e").toBeGreaterThan(build);
    });

    // C-07 (D7): la secret key nunca puede llegar al bundle del navegador. El buscador
    // corre justo después del build y antes de Playwright; el `.env.local` (donde está
    // el valor de la clave) lo lee el propio script de `package.json`.
    it("busca la secret key en el bundle del navegador justo después del build", () => {
      const lines = runLines(e2e);
      const build = lines.indexOf("pnpm build");
      const scan = lines.indexOf("pnpm check:client-bundle");
      const run = lines.indexOf("pnpm test:e2e");

      expect(scan, "pnpm check:client-bundle").toBe(build + 1);
      expect(run, "pnpm test:e2e").toBeGreaterThan(scan);
    });

    it("el script check:client-bundle corre el buscador versionado con el .env.local", () => {
      const pkg = JSON.parse(readText(new URL("package.json", ROOT))) as {
        scripts?: Record<string, string>;
      };
      const script = pkg.scripts?.["check:client-bundle"];

      expect(script).toContain("scripts/ci/scan-client-bundle.ts");
      expect(script).toContain(".env.local");
    });

    it("el arranque deja Auth, Kong, la Data API y Mailpit, y solo excluye servicios que la CLI conoce", () => {
      const start = runLines(e2e).find((l) => l.startsWith(START_PREFIX));
      expect(start, "arranque de Supabase").toBeDefined();
      const excluded = excludedServices(start ?? "");

      // Si el parser no leyera nada, los chequeos de abajo pasarían sin probar nada.
      expect(excluded.length).toBeGreaterThan(0);
      for (const needed of ["gotrue", "kong", "postgrest", "mailpit"]) {
        expect(excluded, `${needed} no se puede excluir`).not.toContain(needed);
      }
      for (const name of excluded) {
        expect(SUPABASE_CLI_SERVICES, `servicio "${name}"`).toContain(name);
      }
    });

    it("arma .env.local con el script versionado y corta si algo falla en el pipe", () => {
      const step = e2e.steps?.find((s) =>
        s.run?.includes("scripts/ci/local-supabase-env.ts"),
      );
      const lines = (step?.run ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");

      expect(lines).toContain(ENV_SCRIPT_LINE);
      // Si `supabase status` falla, el paso falla en vez de dejar un `.env.local` vacío.
      expect(lines.indexOf("set -o pipefail")).toBeGreaterThanOrEqual(0);
      expect(lines.indexOf("set -o pipefail")).toBeLessThan(
        lines.indexOf(ENV_SCRIPT_LINE),
      );
      // Las claves salen de la CLI: el YAML no las lleva ni en `env:`.
      expect(step?.env).toBeUndefined();
    });

    it("tiene 25 minutos de timeout (el arranque de Supabase suma tiempo)", () => {
      expect(e2e["timeout-minutes"]).toBe(25);
    });

    it("no sube .env.local con el reporte", () => {
      const upload = e2e.steps?.find((s) =>
        s.uses?.startsWith("actions/upload-artifact@"),
      );
      expect(String(upload?.with?.path)).not.toContain(".env");
    });

    it("sube el reporte y las trazas solo si falla", () => {
      const upload = e2e.steps?.find((s) =>
        s.uses?.startsWith("actions/upload-artifact@"),
      );
      expect(upload?.if).toBe("failure()");
      expect(String(upload?.with?.path)).toContain("playwright-report/");
      expect(String(upload?.with?.path)).toContain("test-results/");
      expect(upload?.with?.["retention-days"]).toBe(7);
    });
  });
});

// Secretos que `deploy-staging.yml` puede usar (D16): viven en el Environment `staging`.
const STAGING_SECRETS = [
  "SUPABASE_ACCESS_TOKEN",
  "SUPABASE_STAGING_DB_PASSWORD",
  "SUPABASE_STAGING_PROJECT_REF",
];

/** Nombres de secretos referenciados (`secrets.NOMBRE`) fuera de los comentarios. */
function referencedSecrets(text: string): string[] {
  const names = [...withoutComments(text).matchAll(/secrets\.([A-Za-z0-9_]+)/g)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
  return [...new Set(names)].sort();
}

describe("deploy-staging.yml", () => {
  // Se lee dentro de cada test: si el archivo falta, fallan estos tests y no los de ci.yml.
  const load = () => readWorkflow("deploy-staging.yml");
  const deployJob = () => job(load().workflow, "deploy");
  const stepIndexByRun = (jobDef: Job, fragment: string) =>
    stepIndex(jobDef, (s) => s.run?.includes(fragment) === true);

  it("se dispara por el CI terminado sobre main o a mano, nunca por PRs", () => {
    const { workflow } = load();
    const ci = readWorkflow("ci.yml").workflow;

    expect(Object.keys(workflow.on ?? {}).sort()).toEqual([
      "workflow_dispatch",
      "workflow_run",
    ]);
    expect(workflow.on?.workflow_run).toEqual({
      workflows: [ci.name],
      types: ["completed"],
      branches: ["main"],
    });
  });

  it("el job corre solo si el CI terminó en verde por un push a main, o a mano desde main", () => {
    const condition = deployJob().if ?? "";

    expect(condition).toContain(
      "github.event.workflow_run.conclusion == 'success'",
    );
    expect(condition).toContain("github.event.workflow_run.event == 'push'");
    expect(condition).toContain(
      "github.event.workflow_run.head_branch == 'main'",
    );
    expect(condition).toContain("github.event_name == 'workflow_dispatch'");
    expect(condition).toContain("github.ref == 'refs/heads/main'");
  });

  it("usa el Environment staging, permisos de solo lectura y timeout", () => {
    const { workflow } = load();

    expect(deployJob().environment).toBe("staging");
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(deployJob()["timeout-minutes"]).toBeGreaterThan(0);
  });

  it("serializa las corridas y nunca cancela una en curso", () => {
    const { workflow } = load();

    expect(workflow.concurrency?.group).toBe("deploy-staging");
    expect(workflow.concurrency?.["cancel-in-progress"]).toBe(false);
  });

  it("baja el commit exacto que pasó el CI y arma el entorno con la acción compuesta", () => {
    const steps = deployJob().steps ?? [];
    const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));

    expect(String(checkout?.with?.ref)).toContain(
      "github.event.workflow_run.head_sha",
    );
    expect(checkout?.with?.["persist-credentials"]).toBe(false);
    expect(steps.map((s) => s.uses)).toContain("./.github/actions/setup");
  });

  it("referencia únicamente los tres secretos de staging", () => {
    expect(referencedSecrets(load().text)).toEqual(STAGING_SECRETS);
  });

  it("los secretos van solo en el entorno de los pasos de Supabase, no del workflow ni del job", () => {
    const { workflow } = load();
    const steps = deployJob().steps ?? [];

    expect(JSON.stringify(workflow.env ?? {})).not.toContain("secrets.");
    expect(JSON.stringify(deployJob().env ?? {})).not.toContain("secrets.");
    for (const step of steps) {
      if (step.uses !== undefined) {
        expect(JSON.stringify(step.env ?? {}), step.uses).not.toContain(
          "secrets.",
        );
      }
    }
  });

  it("la contraseña de la base viaja por SUPABASE_DB_PASSWORD, nunca como argumento", () => {
    const jobDef = deployJob();
    const active = withoutComments(load().text);
    const supabaseSteps = (jobDef.steps ?? []).filter((s) =>
      s.run?.includes("supabase link"),
    );

    expect(supabaseSteps).toHaveLength(1);
    expect(supabaseSteps[0]?.env?.SUPABASE_DB_PASSWORD).toBe(
      "${{ secrets.SUPABASE_STAGING_DB_PASSWORD }}",
    );
    expect(active).not.toMatch(/--password|\s-p\s/);
  });

  it("corre la guardia de destino antes de vincular o aplicar nada", () => {
    const jobDef = deployJob();
    const guard = stepIndexByRun(jobDef, "scripts/ci/assert-staging-target.ts");
    const link = stepIndexByRun(jobDef, "supabase link");
    const push = stepIndexByRun(jobDef, "supabase db push");
    const list = stepIndexByRun(jobDef, "supabase migration list");

    expect(guard).toBeGreaterThanOrEqual(0);
    expect(link).toBeGreaterThan(guard);
    expect(push).toBeGreaterThan(link);
    expect(list).toBeGreaterThan(push);

    const guardStep = jobDef.steps?.[guard];
    expect(guardStep?.run).toContain("supabase projects list");
    expect(guardStep?.run).toContain("$SUPABASE_STAGING_PROJECT_REF");
    // Si `supabase projects list` falla, el pipe tiene que cortar el paso.
    expect(guardStep?.run).toContain("set -o pipefail");
    // Ningún paso previo a la guardia toca Supabase.
    const before = (jobDef.steps ?? []).slice(0, guard);
    expect(before.some((s) => s.run?.includes("supabase") === true)).toBe(
      false,
    );
  });

  it("vincula con el ref de staging y aplica solo migraciones, sin seed ni reset", () => {
    const jobDef = deployJob();
    const active = withoutComments(load().text);
    const link = jobDef.steps?.find((s) => s.run?.includes("supabase link"));

    expect(link?.run).toContain(
      'supabase link --project-ref "$SUPABASE_STAGING_PROJECT_REF"',
    );
    expect(active).not.toContain("--include-seed");
    expect(active).not.toContain("--include-all");
    expect(active).not.toMatch(/db\s+reset/);
  });
});

describe("acción compuesta de setup", () => {
  it("existe y es una acción compuesta", () => {
    expect(existsSync(SETUP_ACTION)).toBe(true);
    const action = parse(readText(SETUP_ACTION)) as CompositeAction;
    expect(action.runs?.using).toBe("composite");
  });

  it("instala pnpm de packageManager, Node de .nvmrc con caché y el lockfile congelado", () => {
    const action = parse(readText(SETUP_ACTION)) as CompositeAction;
    const steps = action.runs?.steps ?? [];

    const pnpm = steps.find((s) => s.uses?.startsWith("pnpm/action-setup@"));
    expect(pnpm, "pnpm/action-setup").toBeDefined();
    expect(pnpm?.with?.version).toBeUndefined();

    const node = steps.find((s) => s.uses?.startsWith("actions/setup-node@"));
    expect(node?.with?.["node-version-file"]).toBe(".nvmrc");
    expect(node?.with?.cache).toBe("pnpm");

    const install = steps.find(
      (s) => s.run === "pnpm install --frozen-lockfile",
    );
    expect(install?.run).toBeDefined();
  });
});

describe("todos los workflows", () => {
  const files = readdirSync(WORKFLOWS_DIR).filter(
    (name) => name.endsWith(".yml") || name.endsWith(".yaml"),
  );

  it("ninguno usa el disparador pull_request_target", () => {
    expect(files).toContain("ci.yml");
    const offenders = files.filter((name) =>
      Object.keys(readWorkflow(name).workflow.on ?? {}).includes(
        "pull_request_target",
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("solo deploy-staging.yml referencia secrets.", () => {
    expect(files).toContain("deploy-staging.yml");
    const consumers = files.filter(
      (name) =>
        referencedSecrets(readText(new URL(name, WORKFLOWS_DIR))).length > 0,
    );
    expect(consumers).toEqual(["deploy-staging.yml"]);
  });
});
