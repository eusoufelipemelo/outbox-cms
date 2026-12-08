import { NICHES, type Niche } from "./config";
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

export function messageFor(full: ProspectForMessage, stage: number, link: string, now = new Date()): string {
  const p = { ...full, name: shortName(full.name) };
  const problem = mainProblem(p);
  if (stage === 0) {
    return [
      `${greeting(now)}! Tudo bem? Aqui é o Felipe, da OutBox.`,
      "",
      `Pesquisei "${p.query}" no Google e encontrei o perfil de ${p.name}. Montei um raio-x gratuito de como vocês aparecem lá, comparando com outros ${NICHES[p.niche].plural} da cidade:`,
      link,
      "",
      problem ? `O ponto que mais chama atenção: ${problem}.` : null,
      problem ? "" : null,
      "Se fizer sentido, te mostro em 10 minutos como resolver.",
      "",
      "Se preferir não receber mensagens, é só responder SAIR.",
    ]
      .filter((l) => l !== null)
      .join("\n");
  }
  if (stage === 1) {
    return [
      `${greeting(now)}! Passando só para saber se você conseguiu ver o raio-x do perfil de ${p.name} no Google:`,
      link,
      "",
      problem ? `O que mais pesa hoje: ${problem}. Quer que eu te mostre como resolver?` : "Quer que eu te mostre como melhorar?",
    ].join("\n");
  }
  return [
    `${greeting(now)}! Último recado por aqui. O raio-x de ${p.name} continua neste link:`,
    link,
    "",
    "Se um dia quiser aparecer mais no Google, é só me chamar. Um abraço, Felipe.",
  ].join("\n");
}
