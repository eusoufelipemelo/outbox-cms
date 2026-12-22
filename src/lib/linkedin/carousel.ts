import "server-only";
import { db } from "@/lib/supabase/admin";
import { findCorrupted } from "@/lib/ai/corrupted";
import { pick } from "@/lib/settings-store";
import { loadSettings } from "@/lib/settings";
import { createDocumentPost, hashtag, LinkedInError, littleText, postUrl, uploadDocument } from "./api";
import { liConnection, liMemberUrn } from "./oauth";
import { slidesToPdf } from "./pdf";

export type LiTarget = "perfil" | "pagina" | "ambos";

/** Para onde o programa diário vai na LinkedIn (Painel admin → Programa diário). Padrão: o perfil pessoal. */
export function showLinkedInTarget(): LiTarget | null {
  const v = pick("show_linkedin");
  if (v === "off") return null;
  return v === "pagina" || v === "ambos" ? v : "perfil";
}

export function showOnLinkedIn(): boolean {
  return showLinkedInTarget() !== null;
}

/** Legenda do Instagram adaptada: hashtags viram as da LinkedIn e os caracteres especiais são escapados. */
function commentaryFrom(caption: string): string {
  const tags = [...caption.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]).slice(0, 5);
  const body = caption
    .split("\n")
    .map((l) => l.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, "").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const tagLine = tags.map(hashtag).filter(Boolean).join(" ");
  return `${littleText(body)}${tagLine ? `\n\n${tagLine}` : ""}`;
}

/**
 * Publica o carrossel de um post do Instagram (já desenhado) na LinkedIn como documento PDF:
 * no perfil pessoal de quem conectou, nas páginas ligadas ao mesmo cliente, ou nos dois.
 * Usado pelo programa diário logo depois do Instagram e pelo botão "Publicar na LinkedIn".
 */
export async function publishCarouselToLinkedIn(
  igPostId: string,
  target: LiTarget = showLinkedInTarget() ?? "perfil",
): Promise<{ sent: number; message: string; url?: string }> {
  await loadSettings();
  if (!liConnection().connected) return { sent: 0, message: "LinkedIn não conectada." };
  const { data } = await db().from("ig_posts").select("id, client_id, kind, slides, caption").eq("id", igPostId).maybeSingle();
  const row = data as { id: string; client_id: string; kind: string; slides: { url: string; title?: string }[]; caption: string | null } | null;
  if (!row) return { sent: 0, message: "Post não encontrado." };
  const bad = findCorrupted({ caption: row.caption, slides: row.slides });
  if (bad) return { sent: 0, message: `Texto corrompido (${bad.why}) neste carrossel. Nada foi publicado na LinkedIn.` };
  if (row.kind !== "carousel" || !row.slides.length) return { sent: 0, message: "Só carrossel vai para a LinkedIn." };

  type Dest = { author: string; label: string; pageId?: string };
  const dests: Dest[] = [];
  if (target !== "pagina") {
    const me = liMemberUrn();
    if (!me) return { sent: 0, message: "Para postar no seu perfil, conecte a LinkedIn de novo (LinkedIn → Desconectar e Conectar LinkedIn)." };
    dests.push({ author: me, label: "seu perfil" });
  }
  if (target !== "perfil") {
    const { data: pages } = await db().from("li_pages").select("id, org_urn, name").eq("client_id", row.client_id);
    for (const p of (pages ?? []) as { id: string; org_urn: string; name: string }[]) dests.push({ author: p.org_urn, label: p.name, pageId: p.id });
    if (target === "pagina" && !dests.length) return { sent: 0, message: "Nenhuma página da LinkedIn ligada a este cliente (LinkedIn → Buscar páginas)." };
  }

  const images = await Promise.all(
    row.slides.map(async (s) => {
      const res = await fetch(s.url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`Não foi possível baixar a lâmina (HTTP ${res.status}).`);
      return Buffer.from(await res.arrayBuffer());
    }),
  );
  const pdf = await slidesToPdf(images);
  const title = (row.slides[0]?.title ?? "Carrossel").replace(/\s+/g, " ").trim();
  const commentary = commentaryFrom(row.caption ?? title);

  const done: string[] = [];
  let lastError = "";
  let url: string | undefined;
  for (const dest of dests) {
    try {
      const document = await uploadDocument(dest.author, pdf);
      const urn = await createDocumentPost({ author: dest.author, commentary, document, title });
      if (dest.pageId) await db().from("li_posts").insert({ page_id: dest.pageId, li_urn: urn || null, status: "sent" });
      else console.log(`[linkedin] carrossel no perfil: ${urn}`);
      if (urn) url ??= postUrl(urn);
      done.push(dest.label);
    } catch (err) {
      lastError = err instanceof Error ? err.message : "falha";
      if (dest.pageId) await db().from("li_posts").insert({ page_id: dest.pageId, status: "failed", error: lastError.slice(0, 500) });
      else console.error(`[linkedin] perfil: ${lastError}`);
      if (err instanceof LinkedInError && (err.status === 401 || err.status === 429)) break;
    }
  }
  const sent = done.length;
  return { sent, url, message: sent ? `Carrossel publicado na LinkedIn (${done.join(" e ")})` : `LinkedIn: ${lastError}` };
}
