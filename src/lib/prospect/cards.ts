import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { escapeHtml } from "@/lib/automation/run";
import { sendMessage, telegramEnabled, type TgButton } from "@/lib/automation/telegram";
import { NICHES, type Niche } from "./config";
import { brDay } from "./garimpo";
import type { Finding } from "./score";

// Cartões da prospecção no Telegram do Felipe: um por vez, no horário marcado na fila.
// O botão "Enviar no WhatsApp" passa pelo CMS (marca o envio) e abre o WhatsApp com a mensagem pronta.

const BRT = "-03:00";

export type ProspectRow = {
  id: string;
  code: string;
  name: string;
  niche: Niche;
  city: string;
  query: string;
  whatsapp: string | null;
  phone: string | null;
  score: number;
  reviews: number;
  rating: number | null;
  findings: Finding[];
  stage: number;
  status: string;
};

export const PROSPECT_COLUMNS = "id, code, name, niche, city, query, whatsapp, phone, score, reviews, rating, findings, stage, status";

/** Chat do Felipe no Telegram: o mesmo que aprova os artigos da própria OutBox. */
export async function ownerChat(): Promise<string | null> {
  const { data } = await db().from("clients").select("telegram_chat_id").ilike("name", "outbox%").not("telegram_chat_id", "is", null).limit(1);
  return ((data ?? []) as { telegram_chat_id: string }[])[0]?.telegram_chat_id ?? null;
}

const secret = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.cronSecret ?? "outbox";

/** Assinatura do link de envio: só o cartão do Felipe marca a mensagem como enviada. */
export function sendToken(code: string, stage: number): string {
  return createHmac("sha256", secret()).update(`envio|${code}|${stage}`).digest("hex").slice(0, 20);
}

