import { CITIES, type Niche } from "./config";
import { shortName, type Finding } from "./score";

// Modelos das mensagens da prospecção (aprovados pelo Felipe). Cada uma usa só dados reais da empresa.

export type ProspectForMessage = {
  name: string;
  niche: Niche;
  query: string;
  findings: Finding[];
};

/** Bom dia / Boa tarde, no horário de Brasília. */
export function greeting(d = new Date()): string {
  const h = new Date(d.getTime() - 3 * 3_600_000).getUTCHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

const mainProblem = (p: ProspectForMessage) => p.findings.find((f) => !f.ok && f.short)?.short ?? null;

/**
 * Versão 2 (09/12/2026), depois de 2 dias sem resposta em Santa Cruz: apresentação antes da crítica, sem "responda SAIR"
 * (cara de disparo em massa) e sem pedir resposta: o Raio-X tem o botão de agendar. Quem não quiser contato sai pelo
 * botão do Raio-X ou pelo "Não contatar" da tela de envio.
 */
export function messageFor(full: ProspectForMessage & { city?: string }, stage: number, link: string, now = new Date()): string {
  const p = { ...full, name: shortName(full.name) };
  const problem = mainProblem(p);
  const vizinho = full.city && fold(full.city) === fold(CITIES[0]) ? ", aqui de Santa Cruz mesmo" : "";
  if (stage === 0) {
    return [
      `${greeting(now)}! Tudo bem? Aqui é o Felipe Melo, da OutBox${vizinho}.`,
      "",
      `Pesquisei "${p.query}" no Google e fiz uma análise rápida do perfil de ${p.name}.${problem ? ` Uma coisa que vi: ${problem}.` : ""}`,
      "",
      `Deixei tudo nesta página, leva 2 minutos: ${link}`,
      "",
      "Se quiser conversar sobre isso, dá para marcar um horário por lá mesmo.",
    ].join("\n");
  }
  if (stage === 1) {
    return [
      `${greeting(now)}! Conseguiu ver a análise do perfil de ${p.name} no Google?`,
      link,
      "",
      "Se fizer sentido, é só escolher um horário na própria página.",
    ].join("\n");
  }
  return [
    `${greeting(now)}! Último recado, para não ficar te chamando. A análise de ${p.name} continua aqui:`,
    link,
    "",
    "Não mando mais mensagens. Se um dia quiser conversar sobre o Google, é só me chamar. Um abraço, Felipe.",
  ].join("\n");
}

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
