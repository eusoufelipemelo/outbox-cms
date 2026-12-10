import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { checkSite, type SiteChecks } from "@/lib/diagnostics/site-checks";
import { cleanDomain } from "@/lib/utils";
import {
  CAPITAL,
  CITIES,
  MAX_PER_CITY_PER_DAY,
  FOLLOWUP_DAYS,
  MAX_SEARCHES_PER_DAY,
  MAX_SEARCHES_PER_MONTH,
  NICHES,
  SEARCH_AGAIN_DAYS,
  SKIP_SCORE_FROM,
  WINDOW_END_HOUR,
  WINDOW_START_HOUR,
  dailyTarget,
  type Niche,
} from "./config";
import { findingsFor, scorePlace, type Competitor, type PlaceData } from "./score";

// Garimpo diário: busca no Google Maps (dentro do uso gratuito), monta o Raio-X de cada empresa
// nova e põe na fila do dia os cartões que chegam ao Felipe no Telegram, espaçados das 9h às 17h.

export type Place = {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  googleMapsUri?: string;
  rating?: number;
  userRatingCount?: number;
  businessStatus?: string;
  nationalPhoneNumber?: string;
  regularOpeningHours?: unknown;
  websiteUri?: string;
  photos?: unknown[];
};

const MISSING = /does not exist|schema cache|Could not find/i;
const BRT = "-03:00";

/** "2026-12-08" no horário de Brasília. */
export function brDay(d = new Date()): string {
  return new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}
const brHour = (d = new Date()) => new Date(d.getTime() - 3 * 3_600_000).getUTCHours();
const isWeekday = (day: string) => {
  const w = new Date(`${day}T12:00:00${BRT}`).getUTCDay();
  return w !== 0 && w !== 6;
};

/** Soma dias úteis a partir de agora e devolve a manhã desse dia (8h de Brasília). */
function addBusinessDays(from: Date, days: number): string {
  let day = brDay(from);
  let left = days;
  while (left > 0) {
    day = new Date(new Date(`${day}T12:00:00${BRT}`).getTime() + 86_400_000).toISOString().slice(0, 10);
    if (isWeekday(day)) left--;
  }
  return `${day}T08:00:00${BRT}`;
}

/** Hospital, Santa Casa, laboratório e exame de imagem não disputam cliente com um consultório: ficam fora da comparação. */
export const NOT_COMPETITOR = /santa casa|hospital|laborat[oó]rio|diagn[oó]stico por imagem|pronto[- ]socorro|\bUPA\b|\bUBS\b/i;

export const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Celular brasileiro com DDD vira o número do WhatsApp com 55; fixo não serve. */
export function mobileFrom(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "").replace(/^0+/, "").replace(/^55(?=\d{10,11}$)/, "");
  return d.length === 11 && d[2] === "9" ? `55${d}` : null;
}

export function newCode(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  return [...randomBytes(7)].map((b) => abc[b % abc.length]).join("");
}

export async function searchPlaces(query: string): Promise<Place[]> {
  const key = env.googleApiKey;
  if (!key) throw new Error("GOOGLE_API_KEY ausente.");
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": key,
      // Sem avaliações em texto (Atmosphere): só os campos do "Text Search Enterprise", que tem 1.000 buscas grátis por mês.
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.rating,places.userRatingCount,places.businessStatus,places.nationalPhoneNumber,places.regularOpeningHours,places.websiteUri,places.photos",
    },
    body: JSON.stringify({ textQuery: query, languageCode: "pt-BR", regionCode: "BR", pageSize: 20 }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json()) as { places?: Place[]; error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message?.slice(0, 200) ?? `HTTP ${res.status}`);
  return json.places ?? [];
}

export const toData = (p: Place): PlaceData => ({
  name: p.displayName?.text?.trim() ?? "",
  rating: typeof p.rating === "number" ? p.rating : null,
  reviews: p.userRatingCount ?? 0,
  photos: p.photos?.length ?? 0,
  hasHours: Boolean(p.regularOpeningHours),
  website: p.websiteUri ?? null,
  phone: p.nationalPhoneNumber ?? null,
  operational: (p.businessStatus ?? "OPERATIONAL") === "OPERATIONAL",
});

