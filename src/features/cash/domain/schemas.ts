import { z } from "zod";

import { isUuidV7 } from "@/shared/lib/ids";
import { MAX_CENTS } from "@/shared/lib/money";
import { isErr } from "@/shared/lib/result";

import { countDetailTotalCents } from "./cash";
import { MANUAL_MOVEMENT_TYPES } from "./movements";
import { normalizeText } from "./text";

// Zod de las acciones de caja (regla dura 3), con los mismos límites que los CHECK de
// la base. Los montos llegan en centavos enteros. Puro: también lo usan los formularios.

export const MAX_CASH_TEXT_CHARACTERS = 200;
export const MAX_SUPPLIER_NAME_CHARACTERS = 120;

export const CASH_FORM_MESSAGES = {
  openingFloat: "Escribí con cuánta plata abrís la caja.",
  amount: "Escribí un monto mayor que cero.",
  description: "Escribí en qué se gastó.",
  supplier: "Elegí el proveedor.",
  reason: "Escribí el motivo.",
  supplierName: "Escribí el nombre del proveedor.",
  counted: "Escribí cuánta plata hay. Si no hay nada, escribí 0.",
  quantity: "Escribí cuántos hay, sin decimales.",
  countTooBig: "El total es demasiado grande.",
  note: "Escribí una nota para cerrar.",
} as const;

/** `z.guid()`: el seed usa ids con variante fuera de RFC 4122. La base decide si existe. */
const idSchema = z.guid();
const normalized = z.string().transform(normalizeText);
const requiredText = (max: number) =>
  normalized.pipe(z.string().min(1).max(max));

export const openCashSessionSchema = z.object({
  openingFloatCents: z.number().int().min(0).max(MAX_CENTS),
});
export type OpenCashSessionInput = z.input<typeof openCashSessionSchema>;

export const registerMovementSchema = z
  .object({
    id: z.string().refine(isUuidV7),
    sessionId: idSchema,
    type: z.enum(MANUAL_MOVEMENT_TYPES),
    amountCents: z.number().int().min(1).max(MAX_CENTS),
    description: normalized
      .pipe(z.string().max(MAX_CASH_TEXT_CHARACTERS))
      .nullable()
      .transform((text) => (text === "" ? null : text)),
    supplierId: idSchema.nullable(),
  })
  .superRefine((movement, ctx) => {
    if (movement.type === "expense" && movement.description === null) {
      ctx.addIssue({ code: "custom", path: ["description"] });
    }
    if (
      (movement.type === "supplier_payment") !==
      (movement.supplierId !== null)
    ) {
      ctx.addIssue({ code: "custom", path: ["supplierId"] });
    }
  });
export type RegisterMovementInput = z.input<typeof registerMovementSchema>;

export const voidMovementSchema = z.object({
  movementId: idSchema,
  reason: requiredText(MAX_CASH_TEXT_CHARACTERS),
});
export type VoidMovementInput = z.input<typeof voidMovementSchema>;

export const createSupplierSchema = z.object({
  name: requiredText(MAX_SUPPLIER_NAME_CHARACTERS),
});
export type CreateSupplierInput = z.input<typeof createSupplierSchema>;

const amountSchema = z.number().int().min(0).max(MAX_CENTS);

/** El cierre (C-23, D4). El detalle, si viene, suma exactamente lo contado. */
export const closeCashSessionSchema = z
  .object({
    sessionId: idSchema,
    countedCents: amountSchema,
    countDetail: z
      .object({
        denominations: z.array(
          z.object({
            valueCents: amountSchema,
            quantity: z.number().int().min(0),
          }),
        ),
        looseCents: amountSchema.optional(),
      })
      .nullable(),
    declaredByMethod: z.record(idSchema, amountSchema),
    note: normalized
      .pipe(z.string().max(MAX_CASH_TEXT_CHARACTERS))
      .nullable()
      .transform((text) => (text === "" ? null : text)),
  })
  .superRefine((close, ctx) => {
    if (close.countDetail === null) return;
    const total = countDetailTotalCents(close.countDetail);
    if (isErr(total) || total.value !== close.countedCents) {
      ctx.addIssue({ code: "custom", path: ["countDetail"] });
    }
  });
export type CloseCashSessionInput = z.input<typeof closeCashSessionSchema>;

const FIELD_NAMES: ReadonlyMap<PropertyKey, string> = new Map([
  ["amountCents", "amount"],
  ["supplierId", "supplier"],
  ["sessionId", "session"],
  ["movementId", "id"],
]);

/** El primer campo que falló, para marcarlo. Nunca el valor. */
export function cashFieldError(error: z.ZodError): string {
  const key = error.issues[0]?.path[0];
  if (key === undefined) return "input";
  return FIELD_NAMES.get(key) ?? String(key);
}
