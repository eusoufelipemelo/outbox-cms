import "server-only";
import { db } from "@/lib/supabase/admin";
import { checkSite, type SiteChecks } from "@/lib/diagnostics/site-checks";
import { cleanDomain } from "@/lib/utils";
import type { Niche } from "./config";
import { NOT_COMPETITOR, fold, newCode, searchPlaces, toData, type Place } from "./garimpo";
import { emptyBlogFinding, findingsFor, noProfileFinding, rankFinding, scorePlace, sortFindings, type Competitor, type PlaceData } from "./score";

// Raio-X avulso: a equipe gera o Raio-X de uma empresa escolhida a dedo (um cliente antigo, uma indicação),
// fora do garimpo diário. Usa a mesma busca gratuita do Google Maps (1 ou 2 buscas, que contam no limite do mês).
// A empresa entra como "mensagem enviada", sem retornos automáticos e sem cartão no Telegram: o Felipe manda
// a mensagem dele, e a abertura do Raio-X e o "Quero corrigir isso" chegam como aviso no Telegram.

export type AvulsoInput = {
  name: string;
  city: string;
  query: string;
  website: string | null;
  niche: Niche;
};

/**
 * A empresa na lista da busca: pelo domínio do site ou pelo nome. Pelo nome, só vale um negócio (cidade e bairro
 * não têm status de empresa) com endereço na cidade informada e nome quase igual: "Boa Vista Brasília" não pode
 * casar com a cidade de Boa Vista (RR) nem com uma padaria "Boa Vista" qualquer.
 */
function findIndex(places: Place[], name: string, domain: string, city: string): number {
  const want = fold(name);
  const cityKey = fold(city);
  return places.findIndex((p) => {
    if (domain && p.websiteUri && cleanDomain(p.websiteUri) === domain) return true;
    if (!p.businessStatus || !fold(p.formattedAddress ?? "").includes(cityKey)) return false;
    const got = fold(p.displayName?.text ?? "");
    return got.length >= 5 && (got.includes(want) || (want.includes(got) && got.length >= want.length * 0.75));
  });
}

/** Site ligado ao CMS (site feito pela OutBox) e se o blog dele ainda não tem nenhum artigo publicado. */
async function cmsSite(domain: string): Promise<{ ours: boolean; emptyBlog: boolean }> {
  if (!domain) return { ours: false, emptyBlog: false };
  const { data: sites } = await db().from("sites").select("id, url");
  const site = ((sites ?? []) as { id: string; url: string }[]).find((s) => cleanDomain(s.url) === domain);
  if (!site) return { ours: false, emptyBlog: false };
  const { count } = await db().from("post_sites").select("post_id", { count: "exact", head: true }).eq("site_id", site.id).eq("status", "published");
  return { ours: true, emptyBlog: (count ?? 0) === 0 };
}

/** Pontos da nota que dependem de aparecer na busca: perfil completo e fora da lista não é presença boa. */
const RANK_PENALTY = 35;