export function validSendToken(code: string, stage: number, token: string): boolean {
  const a = Buffer.from(sendToken(code, stage));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const raioXUrl = (code: string) => `${env.appUrl}/raio-x/${code}`;

const STAGE_LABEL = ["Primeira mensagem", "Retorno (2ª mensagem)", "Último recado (3ª mensagem)"];

function cardText(p: ProspectRow): string {
  const problems = p.findings.filter((f) => !f.ok).slice(0, 3);
  return [
    `<b>${escapeHtml(p.name)}</b>`,
    `${NICHES[p.niche].label} em ${escapeHtml(p.city)}. Nota ${p.score} de 100. ${p.reviews} avaliações.`,
    `${STAGE_LABEL[p.stage] ?? STAGE_LABEL[0]}.`,
    "",
    problems.length ? problems.map((f) => `• ${escapeHtml(f.title)}`).join("\n") : "",
    "",
    `Raio-X: ${raioXUrl(p.code)}?equipe=1`,
  ].join("\n");
}

function cardButtons(p: ProspectRow): TgButton[][] {
  const send = `${env.appUrl}/raio-x/${p.code}/enviar?e=${p.stage}&t=${sendToken(p.code, p.stage)}`;
  return [
    [{ text: "📲 Enviar no WhatsApp", url: send }],
    [
      { text: "💬 Respondeu", callback_data: `pxr:${p.id}` },
      { text: "⏭ Pular", callback_data: `pxs:${p.id}` },
      { text: "🚫 Não contatar", callback_data: `pxo:${p.id}` },
    ],
  ];
}

/** Manda os cartões cuja hora chegou (normalmente um por ciclo). */
export async function sendDueCards(): Promise<number> {
  if (!telegramEnabled()) return 0;
  const chat = await ownerChat();
  if (!chat) return 0;
  const { data } = await db()
    .from("prospects")
    .select(PROSPECT_COLUMNS)
    .eq("status", "queued")
    .is("carded_at", null)
    .lte("queued_for", new Date().toISOString())
    .order("queued_for", { ascending: true })
    .limit(3);
  let sent = 0;
  for (const p of (data ?? []) as ProspectRow[]) {
    // marca antes de mandar: dois ciclos ao mesmo tempo não mandam o mesmo cartão
    const { data: claimed } = await db().from("prospects").update({ carded_at: new Date().toISOString() }).eq("id", p.id).is("carded_at", null).select("id");
    if (!claimed?.length) continue;
    try {
      await sendMessage(chat, cardText(p), cardButtons(p));
      await db().from("prospect_events").insert({ prospect_id: p.id, kind: "cartao", detail: STAGE_LABEL[p.stage] });
      sent++;
    } catch (err) {
      await db().from("prospects").update({ carded_at: null }).eq("id", p.id);
      console.error("[prospecção] cartão:", err instanceof Error ? err.message : err);
    }
  }
  return sent;
}

/** Aviso na hora para o Felipe (abriu o Raio-X, tocou em "Quero corrigir", pediu para sair). */
export async function alertOwner(p: Pick<ProspectRow, "name" | "city" | "phone" | "whatsapp">, text: string): Promise<void> {
  if (!telegramEnabled()) return;
  const chat = await ownerChat();
  if (!chat) return;
  const buttons: TgButton[][] = p.whatsapp ? [[{ text: "Abrir a conversa no WhatsApp", url: `https://wa.me/${p.whatsapp}` }]] : [];
  await sendMessage(chat, `${text}\n\n<b>${escapeHtml(p.name)}</b> (${escapeHtml(p.city)})${p.phone ? `\nTelefone: ${escapeHtml(p.phone)}` : ""}`, buttons).catch((err) =>
    console.error("[prospecção] aviso:", err instanceof Error ? err.message : err),
  );
}

/** Resumo do dia às 18h (dias úteis), uma vez por dia. */
export async function sendDailySummary(): Promise<void> {
  const now = new Date();
  const today = brDay(now);
  const hour = new Date(now.getTime() - 3 * 3_600_000).getUTCHours();
  const w = new Date(`${today}T12:00:00${BRT}`).getUTCDay();
  if (hour < 18 || w === 0 || w === 6) return;
  const flag = globalThis as typeof globalThis & { __prospectSummary?: string };
  if (flag.__prospectSummary === today) return;
  flag.__prospectSummary = today;
  if (!telegramEnabled()) return;
  const chat = await ownerChat();
  if (!chat) return;

  const start = `${today}T00:00:00${BRT}`;
  const { data: events } = await db().from("prospect_events").select("kind").gte("at", start).limit(5000);
  const count = (k: string) => ((events ?? []) as { kind: string }[]).filter((e) => e.kind === k).length;
  if (!events?.length) return;

  // contatos que chegaram pelo site da OutBox hoje (placar)
  const { data: own } = await db().from("clients").select("id").ilike("name", "outbox%").limit(1);
  const clientId = ((own ?? []) as { id: string }[])[0]?.id;
  let siteContacts = 0;
  if (clientId) {
    const { data: sites } = await db().from("sites").select("id").eq("client_id", clientId);
    const ids = ((sites ?? []) as { id: string }[]).map((s) => s.id);
    if (ids.length) {
      const { count: c } = await db().from("contact_events").select("id", { count: "exact", head: true }).in("site_id", ids).gte("at", start);
      siteContacts = c ?? 0;
    }
  }

  await sendMessage(
    chat,
    [
      "<b>Prospecção de hoje</b>",
      "",
      `Mensagens enviadas: ${count("enviado")}`,
      `Raio-X abertos: ${count("abriu")}`,
      `Tocaram em "Quero corrigir": ${count("quero_corrigir")}`,
      `Responderam: ${count("respondeu")}`,
      `Pediram para não receber: ${count("saiu")}`,
      "",
      `Contatos pelo site da OutBox: ${siteContacts}`,
      "",
      `Lista completa: ${env.appUrl}/prospeccao`,
    ].join("\n"),
  ).catch((err) => console.error("[prospecção] resumo:", err instanceof Error ? err.message : err));
}
