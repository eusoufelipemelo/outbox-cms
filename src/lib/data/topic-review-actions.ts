"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { requireAdmin } from "@/lib/auth";
import { PREVIEW_BLOCKED, requireClient } from "@/lib/client-auth";
import { analysisEvents, analyzeTheme, FREE_ANALYSES, freeUsedThisMonth, paidLeftOf, type AnalysisEvent, type TopicSuggestion } from "@/lib/research/topic-review";
import { EXTRA_ANALYSIS_PRICE, pixCharge } from "@/lib/pix";
import { sendMessage, telegramEnabled } from "@/lib/automation/telegram";
import type { ActionResult } from "@/lib/types";

// Análise do tema na área do cliente: 2 análises grátis por cliente em cada mês. Da 3ª em diante,
// cada análise custa R$ 53,20 no PIX; a OutBox confere e libera uma análise por pagamento.

export type ReviewState = {
  id: string;
  title: string;
  notes: string | null;
  suggestions: TopicSuggestion[];
  paymentPending: boolean;
  /** Análises grátis já usadas no mês (de FREE_ANALYSES). */
  freeUsed: number;
  /** Análises pagas liberadas para este tema e ainda não usadas. */
  paidLeft: number;
};

type Row = {
  id: string;
  client_id: string;
  title: string;
  notes: string | null;
  analyses: number;
  paid_credits: number;
  payment_pending: boolean;
  suggestions: TopicSuggestion[] | null;
  history: unknown[] | null;
  status: string;
};

const FIELDS = "id, client_id, title, notes, analyses, paid_credits, payment_pending, suggestions, history, status";

const toState = (r: Row, freeUsed: number): ReviewState => ({
  id: r.id,
  title: r.title,
  notes: r.notes,
  suggestions: Array.isArray(r.suggestions) ? r.suggestions : [],
  paymentPending: r.payment_pending,
  freeUsed,
  paidLeft: paidLeftOf(r),
});

const txidOf = (id: string) => `ANL${id.replace(/-/g, "").slice(0, 12).toUpperCase()}`;
const price = EXTRA_ANALYSIS_PRICE.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function loadOwn(id: string, clientId: string): Promise<Row | null> {
  const { data } = await db().from("topic_reviews").select(FIELDS).eq("id", id).eq("client_id", clientId).eq("status", "open").maybeSingle();
  return (data as Row | null) ?? null;
}

type AnalyzeResult = { ok: true; review: ReviewState } | { ok: false; message: string; blocked?: boolean; review?: ReviewState };

/**
 * Analisa o tema (novo ou o mesmo, reescrito). Usa a cota grátis do mês; acabou, usa uma análise paga
 * liberada para este tema; sem nenhuma, bloqueia e oferece o PIX.
 */
export async function analyzeTopic(input: { reviewId?: string | null; title: string; notes?: string }): Promise<AnalyzeResult> {
  // em "Ver como o cliente" a equipe pode testar: a análise fica no nome de quem testou e não gasta a cota do cliente
  const { account, company, preview } = await requireClient();
  const title = input.title.trim().replace(/\s+/g, " ").slice(0, 200);
  const notes = (input.notes ?? "").trim().slice(0, 1500) || null;
  if (title.length < 5) return { ok: false, message: "Escreva o tema do artigo em uma frase." };

  let row: Row | null = input.reviewId ? await loadOwn(input.reviewId, company.id) : null;
  if (!row) {
    const { data, error } = await db()
      .from("topic_reviews")
      .insert({ client_id: company.id, account_id: account.id, title, notes })
      .select(FIELDS)
      .single();
    if (error || !data) return { ok: false, message: "Não foi possível analisar agora. Tente de novo." };
    row = data as Row;
  }

  const freeUsed = await freeUsedThisMonth(company.id);
  const free = preview || freeUsed < FREE_ANALYSES;
  if (!free && paidLeftOf(row) <= 0) {
    return {
      ok: false,
      blocked: true,
      review: toState(row, freeUsed),
      message: `Você já usou as ${FREE_ANALYSES} análises gratuitas deste mês. Cada nova análise tem um custo extra de ${price}.`,
    };
  }

  let suggestions: TopicSuggestion[];
  try {
    suggestions = await analyzeTheme(company.id, title, notes);
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Não foi possível analisar agora. Tente de novo.", review: toState(row, freeUsed) };
  }
  if (!suggestions.length) return { ok: false, message: "A análise não trouxe sugestões. Envie o tema como está ou tente outra frase.", review: toState(row, freeUsed) };

  const event: AnalysisEvent = { at: new Date().toISOString(), free, ...(preview ? { preview: true } : {}), title, suggestions };
  const history = [...analysisEvents(row.history), event];
  // só conta se ninguém analisou ao mesmo tempo (dois cliques seguidos não gastam duas análises de uma vez)
  const { data: updated } = await db()
    .from("topic_reviews")
    .update({ title, notes, suggestions, history, analyses: row.analyses + 1, updated_at: event.at })
    .eq("id", row.id)
    .eq("analyses", row.analyses)
    .select(FIELDS)
    .maybeSingle();
  const after = await freeUsedThisMonth(company.id);
  if (!updated) {
    const again = await loadOwn(row.id, company.id);
    return again ? { ok: true, review: toState(again, after) } : { ok: false, message: "Não foi possível salvar a análise. Tente de novo." };
  }
  return { ok: true, review: toState(updated as Row, after) };
}

