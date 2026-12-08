import type { NextRequest } from "next/server";
import { db } from "@/lib/supabase/admin";
import { alertOwner, PROSPECT_COLUMNS, type ProspectRow } from "@/lib/prospect/cards";

// POST /api/v1/raio-x — sinais da página do Raio-X: {"code":"abc1234","t":"abriu" | "quero_corrigir" | "saiu"}.
// A abertura só conta depois que a mensagem foi enviada (antes disso é o Felipe olhando o cartão).
// Prévias de link (WhatsApp, Telegram) não rodam JavaScript, então não contam como abertura.

export const dynamic = "force-dynamic";

const KINDS = ["abriu", "quero_corrigir", "saiu"] as const;
type Kind = (typeof KINDS)[number];

export async function POST(req: NextRequest) {
  const raw = await req.text().catch(() => "");
  if (raw.length > 500) return Response.json({ ok: false }, { status: 413 });
  let body: { code?: unknown; t?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const code = typeof body.code === "string" ? body.code : "";
  const kind = body.t as Kind;
  if (!/^[a-z0-9]{5,12}$/.test(code) || !KINDS.includes(kind)) return Response.json({ ok: false }, { status: 400 });

  const { data } = await db().from("prospects").select(`${PROSPECT_COLUMNS}, sent_at, opened_at`).eq("code", code).maybeSingle();
  const p = data as (ProspectRow & { sent_at: string | null; opened_at: string | null }) | null;
  if (!p || !p.sent_at) return Response.json({ ok: true });

  if (kind === "abriu") {
    if (p.opened_at) return Response.json({ ok: true });
    await db().from("prospects").update({ opened_at: new Date().toISOString(), ...(p.status === "sent" ? { status: "opened" } : {}) }).eq("id", p.id);
    await db().from("prospect_events").insert({ prospect_id: p.id, kind });
    await alertOwner(p, "🔥 <b>Abriu o Raio-X agora.</b> É uma boa hora para chamar.");
  } else if (kind === "quero_corrigir") {
    await db().from("prospects").update({ next_followup_at: null }).eq("id", p.id);
    await db().from("prospect_events").insert({ prospect_id: p.id, kind });
    await alertOwner(p, "✅ <b>Tocou em \"Quero corrigir isso\".</b> A conversa deve chegar no WhatsApp da OutBox agora.");
  } else {
    if (p.status === "optout") return Response.json({ ok: true });
    await db().from("prospects").update({ status: "optout", next_followup_at: null }).eq("id", p.id);
    await db().from("prospect_events").insert({ prospect_id: p.id, kind });
    await alertOwner(p, "🚫 <b>Pediu para não receber mais mensagens</b> pelo Raio-X. Não entra mais na fila.");
  }
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
