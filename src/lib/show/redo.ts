import "server-only";
import { z } from "zod";
import { generate } from "@/lib/ai/server";
import { findCorrupted } from "@/lib/ai/corrupted";
import { db } from "@/lib/supabase/admin";
import { upload } from "@/lib/instagram/compose";
import { bookPhoto, makeCoverImage, makeSupportImage, renderSpec, showContext, slideLabel } from "./compose";
import type { SlideSpec } from "./spec";

/** O que dá para mudar numa lâmina. Campos vazios ou ausentes mantêm o que já estava. */
export type SlidePatch = {
  headline?: string;
  kicker?: string;
  title?: string;
  text?: string;
  highlight?: string;
  bold?: string;
  cta?: string;
  /** Gera uma foto nova (usa `imagePrompt` se vier; senão, a mesma cena de antes). */
  newImage?: boolean;
  imagePrompt?: string;
  /** Tira a foto da lâmina. */
  removeImage?: boolean;
  /** Fechamento: troca a foto do book por outra. */
  newPhoto?: boolean;
  /** Tamanho do texto (1 = padrão) e aproximação da foto (1 = sem aproximação), já absolutos. */
  scale?: number;
  zoom?: number;
  /** Pedido em texto livre ("aumenta o texto", "a pessoa maior", "troca a manchete por algo mais curioso"): a IA traduz em ajustes. */
  instruction?: string;
};

const askSchema = z.object({
  headline: z.string().describe("Nova manchete da capa, ou vazio para manter."),
  kicker: z.string().describe("Nova linha laranja da capa, ou vazio para manter."),
  title: z.string().describe("Novo título da lâmina, ou vazio para manter."),
  text: z.string().describe("Novo texto da lâmina ou do fechamento, ou vazio para manter."),
  highlight: z.string().describe("Nova frase em destaque (lâmina editorial), ou vazio para manter."),
  bold: z.string().describe("Nova frase em negrito (lâmina tweet), ou vazio para manter."),
  cta: z.string().describe("Nova chamada da caixa laranja do fechamento, ou vazio para manter."),
  text_scale: z.number().describe("Tamanho do texto em relação ao atual: 1 mantém, 1.2 = 20% maior, 0.85 = 15% menor. Entre 0.75 e 1.5."),
  image_zoom: z.number().describe("Aproximação da foto em relação à atual: 1 mantém, 1.3 = pessoa ou objeto 30% maior. Entre 0.8 e 1.8. Menor que 1 afasta (só se já houver aproximação)."),
  new_image: z.boolean().describe("true só se o pedido exige uma foto diferente (outra cena, outro objeto). Para só aumentar ou aproximar, use image_zoom."),
  image_prompt: z.string().describe("Se new_image: a cena da foto nova em inglês, 1 frase concreta, sem nomes de pessoas, marcas ou textos escritos. Senão, vazio."),
  remove_image: z.boolean().describe("true só se o pedido é tirar a foto da lâmina."),
  new_book_photo: z.boolean().describe("Fechamento, ou capa com portrait true: true se o pedido é trocar a foto do Felipe por outra foto dele (nesse caso new_image fica false)."),
  summary: z.string().describe("Uma frase curta em português dizendo o que foi feito."),
});

