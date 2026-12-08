import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { answerCallback, editMessageText, sendMessage } from "@/lib/automation/telegram";
import { approveRun, attachFeedback, requestChanges } from "@/lib/automation/approval";
import { loadSettings } from "@/lib/settings";
import { publishIgPost } from "@/lib/instagram/compose";

// Webhook do bot do Telegram: conecta a conversa do cliente e recebe aprovação/ajustes.
// Autenticação: cabeçalho x-telegram-bot-api-secret-token = TELEGRAM_WEBHOOK_SECRET.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Update = {
  message?: { chat: { id: number }; text?: string; from?: { first_name?: string } };
  callback_query?: { id: string; data?: string; message?: { chat: { id: number }; message_id: number }; from?: { first_name?: string } };
};

function authorized(req: Request): boolean {
  const secret = env.telegramWebhookSecret;
  if (!secret) return false;
  const sent = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  const a = Buffer.from(sent);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function link(chatId: string, code: string): Promise<string> {
  const { data } = await db().from("clients").select("id, name").eq("telegram_link_code", code).maybeSingle();
  if (!data) return "Não encontrei esse código. Peça um novo link para a equipe da OutBox.";
  const client = data as { id: string; name: string };
  await db().from("clients").update({ telegram_chat_id: chatId }).eq("id", client.id);
  return `Pronto! Esta conversa agora recebe os conteúdos de <b>${client.name}</b> para aprovação.\n\nA cada novo artigo ou post, você recebe aqui o rascunho. É só tocar em Aprovar e publicar ou em Pedir ajustes.`;
}

export async function POST(req: Request) {
  await loadSettings();
  if (!authorized(req)) return Response.json({ error: "não autorizado" }, { status: 401 });
  const update = (await req.json().catch(() => null)) as Update | null;
  if (!update) return Response.json({ ok: true });

  try {
    if (update.callback_query) {
      const q = update.callback_query;
      const [action, runId] = (q.data ?? "").split(":");
      const chatId = q.message ? String(q.message.chat.id) : null;
      if (action === "ok" && runId) {
        const result = await approveRun(runId);
        await answerCallback(q.id, result.ok ? "Publicando…" : result.message);
        if (chatId && q.message) {
          await editMessageText(
            chatId,
            q.message.message_id,
            result.ok
              ? `✅ <b>Aprovado.</b> O artigo "${result.title ?? ""}" está indo para o ar agora.`
              : `⚠️ ${result.message}`,
          );
        }
      } else if (action === "igok" && runId) {
        const result = await publishIgPost(runId);
        await answerCallback(q.id, result.ok ? "Publicando…" : result.message);
        if (chatId && q.message) {
          await editMessageText(chatId, q.message.message_id, result.ok ? "✅ <b>Aprovado.</b> O post já está no Instagram." : `⚠️ ${result.message}`);
        }
      } else if (action === "showno" && runId) {
        // janela de veto do programa diário: cancela antes do horário (fica como rascunho no CMS)
        const { data: canceled } = await db().from("ig_posts").update({ status: "draft", scheduled_at: null }).eq("id", runId).eq("status", "awaiting").select("id");
        await answerCallback(q.id, canceled?.length ? "Cancelado" : "Este post já saiu ou já foi cancelado.");
        if (chatId && q.message) {
          await editMessageText(
            chatId,
            q.message.message_id,
            canceled?.length ? "🚫 <b>Cancelado.</b> O post de hoje não vai ao ar. Ele ficou como rascunho no CMS, em Instagram." : "Este post já foi publicado ou cancelado.",
          );
        }
      } else if (action === "igno" && runId) {
        await db().from("ig_posts").update({ status: "changes" }).eq("id", runId).neq("status", "published");
        await answerCallback(q.id, "Certo!");
        if (chatId) await sendMessage(chatId, "Escreva aqui o que você quer mudar neste post. A equipe da OutBox recebe o recado e ajusta.");
      } else if (action === "no" && runId) {
        await requestChanges(runId);
        await answerCallback(q.id, "Certo!");
        if (chatId) await sendMessage(chatId, "Escreva aqui o que você quer mudar neste artigo. A equipe da OutBox recebe o recado e ajusta.");
      } else if ((action === "pxr" || action === "pxs" || action === "pxo") && runId) {
        // cartões da prospecção: respondeu, pular ou não contatar mais
        const patch =
          action === "pxr"
            ? { status: "replied", replied_at: new Date().toISOString(), next_followup_at: null }
            : action === "pxs"
              ? { status: "skipped", next_followup_at: null }
              : { status: "optout", next_followup_at: null };
        const kind = action === "pxr" ? "respondeu" : action === "pxs" ? "pulado" : "saiu";
        const { data: row } = await db().from("prospects").update(patch).eq("id", runId).select("name").maybeSingle();
        if (row) await db().from("prospect_events").insert({ prospect_id: runId, kind });
        const label = action === "pxr" ? "💬 Respondeu. Os retornos automáticos param aqui." : action === "pxs" ? "⏭ Pulado." : "🚫 Não entra mais na prospecção.";
        await answerCallback(q.id, row ? label.replace(/^\S+ /, "") : "Empresa não encontrada.");
        if (chatId && q.message && row) await editMessageText(chatId, q.message.message_id, `${label}\n<b>${(row as { name: string }).name.replace(/[<>&]/g, "")}</b>`);
      } else {
        await answerCallback(q.id, "Não entendi esse botão.");
      }
      return Response.json({ ok: true });
    }

    const msg = update.message;
    if (msg?.text) {
      const chatId = String(msg.chat.id);
      const start = msg.text.match(/^\/start\s+(\S+)/);
      if (start) {
        await sendMessage(chatId, await link(chatId, start[1]));
      } else if (msg.text.startsWith("/start")) {
        await sendMessage(chatId, "Olá! Abra o link de conexão que a equipe da OutBox enviou para ligar esta conversa à sua empresa.");
      } else if (msg.text.startsWith("/")) {
        await sendMessage(chatId, "Por aqui você só aprova ou pede ajustes nos artigos. Toque nos botões da mensagem do artigo.");
      } else {
        const result = await attachFeedback(chatId, msg.text);
        await sendMessage(
          chatId,
          result.ok
            ? `Recado anotado${result.title ? ` sobre "${result.title}"` : ""}. A equipe da OutBox vai ajustar e mandar de novo.`
            : "Recebi sua mensagem. Para pedir ajustes num artigo, toque em Pedir ajustes na mensagem dele.",
        );
      }
    }
  } catch (err) {
    console.error("[telegram] webhook:", err instanceof Error ? err.message : err);
  }
  return Response.json({ ok: true });
}
