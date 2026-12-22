/**
 * Texto que a IA devolveu "quebrado": outro alfabeto, restos de JSON ou marcas de sistema no lugar
 * da frase. Aconteceu em 21/12/2026: o fechamento e a legenda do carrossel saíram assim e foram ao ar.
 *
 * Os textos do CMS são em português (as cenas das fotos, em inglês), então nada disto é legítimo.
 */
const RULES: { why: string; re: RegExp }[] = [
  {
    why: "letras de outro alfabeto",
    re: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}]/u,
  },
  // `{nome}` num prompt de exemplo é legítimo; chave colada em pontuação de código, não
  { why: "restos de código", re: /[:.;,"'`}]\}|\}[:.;"'`]+[\p{L}{}]|\}\s*[`{}]|\{\s*["'}]/u },
  { why: "marca de sistema", re: /\b[A-Z]{2,}(?:_[A-Z]{2,})+\b|<\|[^|]*\|>|<\/?(?:think|thinking|reasoning)>|\bSYSTEM\s*:/ },
  { why: "valor vazio de código", re: /(?<![\p{L}\p{N}])(?:null|undefined|NaN)(?![\p{L}\p{N}])|\[object Object\]/u },
  { why: "caractere inválido", re: /\uFFFD/ },
];

/** Motivo de o texto estar corrompido, ou null se estiver limpo. */
export function corruptedText(text: string | null | undefined): string | null {
  if (!text) return null;
  return RULES.find((r) => r.re.test(text))?.why ?? null;
}

/** Procura texto corrompido em qualquer campo de um objeto (endereços http ficam de fora). */
export function findCorrupted(value: unknown, path = ""): { path: string; why: string; text: string } | null {
  if (typeof value === "string") {
    if (/^https?:\/\/\S+$/.test(value)) return null;
    const why = corruptedText(value);
    return why ? { path, why, text: value.slice(0, 160) } : null;
  }
  if (!value || typeof value !== "object") return null;
  for (const [key, v] of Object.entries(value)) {
    const hit = findCorrupted(v, path ? `${path}.${key}` : key);
    if (hit) return hit;
  }
  return null;
}
