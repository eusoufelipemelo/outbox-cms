import "server-only";
import { db } from "@/lib/supabase/admin";
import { sendMediaGroup, sendMessage, telegramEnabled } from "@/lib/automation/telegram";

/**
 * Prévia do programa diário no Telegram (janela de veto).
 *
 * O post só pode sair sozinho depois que a prévia chegou: `telegram_message_id` preenchido é a
 * prova da entrega. Em 21/12/2026 o envio falhou ("fetch failed") e o post foi ao ar sem ninguém ver.
 */

/** Tempo mínimo para cancelar quando a prévia chega atrasada. */
export const MIN_VETO_MINUTES = 30;
/** Depois disso sem conseguir entregar a prévia, o post do dia vira rascunho em vez de sair fora de hora. */
export const GIVE_UP_MINUTES = 4 * 60;
/** Liberado à mão no CMS ("Manter horário"): não depende da prévia. */
export const RELEASED_BY_HAND = 0;

const WAITING = "Esperando a prévia chegar no Telegram.";

type Row = { id: string; slides: { url: string; title?: string }[]; scheduled_at: string; error: string | null };

/** Horário de publicação depois da entrega: o combinado, ou mais tarde se a prévia atrasou. */
export function releaseTime(scheduledAt: Date, deliveredAt: Date): Date {
  return new Date(Math.max(scheduledAt.getTime(), deliveredAt.getTime() + MIN_VETO_MINUTES * 60_000));
}

const hhmm = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** Já existe post do programa para este horário? Conta o que atrasou e o que foi cancelado no Telegram. */
export async function hasShowPost(slot: Date, opens: Date): Promise<boolean> {
  const until = new Date(slot.getTime() + 12 * 3_600_000);
  const [scheduled, previewed] = await Promise.all([
    db().from("ig_posts").select("id").eq("source", "show").gte("scheduled_at", slot.toISOString()).lt("scheduled_at", until.toISOString()).limit(1),
    db().from("ig_posts").select("id").eq("source", "show").gte("created_at", opens.toISOString()).gt("telegram_message_id", RELEASED_BY_HAND).limit(1),
  ]);
  // sem resposta do banco não dá para saber: melhor não gerar outro
  if (scheduled.error || previewed.error) throw new Error("Não foi possível conferir se o post de hoje já existe.");
  return Boolean(scheduled.data?.length || previewed.data?.length);
}

/** Manda (ou manda de novo) a prévia dos posts agendados que ainda não chegaram no Telegram. */
export async function deliverPreviews(chatId: string | null, clock: () => Date = () => new Date()): Promise<number> {
  const { data, error } = await db()
    .from("ig_posts")
    .select("id, slides, scheduled_at, error")
    .eq("source", "show")
    .eq("status", "awaiting")
    .is("telegram_message_id", null)
    .not("scheduled_at", "is", null)
    .limit(2);
  if (error) throw new Error("Não foi possível ler os posts que esperam a prévia.");

  let sent = 0;
  for (const row of (data ?? []) as Row[]) {
    const planned = new Date(row.scheduled_at);
    if (clock().getTime() > planned.getTime() + GIVE_UP_MINUTES * 60_000) {
      await db()
        .from("ig_posts")
        .update({ status: "draft", scheduled_at: null, error: "A prévia não chegou no Telegram a tempo. O post não foi publicado e ficou como rascunho." })
        .eq("id", row.id)
        .eq("status", "awaiting");
      console.warn(`[programa] ${row.id}: prévia não entregue, virou rascunho`);
      if (chatId && telegramEnabled()) {
        await sendMessage(chatId, "⚠️ O post do programa de hoje NÃO saiu: a prévia não chegou aqui a tempo. Ele ficou como rascunho no CMS, em Instagram.").catch(() => null);
      }
      continue;
    }
    try {
      if (!chatId || !telegramEnabled()) throw new Error("Telegram não conectado");
      await sendMediaGroup(chatId, row.slides.map((s) => s.url).slice(0, 10));
      const at = releaseTime(planned, clock());
      const name = (row.slides[0]?.title ?? "").split(":")[0].replace(/[<>&]/g, "").trim() || "O programa";
      const msg = await sendMessage(
        chatId,
        `<b>${name}</b> de hoje vai ao ar às ${hhmm(at)} sozinho.${at > planned ? " A prévia atrasou, então o horário mudou para você ter tempo de ver." : ""}\n\nSe quiser barrar, toque em Cancelar até lá. Se estiver tudo certo, não precisa fazer nada.`,
        [
          [
            { text: "🚫 Cancelar este post", callback_data: `showno:${row.id}` },
            { text: "✅ Publicar agora", callback_data: `igok:${row.id}` },
          ],
        ],
      );
      // o horário muda antes da liberação: o ciclo de 60 s não pode pegar o post no meio
      const moved = await db().from("ig_posts").update({ scheduled_at: at.toISOString(), error: row.error === WAITING ? null : row.error }).eq("id", row.id).eq("status", "awaiting");
      if (moved.error) throw new Error("prévia enviada, mas o horário não foi salvo");
      const freed = await db().from("ig_posts").update({ telegram_message_id: msg.message_id }).eq("id", row.id);
      if (freed.error) throw new Error("prévia enviada, mas a liberação não foi salva");
      sent++;
    } catch (err) {
      console.error(`[programa] prévia de ${row.id} não chegou, tento de novo em 5 min:`, err instanceof Error ? err.message : err);
      if (!row.error) await db().from("ig_posts").update({ error: WAITING }).eq("id", row.id).eq("status", "awaiting");
    }
  }
  return sent;
}
