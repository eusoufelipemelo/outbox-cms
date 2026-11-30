import "server-only";

/**
 * Pesquisa de demanda sem custo, feita antes da IA escrever:
 * - sugestões de busca do Google (o autocompletar): como as pessoas realmente digitam, com cidades e perguntas;
 * - "Em alta" do Google Trends (RSS oficial): o que mais se busca hoje no Brasil.
 * Nada aqui é volume exato de buscas: é sinal de procura. Respostas ficam 12 h em memória.
 */

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const TTL = 12 * 3600_000;
const cache = new Map<string, { at: number; value: string[] }>();

const fold = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Sugestões do Google para um começo de busca (português do Brasil). */
export async function googleSuggest(query: string): Promise<string[]> {
  const key = fold(query);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=pt-BR&gl=br&ie=utf-8&oe=utf-8&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return [];
    const data = (await res.json()) as [string, string[]];
    const value = Array.isArray(data?.[1]) ? data[1].map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean) : [];
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    return [];
  }
}

export type DemandTerm = {
  phrase: string;
  /** Em quantas buscas diferentes a frase apareceu. */
  hits: number;
  /** Nota de 0 a 100: aparece mais e mais no alto = mais procura. */
  score: number;
  question: boolean;
  local: boolean;
};

export type DemandScan = {
  seeds: string[];
  terms: DemandTerm[];
  questions: string[];
};

const QUESTION = /^(como|quanto|qual|quais|o que|oque|por que|porque|quando|onde|vale a pena|pode|posso|devo|precisa|e possivel|é possível|existe)\b/i;
const PREFIXES = ["quanto custa", "como escolher", "melhor", "o que é", "vale a pena"];
const SUFFIXES = ["preço", "perto de mim"];

/** Núcleo da busca: "quanto custa cozinha planejada" → "cozinha planejada" (para variar com prefixos). */
export function coreOf(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/^(quanto custa|como escolher|como fazer|como|qual o melhor|qual a melhor|quais|qual|melhor|o que é|o que e|vale a pena|por que|onde)\s+(a |o |os |as |um |uma )?/i, "")
    .replace(/\s+(preço|preco|valor|perto de mim)$/i, "")
    .trim();
}

/** Cidades do cliente para a varredura local (matriz e unidades). */
export function cityList(client: { city?: string | null; units?: { city?: string | null }[] | null } | null): string[] {
  if (!client) return [];
  return [client.city, ...(client.units ?? []).map((u) => u.city)].filter((c): c is string => Boolean(c && c.trim()));
}

/** Roda as buscas em pequenos lotes, sem sobrecarregar o serviço. */
async function inBatches<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
    if (i + size < items.length) await new Promise((r) => setTimeout(r, 150));
  }
  return out;
}

/**
 * Varre a procura em torno dos temas do cliente: o tema puro, com prefixos de pergunta e de compra,
 * com a cidade (e das unidades) e "perto de mim". Junta as sugestões e dá nota pela frequência e posição.
 */