/** Traduz o pedido livre do Felipe em ajustes concretos da lâmina. */
async function interpret(spec: SlideSpec, instruction: string): Promise<{ patch: SlidePatch; summary: string }> {
  const { image, photo, ...visible } = spec as SlideSpec & { image?: string | null; photo?: string | null };
  const out = await generate(
    askSchema,
    {
      system: `Você ajusta uma lâmina de carrossel do Instagram do Felipe Melo (OutBox) seguindo o pedido dele, ao pé da letra e sem inventar outras mudanças.
Tipos de lâmina: "cover" (capa: manchete grande e linha laranja sobre uma foto), "editorial" (título laranja, texto e frase em destaque, foto opcional), "closing" (fechamento: foto do Felipe, texto grande e caixa laranja de chamada), "tweet" (texto e frase em negrito, foto opcional).
Mude só o que o pedido pede; campos que não mudam vão vazios. Português do Brasil correto, sem markdown, sem emoji.
"Aumenta o texto" mexe em text_scale; "pessoa maior", "aproxima", "foto mais fechada" mexe em image_zoom (não gera foto nova). Foto nova só quando o pedido pede outra cena.
Nada político.`,
      user: `Lâmina atual (${spec.kind}): ${JSON.stringify(visible)}
Tem foto: ${image || photo ? "sim" : "não"}

Pedido do Felipe: ${instruction}`,
    },
    { maxTokens: 1500, timeoutMs: 90_000, effort: "low", task: "programa" },
  );
  if (findCorrupted(out)) throw new Error("A IA devolveu um texto corrompido. A lâmina não mudou; tente de novo.");
  const keep = (v: string) => (v?.trim() ? v.trim() : undefined);
  const curScale = spec.scale ?? 1;
  const curZoom = spec.zoom ?? 1;
  const scale = Number.isFinite(out.text_scale) ? Math.min(Math.max(out.text_scale, 0.75), 1.5) : 1;
  const zoom = Number.isFinite(out.image_zoom) ? Math.min(Math.max(out.image_zoom, 0.8), 1.8) : 1;
  return {
    patch: {
      headline: keep(out.headline),
      kicker: keep(out.kicker),
      title: keep(out.title),
      text: keep(out.text),
      highlight: keep(out.highlight),
      bold: keep(out.bold),
      cta: keep(out.cta),
      newImage: out.new_image || undefined,
      imagePrompt: keep(out.image_prompt),
      removeImage: out.remove_image || undefined,
      newPhoto: out.new_book_photo || undefined,
      scale: Math.abs(scale - 1) > 0.02 ? Math.min(Math.max(curScale * scale, 0.7), 1.7) : undefined,
      zoom: Math.abs(zoom - 1) > 0.02 ? Math.min(Math.max(curZoom * zoom, 1), 2) : undefined,
    },
    summary: out.summary?.trim() || "Lâmina ajustada.",
  };
}

type Slide = { url: string; video?: string | null; title?: string; text?: string; spec?: SlideSpec; photo_id?: string };

const tidy = (v: string | undefined, max: number) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Refaz uma lâmina do post do programa (texto e/ou foto) e troca só ela. O post continua como
 * estava: se estava agendado, continua agendado para o mesmo horário.
 */
