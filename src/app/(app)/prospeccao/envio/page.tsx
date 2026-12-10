import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { NICHES } from "@/lib/prospect/config";
import { brDay } from "@/lib/prospect/garimpo";
import { PROSPECT_COLUMNS, STAGE_LABEL, raioXUrl, sendUrl, type ProspectRow } from "@/lib/prospect/cards";
import { messageFor } from "@/lib/prospect/messages";
import { SendList, type SendItem } from "./send-list";

export const metadata: Metadata = { title: "Envio de hoje" };
export const dynamic = "force-dynamic";

// Bloco diário da prospecção (09/12/2026): as mensagens do dia numa tela só, para o Felipe tocar em Enviar uma por uma.

export default async function EnvioPage() {
  await requireUser();
  const today = brDay();
  const { data, error } = await db()
    .from("prospects")
    .select(`${PROSPECT_COLUMNS}, queued_for, sent_at`)
    .gte("queued_for", `${today}T00:00:00-03:00`)
    .lte("queued_for", `${today}T23:59:59-03:00`)
    .order("queued_for");
  const rows = (data ?? []) as (ProspectRow & { queued_for: string; sent_at: string | null })[];
  const now = new Date();
  const items: SendItem[] = rows.map((p) => {
    const done = p.status !== "queued";
    return {
      id: p.id,
      name: p.name,
      where: `${NICHES[p.niche]?.label ?? p.niche} em ${p.city}`,
      stage: STAGE_LABEL[p.stage] ?? STAGE_LABEL[0],
      followup: p.stage > 0,
      state: p.status === "queued" ? "todo" : p.status === "skipped" ? "skipped" : p.status === "optout" ? "optout" : "sent",
      message: done ? "" : messageFor(p, p.stage, raioXUrl(p.code), now),
      send: p.whatsapp && !done ? sendUrl(p) : null,
      raioX: `${raioXUrl(p.code)}?equipe=1`,
    };
  });

  return (
    <div className="mx-auto max-w-xl">
      <Link href="/prospeccao" className="text-[15px] text-muted hover:text-ink">
        Prospecção
      </Link>
      <h1 className="mt-1 text-[34px] font-bold leading-tight tracking-tight text-ink">Envio de hoje</h1>
      {error ? (
        <p className="mt-4 rounded-[var(--radius-control)] bg-warn-soft px-4 py-3 text-sm text-warn">Não deu para ler a fila agora. Puxe a tela para atualizar.</p>
      ) : items.length ? (
        <SendList key={items.map((i) => i.state[0]).join("")} items={items} />
      ) : (
        <p className="mt-4 text-[17px] text-muted">Nada para enviar hoje. A fila é montada às 6h dos dias úteis e fica pronta às 8h30.</p>
      )}
    </div>
  );
}