/** Empresas e domínios dos clientes atuais: não entram na prospecção. */
async function clientBlocklist(): Promise<{ names: string[]; domains: string[] }> {
  const [{ data: clients }, { data: sites }] = await Promise.all([db().from("clients").select("name"), db().from("sites").select("url")]);
  return {
    names: ((clients ?? []) as { name: string }[]).map((c) => fold(c.name)).filter((n) => n.length >= 4),
    domains: ((sites ?? []) as { url: string }[]).map((s) => cleanDomain(s.url)).filter(Boolean),
  };
}

/** Próximas combinações de nicho e cidade: as que nunca foram buscadas ou foram buscadas há mais tempo. */
async function nextCombos(limit: number): Promise<{ niche: Niche; city: string }[]> {
  const since = new Date(Date.now() - SEARCH_AGAIN_DAYS * 86_400_000).toISOString();
  const { data } = await db().from("prospect_searches").select("niche, city").gte("at", since);
  const recent = new Set(((data ?? []) as { niche: string; city: string }[]).map((r) => `${r.niche}|${r.city}`));
  const combos: { niche: Niche; city: string }[] = [];
  // Rodízio (pedido do Felipe, 09/12/2026): cada rodada passa uma vez por cidade, com um nicho diferente
  // em cada uma, para a fila não vir inteira de uma cidade só. A capital fica para o fim.
  const niches = Object.keys(NICHES) as Niche[];
  const region = CITIES.filter((c) => c !== CAPITAL);
  for (let round = 0; round < niches.length; round++)
    for (const [i, city] of region.entries()) {
      const niche = niches[(i + round) % niches.length];
      if (!recent.has(`${niche}|${city}`)) combos.push({ niche, city });
    }
  for (const niche of niches) if (!recent.has(`${niche}|${CAPITAL}`)) combos.push({ niche, city: CAPITAL });
  return combos.slice(0, limit);
}

/** Uma busca: grava as empresas novas com o Raio-X pronto. Devolve quantas entraram. */
async function harvest(niche: Niche, city: string, block: { names: string[]; domains: string[] }): Promise<number> {
  const query = `${NICHES[niche].query} em ${city} SP`;
  let places: Place[] = [];
  try {
    places = await searchPlaces(query);
  } catch (err) {
    await db().from("prospect_searches").insert({ niche, city, query, error: err instanceof Error ? err.message : String(err) });
    throw err;
  }
  const cityKey = fold(city);
  const results = places.map((p) => ({ id: p.id, ...toData(p) }));
  const { data: known } = await db().from("prospects").select("place_id").in("place_id", places.map((p) => p.id));
  const seen = new Set(((known ?? []) as { place_id: string }[]).map((k) => k.place_id));

  let added = 0;
  for (const [i, p] of places.entries()) {
    const data = results[i];
    if (seen.has(p.id) || !data.name || !data.operational) continue;
    // só quem é da cidade buscada (a busca de cidade pequena traz vizinhas; elas entram na busca delas)
    if (!fold(p.formattedAddress ?? "").includes(cityKey)) continue;
    const whatsapp = mobileFrom(data.phone);
    if (!whatsapp) continue;
    const domain = data.website ? cleanDomain(data.website) : "";
    if ((domain && block.domains.includes(domain)) || block.names.some((n) => fold(data.name).includes(n))) continue;

    const competitors: Competitor[] = results
      .filter((r, j) => j !== i && r.operational && r.name && r.reviews > data.reviews && !NOT_COMPETITOR.test(r.name))
      .sort((a, b) => b.reviews - a.reviews)
      .slice(0, 3)
      .map((r) => ({ name: r.name, rating: r.rating, reviews: r.reviews }));
    const site: SiteChecks | null = data.website ? await checkSite(data.website).catch(() => null) : null;
    const score = scorePlace(data, site);
    const findings = findingsFor(data, site, competitors);

    const { error } = await db()
      .from("prospects")
      .insert({
        code: newCode(),
        place_id: p.id,
        niche,
        city,
        query: `${NICHES[niche].query} em ${city}`,
        name: data.name,
        whatsapp,
        phone: data.phone,
        website: data.website,
        maps_url: p.googleMapsUri ?? null,
        address: p.formattedAddress ?? null,
        rating: data.rating,
        reviews: data.reviews,
        photos: data.photos,
        has_hours: data.hasHours,
        score,
        findings,
        competitors,
        // os 8 primeiros e, se a empresa ficou além deles, ela também (para o Raio-X mostrar a posição real)
        results: results
          .filter((_, j) => j < 8 || j === i)
          .map((r) => ({ id: r.id, name: r.name, rating: r.rating, reviews: r.reviews })),
        site_checks: site ? { ok: site.ok, checks: site.checks.map((c) => ({ id: c.id, ok: c.ok, label: c.label })) } : null,
        status: score >= SKIP_SCORE_FROM ? "skipped" : "new",
      });
    if (!error) added++;
  }
  await db().from("prospect_searches").insert({ niche, city, query, found: places.length, added });
  return added;
}