export async function createRaioX(input: AvulsoInput): Promise<{ code: string; profile: boolean }> {
  const domain = input.website ? cleanDomain(input.website) : "";
  const places = await searchPlaces(input.query);
  await db().from("prospect_searches").insert({
    niche: input.niche,
    city: input.city,
    query: input.query,
    found: places.length,
    added: 0,
  });
  const results = places.map((p) => ({ id: p.id, ...toData(p) }));

  let idx = findIndex(places, input.name, domain, input.city);
  let own: Place | null = idx >= 0 ? places[idx] : null;
  // não apareceu na busca: procura pelo nome, para saber se tem perfil (e só ficou mais para trás)
  if (!own) {
    const byName = await searchPlaces(`${input.name} ${input.city}`);
    await db()
      .from("prospect_searches")
      .insert({
        niche: input.niche,
        city: input.city,
        query: `${input.name} ${input.city}`,
        found: byName.length,
        added: 0,
      });
    const j = findIndex(byName, input.name, domain, input.city);
    own = j >= 0 ? byName[j] : null;
    idx = own ? results.findIndex((r) => r.id === own!.id) : -1;
  }

  const website = input.website ?? own?.websiteUri ?? null;
  const site: SiteChecks | null = website ? await checkSite(website).catch(() => null) : null;
  const cms = await cmsSite(website ? cleanDomain(website) : "");

  let data: PlaceData;
  let competitors: Competitor[];
  let score: number;
  let findings;
  if (own) {
    data = { ...toData(own), website };
    competitors = results
      .filter((r) => r.id !== own!.id && r.operational && r.name && r.reviews > data.reviews && !NOT_COMPETITOR.test(r.name))
      .sort((a, b) => b.reviews - a.reviews)
      .slice(0, 3)
      .map((r) => ({ name: r.name, rating: r.rating, reviews: r.reviews }));
    score = scorePlace(data, site);
    findings = findingsFor(data, site, competitors);
  } else {
    // sem perfil: a nota vem só do site (o resto da nota é do perfil, que não existe)
    data = {
      name: input.name,
      rating: null,
      reviews: 0,
      photos: 0,
      hasHours: false,
      website,
      phone: null,
      operational: false,
    };
    competitors = results
      .filter((r) => r.operational && r.name && !NOT_COMPETITOR.test(r.name))
      .sort((a, b) => b.reviews - a.reviews)
      .slice(0, 3)
      .map((r) => ({ name: r.name, rating: r.rating, reviews: r.reviews }));
    score = scorePlace(data, site);
    findings = [noProfileFinding(input.query), ...findingsFor(data, site, competitors).filter((f) => f.id === "site" || f.id === "site_weak")];
  }
  if (own && idx < 0) {
    findings = [...findings, rankFinding(input.query, results[0]?.name ?? null)];
    score = Math.max(0, score - RANK_PENALTY);
  }
  if (!own) findings = findings.map((f) => (f.id === "site" && f.ok ? { ...f, title: "Site com o básico em ordem", detail: "O site tem o básico em ordem." } : f));
  // site feito pela OutBox: o Raio-X fala do que o plano resolve (perfil, artigos, posição), não do site que nós entregamos
  if (cms.ours) findings = findings.filter((f) => f.id !== "site_weak");
  if (cms.emptyBlog) findings = [...findings, emptyBlogFinding(input.query)];
  findings = sortFindings(findings);

  const row = {
    niche: input.niche,
    city: input.city,
    query: input.query,
    name: input.name,
    phone: data.phone,
    website,
    maps_url: own?.googleMapsUri ?? null,
    address: own?.formattedAddress ?? null,
    rating: data.rating,
    reviews: data.reviews,
    photos: data.photos,
    has_hours: data.hasHours,
    score,
    findings,
    competitors,
    results: results
      .filter((_, j) => j < 8 || j === idx)
      .map((r) => ({
        id: r.id,
        name: r.name,
        rating: r.rating,
        reviews: r.reviews,
      })),
    site_checks: site
      ? {
          ok: site.ok,
          checks: site.checks.map((c) => ({
            id: c.id,
            ok: c.ok,
            label: c.label,
          })),
        }
      : null,
    status: "sent",
    stage: 0,
    sent_at: new Date().toISOString(),
    carded_at: new Date().toISOString(),
    next_followup_at: null,
  };

  // a mesma empresa de novo (outro Raio-X do mesmo perfil): atualiza o que já existe e mantém o link
  if (own) {
    const { data: prev } = await db().from("prospects").select("id, code").eq("place_id", own.id).maybeSingle();
    if (prev) {
      const { error } = await db().from("prospects").update(row).eq("id", prev.id);
      if (error) throw new Error(error.message);
      await db().from("prospect_events").insert({ prospect_id: prev.id, kind: "avulso" });
      return { code: prev.code as string, profile: true };
    }
  }
  const code = newCode();
  const { data: created, error } = await db()
    .from("prospects")
    .insert({ ...row, code, place_id: own?.id ?? `sem-perfil-${code}` })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await db().from("prospect_events").insert({ prospect_id: created.id, kind: "avulso" });
  return { code, profile: Boolean(own) };
}
