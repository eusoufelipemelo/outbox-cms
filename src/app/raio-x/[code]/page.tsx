import type { Metadata } from "next";
import { notFound } from "next/navigation";
import localFont from "next/font/local";
import { db } from "@/lib/supabase/admin";
import { shortName, type Finding } from "@/lib/prospect/score";
import { Actions, Optout } from "./actions";
import { loadSettings } from "@/lib/settings";
import { pick } from "@/lib/settings-store";
import "./raio-x.css";

// Raio-X do Google de uma empresa da prospecção. Abre pelo celular a partir da mensagem do Felipe.
// Só mostra o que o perfil público do Google mostra; nada de dado pessoal. Não entra no Google (noindex).

const sans = localFont({ src: "../GoogleSans-latin.woff2", weight: "400 700", display: "swap", variable: "--rx-font" });

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Raio-X do Google | OutBox",
  description: "Como a sua empresa aparece no Google, comparada com quem aparece na mesma busca.",
  robots: { index: false, follow: false },
};

type Result = { id: string; name: string; rating: number | null; reviews: number };
type Row = {
  code: string;
  place_id: string;
  name: string;
  query: string;
  score: number;
  findings: Finding[];
  results: Result[];
  rating: number | null;
  reviews: number;
  status: string;
  created_at: string;
};

const OUTBOX_WHATSAPP = "5547996597775";

const nota = (r: number | null) => (r == null ? null : r.toFixed(1).replace(".", ","));
const dataBr = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });

function Stars({ rating }: { rating: number | null }) {
  if (rating == null) return <span className="rx-muted">Sem nota</span>;
  const full = Math.round(rating);
  return (
    <span className="rx-stars" aria-label={`Nota ${nota(rating)} de 5`}>
      <span className="rx-rating">{nota(rating)}</span>
      <span aria-hidden="true">
        {"★★★★★".slice(0, full)}
        <span className="rx-star-off">{"★★★★★".slice(full)}</span>
      </span>
    </span>
  );
}

