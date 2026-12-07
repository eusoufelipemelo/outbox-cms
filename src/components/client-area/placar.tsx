import type { ReactNode } from "react";
import { KIND_LABEL, type Count, type Placar } from "@/lib/placar/types";

// Placar de Presença no Google na área do cliente.
// Abre com uma frase em português simples (os números dentro dela) e mostra o caminho
// Pronto → Visto → Chamado, cada etapa com o "antes" ao lado do "agora".

const nf = new Intl.NumberFormat("pt-BR");
const df = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many;
}

function Num({ children }: { children: ReactNode }) {
  return <span className="font-bold tabular-nums">{children}</span>;
}

/** Variação contra o período anterior, só quando há base para comparar. */
function Delta({ count, days }: { count: Count; days: number }) {
  if (count.previous < 5 || count.value === count.previous) return null;
  const pct = Math.round(((count.value - count.previous) / count.previous) * 100);
  const up = pct > 0;
  return (
    <p className={`mt-1 text-[13px] ${up ? "text-ok" : "text-muted"}`}>
      {up ? "+" : ""}
      {pct}% sobre os {days} dias anteriores
    </p>
  );
}

/** Duas barras finas: antes (cinza) e agora (tinta). Escala própria de cada etapa. */
function Bars({ before, now, max }: { before: number | null; now: number; max?: number }) {
  const top = max ?? Math.max(now, before ?? 0, 1);
  const w = (v: number) => `${Math.max(2, Math.min(100, (v / top) * 100))}%`;
  return (
    <div className="mt-3 space-y-1.5" aria-hidden>
      {before !== null ? (
        <div className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-[12.5px] text-muted">Antes</span>
          <span className="h-1.5 flex-1 rounded-full bg-sunken">
            <span className="block h-full rounded-full bg-line-strong" style={{ width: w(before) }} />
          </span>
          <span className="w-12 shrink-0 text-right text-[12.5px] tabular-nums text-muted">{nf.format(before)}</span>
        </div>
      ) : null}
      <div className="flex items-center gap-3">
        <span className="w-12 shrink-0 text-[12.5px] text-ink">Agora</span>
        <span className="h-1.5 flex-1 rounded-full bg-sunken">
          <span className={`block h-full rounded-full ${before !== null && now > before ? "bg-ok" : "bg-ink"}`} style={{ width: w(now) }} />
        </span>
        <span className="w-12 shrink-0 text-right text-[12.5px] font-semibold tabular-nums text-ink">{nf.format(now)}</span>
      </div>
    </div>
  );
}

function Stage({ step, title, value, unit, children, last }: { step: string; title: string; value: ReactNode; unit?: string; children: ReactNode; last?: boolean }) {
  return (
    <li className="relative grid grid-cols-[18px_1fr] gap-x-4 sm:grid-cols-[18px_96px_1fr]">
      {/* trilho que liga as etapas */}
      <span aria-hidden className="relative flex justify-center">
        <span className="relative z-10 mt-[7px] size-[11px] rounded-full border-2 border-ink bg-surface" />
        {last ? null : <span className="absolute top-[18px] bottom-[-28px] w-px bg-line-strong" />}
      </span>
      <span className="hidden pt-[3px] text-[14px] text-muted sm:block">{step}</span>
      <div className="min-w-0 pb-7">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h3 className="text-[16px] font-semibold text-ink">
            <span className="text-muted sm:hidden">{step}: </span>
            {title}
          </h3>
          <p className="text-[28px] leading-none font-bold tabular-nums text-ink">
            {value}
            {unit ? <span className="ml-0.5 text-[15px] font-medium text-muted">{unit}</span> : null}
          </p>
        </div>
        {children}
      </div>
    </li>
  );
}

