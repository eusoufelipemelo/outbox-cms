import "server-only";
import { db } from "@/lib/supabase/admin";
import { pick } from "@/lib/settings-store";
import { loadSettings, writeInternal } from "@/lib/settings";
import { redirectUri, tokenRequest } from "./oauth";

/**
 * Google Search Console (grátis e oficial): o que as pessoas buscaram e que fez o site de cada cliente aparecer.
 * Conexão própria (pode ser outra conta Google que a do Google Empresas), usando o mesmo app OAuth e o mesmo retorno.
 * Só leitura: escopo webmasters.readonly.
 */

export const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const GSC_STATE_PREFIX = "gsc-";

export function gscConnection(): { connected: boolean; email: string | null } {
  return { connected: Boolean(pick("gsc_refresh_token")), email: pick("gsc_email") };
}

export function gscAuthUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: pick("google_oauth_client_id") ?? "",
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: `${GSC_SCOPE} openid email`,
    access_type: "offline",
    prompt: "consent select_account",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function finishGscLogin(code: string): Promise<{ email: string | null }> {
  await loadSettings();
  const t = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });
  if (!t.refresh_token) throw new Error(t.error_description ?? t.error ?? "O Google não devolveu a autorização. Tente conectar de novo.");
  let email: string | null = null;
  try {
    const payload = JSON.parse(Buffer.from((t.id_token ?? "").split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: string };
    email = payload.email ?? null;
  } catch {
    email = null;
  }
  await writeInternal("gsc_refresh_token", t.refresh_token);
  await writeInternal("gsc_email", email, false);
  cache.token = null;
  cache.sites = null;
  cache.data.clear();
  cache.totals?.clear();
  return { email };
}

export async function gscDisconnect(): Promise<void> {
  const refresh = pick("gsc_refresh_token");
  if (refresh) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: "POST" }).catch(() => null);
  await writeInternal("gsc_refresh_token", null);
  await writeInternal("gsc_email", null, false);
  cache.token = null;
  cache.sites = null;
  cache.data.clear();
  cache.totals?.clear();
}

type Cache = {
  token: { value: string; exp: number } | null;
  sites: { at: number; value: GscProperty[] } | null;
  data: Map<string, { at: number; value: SearchData }>;
  totals?: Map<string, { at: number; value: SearchTotals | null }>;
};
const g = globalThis as typeof globalThis & { __gsc?: Cache };
const cache: Cache = (g.__gsc ??= { token: null, sites: null, data: new Map() });

