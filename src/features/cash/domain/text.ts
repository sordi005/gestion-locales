// Espejo de `private.normalize_text` de la base: sin caracteres invisibles, espacios
// colapsados, NFC y sin bordes. Hace falta en la app para saber si un movimiento ya
// guardado es el mismo que se reintenta (C-22, D7): la base guarda el texto normalizado.

const INVISIBLE =
  /[\u00ad\u034f\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u115f-\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffc\u{110bd}\u{110cd}\u{13430}-\u{1343f}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0001}-\u{e007f}]/gu;
const SPACES =
  /[\p{Cc}\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/gu;

export function normalizeText(text: string): string {
  return text
    .replace(INVISIBLE, "")
    .replace(SPACES, " ")
    .normalize("NFC")
    .replace(/^ +| +$/g, "");
}
