import "server-only";
import { z } from "zod";
import { generate } from "@/lib/ai/server";
import { findCorrupted } from "@/lib/ai/corrupted";

/**
 * Partes que o modelo às vezes devolve em branco. Em 21/12/2026 um rascunho veio sem legenda, sem
 * hashtags e sem a cena das fotos (que saíram todas iguais, de oficina). O JSON vinha "válido", só
 * que vazio: aqui o CMS percebe e pede só o que faltou.
 */
type Draft = {
  headline: string;
  cover_image_prompt: string;
  caption: string;
  hashtags: string[];
  slides: { title: string; text: string; bold: string; image_prompt: string }[];
};

const wordCount = (t: string | null | undefined) => t?.match(/\p{L}{2,}/gu)?.length ?? 0;
const okScene = (t: string | null | undefined) => wordCount(t) >= 3;
const okCaption = (t: string | null | undefined) => wordCount((t ?? "").replace(/#\S+/g, "")) >= 8;
const okTags = (t: string[]) => t.filter((h) => /\p{L}{2,}/u.test(h)).length >= 3;

export type Need = { headline: boolean; coverObject: boolean };

/** O que faltou no rascunho, em português (serve para o log e para o pedido à IA). */
export function missingParts(d: Draft, need: Need): string[] {
  const out: string[] = [];
  if (need.headline && wordCount(d.headline) < 2) out.push("manchete");
  if (need.coverObject && wordCount(d.cover_image_prompt) < 2) out.push("objeto da capa");
  if (!okCaption(d.caption)) out.push("legenda");
  if (!okTags(d.hashtags)) out.push("hashtags");
  if (d.slides.some((s) => !okScene(s.image_prompt))) out.push("cenas das fotos");
  return out;
}

const fillSchema = z.object({
  headline: z.string().describe("Manchete da capa: 5 a 10 palavras, no máximo 60 caracteres, forte e curiosa. Sem aspas, sem ponto final."),
  cover_image_prompt: z.string().describe("Objeto da foto da capa, em inglês, 3 a 8 palavras, sem pessoas nem texto."),
  caption: z.string().describe("Legenda em português do Brasil, 2 ou 3 parágrafos curtos (250 a 600 caracteres): a ideia principal, uma pergunta e um convite para comentar. Sem hashtags."),
  hashtags: z.array(z.string()).describe("5 a 8 hashtags em português, sem #."),
  scenes: z.array(z.string()).describe("Uma cena por lâmina, na mesma ordem: 1 frase concreta em inglês que mostre o assunto DAQUELA lâmina. Cenas diferentes entre si. Sem nomes, marcas ou texto escrito."),
});

/** Pede à IA só o que faltou e junta ao rascunho; o que já estava bom não muda. */
export async function completeDraft<D extends Draft>(draft: D, need: Need, programName: string): Promise<D> {
  let d = draft;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const missing = missingParts(d, need);
    if (!missing.length) return d;
    console.warn(`[programa] veio em branco (${missing.join(", ")}); pedindo só o que faltou (${attempt})`);
    const extra = await generate(
      fillSchema,
      {
        system: `Você completa um carrossel do Instagram do Felipe Melo (OutBox), para donos de pequenas empresas no Brasil. As lâminas já estão prontas: não mude nada nelas. Tom próximo e direto, sem jargão. Não invente números. Nada político. Nunca diga que o site não é necessário. Preencha TODOS os campos; nenhum pode vir vazio.`,
        user: `Quadro: ${programName}\nLâminas (${d.slides.length}):\n${d.slides.map((s, i) => `${i + 1}. ${s.title ? `${s.title}: ` : ""}${s.text} ${s.bold}`).join("\n")}\n\nFaltou: ${missing.join(", ")}. O campo scenes precisa ter exatamente ${d.slides.length} cenas.`,
      },
      { maxTokens: 4000, timeoutMs: 90_000, effort: "low", task: "programa" },
    ).catch((err) => {
      console.warn("[programa] completar falhou:", err instanceof Error ? err.message : err);
      return null;
    });
    if (!extra || findCorrupted(extra)) continue;
    d = {
      ...d,
      headline: wordCount(d.headline) >= 2 ? d.headline : extra.headline,
      cover_image_prompt: wordCount(d.cover_image_prompt) >= 2 ? d.cover_image_prompt : extra.cover_image_prompt,
      caption: okCaption(d.caption) ? d.caption : extra.caption,
      hashtags: okTags(d.hashtags) ? d.hashtags : extra.hashtags,
      slides: d.slides.map((s, i) => (okScene(s.image_prompt) ? s : { ...s, image_prompt: extra.scenes[i] ?? "" })),
    };
  }
  // sem legenda o post não sai; o resto tem reserva
  if (!okCaption(d.caption)) throw new Error("A IA deixou a legenda em branco e não completou.");
  return { ...d, slides: d.slides.map((s) => (okScene(s.image_prompt) ? s : { ...s, image_prompt: `A real everyday scene that illustrates this idea: ${s.title} ${s.text}`.trim() })) };
}