/** Manda para a fila o tema escolhido (uma das versões sugeridas ou o texto do cliente). */
export async function sendReviewedTopic(input: { reviewId: string; choice: number }): Promise<{ ok: boolean; message: string }> {
  const { account, company, preview } = await requireClient();
  if (preview) return { ok: false, message: PREVIEW_BLOCKED };
  const row = await loadOwn(input.reviewId, company.id);
  if (!row) return { ok: false, message: "Este tema já foi enviado ou a análise expirou. Comece de novo." };
  const picked = input.choice >= 0 ? row.suggestions?.[input.choice] : null;
  const title = picked?.title ?? row.title;
  const extra = picked ? `Busca principal escolhida na análise: ${picked.keyword}${picked.evidence ? ` (${picked.evidence})` : ""}` : null;
  const notes = [row.notes, extra].filter(Boolean).join("\n\n") || null;
  const { data: topic, error } = await db()
    .from("client_topics")
    .insert({ client_id: company.id, title: title.slice(0, 200), notes: notes?.slice(0, 1800) ?? null, source: "cliente", created_by: account.id })
    .select("id")
    .single();
  if (error || !topic) return { ok: false, message: "Não foi possível enviar o tema. Tente de novo." };
  await db().from("topic_reviews").update({ status: "sent", topic_id: topic.id, updated_at: new Date().toISOString() }).eq("id", row.id);
  revalidatePath("/cliente", "layout");
  revalidatePath("/automacao");
  revalidatePath("/", "layout");
  return { ok: true, message: "Tema enviado. Ele entrou na fila e vira artigo para você aprovar." };
}

/** Desiste da análise em andamento para começar outro tema (o que já foi analisado continua contado). */
export async function closeReview(reviewId: string): Promise<{ ok: boolean }> {
  const { account, company } = await requireClient();
  await db()
    .from("topic_reviews")
    .update({ status: "closed", updated_at: new Date().toISOString() })
    .eq("id", reviewId)
    .eq("client_id", company.id)
    .eq("account_id", account.id)
    .eq("status", "open");
  revalidatePath("/cliente/temas");
  return { ok: true };
}

export type PixInfo = { svg: string; payload: string; key: string; amount: string; txid: string };

/** PIX da análise extra (QR Code e copia e cola). */
export async function extraAnalysisPix(reviewId: string): Promise<{ ok: true; pix: PixInfo } | { ok: false; message: string }> {
  const { company } = await requireClient();
  const row = await loadOwn(reviewId, company.id);
  if (!row) return { ok: false, message: "Análise não encontrada." };
  const p = await pixCharge({ amount: EXTRA_ANALYSIS_PRICE, txid: txidOf(row.id), description: "Analise extra de tema" });
  return { ok: true, pix: { svg: p.svg, payload: p.payload, key: p.key, amount: price, txid: p.txid } };
}

/** O cliente avisa que pagou: a OutBox recebe no Telegram e libera no CMS depois de conferir. */
export async function confirmPixPaid(reviewId: string): Promise<{ ok: boolean; message: string }> {
  const { account, company, preview } = await requireClient();
  if (preview) return { ok: false, message: PREVIEW_BLOCKED };
  const row = await loadOwn(reviewId, company.id);
  if (!row) return { ok: false, message: "Análise não encontrada." };
  if (!row.payment_pending) {
    await db().from("topic_reviews").update({ payment_pending: true, payment_requested_at: new Date().toISOString() }).eq("id", row.id);
    try {
      const { data: house } = await db().from("clients").select("telegram_chat_id").ilike("name", "OutBox%").neq("status", "archived").limit(1).maybeSingle();
      const chat = (house as { telegram_chat_id: string | null } | null)?.telegram_chat_id;
      if (chat && telegramEnabled()) {
        const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        await sendMessage(
          chat,
          `💸 <b>PIX de análise extra</b>\n${esc(company.name)} (${esc(account.name || account.email)}) avisou que pagou ${price}.\nTema: “${esc(row.title)}”\nIdentificador no extrato: <b>${txidOf(row.id)}</b>\n\nConfira no banco e libere em ${env.appUrl}/area-do-cliente`,
        );
      }
    } catch (err) {
      console.error("[temas] aviso do PIX no Telegram:", err instanceof Error ? err.message : err);
    }
    revalidatePath("/area-do-cliente");
  }
  revalidatePath("/cliente/temas");
  return { ok: true, message: "Recebemos o seu aviso. Assim que a OutBox confirmar o PIX, a nova análise fica liberada aqui." };
}

/* ───────────── equipe ───────────── */

/** PIX conferido: libera 1 análise paga para o tema (vale uma única vez). */
export async function releaseExtraAnalysis(reviewId: string): Promise<ActionResult> {
  await requireAdmin();
  const { data } = await db().from("topic_reviews").select("paid_credits").eq("id", reviewId).maybeSingle();
  if (!data) return { ok: false, error: "Pedido não encontrado." };
  await db()
    .from("topic_reviews")
    .update({ paid_credits: (data as { paid_credits: number }).paid_credits + 1, payment_pending: false, updated_at: new Date().toISOString() })
    .eq("id", reviewId);
  revalidatePath("/area-do-cliente");
  revalidatePath("/cliente/temas");
  return { ok: true, message: "Análise extra liberada para o cliente" };
}

/** PIX não encontrado: tira o pedido da lista (o cliente pode avisar de novo). */
export async function declineExtraAnalysis(reviewId: string): Promise<ActionResult> {
  await requireAdmin();
  await db().from("topic_reviews").update({ payment_pending: false, updated_at: new Date().toISOString() }).eq("id", reviewId);
  revalidatePath("/area-do-cliente");
  revalidatePath("/cliente/temas");
  return { ok: true, message: "Pedido recusado" };
}