export async function redoShowSlide(postId: string, index: number, input: SlidePatch): Promise<{ url: string; summary: string | null }> {
  const { data } = await db().from("ig_posts").select("id, client_id, slides, status, source").eq("id", postId).maybeSingle();
  const row = data as { id: string; client_id: string; slides: Slide[]; status: string; source: string | null } | null;
  if (!row) throw new Error("Post não encontrado.");
  if (row.source !== "show") throw new Error("Só os posts do programa diário podem ter uma lâmina refeita.");
  if (row.status === "published" || row.status === "publishing") throw new Error("Este post já foi publicado.");
  const slide = row.slides[index];
  if (!slide) throw new Error("Lâmina não encontrada.");
  const spec = slide.spec;
  if (!spec) throw new Error("Este post foi criado antes desta função. Só os posts novos podem ter uma lâmina refeita.");

  let patch = input;
  let summary: string | null = null;
  const ask = tidy(input.instruction, 600);
  if (ask) {
    const r = await interpret(spec, ask);
    // o que o Felipe editou à mão nos campos vale mais que a interpretação da IA
    const manual = Object.fromEntries(Object.entries(input).filter(([k, v]) => k !== "instruction" && v !== undefined && v !== ""));
    patch = { ...r.patch, ...manual };
    summary = r.summary;
  }

  const ctx = await showContext();
  const set = (v: string | undefined, max: number, current: string) => tidy(v, max) || current;
  let next: SlideSpec;
  switch (spec.kind) {
    case "cover":
      next = { ...spec, headline: set(patch.headline, 110, spec.headline), kicker: set(patch.kicker, 80, spec.kicker) };
      break;
    case "editorial":
      next = { ...spec, title: set(patch.title, 70, spec.title), text: set(patch.text, 260, spec.text), highlight: patch.highlight === undefined ? spec.highlight : tidy(patch.highlight, 120) };
      break;
    case "closing":
      next = { ...spec, text: set(patch.text, 160, spec.text), cta: set(patch.cta, 90, spec.cta) };
      break;
    case "tweet":
      next = { ...spec, text: set(patch.text, 260, spec.text), bold: patch.bold === undefined ? spec.bold : tidy(patch.bold, 120) };
      break;
  }

  const own = next.kind === "closing" || (next.kind === "cover" && next.portrait);
  if (own && patch.newPhoto) {
    const avoid = [(next as { photoId?: string | null }).photoId, ...row.slides.map((s) => s.photo_id)].filter(Boolean) as string[];
    const book = await bookPhoto(row.client_id, avoid, next.kind === "cover");
    if (!book) throw new Error("Não há outra foto do book na Mídia (descrição com \"book felipe\").");
    if (next.kind === "closing") next = { ...next, photo: book.url, photoId: book.id };
    else if (next.kind === "cover") next = { ...next, image: book.url, photoId: book.id };
  } else if (next.kind !== "closing") {
    if (patch.removeImage && next.kind !== "cover") next = { ...next, image: null };
    else if (patch.newImage) {
      const scene = tidy(patch.imagePrompt, 400) || next.prompt || ("title" in next ? next.title : next.kind === "cover" ? next.headline : next.text);
      const look = next.kind === "tweet" ? next.look : "show";
      const url = next.kind === "cover" ? await makeCoverImage(row.client_id, scene, ctx.author.name) : await makeSupportImage(row.client_id, scene, ctx.author.name, look, next.kind === "editorial");
      next = next.kind === "cover" ? { ...next, image: url, prompt: scene, portrait: false, photoId: null } : { ...next, image: url, prompt: scene };
    }
  }

  if (patch.scale) next = { ...next, scale: patch.scale };
  if (patch.zoom) next = { ...next, zoom: patch.zoom };
  // foto nova começa sem aproximação
  if ((patch.newImage || patch.newPhoto) && !patch.zoom) next = { ...next, zoom: undefined };

  const base = await renderSpec(next, ctx.author);
  // lâmina só como imagem (09/12/2026); um vídeo antigo da lâmina sai junto
  const url = await upload(row.client_id, base, `programa-lamina-${index + 1}`);
  const video = null;
  const programName = next.kind === "tweet" ? next.program : (row.slides[0]?.title ?? "").split(":")[0] || "Programa";

  // relê na hora de gravar: outra lâmina pode ter sido refeita enquanto esta era gerada
  const { data: fresh } = await db().from("ig_posts").select("slides, status").eq("id", postId).maybeSingle();
  const cur = fresh as { slides: Slide[]; status: string } | null;
  if (!cur || cur.status === "published" || cur.status === "publishing") throw new Error("O post foi publicado enquanto a lâmina era refeita.");
  const slides = [...cur.slides];
  slides[index] = {
    ...slides[index],
    url,
    video,
    ...slideLabel(next, programName, index),
    spec: next,
    ...((next.kind === "closing" || next.kind === "cover") && next.photoId ? { photo_id: next.photoId } : {}),
  };
  const { error } = await db().from("ig_posts").update({ slides, error: null }).eq("id", postId);
  if (error) throw new Error("Não foi possível salvar a lâmina nova.");
  return { url, summary };
}
