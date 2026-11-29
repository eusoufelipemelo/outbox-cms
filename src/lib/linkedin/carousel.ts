import "server-only";
import { db } from "@/lib/supabase/admin";
import { pick } from "@/lib/settings-store";
import { loadSettings } from "@/lib/settings";
import { createDocumentPost, hashtag, LinkedInError, littleText, postUrl, uploadDocument } from "./api";
import { liConnection } from "./oauth";
import { slidesToPdf } from "./pdf";

/** Programa diário também na LinkedIn (Painel admin → Programa diário). Vem ligado. */
export function showOnLinkedIn(): boolean {
  return pick("show_linkedin") !== "off";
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
 * Publica o carrossel de um post do Instagram (já desenhado) nas páginas da LinkedIn ligadas ao
 * mesmo cliente, como documento PDF. Usado pelo programa diário logo depois do Instagram.
 */
export async function publishCarouselToLinkedIn(igPostId: string): Promise<{ sent: number; message: string; url?: string }> {
  await loadSettings();
  if (!liConnection().connected) return { sent: 0, message: "LinkedIn não conectada." };
  const { data } = await db().from("ig_posts").select("id, client_id, kind, slides, caption").eq("id", igPostId).maybeSingle();
  const row = data as { id: string; client_id: string; kind: string; slides: { url: string; title?: string }[]; caption: string | null } | null;
  if (!row) return { sent: 0, message: "Post não encontrado." };
  if (row.kind !== "carousel" || !row.slides.length) return { sent: 0, message: "Só carrossel vai para a LinkedIn." };

  const { data: pages } = await db().from("li_pages").select("id, org_urn, name").eq("client_id", row.client_id);
  const list = (pages ?? []) as { id: string; org_urn: string; name: string }[];
  if (!list.length) return { sent: 0, message: "Nenhuma página da LinkedIn ligada a este cliente (LinkedIn → Buscar páginas)." };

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

  let sent = 0;
  let lastError = "";
  let url: string | undefined;
  for (const page of list) {
    try {
      const document = await uploadDocument(page.org_urn, pdf);
      const urn = await createDocumentPost({ author: page.org_urn, commentary, document, title });
      await db().from("li_posts").insert({ page_id: page.id, li_urn: urn || null, status: "sent" });
      if (urn) url = postUrl(urn);
      sent++;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "falha";
      await db().from("li_posts").insert({ page_id: page.id, status: "failed", error: lastError.slice(0, 500) });
      if (err instanceof LinkedInError && (err.status === 401 || err.status === 429)) break;
    }
  }
  return { sent, url, message: sent ? `Carrossel publicado em ${sent} página(s) da LinkedIn` : `LinkedIn: ${lastError}` };
}