export function PlacarSection({ placar }: { placar: Placar }) {
  const { days, installed, reads, visits, contacts, search, score, before } = placar;
  const hasSomething = installed || score.value !== null || reads.value > 0 || search !== null;
  if (!hasSomething) return null;

  const google = visits.fromGoogle.value;
  const kinds = contacts.byKind.map((k) => `${nf.format(k.value)} ${KIND_LABEL[k.kind].toLowerCase()}`).join(", ");

  // A frase do topo: o que aconteceu, em palavras de dono de negócio.
  let sentence: ReactNode;
  if (installed && (google > 0 || contacts.value > 0)) {
    sentence = (
      <>
        Nos últimos {days} dias, <Num>{nf.format(google)}</Num> {plural(google, "pessoa chegou", "pessoas chegaram")} ao seu site pelo Google ou por uma IA
        {contacts.value > 0 ? (
          <>
            {" "}e <Num>{nf.format(contacts.value)}</Num> {plural(contacts.value, "chamou", "chamaram")} você pelo site.
          </>
        ) : (
          "."
        )}
      </>
    );
  } else if (search && search.impressions > 0) {
    sentence = (
      <>
        Nos últimos 28 dias, a sua empresa apareceu <Num>{nf.format(search.impressions)}</Num> vezes em buscas do Google.
      </>
    );
  } else if (reads.value > 0) {
    sentence = (
      <>
        Nos últimos {days} dias, os seus artigos foram lidos <Num>{nf.format(reads.value)}</Num> {plural(reads.value, "vez", "vezes")}.
      </>
    );
  } else {
    sentence = <>O seu placar está pronto para começar a contar.</>;
  }

  const visBefore = before?.metrics.visitsFromGoogle ?? null;
  const contactsBefore = before && (before.metrics.contacts ?? 0) > 0 ? (before.metrics.contacts ?? null) : null;

  return (
    <section aria-labelledby="placar" className="rounded-[var(--radius-panel)] border border-line bg-surface px-5 pt-6 pb-1 sm:px-8 sm:pt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="placar" className="text-[15px] font-semibold text-ink">
          Placar de Presença no Google
        </h2>
        <p className="text-[13px] text-muted">
          {before ? `Comparado com ${df.format(new Date(before.takenAt))}, quando a OutBox começou a medir` : null}
        </p>
      </div>

      <p className="display mt-4 max-w-[30ch] text-[23px] leading-[1.2] [text-wrap:balance] sm:text-[28px]">{sentence}</p>

      <ol className="mt-8">
        <Stage
          step="Pronto"
          title="Nota de presença"
          value={score.value !== null ? score.value : "—"}
          unit={score.value !== null ? "/100" : undefined}
        >
          <p className="mt-1 text-[14px] text-muted">
            {score.value !== null
              ? "O que já está certo no site, no Perfil da Empresa no Google e no conteúdo."
              : "A OutBox calcula a nota na próxima análise do seu site e do seu Perfil no Google."}
          </p>
          {score.value !== null ? <Bars before={before?.score ?? null} now={score.value} max={100} /> : null}
        </Stage>

        <Stage step="Visto" title={installed ? "Visitas vindas do Google e das IAs" : "Aparições no Google"} value={installed ? nf.format(google) : search ? nf.format(search.impressions) : "—"}>
          <p className="mt-1 text-[14px] text-muted">
            {[
              installed && search ? `${nf.format(search.impressions)} aparições em buscas do Google` : null,
              reads.value > 0 ? `${nf.format(reads.value)} ${plural(reads.value, "leitura", "leituras")} dos seus artigos` : null,
            ]
              .filter(Boolean)
              .join(". ") || "Quantas vezes as pessoas encontraram a sua empresa."}
          </p>
          {installed ? (
            <>
              <Bars before={visBefore} now={google} />
              <Delta count={visits.fromGoogle} days={days} />
            </>
          ) : null}
        </Stage>

        <Stage step="Chamado" title="Contatos pelo site" value={installed ? nf.format(contacts.value) : "—"} last>
          <p className="mt-1 text-[14px] text-muted">
            {installed
              ? contacts.value > 0
                ? `${kinds[0].toUpperCase()}${kinds.slice(1)}.`
                : "Cliques em WhatsApp, ligação, rota e formulário aparecem aqui."
              : "Os cliques em WhatsApp, ligação e rota começam a contar quando a OutBox ligar o placar no seu site."}
          </p>
          {installed ? (
            <>
              <Bars before={contactsBefore} now={contacts.value} />
              <Delta count={contacts} days={days} />
            </>
          ) : null}
        </Stage>
      </ol>
    </section>
  );
}
