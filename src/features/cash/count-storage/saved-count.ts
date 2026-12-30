import { z } from "zod";

import { MAX_CENTS } from "@/shared/lib/money";

import { EMPTY_COUNT_DRAFT } from "../domain/close";
import type { CountDraft } from "../domain/close";

// El conteo a medio hacer, en `sessionStorage` (C-23, design D6). Sin la nota, que puede
// nombrar a alguien. Si el almacenamiento falla, la pantalla sigue sin memoria.

const amountSchema = z.number().int().min(0).max(MAX_CENTS);

const draftSchema = z.object({
  mode: z.enum(["total", "bills"]),
  totalCents: amountSchema.nullable(),
  quantities: z.record(z.string(), z.string()),
  looseCents: amountSchema.nullable(),
  declared: z.record(z.string(), amountSchema),
});

/** Lo guardado, o un conteo vacío si no hay nada o no se entiende. */
export function readSavedCount(key: string): CountDraft {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return EMPTY_COUNT_DRAFT;
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : EMPTY_COUNT_DRAFT;
  } catch {
    return EMPTY_COUNT_DRAFT;
  }
}

export function saveCount(key: string, draft: CountDraft): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Sin almacenamiento, o lleno: el conteo sigue en pantalla.
  }
}
