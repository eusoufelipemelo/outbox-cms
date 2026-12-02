/**
 * Programa diário do Instagram da OutBox (@eusoufelipemelo).
 *
 * Regras do Felipe (02/12/2026):
 * - Formatos SEMPRE intercalados, um por dia: um dia CAPA (editorial), no outro TWEET.
 * - CAPA: dicas de IA e de site. TWEET: artigos de blog, velocidade de site, Google Trends,
 *   Search Console, Google Empresa e, principalmente, o Google Sem Mistério e suas vantagens.
 * - Todo post é carrossel de 10 lâminas, com POUCO texto: direto ao ponto, fácil de entender.
 */

export type ProgramId =
  | "dica-ia" | "dica-site"
  | "gsm" | "trends" | "console" | "perfil" | "velocidade" | "blog"
  // quadros antigos (posts já publicados ainda apontam para eles)
  | "giro" | "prompt" | "ferramenta" | "negocio" | "plantao" | "meme" | "mito";

export type Program = {
  id: ProgramId;
  name: string;
  /** Usado só pelos quadros antigos. */
  weekday: number;
  news: boolean;
  /** "capa": capa chamativa com foto e manchete gigante; "tweet": tudo no formato tweet. Intercalados dia a dia. */
  format: "capa" | "tweet";
  /** Lâminas de conteúdo, fora a capa e o fechamento (o total do carrossel é sempre 10). */
  slides: [number, number];
  brief: string;
  closing: string;
};

const GSM_FATOS =
  "Fatos do Google Sem Mistério (use só estes, sem inventar resultado nem número): método da OutBox com app, trilha de até 30 dias, uma tarefa por dia de 15 a 30 minutos, sem termos difíceis; " +
  "ferramentas: buscador de demanda (o que as pessoas procuram na sua cidade), diagnóstico de 0 a 100 no começo e no fim, 52 modelos de post para o Perfil da Empresa, 30 comandos de IA prontos, checklist nota 100 em SEO e GEO, roteiros para pedir e responder avaliações; " +
  "R$ 197 à vista no Pix ou até 12x no cartão (com juros), acesso por 1 ano, garantia de 7 dias; serve para qualquer negócio local; o site é peça essencial do método, e quem ainda não tem site recebe da OutBox uma condição de aluno para criar o seu (até 50% de desconto, pronto em até 3 dias depois do briefing); página: outboxgroup.com.br/google-sem-misterio (link na bio).";

