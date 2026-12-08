import "server-only";
import { z } from "zod";
import { db } from "@/lib/supabase/admin";
import { aiEnabled, generate } from "@/lib/ai/server";
import { clientPageSearch, type PageSearch } from "@/lib/google/search-console";
import { publishPost } from "@/lib/delivery";

// Títulos que não recebem clique (só clientes com automação ligada, ou seja, com contrato de gestão).
// Uma vez por semana por cliente: acha artigos do CMS que aparecem bastante no Google, mas quase ninguém
// clica, reescreve o título e a descrição que aparecem na busca e republica o artigo.
// O antes e o depois ficam em title_refreshes, para medir o efeito e não mexer de novo cedo demais.

const MIN_IMPRESSIONS = 80;
const MAX_POSITION = 15;
const PER_CLIENT = 2;
const CLIENT_EVERY_DAYS = 7;
const POST_COOLDOWN_DAYS = 60;
const MISSING = /does not exist|schema cache|Could not find/i;

/** Clique esperado (aproximado e conservador) para cada posição orgânica no Google. */
function expectedCtr(position: number): number {
  if (position <= 1.5) return 0.25;
  if (position <= 2.5) return 0.15;
  if (position <= 3.5) return 0.1;
  if (position <= 5) return 0.06;
  if (position <= 7) return 0.04;
  if (position <= 10) return 0.025;
  return 0.012;
}

/** Aparece bastante e recebe menos da metade dos cliques esperados para a posição. */
function underperforms(p: PageSearch): boolean {
  if (p.impressions < MIN_IMPRESSIONS || p.position > MAX_POSITION) return false;
  return p.clicks / p.impressions < expectedCtr(p.position) / 2;
}

const lastSegment = (url: string) => {
  try {
    return new URL(url).pathname.replace(/\/+$/, "").split("/").pop() ?? "";
  } catch {
    return "";
  }
};

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

type Row = {
  id: string;
  site_id: string;
  slug: string | null;
  override_seo_title: string | null;
  override_seo_description: string | null;
  post: { id: string; slug: string; title: string; seo_title: string | null; seo_description: string | null; focus_keyword: string | null; excerpt: string | null } | null;
  site: { url: string } | null;
};

async function rewrite(input: {
  client: { name: string; city: string | null; segment: string | null };
  title: string;
  seoTitle: string;
  seoDescription: string;
  keyword: string | null;
  page: PageSearch;
}): Promise<{ title: string; description: string } | null> {
  const out = await generate(
    z.object({
      seo_title: z.string().describe("Novo título para a busca do Google, até 60 caracteres."),
      seo_description: z.string().describe("Nova descrição para a busca do Google, entre 120 e 155 caracteres."),
    }),
    {
      system:
        "Você reescreve o título e a descrição que aparecem no Google para artigos de blog de pequenas empresas brasileiras. O artigo já aparece na busca, mas quase ninguém clica. Seu trabalho é fazer a pessoa que pesquisou ver que ali está a resposta dela. Português do Brasil, natural, sem caça-clique, sem promessas que o artigo não cumpre, sem inventar números, preços, prazos ou dados. Nada de MAIÚSCULAS, emojis ou exclamações.",
      user: `Empresa: ${input.client.name}${input.client.segment ? ` (${input.client.segment})` : ""}${input.client.city ? `, ${input.client.city}` : ""}
Título do artigo: ${input.title}
Título atual na busca: ${input.seoTitle}
Descrição atual na busca: ${input.seoDescription || "(vazia)"}
Palavra-chave do artigo: ${input.keyword ?? "(não informada)"}

Últimos 28 dias no Google: ${input.page.impressions} aparições, ${input.page.clicks} cliques, posição média ${input.page.position}.
Buscas que mais mostram este artigo:
${input.page.queries.map((q) => `- "${q.query}": ${q.impressions} aparições, ${q.clicks} cliques, posição ${q.position}`).join("\n") || "- (sem detalhe)"}

Regras:
- Título com até 60 caracteres, começando pelo assunto que as pessoas buscam (use as palavras da busca principal de forma natural) e deixando claro o que a pessoa vai descobrir.
- Se a busca principal tem cidade ou bairro e a empresa atende lá, inclua o lugar.
- Não comece pelo nome da empresa.
- Descrição entre 120 e 155 caracteres: responda em parte a dúvida e diga o que mais o artigo explica.
- Precisa ser diferente do título atual.`,
    },
    { maxTokens: 1500, timeoutMs: 60_000, effort: "low", task: "apoio" },
  );
  const title = out.seo_title.trim().replace(/\s+/g, " ");
  const description = out.seo_description.trim().replace(/\s+/g, " ");
  if (!title || title.length > 70 || description.length < 60 || description.length > 170) return null;
  if (title.toLowerCase() === input.seoTitle.trim().toLowerCase()) return null;
  return { title, description };
}