/** Monta a fila de hoje: retornos vencidos primeiro, depois empresas novas, alternando os nichos. */
async function queueToday(today: string): Promise<number> {
  const { count: already } = await db()
    .from("prospects")
    .select("id", { count: "exact", head: true })
    .gte("queued_for", `${today}T00:00:00${BRT}`)
    .lte("queued_for", `${today}T23:59:59${BRT}`);
  const target = dailyTarget(today) - (already ?? 0);
  if (target <= 0) return 0;

  const now = new Date().toISOString();
  const { data: due } = await db()
    .from("prospects")
    .select("id, stage")
    .in("status", ["sent", "opened"])
    .lte("next_followup_at", now)
    .lt("stage", 2)
    .order("next_followup_at", { ascending: true })
    .limit(target);
  const followups = (due ?? []) as { id: string; stage: number }[];

  const { data: fresh } = await db()
    .from("prospects")
    .select("id, niche, city, score, reviews")
    .eq("status", "new")
    .order("created_at", { ascending: true })
    .limit(200);
  // empresa de verdade (pelo menos 3 avaliações) e com mais coisa a corrigir primeiro
  const pool = ((fresh ?? []) as { id: string; niche: string; city: string; score: number; reviews: number }[]).sort(
    (a, b) => Number(b.reviews >= 3) - Number(a.reviews >= 3) || a.score - b.score,
  );
  // uma cidade de cada vez e, dentro dela, um nicho de cada vez; no máximo MAX_PER_CITY_PER_DAY por cidade
  const byCity = new Map<string, typeof pool>();
  for (const p of pool) byCity.set(p.city, [...(byCity.get(p.city) ?? []), p]);
  for (const [city, list] of byCity) {
    const byNiche = new Map<string, typeof pool>();
    for (const p of list) byNiche.set(p.niche, [...(byNiche.get(p.niche) ?? []), p]);
    const mixed: typeof pool = [];
    while ([...byNiche.values()].some((l) => l.length)) for (const l of byNiche.values()) { const n = l.shift(); if (n) mixed.push(n); }
    byCity.set(city, mixed.slice(0, MAX_PER_CITY_PER_DAY));
  }
  const picks: string[] = [];
  const room = target - followups.length;
  while (picks.length < room && [...byCity.values()].some((l) => l.length)) {
    for (const list of byCity.values()) {
      const next = list.shift();
      if (next && picks.length < room) picks.push(next.id);
    }
  }

  const ids = [...followups.map((f) => f.id), ...picks];
  if (!ids.length) return 0;
  // espaçados na janela que ainda resta hoje, com uns minutos de variação
  const startMs = Math.max(new Date(`${today}T${String(WINDOW_START_HOUR).padStart(2, "0")}:00:00${BRT}`).getTime(), Date.now() + 60_000);
  const endMs = new Date(`${today}T${String(WINDOW_END_HOUR).padStart(2, "0")}:00:00${BRT}`).getTime();
  if (endMs <= startMs) return 0;
  const step = (endMs - startMs) / ids.length;
  for (const [i, id] of ids.entries()) {
    const jitter = Math.floor((Math.random() - 0.5) * Math.min(step * 0.5, 8 * 60_000));
    const at = new Date(Math.min(endMs, Math.max(startMs, startMs + step * i + step / 2 + jitter))).toISOString();
    const follow = followups.find((f) => f.id === id);
    await db()
      .from("prospects")
      .update(follow ? { status: "queued", stage: follow.stage + 1, queued_for: at, carded_at: null, next_followup_at: null } : { status: "queued", queued_for: at, carded_at: null })
      .eq("id", id);
  }
  return ids.length;
}

