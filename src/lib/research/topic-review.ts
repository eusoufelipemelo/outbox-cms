import "server-only";
import { z } from "zod";
import { db } from "@/lib/supabase/admin";
import { aiEnabled, generate } from "@/lib/ai/server";
import { clientSearchData, gscBlock, matchGsc, withoutBrand } from "@/lib/google/search-console";
import { cityList, coreOf, demandBlock, matchDemand, scanDemand, topicWords, type DemandScan } from "./demand";
import type { SearchData } from "@/lib/google/search-console";

/** Fica só com as buscas que falam do mesmo assunto do tema (pelo menos uma palavra de assunto em comum). */
function onTopic<T extends { phrase?: string; query?: string }>(items: T[], words: string[]): T[] {
  return items.filter((i) => {
    const w = topicWords(i.phrase ?? i.query ?? "");
    return w.some((x) => words.includes(x));
  });
}

/**
 * Análise do tema que o cliente manda na área do cliente: cruza com a procura real
 * (sugestões do Google agora e, se o site estiver lá, o Search Console) e propõe até 3 versões
 * do tema com mais chance no Google, sem mudar o assunto que o cliente quer.
 */

/** Análises grátis por cliente em cada mês (somando todos os temas). Da 3ª em diante, R$ 53,20 cada. */
export const FREE_ANALYSES = 2;

/** Uma análise feita: grátis (cota do mês) ou paga (PIX liberado pela OutBox). Prévia da equipe não conta. */
export type AnalysisEvent = { at: string; free: boolean; preview?: boolean; title?: string; suggestions?: TopicSuggestion[] };

export function analysisEvents(history: unknown): AnalysisEvent[] {
  return (Array.isArray(history) ? history : []).filter(
    (e): e is AnalysisEvent => Boolean(e) && typeof e === "object" && typeof (e as AnalysisEvent).at === "string" && typeof (e as AnalysisEvent).free === "boolean",
  );
}

/** Início do mês corrente no horário de Brasília (o limite vira no dia 1º à meia-noite). */
export function monthStartBr(now = new Date()): string {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(now).split("-");
  return new Date(`${y}-${m}-01T00:00:00-03:00`).toISOString();
}

/** Análises grátis que o cliente já usou neste mês. */
export async function freeUsedThisMonth(clientId: string): Promise<number> {
  const start = monthStartBr();
  const { data } = await db().from("topic_reviews").select("history").eq("client_id", clientId).gte("updated_at", start);
  return ((data ?? []) as { history: unknown }[])
    .flatMap((r) => analysisEvents(r.history))
    .filter((e) => e.free && !e.preview && e.at >= start).length;
}

/** Análises pagas liberadas e ainda não usadas neste tema. */
export function paidLeftOf(row: { paid_credits: number; history: unknown }): number {
  return Math.max(0, row.paid_credits - analysisEvents(row.history).filter((e) => !e.free && !e.preview).length);
}

export type TopicSuggestion = {
  title: string;
  keyword: string;
  /** Por que esta versão: em linguagem de cliente. */
  reason: string;
  /** Prova da procura (vem dos dados, não da IA). */
  evidence: string | null;
};

const schema = z.object({
  suggestions: z
    .array(
      z.object({
        title: z.string().describe("Tema reescrito, até 80 caracteres, português natural, mesmo assunto do cliente."),
        keyword: z.string().describe("Busca principal, como as pessoas digitam, em minúsculas."),
        reason: z.string().describe("Uma frase curta para o cliente: por que esta versão tende a ser mais encontrada."),
      }),
    )
    .max(3),
});