/** Roda para um cliente. Devolve quantos artigos tiveram título e descrição trocados. */
async function refreshClient(client: { id: string; name: string; city: string | null; segment: string | null }): Promise<number> {
  const search = await clientPageSearch(client.id);
  if (!search) return 0;
  const candidates = search.pages.filter(underperforms).sort((a, b) => b.impressions - a.impressions);
  if (!candidates.length) return 0;

  const { data: siteRows } = await db().from("sites").select("id, url").eq("client_id", client.id).eq("status", "active");
  const siteIds = ((siteRows ?? []) as { id: string }[]).map((s) => s.id);
  if (!siteIds.length) return 0;
  const { data: rows, error } = await db()
    .from("post_sites")
    .select("id, site_id, slug, override_seo_title, override_seo_description, post:posts(id, slug, title, seo_title, seo_description, focus_keyword, excerpt), site:sites(url)")
    .in("site_id", siteIds)
    .eq("status", "published");
  if (error) throw new Error(error.message);
  const links = ((rows ?? []) as unknown as Row[]).filter((r) => r.post && r.site);

  const since = new Date(Date.now() - POST_COOLDOWN_DAYS * 86_400_000).toISOString();
  const { data: recent } = await db().from("title_refreshes").select("post_id").eq("client_id", client.id).gte("created_at", since);
  const touched = new Set(((recent ?? []) as { post_id: string }[]).map((r) => r.post_id));

  let done = 0;
  for (const page of candidates) {
    if (done >= PER_CLIENT) break;
    const seg = lastSegment(page.page);
    const host = hostOf(page.page);
    const link = links.find((l) => (l.slug || l.post!.slug) === seg && hostOf(l.site!.url) === host);
    if (!link || touched.has(link.post!.id)) continue;
    const post = link.post!;
    const usesOverride = Boolean(link.override_seo_title?.trim());
    const seoTitle = (usesOverride ? link.override_seo_title : post.seo_title)?.trim() || post.title;
    const seoDescription = (usesOverride ? link.override_seo_description : post.seo_description)?.trim() || post.excerpt?.trim() || "";

    const next = await rewrite({ client, title: post.title, seoTitle, seoDescription, keyword: post.focus_keyword, page }).catch((err) => {
      console.error(`[títulos] ${client.name}: IA falhou —`, err instanceof Error ? err.message : err);
      return null;
    });
    if (!next) continue;

    const { error: logErr } = await db().from("title_refreshes").insert({
      client_id: client.id,
      post_id: post.id,
      site_id: link.site_id,
      page: page.page,
      old_title: seoTitle,
      old_description: seoDescription || null,
      new_title: next.title,
      new_description: next.description,
      impressions: page.impressions,
      clicks: page.clicks,
      position: page.position,
      queries: page.queries,
    });
    if (logErr) throw new Error(logErr.message);

    const update = usesOverride
      ? db().from("post_sites").update({ override_seo_title: next.title, override_seo_description: next.description }).eq("id", link.id)
      : db().from("posts").update({ seo_title: next.title, seo_description: next.description }).eq("id", post.id);
    const { error: upErr } = await update;
    if (upErr) throw new Error(upErr.message);

    const results = await publishPost(post.id, { siteIds: usesOverride ? [link.site_id] : undefined });
    const ok = results.filter((r) => r.ok).length;
    console.log(`[títulos] ${client.name}: "${seoTitle}" → "${next.title}" (${ok}/${results.length} destinos)`);
    touched.add(post.id);
    done++;
  }
  return done;
}

/**
 * Passa pelos clientes com automação ligada que não foram revisados nos últimos 7 dias.
 * Nunca lança: falha de um cliente não para os outros.
 */
export async function processTitleRefreshes(): Promise<void> {
  if (!aiEnabled()) return;
  const probe = await db().from("title_refreshes").select("id").limit(1);
  if (probe.error) {
    if (!MISSING.test(probe.error.message)) console.error("[títulos]", probe.error.message);
    return;
  }
  const { data: autos } = await db().from("automations").select("client_id").eq("active", true);
  const ids = [...new Set(((autos ?? []) as { client_id: string }[]).map((a) => a.client_id))];
  if (!ids.length) return;
  const { data: clients } = await db().from("clients").select("id, name, city, segment, title_check_at").in("id", ids);
  const cutoff = Date.now() - CLIENT_EVERY_DAYS * 86_400_000;
  for (const c of (clients ?? []) as { id: string; name: string; city: string | null; segment: string | null; title_check_at: string | null }[]) {
    if (c.title_check_at && Date.parse(c.title_check_at) > cutoff) continue;
    await db().from("clients").update({ title_check_at: new Date().toISOString() }).eq("id", c.id);
    try {
      const n = await refreshClient(c);
      if (n) console.log(`[títulos] ${c.name}: ${n} artigo(s) com título novo`);
    } catch (err) {
      console.error(`[títulos] ${c.name}:`, err instanceof Error ? err.message : err);
    }
  }
}
