// Prospecção da OutBox: nichos, cidades e limites. Editar aqui muda a garimpagem inteira.

export type Niche = "odontologia" | "medicos" | "nutricionistas" | "planejados" | "advogados" | "psicologos" | "consultores" | "mentores";

export const NICHES: Record<Niche, { query: string; plural: string; label: string }> = {
  odontologia: { query: "dentista", plural: "consultórios odontológicos", label: "Odontologia" },
  medicos: { query: "consultório médico", plural: "consultórios médicos", label: "Médicos" },
  nutricionistas: { query: "nutricionista", plural: "nutricionistas", label: "Nutricionistas" },
  planejados: { query: "móveis planejados", plural: "lojas de móveis planejados", label: "Móveis planejados" },
  // "Experts": profissionais que vendem o próprio conhecimento
  advogados: { query: "advogado", plural: "escritórios de advocacia", label: "Experts: advogados" },
  psicologos: { query: "psicólogo", plural: "psicólogos", label: "Experts: psicólogos" },
  consultores: { query: "consultoria empresarial", plural: "consultorias", label: "Experts: consultores" },
  mentores: { query: "mentoria", plural: "mentores", label: "Experts: mentores" },
};

/** As cidades do Perfil da OutBox no Google (outbox-web/lib/regiao.ts), da sede para longe. A capital fica por último. */
export const CITIES = [
  "Santa Cruz do Rio Pardo",
  "Ourinhos",
  "Ipaussu",
  "Chavantes",
  "Bernardino de Campos",
  "Espírito Santo do Turvo",
  "São Pedro do Turvo",
  "Óleo",
  "Piraju",
  "Assis",
  "Marília",
  "Bauru",
  "Botucatu",
  "Avaré",
  "Cândido Mota",
  "Palmital",
  "Paraguaçu Paulista",
  "Lençóis Paulista",
  "Jaú",
  "São Paulo",
] as const;

/** A capital entra só depois de todas as outras cidades. */
export const CAPITAL = "São Paulo";

/** Cartões novos de uma mesma cidade por dia (pedido do Felipe, 09/12/2026: vinha quase tudo de Santa Cruz). */
export const MAX_PER_CITY_PER_DAY = 3;

/**
 * Uso gratuito do Google Maps: a busca com telefone, site e nota é cobrada como "Text Search Enterprise",
 * que tem 1.000 chamadas grátis por mês. As travas abaixo deixam a conta bem longe disso.
 */
export const MAX_SEARCHES_PER_DAY = 10;
export const MAX_SEARCHES_PER_MONTH = 800;
/** Mesma combinação de nicho e cidade só é buscada de novo depois deste intervalo. */
export const SEARCH_AGAIN_DAYS = 45;

/**
 * Mensagens por dia (primeiras + retornos). Fica em 14: desde 09/12/2026 tudo sai num bloco só, e 20 mensagens
 * seguidas para números desconhecidos pesam mais no controle de spam do WhatsApp.
 */
export function dailyTarget(today: string): number {
  void today;
  return 14;
}

/** Bloco diário de envio (pedido do Felipe, 09/12/2026): um aviso só no Telegram, às 8h30, com a tela de envio. */
export const BLOCK_HOUR = 8;
export const BLOCK_MINUTE = 30;

/** Janela dos cartões, no horário de Brasília (dias úteis). */
export const WINDOW_START_HOUR = 9;
export const WINDOW_END_HOUR = 17;

/** Dias úteis até o retorno: depois da 1ª mensagem e depois da 2ª. */
export const FOLLOWUP_DAYS = [2, 3] as const;

/** Empresas com nota igual ou acima disto já estão bem no Google: não entram na fila. */
export const SKIP_SCORE_FROM = 80;
