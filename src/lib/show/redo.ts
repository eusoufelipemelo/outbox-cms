import "server-only";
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
};

type Slide = { url: string; title?: string; text?: string; spec?: SlideSpec; photo_id?: string };

const tidy = (v: string | undefined, max: number) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Refaz uma lâmina do post do programa (texto e/ou foto) e troca só ela. O post continua como
 * estava: se estava agendado, continua agendado para o mesmo horário.
 */
export async function redoShowSlide(postId: string, index: number, patch: SlidePatch): Promise<{ url: string }> {
  const { data } = await db().from("ig_posts").select("id, client_id, slides, status, source").eq("id", postId).maybeSingle();
  const row = data as { id: string; client_id: string; slides: Slide[]; status: string; source: string | null } | null;
  if (!row) throw new Error("Post não encontrado.");
  if (row.source !== "show") throw new Error("Só os posts do programa diário podem ter uma lâmina refeita.");
  if (row.status === "published" || row.status === "publishing") throw new Error("Este post já foi publicado.");
  const slide = row.slides[index];
  if (!slide) throw new Error("Lâmina não encontrada.");
  const spec = slide.spec;
  if (!spec) throw new Error("Este post foi criado antes desta função. Só os posts novos podem ter uma lâmina refeita.");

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

  if (next.kind !== "closing") {
    if (patch.removeImage && next.kind !== "cover") next = { ...next, image: null };
    else if (patch.newImage) {
      const scene = tidy(patch.imagePrompt, 400) || next.prompt || ("title" in next ? next.title : next.kind === "cover" ? next.headline : next.text);
      const look = next.kind === "tweet" ? next.look : "show";
      const url = next.kind === "cover" ? await makeCoverImage(row.client_id, scene, ctx.author.name) : await makeSupportImage(row.client_id, scene, ctx.author.name, look, next.kind === "editorial");
      next = { ...next, image: url, prompt: scene };
    }
  } else if (patch.newPhoto) {
    const avoid = [next.photoId, ...row.slides.map((s) => s.photo_id)].filter(Boolean) as string[];
    const book = await bookPhoto(row.client_id, avoid);
    if (!book) throw new Error("Não há outra foto do book na Mídia (descrição com \"book felipe\").");
    next = { ...next, photo: book.url, photoId: book.id };
  }

  const buf = await renderSpec(next, ctx.author);
  const url = await upload(row.client_id, buf, `programa-lamina-${index + 1}`);
  const programName = next.kind === "tweet" ? next.program : (row.slides[0]?.title ?? "").split(":")[0] || "Programa";

  // relê na hora de gravar: outra lâmina pode ter sido refeita enquanto esta era gerada
  const { data: fresh } = await db().from("ig_posts").select("slides, status").eq("id", postId).maybeSingle();
  const cur = fresh as { slides: Slide[]; status: string } | null;
  if (!cur || cur.status === "published" || cur.status === "publishing") throw new Error("O post foi publicado enquanto a lâmina era refeita.");
  const slides = [...cur.slides];
  slides[index] = {
    ...slides[index],
    url,
    ...slideLabel(next, programName, index),
    spec: next,
    ...(next.kind === "closing" && next.photoId ? { photo_id: next.photoId } : {}),
  };
  const { error } = await db().from("ig_posts").update({ slides, error: null }).eq("id", postId);
  if (error) throw new Error("Não foi possível salvar a lâmina nova.");
  return { url };
}