/** Quadros novos. */
const NOVOS: Program[] = [
  // ---- dias de CAPA: dicas de IA e de site ----
  {
    id: "dica-ia",
    format: "capa",
    name: "Dica de IA",
    weekday: -1,
    news: false,
    slides: [8, 8],
    brief:
      "Uma dica prática de IA para o dono de pequena empresa usar hoje (ChatGPT, Gemini ou Claude): uma tarefa real resolvida passo a passo, um passo por lâmina, em poucas palavras.",
    closing: "Salva e testa hoje.",
  },
  {
    id: "dica-site",
    format: "capa",
    name: "Dica de Site",
    weekday: -1,
    news: false,
    slides: [8, 8],
    brief:
      "Uma dica prática para o site de uma pequena empresa vender e ser encontrado: botão de WhatsApp visível, página rápida no celular, endereço e horário à vista, textos que respondem o que o cliente procura, fotos reais, depoimentos. Um ponto por lâmina, em poucas palavras.",
    closing: "Confere no seu site hoje.",
  },
  // ---- dias de TWEET: Google, buscas e o Google Sem Mistério ----
  {
    id: "gsm",
    format: "tweet",
    name: "Google Sem Mistério",
    weekday: -1,
    news: false,
    slides: [8, 8],
    brief:
      "As vantagens do Google Sem Mistério para quem quer aparecer no Google, no Maps e nas IAs sem depender de agência: escolha um ângulo (para quem é, o que vem no app, como é o dia a dia de 15 minutos, por que funciona) e entregue uma vantagem por lâmina. Sem exagero e sem prometer primeiro lugar. " +
      GSM_FATOS,
    closing: "Google Sem Mistério: link na bio.",
  },
  {
    id: "trends",
    format: "tweet",
    name: "Google Trends",
    weekday: -1,
    news: false,
    slides: [8, 8],
    brief: "Como usar o Google Trends, de graça, para descobrir o que o cliente da sua cidade está procurando e o que está subindo, e transformar isso em post, oferta ou texto. Um passo ou ideia por lâmina.",
    closing: "No Google Sem Mistério isso vira tarefa do dia. Link na bio.",
  },
  {
    id: "console",
    format: "tweet",
    name: "Search Console",
    weekday: -1,
    news: false,
    slides: [8, 8],
    brief: "O que o Google Search Console mostra de graça sobre o seu site (por quais buscas você aparece, quantos cliques, quais páginas) e o que fazer com isso. Um ponto por lâmina, sem termo técnico sem explicar.",
    closing: "Quer o passo a passo? Google Sem Mistério, link na bio.",
  },
  {
    id: "perfil",
    format: "tweet",
    name: "Google Empresa",
    weekday: -1,
    news: false,
    slides: [8, 8],
    brief:
      "O Perfil da Empresa no Google (o antigo Google Meu Negócio) que aparece no Maps: o que deixa um perfil completo e escolhido pelo cliente (categoria certa, fotos reais, horário, avaliações respondidas, novidades toda semana). Um ajuste por lâmina. O perfil trabalha junto com o site, nunca no lugar dele (o link do site no perfil é obrigatório). Nunca coloque palavra-chave no nome do negócio: é contra as regras do Google.",
    closing: "Os 30 dias completos estão no Google Sem Mistério. Link na bio.",
  },
  {
    id: "velocidade",
    format: "tweet",
    name: "Site Rápido",
    weekday: -1,
    news: false,
    slides: [8, 8],
    brief: "Por que a velocidade do site no celular importa para aparecer no Google e para o cliente não desistir, e o que deixa um site lento (imagens pesadas, excesso de recursos), com o PageSpeed Insights gratuito do Google como teste. Uma ideia por lâmina.",
    closing: "Testa o seu site hoje no PageSpeed.",
  },
  {
    id: "blog",
    format: "tweet",
    name: "Artigos de Blog",
    weekday: -1,
    news: false,
    slides: [8, 8],
    brief: "Como um artigo de blog bem feito faz o Google e as IAs indicarem o seu negócio: responder a pergunta do cliente logo no começo, título com o serviço e a cidade, perguntas frequentes no fim, texto original. Uma ideia por lâmina.",
    closing: "Quer ajuda com os seus textos? Link na bio.",
  },
];

/** Ordem dos dias de capa e dos dias de tweet (o Google Sem Mistério aparece em um a cada dois dias de tweet). */
const ROTA_CAPA: ProgramId[] = ["dica-ia", "dica-site"];
const ROTA_TWEET: ProgramId[] = ["gsm", "trends", "gsm", "perfil", "gsm", "velocidade", "gsm", "console", "gsm", "blog"];

