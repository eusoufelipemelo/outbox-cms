import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/panel";
import { Badge } from "@/components/ui/badge";
import { NICHES, dailyTarget, type Niche } from "@/lib/prospect/config";
import { brDay } from "@/lib/prospect/garimpo";
import { raioXUrl } from "@/lib/prospect/cards";
import { RaioXForm } from "./raio-x-form";

export const metadata: Metadata = { title: "Prospecção" };
export const dynamic = "force-dynamic";

// Contatos do dia da prospecção pelo WhatsApp: a fila de hoje, quem abriu o Raio-X, quem respondeu.

type Row = {
  id: string;
  code: string;
  name: string;
  niche: Niche;
  city: string;
  score: number;
  status: string;
  stage: number;
  queued_for: string | null;
  sent_at: string | null;
  opened_at: string | null;
  replied_at: string | null;
};

const STATUS: Record<string, { label: string; tone: "neutral" | "ok" | "warn" | "danger" | "info" | "brand" }> = {
  new: { label: "Na reserva", tone: "neutral" },
  queued: { label: "Na fila", tone: "info" },
  sent: { label: "Mensagem enviada", tone: "neutral" },
  opened: { label: "Abriu o Raio-X", tone: "warn" },
  replied: { label: "Respondeu", tone: "ok" },
  client: { label: "Virou cliente", tone: "brand" },
  skipped: { label: "Pulada", tone: "neutral" },
  optout: { label: "Não quer contato", tone: "danger" },
};

const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "");
const dia = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }) : "");

export default async function ProspeccaoPage() {
  await requireUser();
  const today = brDay();
  const start = `${today}T00:00:00-03:00`;
  const end = `${today}T23:59:59-03:00`;

  const [{ data: queue, error }, { data: events }, { data: hot }, { count: reserve }, { count: total }] = await Promise.all([
    db().from("prospects").select("id, code, name, niche, city, score, status, stage, queued_for, sent_at, opened_at, replied_at").gte("queued_for", start).lte("queued_for", end).order("queued_for"),
    db().from("prospect_events").select("kind").gte("at", start).limit(5000),
    db()
      .from("prospects")
      .select("id, code, name, niche, city, score, status, stage, queued_for, sent_at, opened_at, replied_at")
      .in("status", ["opened", "replied"])
      .order("opened_at", { ascending: false, nullsFirst: false })
      .limit(30),
    db().from("prospects").select("id", { count: "exact", head: true }).eq("status", "new"),
    db().from("prospects").select("id", { count: "exact", head: true }),
  ]);

  if (error) {
    return (
      <>
        <PageHeader title="Prospecção" description="Empresas do dia, Raio-X e quem abriu ou respondeu." />
        <p className="rounded-[var(--radius-control)] bg-warn-soft px-4 py-3 text-sm text-warn">A prospecção ainda não foi ativada no banco (migração 025).</p>
      </>
    );
  }

  const count = (k: string) => ((events ?? []) as { kind: string }[]).filter((e) => e.kind === k).length;
  const stats = [
    { label: "Mensagens hoje", value: `${(queue ?? []).length} de ${dailyTarget(today)}` },
    { label: "Mensagens enviadas", value: count("enviado") },
    { label: "Abriram o Raio-X", value: count("abriu") },
    { label: "Quero corrigir", value: count("quero_corrigir") },
    { label: "Responderam", value: count("respondeu") },
  ];

  const list = (rows: Row[], when: (r: Row) => string) => (
    <ul className="mt-3 divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
      {rows.map((r) => {
        const st = STATUS[r.status] ?? STATUS.new;
        return (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
            <span className="w-12 text-sm tabular-nums text-muted">{when(r)}</span>
            <span className="min-w-0 flex-1">
              <a href={`${raioXUrl(r.code)}?equipe=1`} target="_blank" rel="noopener" className="block truncate font-semibold text-ink hover:underline">
                {r.name}
              </a>
              <span className="block text-sm text-muted">
                {NICHES[r.niche]?.label ?? r.niche} em {r.city}. Nota {r.score}.{r.stage ? ` Retorno ${r.stage}.` : ""}
              </span>
            </span>
            <Badge tone={st.tone}>{st.label}</Badge>
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <PageHeader
        title="Prospecção"
        description="Todo dia útil o CMS busca no Google Maps dentistas, médicos, nutricionistas, lojas de planejados e experts (advogados, psicólogos, consultores e mentores) da região da OutBox com o perfil fraco, em rodízio de cidades, e monta o Raio-X de cada um. Às 8h30 chega um aviso no Telegram com o envio do dia: você só toca em Enviar em cada mensagem."
      />

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label} className="rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3">
            <dt className="text-sm text-muted">{s.label}</dt>
            <dd className="mt-1 text-[22px] font-bold tabular-nums text-ink">{s.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-muted">
        {reserve ?? 0} empresas na reserva para os próximos dias. {total ?? 0} encontradas até agora.
      </p>

      <section className="mt-10">
        <h2 className="text-[17px] font-semibold text-ink">Raio-X de uma empresa específica</h2>
        <p className="mt-1 text-sm text-muted">Para cliente antigo, indicação ou quem pediu: gera o link para você mandar na sua própria mensagem.</p>
        <RaioXForm />
      </section>

      <section className="mt-10">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[17px] font-semibold text-ink">Fila de hoje</h2>
          <a href="/prospeccao/envio" className="text-[15px] font-semibold text-ink underline underline-offset-4">
            Abrir o envio de hoje
          </a>
        </div>
        {(queue ?? []).length ? (
          list(queue as Row[], (r) => hora(r.queued_for))
        ) : (
          <p className="mt-3 text-sm text-muted">A fila de hoje ainda não foi montada. Ela sai às 6h dos dias úteis e fica pronta para envio às 8h30.</p>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-[17px] font-semibold text-ink">Abriram o Raio-X ou responderam</h2>
        {(hot ?? []).length ? (
          list(hot as Row[], (r) => dia(r.replied_at ?? r.opened_at))
        ) : (
          <p className="mt-3 text-sm text-muted">Quando alguém abrir o Raio-X, aparece aqui e você recebe um aviso no Telegram na mesma hora.</p>
        )}
      </section>
    </>
  );
}