// Símbolo do método (lupa com o aro nas quatro cores e um "certo" dentro), o mesmo do Google Sem Mistério.
function Simbolo() {
  return (
    <svg className="rx-symbol" viewBox="0 0 64 64" aria-hidden="true">
      <g fill="none" strokeWidth="7">
        <circle cx="27" cy="27" r="18" stroke="#1a73e8" strokeDasharray="28.27 84.82" transform="rotate(-90 27 27)" />
        <circle cx="27" cy="27" r="18" stroke="#d93025" strokeDasharray="28.27 84.82" strokeDashoffset="-28.27" transform="rotate(-90 27 27)" />
        <circle cx="27" cy="27" r="18" stroke="#f9ab00" strokeDasharray="28.27 84.82" strokeDashoffset="-56.55" transform="rotate(-90 27 27)" />
        <circle cx="27" cy="27" r="18" stroke="#188038" strokeDasharray="28.27 84.82" strokeDashoffset="-84.82" transform="rotate(-90 27 27)" />
      </g>
      <path d="M41.5 41.5 56 56" stroke="#202124" strokeWidth="8" strokeLinecap="round" />
      <path d="m19 27.5 5.5 5.5L35.5 22" fill="none" stroke="#202124" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Nota em arco, como no diagnóstico do método: vermelho até 49, amarelo até 79, verde dali para cima.
const ARC = Math.PI * 70;
function Gauge({ score }: { score: number }) {
  const tone = score < 50 ? "rx-low" : score < 80 ? "rx-mid" : "rx-high";
  const filled = (Math.max(2, Math.min(100, score)) / 100) * ARC;
  return (
    <svg className="rx-gauge" viewBox="0 0 180 110" role="img" aria-label={`Nota ${score} de 100`}>
      <path className="rx-gauge-track" d="M 20 95 A 70 70 0 0 1 160 95" />
      <path
        className={`rx-gauge-value ${tone}`}
        d="M 20 95 A 70 70 0 0 1 160 95"
        style={{ strokeDasharray: `${filled} ${ARC}`, ["--rx-arc" as string]: `${filled}` }}
      />
      <text className="rx-gauge-num" x="90" y="88" textAnchor="middle">
        {score}
      </text>
      <text className="rx-gauge-of" x="90" y="106" textAnchor="middle">
        de 100
      </text>
    </svg>
  );
}

function Mark({ ok }: { ok: boolean }) {
  return ok ? (
    <svg className="rx-mark rx-mark-ok" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="9" />
      <path d="M6 10.4l2.6 2.6L14.2 7.4" />
    </svg>
  ) : (
    <svg className="rx-mark rx-mark-bad" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="9" />
      <path d="M10 5.5v5.5M10 14.2v.3" />
    </svg>
  );
}

export default async function RaioX({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ equipe?: string }> }) {
  const { code } = await params;
  const { equipe } = await searchParams;
  if (!/^[a-z0-9]{5,12}$/.test(code)) notFound();
  const { data } = await db()
    .from("prospects")
    .select("code, place_id, name, query, score, findings, results, rating, reviews, status, created_at")
    .eq("code", code)
    .maybeSingle();
  const p = data as Row | null;
  if (!p) notFound();

  // a lista da busca, com a empresa no lugar em que apareceu (ou no fim, se ficou além dos 8 primeiros)
  const results = p.results ?? [];
  const pos = results.findIndex((r) => r.id === p.place_id);
  const list: (Result & { n: number; you: boolean })[] = results.slice(0, 5).map((r, i) => ({ ...r, n: i + 1, you: r.id === p.place_id }));
  if (pos >= 5) list.push({ ...results[pos], n: pos + 1, you: true });
  const noProfile = p.place_id.startsWith("sem-perfil-");
  if (pos < 0) list.push({ id: p.place_id, name: p.name, rating: p.rating, reviews: p.reviews, n: 0, you: true });

  const nome = shortName(p.name);
  const problems = p.findings.filter((f) => !f.ok);
  const good = p.findings.filter((f) => f.ok);
  await loadSettings();
  const booking = pick("prospect_booking_url");
  const cta = `https://wa.me/${OUTBOX_WHATSAPP}?text=${encodeURIComponent(`Olá, Felipe! Vi o raio-x de ${nome} no Google e quero entender como corrigir. (código ${p.code})`)}`;

  return (
    <div className={`rx ${sans.variable}`}>
      <main className="rx-page">
        <header className="rx-top">
          <Simbolo />
          <div>
            <p className="rx-brand">Raio-X do Google</p>
            <p className="rx-by">por Felipe Melo, da OutBox</p>
          </div>
        </header>
        <div className="rx-colors" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <p className="rx-date">Feito em {dataBr(p.created_at)}</p>

        <h1 className="rx-title">Como {nome} aparece no Google</h1>

        <section className="rx-search" aria-label="Resultado da busca">
          <div className="rx-box">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="M15.5 15.5L20 20" />
            </svg>
            <span>{p.query}</span>
          </div>
          <ol className="rx-results">
            {list.map((r, i) => (
              <li key={`${r.id}-${i}`} className={r.you ? "rx-you" : undefined}>
                {pos >= 5 && r.you ? <span className="rx-gap" aria-hidden="true" /> : null}
                <span className="rx-n">{r.n ? `${r.n}º` : ""}</span>
                <span className="rx-name">
                  {r.name}
                  {r.you ? <span className="rx-tag">Vocês</span> : null}
                </span>
                <span className="rx-meta">
                  {r.you && noProfile ? (
                    <span>Não aparece no Google Maps</span>
                  ) : (
                    <>
                      <Stars rating={r.rating} />
                      <span className="rx-count">
                        {r.reviews} {r.reviews === 1 ? "avaliação" : "avaliações"}
                      </span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ol>
          <p className="rx-note">
            {noProfile
              ? `Sem o Perfil da Empresa no Google, ${nome} não aparece nesta busca nem no Google Maps.`
              : pos >= 0
                ? `Nesta busca, ${nome} apareceu em ${pos + 1}º lugar. A ordem muda um pouco conforme quem pesquisa e de onde.`
              : `${nome} não apareceu entre os primeiros desta busca.`}
          </p>
        </section>

        <section className="rx-score" aria-labelledby="rx-score">
          <Gauge score={p.score} />
          <div>
            <h2 id="rx-score">Nota de presença no Google</h2>
            <p>
              {noProfile
                ? "Sem perfil no Google, a nota vem só do site."
                : pos < 0
                  ? "Calculada com o que o perfil mostra (avaliações, nota, fotos, horário, site e telefone) e com a posição na busca."
                  : "Calculada com o que o perfil mostra: avaliações, nota, fotos, horário, site e telefone."}
            </p>
          </div>
        </section>

        {problems.length ? (
          <section className="rx-list" aria-labelledby="rx-problems">
            <h2 id="rx-problems">O que está segurando vocês</h2>
            <ul>
              {problems.map((f) => (
                <li key={f.id}>
                  <Mark ok={false} />
                  <div>
                    <h3>{f.title}</h3>
                    <p>{f.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {good.length ? (
          <section className="rx-list rx-list-good" aria-labelledby="rx-good">
            <h2 id="rx-good">O que já está bom</h2>
            <ul>
              {good.map((f) => (
                <li key={f.id}>
                  <Mark ok />
                  <div>
                    <h3>{f.title}</h3>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="rx-cta" aria-labelledby="rx-cta">
          <div className="rx-who">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/raio-x/felipe.webp" alt="Felipe Melo" width={56} height={56} />
            <p>
              <strong>Felipe Melo</strong>
              <span>OutBox, Santa Cruz do Rio Pardo (SP)</span>
            </p>
          </div>
          <h2 id="rx-cta">Quer resolver isso?</h2>
          <p>
            {booking
              ? "Escolha um horário e o Felipe, da OutBox, mostra em 15 minutos o que corrigir primeiro. Sem compromisso."
              : "O Felipe, da OutBox, mostra pelo WhatsApp, em 10 minutos, o que corrigir primeiro. Sem compromisso."}
          </p>
          <Actions code={p.code} href={cta} booking={booking} track={!equipe} />
        </section>

        <footer className="rx-foot">
          <p>
            Como fizemos: buscamos “{p.query}” no Google em {dataBr(p.created_at)} e lemos o que o perfil público da empresa e o site dela mostram. Nenhum
            dado pessoal foi usado.
          </p>
          <p>Análise independente, sem vínculo com o Google. Google é marca registrada da Google LLC.</p>
          <Optout code={p.code} done={p.status === "optout"} />
        </footer>
      </main>
    </div>
  );
}