/** Quadros antigos (fora da grade; só para posts antigos e testes). */
const ANTIGOS: Program[] = [
  {
    id: "giro",
    format: "capa",
    name: "Giro da IA",
    weekday: 1,
    news: true,
    slides: [8, 8],
    brief:
      "As notícias de IA mais importantes dos últimos dias, uma por lâmina: o que aconteceu, em linguagem de gente, e por que importa para quem tem empresa no Brasil. Escolha só notícias da lista, de empresas e fontes diferentes.",
    closing: "Toda segunda tem Giro da IA aqui no perfil.",
  },
  {
    id: "prompt",
    format: "capa",
    name: "Prompt na Prática",
    weekday: 2,
    news: false,
    slides: [8, 8],
    brief:
      "Um prompt pronto para o dono de pequena empresa copiar e usar hoje (ChatGPT, Gemini ou Claude), para uma tarefa real: responder cliente, criar orçamento, planejar a semana, escrever post. Mostre o problema, o prompt completo numa lâmina (entre aspas), como adaptar e o resultado esperado.",
    closing: "Salva este post e testa hoje mesmo.",
  },
  {
    id: "ferramenta",
    format: "tweet",
    name: "Ferramenta da Semana",
    weekday: 3,
    news: true,
    slides: [8, 8],
    brief:
      "Uma ferramenta ou recurso novo de IA que apareceu nas notícias: o que é, para que serve no dia a dia de uma empresa, quanto custa (só se a notícia disser) e como começar. Prefira algo útil e acessível. Nada de inventar recurso que a notícia não cita.",
    closing: "Toda quarta tem Ferramenta da Semana.",
  },
  {
    id: "negocio",
    format: "tweet",
    name: "IA no Seu Negócio",
    weekday: 4,
    news: false,
    slides: [8, 8],
    brief:
      "Como um tipo de negócio local (marcenaria, clínica, loja, escritório, restaurante, oficina) usa IA na prática hoje: o problema, a solução passo a passo, o ganho de tempo ou dinheiro de forma realista. Exemplo plausível, sem citar empresa real nem números inventados como se fossem fatos.",
    closing: "Quer isso na sua empresa? Fala comigo pelo link da bio.",
  },
  {
    id: "plantao",
    format: "capa",
    name: "Plantão IA",
    weekday: 5,
    news: true,
    slides: [8, 8],
    brief:
      "A notícia de IA mais quente da semana explicada a fundo: o que aconteceu, os detalhes que importam, o que muda para empresas e pessoas, e a sua opinião sincera (Felipe) no fim. Uma notícia só, da lista.",
    closing: "Toda sexta tem Plantão IA. Ativa as notificações.",
  },
  {
    id: "meme",
    format: "tweet",
    name: "Meme da Semana",
    weekday: 6,
    news: false,
    slides: [8, 8],
    brief:
      "Humor leve sobre o dia a dia com IA que todo empreendedor reconhece (prompt que deu errado, a IA educada demais, o chefe que acha que IA faz tudo). Cada lâmina é uma situação engraçada curta, com uma cena visual divertida e original. Sem ofender ninguém, sem pessoas reais, sem marcas.",
    closing: "Marca aquele amigo que faz isso.",
  },
  {
    id: "mito",
    format: "capa",
    name: "Mito ou Verdade",
    weekday: 0,
    news: false,
    slides: [8, 8],
    brief:
      "Uma crença comum sobre IA (vai roubar meu emprego, sabe tudo, é só pra empresa grande, o que eu escrevo vira público) e a resposta honesta: mito, verdade ou depende, com explicação clara e um conselho prático. Termine pedindo a opinião nos comentários.",
    closing: "Mito ou verdade? Comenta aí.",
  },
];

export const PROGRAMS: Program[] = [...NOVOS, ...ANTIGOS];

/** Dias corridos desde 01/01/1970 no fuso de Brasília. */
function diaBrasilia(date: Date): number {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  return Math.floor(Date.parse(`${ymd}T12:00:00Z`) / 86_400_000);
}

/**
 * Programa do dia: capa e tweet intercalados dia a dia (02/12/2026 é dia de tweet), e dentro
 * de cada formato os quadros seguem a rota.
 */
export function programFor(date: Date): Program {
  const d = diaBrasilia(date);
  const tweet = d % 2 === diaBrasilia(new Date("2026-12-02T15:00:00Z")) % 2;
  const rota = tweet ? ROTA_TWEET : ROTA_CAPA;
  const id = rota[Math.floor(d / 2) % rota.length];
  return PROGRAMS.find((p) => p.id === id) ?? NOVOS[0];
}

export function programById(id: string | null | undefined): Program | null {
  return PROGRAMS.find((p) => p.id === id) ?? null;
}
