import type { Cents } from "@/shared/lib/money";

/** Cómo terminó "Abrir la caja" (D4). Las dos dejan una caja abierta. */
export type OpenCashResult =
  | { readonly status: "opened" }
  | {
      readonly status: "already_open";
      /** `null`: la persona no puede ver ese perfil. */
      readonly openedByName: string | null;
      readonly openingFloatCents: Cents;
      readonly forgotten: boolean;
    };
