import "server-only";
import { db } from "@/lib/supabase/admin";
import { siteArticleUrl } from "@/lib/delivery/urls";
import { z } from "zod";
import { plainText } from "@/lib/ai/sanitize";
import { aiEnabled, generate } from "@/lib/ai/server";
import { cityList, coreOf, scanDemand } from "@/lib/research/demand";
import { createPost, GbpError } from "./gbp";
import { googleConnection } from "./oauth";

type Loc = { id: string; account_name: string; location_name: string; title: string };

/**
 * Texto da Novidade no Google Empresas: parte do artigo, mas fala como quem busca na cidade do cliente.
 * Usa a busca local que o Google mais sugere agora (ex.: "cozinha planejada campinas").
 * Sem IA ou sem procura local, fica o título com a resposta direta, como antes.
 */
async function gbpSummary(
  post: { title: string; excerpt: string | null; answer_summary: string | null; focus_keyword: string | null },
  clientId: string,
): Promise<string> {
  const base = `${post.title}\n\n${plainText(post.answer_summary || post.excerpt || "")}`.trim();
  if (!aiEnabled()) return base;
  try {
    const { data } = await db().from("clients").select("name, segment, city, state, units").eq("id", clientId).maybeSingle();
    const client = data as { name: string; segment: string | null; city: string | null; state: string | null; units: { city?: string | null }[] | null } | null;
    const cities = cityList(client ? { city: client.city, units: Array.isArray(client.units) ? client.units : [] } : null);
    if (!client || !cities.length) return base;
    const scan = await scanDemand([coreOf(post.focus_keyword || post.title)], { cities });
    const local = scan.terms.filter((t) => t.local && !/perto de mim/i.test(t.phrase)).slice(0, 5).map((t) => t.phrase);
    if (!local.length) return base;
    const out = await generate(
      z.object({ text: z.string().describe("Texto da Novidade, em português do Brasil, sem link e sem hashtag.") }),
      {
        system: `Você escreve Novidades do Perfil da Empresa no Google para ${client.name}${client.segment ? ` (${client.segment})` : ""}, em ${cities.join(", ")}. Tom próximo e direto, como a própria empresa falando com quem mora na região. NADA POLÍTICO.`,
        user: `Artigo: ${post.title}

Resposta direta do artigo: ${plainText(post.answer_summary || post.excerpt || "")}

Buscas locais que o Google sugere agora:
${local.map((l) => `- ${l}`).join("\n")}

Escreva a Novidade com 400 a 900 caracteres:
- Na primeira frase, use de forma natural a busca local mais adequada ao artigo (pode corrigir acento e ordem das palavras para soar bem).
- Depois, 2 ou 3 frases com o que a pessoa descobre no artigo, com um dado ou dica concreta de lá.
- Termine convidando a tocar em "Saiba mais" para ler o artigo completo.
- Sem link, sem hashtag, no máximo 1 emoji, sem promessas que a empresa não possa cumprir, sem inventar preço, prazo ou endereço.`,
      },
      { maxTokens: 900, timeoutMs: 45_000, effort: "low", task: "apoio" },
    );
    const text = out.text.replace(/https?:\/\/\S+/g, "").replace(/(^|\s)#\S+/g, "$1").trim();
    return text.length >= 200 ? text : base;
  } catch (err) {
    console.warn("[gbp] texto local falhou, usando o resumo:", err instanceof Error ? err.message : err);
    return base;
  }
}

/**
 * Publica um artigo que já está no ar como "Novidade" nos perfis do Google Empresas do cliente:
 * resumo do artigo, capa e botão "Saiba mais" levando ao blog.
 */
export async function publishArticleToGbp(postId: string, opts: { locationIds?: string[] } = {}): Promise<{ sent: number; failed: number; message: string }> {
  if (!googleConnection().connected) return { sent: 0, failed: 0, message: "Google Empresas não conectado." };

  const { data: post } = await db()
    .from("posts")
    .select("id, title, excerpt, answer_summary, cover_image_url, slug, focus_keyword")
    .eq("id", postId)
    .maybeSingle();
  if (!post) return { sent: 0, failed: 0, message: "Artigo não encontrado." };

  // onde o artigo está no ar (o canônico primeiro) e de qual cliente ele é
  const { data: links } = await db()
    .from("post_sites")
    .select("status, is_canonical, slug, external_url, site:sites(url, blog_path, client_id)")
    .eq("post_id", postId)
    .eq("status", "published");
  type Link = { is_canonical: boolean; slug: string | null; external_url: string | null; site: { url: string; blog_path: string; client_id: string } | { url: string; blog_path: string; client_id: string }[] | null };
  const live = ((links ?? []) as unknown as Link[])
    .map((l) => ({ ...l, site: Array.isArray(l.site) ? l.site[0] : l.site }))
    .filter((l) => l.site)
    .sort((a, b) => Number(b.is_canonical) - Number(a.is_canonical));
  if (!live.length) return { sent: 0, failed: 0, message: "O artigo ainda não está no ar em nenhum site." };
  const first = live[0];
  const url = first.external_url ?? siteArticleUrl(first.site!, first.slug ?? (post as { slug: string }).slug);
  const clientId = first.site!.client_id;

  let query = db().from("gbp_locations").select("id, account_name, location_name, title").eq("client_id", clientId);
  if (opts.locationIds?.length) query = query.in("id", opts.locationIds);
  const { data: locs } = await query;
  const locations = (locs ?? []) as Loc[];
  if (!locations.length) return { sent: 0, failed: 0, message: "Nenhum perfil do Google Empresas ligado a este cliente." };

  const p = post as { title: string; excerpt: string | null; answer_summary: string | null; cover_image_url: string | null; focus_keyword: string | null };
  const summary = await gbpSummary(p, clientId);

  let sent = 0;
  let failed = 0;
  let lastError = "";
  for (const loc of locations) {
    try {
      const r = await createPost(loc.account_name, loc.location_name, { summary, url, photoUrl: p.cover_image_url });
      await db().from("gbp_posts").insert({ location_id: loc.id, post_id: postId, gbp_name: r.name, status: "sent" });
      sent++;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "falha";
      await db().from("gbp_posts").insert({ location_id: loc.id, post_id: postId, status: "failed", error: lastError.slice(0, 500) });
      failed++;
      if (err instanceof GbpError && (err.status === 429 || err.status === 401)) break;
    }
  }
  return {
    sent,
    failed,
    message: failed ? `${sent} publicado(s), ${failed} com falha: ${lastError}` : `Publicado em ${sent} perfil(is) do Google Empresas`,
  };
}
