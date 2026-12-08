import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/supabase/admin";
import { markSent } from "@/lib/prospect/garimpo";
import { PROSPECT_COLUMNS, raioXUrl, validSendToken, type ProspectRow } from "@/lib/prospect/cards";
import { messageFor } from "@/lib/prospect/messages";

// GET /raio-x/<código>/enviar?e=<etapa>&t=<assinatura> — botão "Enviar no WhatsApp" do cartão do Telegram.
// Marca a mensagem como enviada e abre o WhatsApp com o texto pronto. O Felipe só toca em enviar.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const stage = Number(req.nextUrl.searchParams.get("e") ?? "0");
  const token = req.nextUrl.searchParams.get("t") ?? "";
  if (!/^[a-z0-9]{5,12}$/.test(code) || ![0, 1, 2].includes(stage) || !validSendToken(code, stage, token)) {
    return new NextResponse("Link inválido.", { status: 404 });
  }
  const { data } = await db().from("prospects").select(PROSPECT_COLUMNS).eq("code", code).maybeSingle();
  const p = data as ProspectRow | null;
  if (!p || !p.whatsapp) return new NextResponse("Empresa não encontrada.", { status: 404 });
  if (p.status === "optout") return new NextResponse("Esta empresa pediu para não receber mensagens.", { status: 410 });

  await markSent(p.id, stage);
  const text = messageFor(p, stage, raioXUrl(p.code));
  return NextResponse.redirect(`https://wa.me/${p.whatsapp}?text=${encodeURIComponent(text)}`, 302);
}
