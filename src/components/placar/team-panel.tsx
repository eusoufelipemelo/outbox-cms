"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CopyField } from "@/components/ui/copy-field";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { registerBefore, saveBusinessNumbers } from "@/lib/placar/actions";
import { KIND_LABEL, SOURCE_LABEL, type Placar } from "@/lib/placar/types";
import type { ActionResult } from "@/lib/types";

const nf = new Intl.NumberFormat("pt-BR");
const df = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });
const fmt = (v: number | null | undefined) => (v === null || v === undefined ? "—" : nf.format(v));

function useToast(state: ActionResult | null) {
  useEffect(() => {
    if (!state) return;
    if (state.ok) toast.success(state.message ?? "Salvo");
    else toast.error(state.error);
  }, [state]);
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-0.5 text-[22px] leading-tight font-semibold tabular-nums text-ink">{value}</p>
      {hint ? <p className="mt-0.5 text-[12.5px] text-muted">{hint}</p> : null}
    </div>
  );
}

export function PlacarTeamPanel({ clientId, placar, snippets }: { clientId: string; placar: Placar; snippets: { site: string; code: string }[] }) {
  const [bizState, bizAction, bizPending] = useActionState(saveBusinessNumbers.bind(null, clientId), null);
  const [beforeState, beforeAction, beforePending] = useActionState(registerBefore.bind(null, clientId), null);
  useToast(bizState);
  useToast(beforeState);

  const b = placar.business;
  const bm = placar.before?.metrics ?? {};
  const bizErr = bizState && !bizState.ok ? bizState.fieldErrors : undefined;
  const befErr = beforeState && !beforeState.ok ? beforeState.fieldErrors : undefined;

  return (
    <Panel
      title="Placar de Presença no Google"
      description="Nota, visitas vindas do Google e contatos pelo site. O cliente vê o mesmo placar na área dele."
    >
      {!placar.ready ? (
        <p className="rounded-[14px] bg-sunken px-4 py-3 text-[14px] text-ink">O banco ainda não tem as tabelas do placar. Rode a migração 023 no Supabase.</p>
      ) : null}

      <div className="space-y-6">
        <div className="flex items-start gap-3">
          <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full ${placar.installed ? "bg-ok" : "bg-line-strong"}`} />
          <p className="text-[14px] text-ink">
            {placar.installed
              ? `Ligado no site${placar.firstSignalAt ? ` desde ${df.format(new Date(`${placar.firstSignalAt}T12:00:00-03:00`))}` : ""}. Os contatos e as visitas estão contando.`
              : "Ainda não ligado no site. Cole o código abaixo no <head> de todas as páginas e publique o site."}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
          <Stat label="Nota de presença" value={placar.score.value !== null ? `${placar.score.value}/100` : "—"} hint={placar.score.at ? `Diagnóstico de ${df.format(new Date(placar.score.at))}` : "Rode um diagnóstico ligado a este cliente"} />
          <Stat label="Visitas do Google e IAs" value={fmt(placar.visits.fromGoogle.value)} hint={`de ${fmt(placar.visits.value)} ${placar.visits.value === 1 ? "visita" : "visitas"} no total`} />
          <Stat
            label="Contatos pelo site"
            value={fmt(placar.contacts.value)}
            hint={placar.contacts.byKind.length ? placar.contacts.byKind.map((k) => `${k.value} ${KIND_LABEL[k.kind].toLowerCase()}`).join(", ") : undefined}
          />
          <Stat
            label="Aparições no Google"
            value={placar.search ? fmt(placar.search.impressions) : "—"}
            hint={placar.search ? `${fmt(placar.search.clicks)} cliques, 28 dias` : "Site fora do Search Console"}
          />
        </div>
        <p className="-mt-2 text-[12.5px] text-muted">Últimos {placar.days} dias. Leituras dos artigos no período: {fmt(placar.reads.value)}.</p>

        {placar.visits.bySource.length ? (
          <div>
            <p className="text-[13px] font-medium text-ink">De onde vieram as visitas</p>
            <ul className="mt-2 grid gap-1 text-[13.5px] sm:grid-cols-2">
              {placar.visits.bySource.map((s) => (
                <li key={s.source} className="flex justify-between gap-3 border-b border-line py-1">
                  <span className="text-muted">{SOURCE_LABEL[s.source]}</span>
                  <span className="tabular-nums text-ink">{fmt(s.value)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <details className="group border-t border-line pt-4">
          <summary className="cursor-pointer list-none text-[14.5px] font-medium text-ink">Código para o site</summary>
          <div className="mt-3 space-y-3">
            <p className="text-[13.5px] text-muted">
              Vai no &lt;head&gt; de todas as páginas. Não pesa no PageSpeed: só envia depois que a página termina de carregar. Botões que abrem o WhatsApp sem link podem chamar
              <code className="mx-1 rounded bg-sunken px-1">window.outboxContato(&quot;whatsapp&quot;)</code>.
            </p>
            {snippets.length ? (
              snippets.map((s) => (
                <div key={s.site}>
                  <p className="mb-1 text-[13px] text-muted">{s.site}</p>
                  <CopyField value={s.code} multiline />
                </div>
              ))
            ) : (
              <p className="text-[13.5px] text-muted">Cadastre o site do cliente para gerar o código.</p>
            )}
          </div>
        </details>

        <details className="group border-t border-line pt-4" open={b.avgTicket === null}>
          <summary className="cursor-pointer list-none text-[14.5px] font-medium text-ink">Números do negócio</summary>
          <form action={bizAction} className="mt-3 space-y-4">
            <p className="text-[13.5px] text-muted">Com estes três números o placar faz a conta do retorno. Pergunte ao cliente; não precisa ser exato.</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Valor médio de uma venda (R$)" htmlFor="avg_ticket" error={bizErr?.avg_ticket}>
                <Input id="avg_ticket" name="avg_ticket" inputMode="decimal" defaultValue={b.avgTicket ?? ""} placeholder="4.500" />
              </Field>
              <Field label="Margem de lucro (%)" htmlFor="margin_pct" error={bizErr?.margin_pct}>
                <Input id="margin_pct" name="margin_pct" inputMode="decimal" defaultValue={b.marginPct ?? ""} placeholder="30" />
              </Field>
              <Field label="De cada 10 que chamam, quantos compram?" htmlFor="close_rate" error={bizErr?.close_rate}>
                <Input id="close_rate" name="close_rate" inputMode="decimal" defaultValue={b.closeRate !== null ? b.closeRate / 10 : ""} placeholder="3" />
              </Field>
            </div>
            <Button type="submit" variant="secondary" loading={bizPending}>
              Salvar números
            </Button>
          </form>
        </details>

        <details className="group border-t border-line pt-4" open={!placar.before}>
          <summary className="cursor-pointer list-none text-[14.5px] font-medium text-ink">
            {placar.before ? `O antes, registrado em ${df.format(new Date(placar.before.takenAt))}` : "Registrar o antes"}
          </summary>
          <form action={beforeAction} className="mt-3 space-y-4">
            <p className="text-[13.5px] text-muted">
              Guarda a foto de hoje: a nota, as visitas, os contatos e as aparições no Google. Copie também os números do Perfil da Empresa (Google Empresas → Desempenho, últimos 30 dias), porque a API do Google ainda não foi liberada.
            </p>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Field label="Visualizações do perfil" htmlFor="gbpViews" error={befErr?.gbpViews}>
                <Input id="gbpViews" name="gbpViews" inputMode="numeric" defaultValue={bm.gbpViews ?? ""} />
              </Field>
              <Field label="Ligações" htmlFor="gbpCalls" error={befErr?.gbpCalls}>
                <Input id="gbpCalls" name="gbpCalls" inputMode="numeric" defaultValue={bm.gbpCalls ?? ""} />
              </Field>
              <Field label="Pedidos de rota" htmlFor="gbpRoutes" error={befErr?.gbpRoutes}>
                <Input id="gbpRoutes" name="gbpRoutes" inputMode="numeric" defaultValue={bm.gbpRoutes ?? ""} />
              </Field>
              <Field label="Cliques no site" htmlFor="gbpWebsite" error={befErr?.gbpWebsite}>
                <Input id="gbpWebsite" name="gbpWebsite" inputMode="numeric" defaultValue={bm.gbpWebsite ?? ""} />
              </Field>
              <Field label="Avaliações" htmlFor="gbpReviews" error={befErr?.gbpReviews}>
                <Input id="gbpReviews" name="gbpReviews" inputMode="numeric" defaultValue={bm.gbpReviews ?? ""} />
              </Field>
              <Field label="Nota média" htmlFor="gbpRating" error={befErr?.gbpRating}>
                <Input id="gbpRating" name="gbpRating" inputMode="decimal" defaultValue={bm.gbpRating ?? ""} placeholder="4,8" />
              </Field>
            </div>
            <Field label="Observação (opcional)" htmlFor="notes">
              <Textarea id="notes" name="notes" rows={2} defaultValue={placar.before?.notes ?? ""} placeholder="Ex.: perfil sem fotos e sem horário" />
            </Field>
            {placar.before ? (
              <p className="text-[13px] text-muted">
                Registrado: nota {fmt(placar.before.score)}, {fmt(bm.visitsFromGoogle)} visitas do Google, {fmt(bm.contacts)} contatos, {fmt(bm.impressions)} aparições.
              </p>
            ) : null}
            <Button type="submit" variant={placar.before ? "secondary" : "primary"} loading={beforePending} disabled={!placar.ready}>
              {placar.before ? "Atualizar o antes" : "Registrar o antes"}
            </Button>
          </form>
        </details>
      </div>
    </Panel>
  );
}
