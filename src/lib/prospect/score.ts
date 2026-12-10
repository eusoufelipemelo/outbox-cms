import type { SiteChecks } from "@/lib/diagnostics/site-checks";

// Nota de presença do Raio-X (0–100), feita só com dados gratuitos: o que a busca do Google Maps
// devolve (avaliações, nota, fotos, horário, site, telefone) e a leitura do site da empresa.

export type PlaceData = {
  name: string;
  rating: number | null;
  reviews: number;
  photos: number;
  hasHours: boolean;
  website: string | null;
  phone: string | null;
  operational: boolean;
};

export type Competitor = { name: string; rating: number | null; reviews: number };

export type Finding = {
  id: "reviews" | "rating" | "site" | "site_weak" | "photos" | "hours" | "profile" | "blog" | "rank";
  ok: boolean;
  title: string;
  detail: string;
  /** Frase curta para a mensagem do WhatsApp ("vocês têm 4 avaliações no Google, e a X tem 87"). */
  short: string;
};

const SITE_IDS = ["https", "title", "description", "mobile", "schema", "whatsapp", "tel", "content", "sitemap"];

function siteQuality(site: SiteChecks | null): { ratio: number; failing: string[] } {
  if (!site?.ok) return { ratio: 0, failing: [] };
  const list = site.checks.filter((c) => SITE_IDS.includes(c.id));
  if (!list.length) return { ratio: 0, failing: [] };
  return { ratio: list.filter((c) => c.ok).length / list.length, failing: list.filter((c) => !c.ok).map((c) => c.label) };
}

export function scorePlace(p: PlaceData, site: SiteChecks | null): number {
  const reviews = p.reviews === 0 ? 0 : p.reviews < 10 ? 8 : p.reviews < 30 ? 15 : p.reviews < 80 ? 21 : 25;
  const rating = p.rating == null ? 0 : p.rating >= 4.7 ? 10 : p.rating >= 4.3 ? 7 : p.rating >= 4 ? 4 : 0;
  const photos = p.photos === 0 ? 0 : p.photos < 4 ? 5 : p.photos < 10 ? 10 : 15;
  const hours = p.hasHours ? 10 : 0;
  const siteScore = p.website ? 12 + Math.round(siteQuality(site).ratio * 18) : 0;
  const phone = p.phone ? 5 : 0;
  const operational = p.operational ? 5 : 0;
  return Math.min(100, reviews + rating + photos + hours + siteScore + phone + operational);
}

/**
 * Nome curto para frases: o Google costuma trazer o nome com especialidade ou cidade depois de " | " ou " - "
 * ("Nutricionista Isadora Giacon - Santa Cruz do Rio Pardo"). Corta ali, se o que sobra ainda for um nome de verdade.
 */
