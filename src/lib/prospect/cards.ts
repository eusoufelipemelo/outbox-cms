import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { escapeHtml } from "@/lib/automation/run";
import { sendMessage, telegramEnabled, type TgButton } from "@/lib/automation/telegram";
import type { Niche } from "./config";
import { brDay } from "./garimpo";
import type { Finding } from "./score";

// Prospecção no Telegram do Felipe: um aviso por dia com a tela de envio, avisos de quem abriu e o resumo das 18h.
// O botão "Enviar" da tela passa pelo CMS (marca o envio) e abre o WhatsApp com a mensagem pronta.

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

export const STAGE_LABEL = ["Primeira mensagem", "Retorno", "Último recado"];

/** Link do botão Enviar: passa pelo CMS (marca o envio) e abre o WhatsApp com o texto pronto. */
export const sendUrl = (p: Pick<ProspectRow, "code" | "stage">) => `${env.appUrl}/raio-x/${p.code}/enviar?e=${p.stage}&t=${sendToken(p.code, p.stage)}`;

/**
 * Bloco diário (09/12/2026): quando a hora da fila chega, UM aviso no Telegram com o link da tela de envio,
 * em vez de um cartão por empresa espalhado pelo dia.
 */
export async function sendDailyBlock(): Promise<number> {
  if (!telegramEnabled()) return 0;
  const chat = await ownerChat();
  if (!chat) return 0;
  const { data } = await db()
    .from("prospects")
    .select("id, stage")
    .eq("status", "queued")
    .is("carded_at", null)
    .lte("queued_for", new Date().toISOString())
    .limit(100);
  const rows = (data ?? []) as { id: string; stage: number }[];
  if (!rows.length) return 0;
  // marca antes de mandar: dois ciclos ao mesmo tempo não mandam o aviso duas vezes
  const { data: claimed } = await db()
    .from("prospects")
    .update({ carded_at: new Date().toISOString() })
    .in("id", rows.map((r) => r.id))
    .is("carded_at", null)
    .select("id, stage");
  const got = (claimed ?? []) as { id: string; stage: number }[];
  if (!got.length) return 0;
  const first = got.filter((r) => r.stage === 0).length;
  const back = got.length - first;
  const parts = [first ? `${first} primeira${first > 1 ? "s" : ""} mensage${first > 1 ? "ns" : "m"}` : "", back ? `${back} retorno${back > 1 ? "s" : ""}` : ""].filter(Boolean);
  try {
    await sendMessage(
      chat,
      [`<b>Envio de hoje: ${got.length} mensage${got.length > 1 ? "ns" : "m"} prontas</b>`, `${parts.join(" e ")}. Leva uns 5 minutos: é só tocar em Enviar em cada uma.`].join("\n"),
      [[{ text: "📲 Abrir o envio de hoje", url: `${env.appUrl}/prospeccao/envio` }]],
    );
  } catch (err) {
    await db().from("prospects").update({ carded_at: null }).in("id", got.map((r) => r.id));
    throw err;
  }
  return got.length;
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
