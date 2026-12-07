// Placar de Presença no Google: tipos e rótulos compartilhados (servidor e telas).

export const VISIT_SOURCES = ["google", "perfil", "ia", "busca", "social", "direto", "outros"] as const;
export type VisitSource = (typeof VISIT_SOURCES)[number];

export const CONTACT_KINDS = ["whatsapp", "telefone", "email", "rota", "formulario"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

export const SOURCE_LABEL: Record<VisitSource, string> = {
  google: "Busca do Google",
  perfil: "Perfil da Empresa no Google",
  ia: "ChatGPT e outras IAs",
  busca: "Outras buscas",
  social: "Redes sociais",
  direto: "Direto (digitou o endereço)",
  outros: "Outros sites",
};

export const KIND_LABEL: Record<ContactKind, string> = {
  whatsapp: "WhatsApp",
  telefone: "Ligação",
  email: "E-mail",
  rota: "Rota no mapa",
  formulario: "Formulário",
};

/** Origens que contam como "veio do Google ou de uma IA" (o que o nosso trabalho move). */
export const FROM_GOOGLE: VisitSource[] = ["google", "perfil", "ia"];

export type Count = { value: number; previous: number };

export type Placar = {
  /** false enquanto a migração 023 não rodou. */
  ready: boolean;
  days: number;
  /** O script /placar.js já mandou algum sinal nos últimos 14 dias. */
  installed: boolean;
  firstSignalAt: string | null;
  score: { value: number | null; at: string | null; diagnosticId: string | null };
  reads: Count;
  visits: Count & { fromGoogle: Count; bySource: { source: VisitSource; value: number }[] };
  contacts: Count & { fromGoogle: Count; byKind: { kind: ContactKind; value: number }[]; bySource: { source: VisitSource; value: number }[] };
  search: { impressions: number; clicks: number; prevImpressions: number; prevClicks: number } | null;
  before: PresenceSnapshot | null;
  business: { avgTicket: number | null; marginPct: number | null; closeRate: number | null };
};

export type SnapshotMetrics = {
  reads?: number;
  visits?: number | null;
  visitsFromGoogle?: number | null;
  contacts?: number | null;
  contactsFromGoogle?: number | null;
  impressions?: number | null;
  clicks?: number | null;
  /** Números do Perfil da Empresa anotados à mão (a API do Google ainda não liberou). */
  gbpViews?: number | null;
  gbpCalls?: number | null;
  gbpRoutes?: number | null;
  gbpWebsite?: number | null;
  gbpReviews?: number | null;
  gbpRating?: number | null;
};

export type PresenceSnapshot = {
  id: string;
  kind: "antes" | "mes";
  takenAt: string;
  score: number | null;
  metrics: SnapshotMetrics;
  notes: string | null;
};