export async function scanDemand(seeds: string[], opts: { cities?: string[] } = {}): Promise<DemandScan> {
  const cleanSeeds = [...new Set(seeds.map((s) => s.replace(/\s+/g, " ").trim().toLowerCase()).filter((s) => s.length >= 3))].slice(0, 4);
  const cities = [...new Set((opts.cities ?? []).map((c) => c.trim()).filter(Boolean))].slice(0, 3);
  const queries: string[] = [];
  for (const s of cleanSeeds) {
    queries.push(`${s} `);
    for (const p of PREFIXES) queries.push(`${p} ${s}`);
    for (const x of SUFFIXES) queries.push(`${s} ${x}`);
    for (const c of cities) queries.push(`${s} ${c}`);
  }
  const results = await inBatches(queries, 6, googleSuggest);

  const cityFolds = cities.map(fold);
  const byPhrase = new Map<string, { phrase: string; hits: number; weight: number }>();
  results.forEach((list) =>
    list.forEach((phrase, idx) => {
      const k = fold(phrase);
      const cur = byPhrase.get(k) ?? { phrase, hits: 0, weight: 0 };
      cur.hits += 1;
      cur.weight += 1 - idx / 12;
      byPhrase.set(k, cur);
    }),
  );

  const max = Math.max(1, ...[...byPhrase.values()].map((v) => v.weight));
  const terms: DemandTerm[] = [...byPhrase.values()]
    .map((v) => {
      const k = fold(v.phrase);
      return {
        phrase: v.phrase,
        hits: v.hits,
        score: Math.round((v.weight / max) * 100),
        question: QUESTION.test(v.phrase),
        local: k.includes("perto de mim") || cityFolds.some((c) => c && k.includes(c)),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 40);

  return {
    seeds: cleanSeeds,
    terms,
    questions: terms.filter((t) => t.question).slice(0, 10).map((t) => t.phrase),
  };
}

/** Bloco de contexto para a IA: o que as pessoas buscam de verdade. Vazio quando a varredura não trouxe nada. */
export function demandBlock(scan: DemandScan | null, tag = "procura_real"): string {
  if (!scan || !scan.terms.length) return "";
  const lines = scan.terms.slice(0, 25).map((t) => `- ${t.phrase} (nota ${t.score}${t.local ? ", local" : ""}${t.question ? ", pergunta" : ""})`);
  return `<${tag}>
Sugestões de busca do Google agora (como as pessoas digitam; nota maior = aparece mais e mais no alto; não é volume exato):
${lines.join("\n")}
</${tag}>`;
}

const STOP = new Set(["como", "para", "com", "que", "qual", "quais", "quanto", "custa", "uma", "por", "vale", "pena", "entre", "sobre", "seu", "sua", "mais", "melhor", "fazer", "ter", "tem", "precisa", "preciso", "empresa", "minha", "meu", "nao", "sem", "tenho", "quero", "devo", "pode", "posso", "porque", "quando", "onde"]);

/** Palavras que carregam o assunto (sem "como", "vale a pena", "empresa"...). */
export function topicWords(s: string): string[] {
  return fold(s)
    .split(" ")
    .map((w) => w.replace(/s$/, ""))
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/**
 * Acha a frase de procura que combina de verdade com uma palavra-chave (para mostrar o motivo):
 * as palavras de assunto precisam bater nas duas direções.
 */
export function matchDemand(scan: DemandScan | null, keyword: string): DemandTerm | null {
  if (!scan) return null;
  const kw = fold(keyword);
  const words = topicWords(keyword);
  if (!words.length) return null;
  let best: { t: DemandTerm; overlap: number } | null = null;
  for (const t of scan.terms) {
    const f = fold(t.phrase);
    if (f === kw) return t;
    const tw = topicWords(t.phrase);
    if (!tw.length) continue;
    const common = words.filter((w) => tw.includes(w)).length;
    // uma palavra em comum só vale se a frase trouxer a palavra-chave inteira ("site" não prova "vale a pena ter site")
    if (common < Math.min(2, words.length) || (words.length === 1 && !f.includes(kw))) continue;
    const a = common / words.length;
    const b = tw.filter((w) => words.includes(w)).length / tw.length;
    const overlap = Math.min(a, b);
    if (a >= 0.75 && b >= 0.6 && (!best || overlap > best.overlap || (overlap === best.overlap && t.score > best.t.score))) best = { t, overlap };
  }
  return best?.t ?? null;
}

/** Endereço do Google Trends já com a palavra-chave e o estado, para conferir a curva de 12 meses. */
export function trendsUrl(keyword: string, state?: string | null): string {
  const uf = state && /^[A-Za-z]{2}$/.test(state.trim()) ? `BR-${state.trim().toUpperCase()}` : "BR";
  const q = new URLSearchParams({ date: "today 12-m", geo: uf, q: keyword, hl: "pt-BR" });
  return `https://trends.google.com/trends/explore?${q}`;
}

let trendingCache: { at: number; value: string[] } | null = null;

/** "Em alta" do Google Trends no Brasil (RSS oficial). Fica 1 h em memória. */
export async function trendingBrazil(): Promise<string[]> {
  if (trendingCache && Date.now() - trendingCache.at < 3600_000) return trendingCache.value;
  try {
    const res = await fetch("https://trends.google.com/trending/rss?geo=BR", { headers: { "user-agent": UA }, signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return trendingCache?.value ?? [];
    const xml = await res.text();
    const value = [...xml.matchAll(/<item>\s*<title>([^<]+)<\/title>/g)].map((m) => m[1].replace(/&amp;/g, "&").trim()).slice(0, 20);
    trendingCache = { at: Date.now(), value };
    return value;
  } catch {
    return trendingCache?.value ?? [];
  }
}