export async function analyzeTheme(clientId: string, title: string, notes: string | null): Promise<TopicSuggestion[]> {
  if (!aiEnabled()) throw new Error("A análise está indisponível agora. Envie o tema como está; a equipe da OutBox ajusta.");
  const { data } = await db().from("clients").select("name, segment, city, state, services, units, audience").eq("id", clientId).maybeSingle();
  const client = data as {
    name: string;
    segment: string | null;
    city: string | null;
    state: string | null;
    services: string[] | null;
    units: { city?: string | null }[] | null;
    audience: string | null;
  } | null;
  if (!client) throw new Error("Cliente não encontrado.");

  const cities = cityList({ city: client.city, units: Array.isArray(client.units) ? client.units : [] });
  const [scan, search] = await Promise.all([
    scanDemand([coreOf(title), ...(client.services ?? []).slice(0, 1)], { cities }).catch(() => null),
    clientSearchData(clientId)
      .then((d) => withoutBrand(d, client.name))
      .catch(() => null),
  ]);

  // a análise só enxerga buscas do mesmo assunto: nada de "instagram vs peacock" num tema sobre site
  const words = topicWords(`${title} ${notes ?? ""}`);
  const scanOn: DemandScan | null = scan ? { ...scan, terms: onTopic(scan.terms, words), questions: [] } : null;
  const searchOn: SearchData | null = search
    ? { ...search, nearTop: onTopic(search.nearTop, words), rising: onTopic(search.rising, words), top: onTopic(search.top, words) }
    : null;

  const out = await generate(
    schema,
    {
      system: `Você é estrategista de SEO da OutBox, agência brasileira. Ajuda o cliente ${client.name}${client.segment ? ` (${client.segment})` : ""}${client.city ? `, de ${client.city}${client.state ? `/${client.state}` : ""}` : ""} a escolher o melhor jeito de escrever um tema de artigo para ser encontrado no Google e citado por IAs. Fala com o dono do negócio, sem jargão. NADA POLÍTICO.`,
      user: [
        `<tema_do_cliente>${title}</tema_do_cliente>`,
        notes ? `<orientacao_do_cliente>${notes}</orientacao_do_cliente>` : "",
        client.audience ? `<publico>${client.audience}</publico>` : "",
        gscBlock(searchOn),
        demandBlock(scanOn),
        `Proponha até 3 versões do tema do cliente com mais chance de serem encontradas no Google.
Regras:
- Mantenha o assunto e a intenção do cliente. Não troque o tema por outro, só ajuste o foco e as palavras.
- Use as buscas reais de <procura_real> e <search_console> quando combinarem com o tema: a keyword deve ser uma dessas buscas, do jeito que as pessoas digitam. Se nada combinar, use a forma mais provável de busca e diga isso no reason sem inventar dados.
- Ignore buscas de concorrentes, de outras empresas, de vagas ou de quem quer abrir o mesmo negócio.
- Títulos em português correto e natural, até 80 caracteres, sem clickbait. Pergunta é bem-vinda quando é assim que as pessoas buscam.
- Versões diferentes entre si (ex.: uma de dúvida, uma de preço/escolha, uma local quando houver cidade).
- reason: uma frase curta (até 140 caracteres) em linguagem de dono de negócio, como "É assim que as pessoas perguntam no Google quando estão decidindo". Não cite ferramentas (Search Console, ranquear, palavra-chave, volume), não cite buscas que não sejam deste tema e não use números.
- Se o tema do cliente já estiver ótimo, a primeira versão pode ser ele mesmo com ajuste mínimo.`,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
    { maxTokens: 1500, timeoutMs: 60_000, effort: "low", task: "pautas" },
  );

  return out.suggestions.slice(0, 3).map((s) => {
    const keyword = s.keyword.trim().toLowerCase().slice(0, 80);
    const gsc = matchGsc(searchOn, keyword);
    const hit = matchDemand(scanOn, keyword);
    const evidence = gsc
      ? gsc.kind === "nearTop"
        ? `Seu site já aparece no Google para “${gsc.query}” (posição ${gsc.position.toLocaleString("pt-BR")}, ${gsc.impressions} vezes no último mês)`
        : gsc.kind === "rising"
          ? `A busca “${gsc.query}” cresceu no seu site: de ${gsc.prevImpressions} para ${gsc.impressions} aparições no mês`
          : `“${gsc.query}” já leva ${gsc.impressions} aparições por mês ao seu site`
      : hit
        ? `O Google sugere “${hit.phrase}” quando as pessoas começam a digitar${hit.local ? " (busca local)" : ""}`
        : null;
    return { title: s.title.trim().slice(0, 120), keyword, reason: s.reason.trim().slice(0, 240), evidence };
  });
}
