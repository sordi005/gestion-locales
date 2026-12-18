// Lectura segura de un error de la base (PostgREST o Postgres) que llega como
// `unknown`. La usan el catálogo (C-09) y el registro de ventas (C-16). Pura.

const CONSTRAINT_IN_TEXT =
  /violates (?:unique|check|foreign key) constraint "([^"]+)"/;

export type DbErrorShape = {
  readonly code: string | null;
  readonly message: string;
  readonly details: string;
};

/** Mira un valor desconocido sin `any`: solo toma lo que es texto. */
export function readDbError(error: unknown): DbErrorShape {
  if (typeof error !== "object" || error === null) {
    return { code: null, message: "", details: "" };
  }
  const record = error as Readonly<Record<string, unknown>>;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    code: typeof record.code === "string" ? record.code : null,
    message: text(record.message),
    details: text(record.details),
  };
}

/** Nombre de la restricción violada, de `message` y, si no, de `details`. */
export function extractConstraintName(shape: DbErrorShape): string | null {
  const fromMessage = CONSTRAINT_IN_TEXT.exec(shape.message);
  if (fromMessage?.[1]) return fromMessage[1];
  const fromDetails = CONSTRAINT_IN_TEXT.exec(shape.details);
  return fromDetails?.[1] ?? null;
}

/**
 * Nombre del tipo del error (el del constructor: `Error`, `TypeError`,
 * `PostgrestError`, `Object`…). Nunca su mensaje.
 */
function errorTypeName(error: unknown): string {
  if (typeof error !== "object" || error === null) return "unknown";
  const name = (error as { constructor?: { name?: unknown } }).constructor
    ?.name;
  return typeof name === "string" && name !== "" ? name : "unknown";
}

/**
 * Lo único que se puede loguear de un error de la base: el tipo del error, el
 * código y el nombre de la restricción. Nunca el mensaje, `details`, `hint` ni
 * datos del negocio o de la persona (regla dura 15).
 */
export function dbErrorLogFields(error: unknown): {
  readonly errorName: string;
  readonly code: string | null;
  readonly constraint: string | null;
} {
  const shape = readDbError(error);
  return {
    errorName: errorTypeName(error),
    code: shape.code,
    constraint: extractConstraintName(shape),
  };
}