/**
 * Roda a cada ciclo do agendador; trabalha uma vez por dia útil, a partir das 6h.
 * Nunca lança: registra o erro e tenta no dia seguinte.
 */
export async function processProspecting(): Promise<string | null> {
  const today = brDay();
  if (!isWeekday(today) || brHour() < 6 || brHour() >= WINDOW_END_HOUR) return null;
  const probe = await db().from("prospects").select("id").limit(1);
  if (probe.error) {
    if (!MISSING.test(probe.error.message)) console.error("[prospecção]", probe.error.message);
    return null;
  }
  const flag = globalThis as typeof globalThis & { __prospectDay?: string };
  if (flag.__prospectDay === today) return null;
  flag.__prospectDay = today;

  // trava do uso gratuito do Google Maps
  const monthStart = `${today.slice(0, 7)}-01T00:00:00${BRT}`;
  const [{ count: monthCount }, { count: dayCount }, { count: pool }] = await Promise.all([
    db().from("prospect_searches").select("id", { count: "exact", head: true }).gte("at", monthStart),
    db().from("prospect_searches").select("id", { count: "exact", head: true }).gte("at", `${today}T00:00:00${BRT}`),
    db().from("prospects").select("id", { count: "exact", head: true }).eq("status", "new"),
  ]);
  // a reserva precisa de variedade: com poucas cidades nela, busca mais (cada cidade entra com no máximo MAX_PER_CITY_PER_DAY por dia)
  const { data: poolCities } = await db().from("prospects").select("city").eq("status", "new").limit(500);
  const cities = new Set(((poolCities ?? []) as { city: string }[]).map((r) => r.city)).size;
  const short = cities * MAX_PER_CITY_PER_DAY < dailyTarget(today);
  const need = Math.max(short ? dailyTarget(today) : 0, dailyTarget(today) * 3 - (pool ?? 0));
  const budget = Math.min(MAX_SEARCHES_PER_DAY - (dayCount ?? 0), MAX_SEARCHES_PER_MONTH - (monthCount ?? 0));
  let added = 0;
  let searches = 0;
  if (need > 0 && budget > 0) {
    const block = await clientBlocklist();
    for (const c of await nextCombos(budget)) {
      if (added >= need) break;
      try {
        added += await harvest(c.niche, c.city, block);
      } catch (err) {
        console.error(`[prospecção] busca ${c.niche}/${c.city}:`, err instanceof Error ? err.message : err);
      }
      searches++;
    }
  }
  const queued = await queueToday(today);
  return `${searches} busca(s), ${added} empresa(s) nova(s), ${queued} cartão(ões) na fila de hoje`;
}

/** Marca o envio (o Felipe tocou em "Enviar no WhatsApp") e agenda o próximo retorno. */
export async function markSent(id: string, stage: number): Promise<void> {
  const next = stage < FOLLOWUP_DAYS.length ? addBusinessDays(new Date(), FOLLOWUP_DAYS[stage]) : null;
  await db()
    .from("prospects")
    .update({ status: "sent", sent_at: new Date().toISOString(), next_followup_at: next })
    .eq("id", id)
    .in("status", ["queued", "sent", "opened"]);
  await db().from("prospect_events").insert({ prospect_id: id, kind: "enviado", detail: `mensagem ${stage + 1}` });
}