export function shortName(name: string): string {
  const full = name.trim();
  const cut = full.split(/\s+[|\-–—]\s+/)[0].trim();
  return cut !== full && cut.length >= 8 && cut.split(/\s+/).length >= 2 ? cut : full;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Pontos do Raio-X, com números reais. Os problemas vêm primeiro, do que mais pesa para o que menos pesa. */
export function findingsFor(p: PlaceData, site: SiteChecks | null, competitors: Competitor[]): Finding[] {
  const best = [...competitors].sort((a, b) => b.reviews - a.reviews)[0];
  const top = best ? { ...best, name: shortName(best.name) } : undefined;
  const out: Finding[] = [];

  const fewReviews = p.reviews < 30 || (top && top.reviews >= p.reviews * 2 && top.reviews - p.reviews >= 15);
  out.push(
    fewReviews
      ? {
          id: "reviews",
          ok: false,
          title: p.reviews === 0 ? "Ainda sem avaliações no Google" : "Poucas avaliações no Google",
          detail: top
            ? `Vocês têm ${plural(p.reviews, "avaliação", "avaliações")}. ${top.name} tem ${top.reviews}. Quem pesquisa costuma escolher quem tem mais avaliações, e o Google também mostra essas empresas primeiro.`
            : `Vocês têm ${plural(p.reviews, "avaliação", "avaliações")}. Quem pesquisa costuma escolher quem tem mais avaliações, e o Google também mostra essas empresas primeiro.`,
          // Sem o nome do concorrente na mensagem (pedido do Felipe, 10/12/2026): citar o colega soa como provocação.
          short: top ? `vocês têm ${plural(p.reviews, "avaliação", "avaliações")} no Google, e o perfil mais avaliado nessa busca tem ${top.reviews}` : `o perfil tem ${plural(p.reviews, "avaliação", "avaliações")} no Google`,
        }
      : { id: "reviews", ok: true, title: "Boa quantidade de avaliações", detail: `${p.reviews} avaliações no Google.`, short: "" },
  );

  if (!p.website) {
    out.push({
      id: "site",
      ok: false,
      title: "O perfil não tem site",
      detail: "Sem site, o Google e as IAs, como ChatGPT e Gemini, têm pouca informação sobre vocês para mostrar e indicar.",
      short: "o perfil de vocês no Google ainda não tem site",
    });
  } else {
    const q = siteQuality(site);
    if (!site?.ok) {
      out.push({ id: "site_weak", ok: false, title: "O site não abriu na nossa análise", detail: "Tentamos abrir o site do perfil e ele não respondeu. Se o Google também não consegue abrir, ele deixa de mostrar o site.", short: "o site que está no perfil não abriu quando testamos" });
    } else if (q.ratio < 0.7) {
      out.push({
        id: "site_weak",
        ok: false,
        title: "O site está pouco preparado para o Google",
        detail: `Itens básicos ausentes ou fora do ideal: ${q.failing.slice(0, 3).join(", ").toLowerCase()}.`,
        short: `o site está sem itens básicos para o Google, como ${q.failing.slice(0, 2).join(" e ").toLowerCase()}`,
      });
    } else {
      out.push({ id: "site", ok: true, title: "Site no perfil", detail: "O perfil leva para um site com o básico em ordem.", short: "" });
    }
  }

  if (p.photos < 4) {
    out.push({
      id: "photos",
      ok: false,
      title: p.photos === 0 ? "Perfil sem fotos" : "Poucas fotos no perfil",
      detail: p.photos === 0 ? "O perfil não tem fotos. Fotos do espaço e do trabalho passam confiança antes do primeiro contato." : `O perfil tem ${plural(p.photos, "foto", "fotos")}. Fotos do espaço e do trabalho passam confiança antes do primeiro contato.`,
      short: p.photos === 0 ? "o perfil não tem fotos" : `o perfil tem só ${plural(p.photos, "foto", "fotos")}`,
    });
  } else {
    out.push({ id: "photos", ok: true, title: "Fotos no perfil", detail: "O perfil mostra fotos.", short: "" });
  }

  if (!p.hasHours) {
    out.push({ id: "hours", ok: false, title: "Sem horário de atendimento", detail: "O horário não aparece no perfil. O Google pode mostrar \"horário desconhecido\", e muita gente desiste de ligar.", short: "o horário de atendimento não aparece no perfil" });
  } else {
    out.push({ id: "hours", ok: true, title: "Horário de atendimento", detail: "O horário aparece no perfil.", short: "" });
  }

  if (p.rating != null && p.rating < 4.3 && p.reviews >= 5) {
    out.push({ id: "rating", ok: false, title: "Nota média abaixo dos concorrentes", detail: `A nota média é ${p.rating.toFixed(1).replace(".", ",")}. Responder às avaliações e pedir avaliação aos clientes satisfeitos ajuda a subir.`, short: `a nota média do perfil está em ${p.rating.toFixed(1).replace(".", ",")}` });
  }

  return sortFindings(out);
}

/** Ordem dos pontos: problemas primeiro, do que mais pesa para o que menos pesa. */
export function sortFindings(list: Finding[]): Finding[] {
  const weight: Record<Finding["id"], number> = { profile: 9, rank: 8, reviews: 5, site: 4, blog: 3, site_weak: 3, rating: 2, photos: 2, hours: 1 };
  return [...list].sort((a, b) => Number(a.ok) - Number(b.ok) || weight[b.id] - weight[a.id]);
}

/** Empresa sem Perfil da Empresa no Google: o ponto que mais pesa no Raio-X. */
export function noProfileFinding(query: string): Finding {
  return {
    id: "profile",
    ok: false,
    title: "Sem Perfil da Empresa no Google",
    detail: `Quem procura "${query}" no Google e no Maps vê as empresas acima, mas não encontra vocês. Sem o perfil, a empresa não aparece no mapa, não recebe avaliações e não recebe ligações pelo Google.`,
    short: `quem procura "${query}" no Google Maps não encontra vocês`,
  };
}

/** Site com blog pronto e nenhum artigo publicado (só dá para saber nos sites ligados ao CMS). */
export function emptyBlogFinding(query: string): Finding {
  return {
    id: "blog",
    ok: false,
    title: "O blog do site está sem artigos",
    detail: `O site já tem um blog pronto, mas nenhum artigo publicado. Cada artigo é uma página nova que o Google pode mostrar e que as IAs, como ChatGPT e Gemini, podem citar quando alguém pesquisa "${query}".`,
    short: "o blog do site está pronto, mas ainda sem nenhum artigo",
  };
}

/** Empresa com perfil, mas fora dos primeiros resultados da busca. */
export function rankFinding(query: string, leader: string | null): Finding {
  return {
    id: "rank",
    ok: false,
    title: "Fora dos primeiros resultados",
    detail: `Na busca "${query}", vocês não aparecem entre as primeiras empresas.${leader ? ` Quem pesquisa vê antes ${shortName(leader)} e as outras da lista.` : ""} Quase ninguém rola a lista até o fim.`,
    short: `na busca "${query}" vocês não aparecem entre as primeiras empresas`,
  };
}