async function accessToken(): Promise<string> {
  await loadSettings();
  if (cache.token && cache.token.exp - Date.now() > 60_000) return cache.token.value;
  const refresh = pick("gsc_refresh_token");
  if (!refresh) throw new Error("Conecte o Search Console em Pautas antes de usar este recurso.");
  const t = await tokenRequest({ refresh_token: refresh, grant_type: "refresh_token" });
  if (!t.access_token) {
    throw new Error(
      t.error === "invalid_grant"
        ? "A autorização do Search Console expirou ou foi revogada. Conecte de novo em Pautas."
        : (t.error_description ?? "Não foi possível renovar o acesso ao Search Console."),
    );
  }
  cache.token = { value: t.access_token, exp: Date.now() + (t.expires_in ?? 3600) * 1000 };
  return t.access_token;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/webmasters/v3${path}`, {
    ...init,
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json", ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(25_000),
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; status?: string } };
  if (!res.ok) {
    const msg = body.error?.message ?? `HTTP ${res.status}`;
    if (/has not been used|is disabled|SERVICE_DISABLED/i.test(msg)) {
      throw new Error("A API do Search Console está desligada no projeto do Google Cloud. Ative a \"Google Search Console API\" no mesmo projeto do login do Google.");
    }
    throw new Error(`Search Console: ${msg}`);
  }
  return body;
}

export type GscProperty = { siteUrl: string; permission: string };

/** Propriedades que a conta conectada enxerga (guardadas 1 h). */
export async function listProperties(): Promise<GscProperty[]> {
  if (cache.sites && Date.now() - cache.sites.at < 3600_000) return cache.sites.value;
  const r = await call<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>("/sites");
  const value = (r.siteEntry ?? [])
    .filter((s) => s.permissionLevel !== "siteUnverifiedUser")
    .map((s) => ({ siteUrl: s.siteUrl, permission: s.permissionLevel }));
  cache.sites = { at: Date.now(), value };
  return value;
}

const host = (url: string) => {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return url.replace(/^sc-domain:/, "").replace(/^www\./, "").toLowerCase();
  }
};

/** Propriedade do Search Console de um site do cliente: domínio inteiro primeiro, depois prefixo de URL. */
export function propertyFor(siteUrl: string, props: GscProperty[]): string | null {
  const h = host(siteUrl);
  const domain = props.find((p) => p.siteUrl === `sc-domain:${h}`);
  if (domain) return domain.siteUrl;
  const prefix = props.find((p) => !p.siteUrl.startsWith("sc-domain:") && host(p.siteUrl) === h);
  return prefix?.siteUrl ?? null;
}

export type GscQuery = {
  query: string;
  clicks: number;
  impressions: number;
  position: number;
  /** Impressões nos 28 dias anteriores (para ver se está subindo). */
  prevImpressions: number;
  page: string | null;
};

export type SearchData = {
  property: string;
  /** Buscas na posição 4 a 20 com procura: subir um pouco já traz clique. */
  nearTop: GscQuery[];
  /** Buscas cujas impressões subiram bem no último mês. */
  rising: GscQuery[];
  /** O que mais traz impressões hoje (para não repetir pauta nem canibalizar). */
  top: GscQuery[];
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

async function queryRange(property: string, start: Date, end: Date): Promise<{ keys: string[]; clicks: number; impressions: number; position: number }[]> {
  const r = await call<{ rows?: { keys: string[]; clicks: number; impressions: number; position: number }[] }>(
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    {
      method: "POST",
      body: JSON.stringify({ startDate: iso(start), endDate: iso(end), dimensions: ["query", "page"], rowLimit: 1000, dataState: "final" }),
    },
  );
  return r.rows ?? [];
}

/** Dados de busca do site do cliente: últimos 28 dias contra os 28 anteriores (guardados 6 h). */
export async function clientSearchData(clientId: string): Promise<SearchData | null> {
  if (!gscConnection().connected) return null;
  const hit = cache.data.get(clientId);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.value;

  const { data: sites } = await db().from("sites").select("url, status").eq("client_id", clientId);
  const props = await listProperties();
  const property = ((sites ?? []) as { url: string; status: string }[])
    .sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))
    .map((s) => propertyFor(s.url, props))
    .find(Boolean);
  if (!property) return null;

  // o Search Console fecha os dados com uns 3 dias de atraso
  const end = new Date(Date.now() - 3 * 86_400_000);
  const start = new Date(end.getTime() - 27 * 86_400_000);
  const prevEnd = new Date(start.getTime() - 86_400_000);
  const prevStart = new Date(prevEnd.getTime() - 27 * 86_400_000);
  const [now, before] = await Promise.all([queryRange(property, start, end), queryRange(property, prevStart, prevEnd)]);

  // junta por busca (a mesma busca pode trazer várias páginas): soma e fica com a página de mais impressões
  const merge = (rows: typeof now) => {
    const m = new Map<string, { clicks: number; impressions: number; posSum: number; page: string; pageImpr: number }>();
    for (const r of rows) {
      const [q, page] = r.keys;
      const cur = m.get(q) ?? { clicks: 0, impressions: 0, posSum: 0, page, pageImpr: 0 };
      cur.clicks += r.clicks;
      cur.impressions += r.impressions;
      cur.posSum += r.position * r.impressions;
      if (r.impressions > cur.pageImpr) {
        cur.page = page;
        cur.pageImpr = r.impressions;
      }
      m.set(q, cur);
    }
    return m;
  };
  const cur = merge(now);
  const prev = merge(before);
  const all: GscQuery[] = [...cur.entries()].map(([query, v]) => ({
    query,
    clicks: v.clicks,
    impressions: v.impressions,
    position: Math.round((v.posSum / Math.max(1, v.impressions)) * 10) / 10,
    prevImpressions: prev.get(query)?.impressions ?? 0,
    page: v.page ?? null,
  }));

  const value: SearchData = {
    property,
    nearTop: all
      .filter((q) => q.position >= 4 && q.position <= 20 && q.impressions >= 10)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 20),
    rising: all
      .filter((q) => q.impressions >= 15 && q.impressions >= q.prevImpressions * 1.5)
      .sort((a, b) => b.impressions - b.prevImpressions - (a.impressions - a.prevImpressions))
      .slice(0, 15),
    top: [...all].sort((a, b) => b.impressions - a.impressions).slice(0, 15),
  };
  cache.data.set(clientId, { at: Date.now(), value });
  return value;
}

export type SearchTotals = {
  property: string;
  /** Vezes que o site apareceu numa busca do Google (28 dias). */
  impressions: number;
  clicks: number;
  prevImpressions: number;
  prevClicks: number;
};

async function totalRange(property: string, start: Date, end: Date): Promise<{ clicks: number; impressions: number }> {
  const r = await call<{ rows?: { clicks: number; impressions: number }[] }>(`/sites/${encodeURIComponent(property)}/searchAnalytics/query`, {
    method: "POST",
    body: JSON.stringify({ startDate: iso(start), endDate: iso(end), dataState: "final" }),
  });
  const row = r.rows?.[0];
  return { clicks: row?.clicks ?? 0, impressions: row?.impressions ?? 0 };
}

/** Totais do site do cliente no Google: últimos 28 dias contra os 28 anteriores (guardados 6 h). null = site fora do Search Console. */
export async function clientSearchTotals(clientId: string): Promise<SearchTotals | null> {
  if (!gscConnection().connected) return null;
  const store = (cache.totals ??= new Map());
  const hit = store.get(clientId);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.value;

  const { data: sites } = await db().from("sites").select("url, status").eq("client_id", clientId);
  const props = await listProperties();
  const property = ((sites ?? []) as { url: string; status: string }[])
    .sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))
    .map((s) => propertyFor(s.url, props))
    .find(Boolean);
  if (!property) {
    store.set(clientId, { at: Date.now(), value: null });
    return null;
  }
  const end = new Date(Date.now() - 3 * 86_400_000);
  const start = new Date(end.getTime() - 27 * 86_400_000);
  const prevEnd = new Date(start.getTime() - 86_400_000);
  const prevStart = new Date(prevEnd.getTime() - 27 * 86_400_000);
  const [now, before] = await Promise.all([totalRange(property, start, end), totalRange(property, prevStart, prevEnd)]);
  const value: SearchTotals = { property, impressions: now.impressions, clicks: now.clicks, prevImpressions: before.impressions, prevClicks: before.clicks };
  store.set(clientId, { at: Date.now(), value });
  return value;
}

const path = (url: string | null) => {
  if (!url) return "";
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

/** Bloco para a IA com os dados reais do site do cliente. */
export function gscBlock(d: SearchData | null): string {
  if (!d || (!d.nearTop.length && !d.rising.length && !d.top.length)) return "";
  const line = (q: GscQuery) =>
    `- ${q.query} | ${q.impressions} impressões${q.prevImpressions ? ` (antes ${q.prevImpressions})` : ""}, posição ${q.position}, ${q.clicks} cliques${q.page ? `, página ${path(q.page)}` : ""}`;
  return `<search_console>
Dados reais do site do cliente no Google (últimos 28 dias, Search Console).
${d.nearTop.length ? `Quase na primeira página (posição 4 a 20):\n${d.nearTop.map(line).join("\n")}` : ""}
${d.rising.length ? `Buscas subindo no último mês:\n${d.rising.map(line).join("\n")}` : ""}
${d.top.length ? `O que mais traz impressões hoje:\n${d.top.map(line).join("\n")}` : ""}
</search_console>`;
}

const fold = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Busca do Search Console que sustenta a palavra-chave de uma pauta. */
export function matchGsc(d: SearchData | null, keyword: string): (GscQuery & { kind: "nearTop" | "rising" | "top" }) | null {
  if (!d) return null;
  const STOP = new Set(["como", "para", "com", "que", "qual", "quais", "quanto", "custa", "uma", "por", "vale", "pena", "entre", "sobre", "seu", "sua", "mais", "melhor", "fazer"]);
  const sig = (s: string) => fold(s).split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
  const words = sig(keyword);
  if (!words.length) return null;
  const pools: ["nearTop" | "rising" | "top", GscQuery[]][] = [
    ["nearTop", d.nearTop],
    ["rising", d.rising],
    ["top", d.top],
  ];
  for (const [kind, list] of pools) {
    for (const q of list) {
      // as duas direções: a busca cobre a palavra-chave e a palavra-chave cobre a busca
      const qWords = sig(q.query);
      if (!qWords.length) continue;
      const f = fold(q.query);
      const k = fold(keyword);
      const kwInQuery = words.filter((w) => f.includes(w)).length / words.length;
      const queryInKw = qWords.filter((w) => k.includes(w)).length / qWords.length;
      if (kwInQuery >= 0.75 && queryInKw >= 0.75) return { ...q, kind };
    }
  }
  return null;
}

/**
 * Tira as buscas pelo nome da própria empresa ("dr moveleiro", "casa 46"): não viram pauta de blog.
 * Uma busca é de marca quando traz todas as palavras do nome (ou o nome colado, como no domínio).
 */
export function withoutBrand(d: SearchData | null, name: string): SearchData | null {
  if (!d) return d;
  const tokens = fold(name)
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !["de", "da", "do", "das", "dos", "e"].includes(t));
  if (!tokens.length) return d;
  const glued = tokens.join("");
  const isBrand = (q: GscQuery) => {
    const f = fold(q.query).replace(/[^a-z0-9 ]/g, " ");
    return f.replace(/\s+/g, "").includes(glued) || tokens.every((t) => f.split(/\s+/).includes(t));
  };
  return { ...d, nearTop: d.nearTop.filter((q) => !isBrand(q)), rising: d.rising.filter((q) => !isBrand(q)), top: d.top.filter((q) => !isBrand(q)) };
}

export type PageSearch = {
  page: string;
  clicks: number;
  impressions: number;
  position: number;
  /** Buscas que mais mostram esta página (até 5). */
  queries: { query: string; impressions: number; clicks: number; position: number }[];
};

/** Páginas do site do cliente no Google (últimos 28 dias), com as buscas de cada uma. Sem cache: uso semanal. */
export async function clientPageSearch(clientId: string): Promise<{ property: string; pages: PageSearch[] } | null> {
  if (!gscConnection().connected) return null;
  const { data: sites } = await db().from("sites").select("url, status").eq("client_id", clientId);
  const props = await listProperties();
  const property = ((sites ?? []) as { url: string; status: string }[])
    .sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))
    .map((s) => propertyFor(s.url, props))
    .find(Boolean);
  if (!property) return null;
  const end = new Date(Date.now() - 3 * 86_400_000);
  const start = new Date(end.getTime() - 27 * 86_400_000);
  const [byPage, byQuery] = await Promise.all([
    call<{ rows?: { keys: string[]; clicks: number; impressions: number; position: number }[] }>(`/sites/${encodeURIComponent(property)}/searchAnalytics/query`, {
      method: "POST",
      body: JSON.stringify({ startDate: iso(start), endDate: iso(end), dimensions: ["page"], rowLimit: 500, dataState: "final" }),
    }),
    queryRange(property, start, end),
  ]);
  const queries = new Map<string, PageSearch["queries"]>();
  for (const r of byQuery) {
    const [query, page] = r.keys;
    const list = queries.get(page) ?? [];
    list.push({ query, impressions: r.impressions, clicks: r.clicks, position: Math.round(r.position * 10) / 10 });
    queries.set(page, list);
  }
  const pages = (byPage.rows ?? []).map((r) => ({
    page: r.keys[0],
    clicks: r.clicks,
    impressions: r.impressions,
    position: Math.round(r.position * 10) / 10,
    queries: (queries.get(r.keys[0]) ?? []).sort((a, b) => b.impressions - a.impressions).slice(0, 5),
  }));
  return { property, pages };
}
