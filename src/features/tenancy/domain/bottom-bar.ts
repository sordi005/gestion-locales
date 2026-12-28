import type { SectionKey } from "./navigation";
import type { ShellSection } from "./shell-model";

// Qué va en la barra inferior del celular (C-22, D13). Son cinco lugares y el último es
// siempre "Cuenta": con cinco secciones o más, tres quedan a un toque y el resto en "Más".

const MAX_WITHOUT_MORE = 4;
const SLOTS_WITH_MORE = 3;
const PREFERRED: readonly SectionKey[] = ["vender", "caja", "productos"];

export function splitBottomBar(sections: readonly ShellSection[]): {
  readonly bar: readonly ShellSection[];
  /** Vacío: no hace falta "Más". */
  readonly more: readonly ShellSection[];
} {
  if (sections.length <= MAX_WITHOUT_MORE) return { bar: sections, more: [] };

  const preferred = PREFERRED.flatMap((key) =>
    sections.filter((section) => section.key === key),
  );
  const others = sections.filter((section) => !preferred.includes(section));
  const bar = [...preferred, ...others].slice(0, SLOTS_WITH_MORE);
  return { bar, more: sections.filter((section) => !bar.includes(section)) };
}
