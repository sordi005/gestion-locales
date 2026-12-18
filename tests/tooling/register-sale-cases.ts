// Extrae la tabla de casos de `register_sale` (C-16, D1) de los dos tests que la copian
// literal: el de Vitest (`checkSalePayload`) y el pgTAP 074 (la RPC). Módulo puro, sin I/O.

export type RegisterSaleCase = {
  readonly label: string;
  readonly totalCents: number;
  /** Líneas en texto corto: `<producto> <milésimas> <centavos>`, separadas por `;`. */
  readonly items: string;
  /** Pagos en texto corto: `<medio> <centavos> <extra>`, separados por `;`. */
  readonly payments: string;
  /** `ok` o el código de dominio. */
  readonly code: string;
  /** `line_no=<n>`, `index=<n>` o vacío. */
  readonly detail: string;
};

const ROW =
  /^\s*\('([^']+)', (\d+), '([^']*)', '([^']*)', '([^']+)', '([^']*)'\)[,;]$/;

/** Las filas entre `register-sale-cases:start` y `register-sale-cases:end`. */
export function parseRegisterSaleCases(text: string): RegisterSaleCase[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /register-sale-cases:start/.test(l));
  const end = lines.findIndex((l) => /register-sale-cases:end/.test(l));
  if (start === -1 || end === -1 || end < start) {
    throw new Error("Faltan las marcas register-sale-cases:start / :end");
  }
  return lines
    .slice(start + 1, end)
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const m = ROW.exec(line);
      if (m === null) throw new Error(`Fila con formato inesperado: ${line}`);
      return {
        label: m[1]!,
        totalCents: Number(m[2]),
        items: m[3]!,
        payments: m[4]!,
        code: m[5]!,
        detail: m[6]!,
      };
    });
}
