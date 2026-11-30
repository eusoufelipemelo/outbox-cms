"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, QrCode, Send, Sparkles, TrendingUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyField } from "@/components/ui/copy-field";
import { Field, Input, Textarea } from "@/components/ui/field";
import { removeTopic, suggestTopic } from "@/lib/data/client-area-actions";
import {
  analyzeTopic,
  closeReview,
  confirmPixPaid,
  extraAnalysisPix,
  sendReviewedTopic,
  type PixInfo,
  type ReviewState,
} from "@/lib/data/topic-review-actions";

/**
 * Novo tema com análise: o CMS compara o tema com o que as pessoas buscam no Google (e com o
 * Search Console do site) e sugere até 3 versões. 2 análises por tema; as extras pedem PIX.
 */
const FREE_PER_MONTH = 2;

export function TopicForm({ initialReview, freeUsed: initialFreeUsed = 0 }: { initialReview?: ReviewState | null; freeUsed?: number }) {
  const [review, setReview] = useState<ReviewState | null>(initialReview ?? null);
  const [title, setTitle] = useState(initialReview?.title ?? "");
  const [notes, setNotes] = useState(initialReview?.notes ?? "");
  const [choice, setChoice] = useState(0);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [pix, setPix] = useState<PixInfo | null>(null);
  const [pending, start] = useTransition();
  const [action, setAction] = useState<"analyze" | "send" | "pix" | "paid" | null>(null);
  const router = useRouter();

  const freeUsed = review?.freeUsed ?? initialFreeUsed;
  const freeLeft = Math.max(0, FREE_PER_MONTH - freeUsed);
  const paidLeft = review?.paidLeft ?? 0;
  const outOfAnalyses = freeLeft === 0 && paidLeft === 0;

  const run = (kind: typeof action, fn: () => Promise<void>) => {
    setAction(kind);
    start(async () => {
      await fn();
      setAction(null);
    });
  };

  const analyze = () =>
    run("analyze", async () => {
      setResult(null);
      const r = await analyzeTopic({ reviewId: review?.id ?? null, title, notes });
      if (r.review) setReview(r.review);
      if (r.ok) {
        setReview(r.review);
        setChoice(0);
        setBlocked(false);
      } else {
        setBlocked(Boolean(r.blocked));
        setResult({ ok: false, message: r.message });
      }
    });

  const sendPlain = () =>
    run("send", async () => {
      const r = await suggestTopic(title, notes);
      setResult(r);
      if (r.ok) {
        setTitle("");
        setNotes("");
        router.refresh();
      }
    });

  const sendChosen = () =>
    run("send", async () => {
      if (!review) return;
      const r = await sendReviewedTopic({ reviewId: review.id, choice });
      setResult(r);
      if (r.ok) {
        setReview(null);
        setTitle("");
        setNotes("");
        setPix(null);
        setBlocked(false);
        router.refresh();
      }
    });

  const restart = () =>
    run(null, async () => {
      if (review) await closeReview(review.id);
      setReview(null);
      setTitle("");
      setNotes("");
      setPix(null);
      setBlocked(false);
      setResult(null);
    });

  const showPix = () =>
    run("pix", async () => {
      if (!review) return;
      const r = await extraAnalysisPix(review.id);
      if (r.ok) setPix(r.pix);
      else setResult({ ok: false, message: r.message });
    });

  const paid = () =>
    run("paid", async () => {
      if (!review) return;
      const r = await confirmPixPaid(review.id);
      setResult(r);
      if (r.ok) setReview({ ...review, paymentPending: true });
    });

  const hasSuggestions = Boolean(review?.suggestions.length);

  return (
    <div className="space-y-4 rounded-[var(--radius-panel)] border border-line bg-surface p-5 sm:p-6">
      <Field label="Tema do artigo" htmlFor="tema" hint="Escreva como você explicaria para um cliente. Ex.: quanto tempo dura um armário de MDF.">
        <Input id="tema" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className="h-11" required />
      </Field>
      <Field label="O que não pode faltar (opcional)" htmlFor="orientacao" hint="Dados, exemplos, serviços ou cidades que o artigo deve citar.">
        <Textarea id="orientacao" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1500} />
      </Field>

      {hasSuggestions && review ? (
        <fieldset className="space-y-2.5">
          <legend className="mb-1 text-[15px] font-semibold text-ink">Escolha a versão do tema</legend>
          <p className="-mt-1 mb-2 text-[13.5px] text-muted">Comparamos o seu tema com o que as pessoas buscam no Google agora.</p>
          {review.suggestions.map((s, i) => (
            <label
              key={`${s.title}-${i}`}
              className={`block cursor-pointer rounded-[var(--radius-control)] border p-3.5 transition-colors ${choice === i ? "border-ink bg-sunken" : "border-line hover:border-line-strong"}`}
            >
              <span className="flex items-start gap-3">
                <input type="radio" name="versao" checked={choice === i} onChange={() => setChoice(i)} className="mt-1 size-4 accent-black" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] leading-snug font-semibold text-ink">{s.title}</span>
                  <span className="mt-1 block text-[13.5px] text-text">{s.reason}</span>
                  {s.evidence ? (
                    <span className="mt-2 flex items-start gap-1.5 rounded-[8px] bg-ok-soft px-2.5 py-1.5 text-[12.5px] text-ok">
                      <TrendingUp className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      {s.evidence}
                    </span>
                  ) : null}
                </span>
              </span>
            </label>
          ))}
          <label className={`block cursor-pointer rounded-[var(--radius-control)] border p-3.5 transition-colors ${choice === -1 ? "border-ink bg-sunken" : "border-line hover:border-line-strong"}`}>
            <span className="flex items-start gap-3">
              <input type="radio" name="versao" checked={choice === -1} onChange={() => setChoice(-1)} className="mt-1 size-4 accent-black" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-muted">Manter o meu tema</span>
                <span className="block text-[15px] leading-snug text-ink">{review.title}</span>
              </span>
            </span>
          </label>
        </fieldset>
      ) : null}

      {result ? (
        <p role="status" className={result.ok ? "text-[14px] font-medium text-ok" : "text-[14px] text-danger"}>
          {result.message}
        </p>
      ) : null}

      {(blocked || outOfAnalyses) && review && !review.paymentPending ? (
        <div className="space-y-3 rounded-[var(--radius-control)] border border-warn/30 bg-warn-soft p-4">
          <p className="text-[14px] text-warn">
            <b>Você já usou as {FREE_PER_MONTH} análises gratuitas deste mês.</b> Cada nova análise tem um custo extra de R$ 53,20 e cada pagamento libera uma análise.{" "}
            {hasSuggestions ? "Você pode enviar uma das versões acima sem pagar nada." : "Você pode enviar o seu tema como está sem pagar nada."}
          </p>
          {pix ? (
            <div className="space-y-3 rounded-[var(--radius-control)] bg-surface p-4">
              <div className="mx-auto w-48 [&_svg]:h-auto [&_svg]:w-full" aria-label="QR Code do PIX" role="img" dangerouslySetInnerHTML={{ __html: pix.svg }} />
              <p className="text-center text-[14px] text-ink">
                PIX de <b>{pix.amount}</b> para a OutBox
                <br />
                <span className="text-[13px] text-muted">Chave: {pix.key}</span>
              </p>
              <div>
                <p className="mb-1 text-[13px] text-muted">PIX copia e cola</p>
                <CopyField value={pix.payload} label="Copiar código PIX" />
              </div>
              <Button size="lg" className="w-full justify-center" loading={pending && action === "paid"} onClick={paid}>
                <Check className="size-4" aria-hidden />
                Já paguei
              </Button>
            </div>
          ) : (
            <Button variant="secondary" loading={pending && action === "pix"} onClick={showPix}>
              <QrCode className="size-4" aria-hidden />
              Pagar nova análise com PIX
            </Button>
          )}
        </div>
      ) : null}

      {review?.paymentPending ? (
        <p className="rounded-[var(--radius-control)] bg-info-soft px-3 py-2.5 text-[13.5px] text-info">
          Pagamento em conferência. Assim que a OutBox confirmar o PIX, a nova análise fica liberada aqui.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {hasSuggestions && review ? (
          <>
            <Button size="lg" loading={pending && action === "send"} onClick={sendChosen} className="w-full justify-center sm:w-auto">
              <Send className="size-4" aria-hidden />
              Enviar tema escolhido
            </Button>
            {!outOfAnalyses ? (
              <Button variant="secondary" size="lg" loading={pending && action === "analyze"} disabled={title.trim().length < 5} onClick={analyze} className="w-full justify-center sm:w-auto">
                <Sparkles className="size-4" aria-hidden />
                Analisar de novo
              </Button>
            ) : null}
          </>
        ) : (
          <>
            {!(outOfAnalyses && review) ? (
              <Button size="lg" loading={pending && action === "analyze"} disabled={title.trim().length < 5 || pending} onClick={analyze} className="w-full justify-center sm:w-auto">
                <Sparkles className="size-4" aria-hidden />
                Analisar tema
              </Button>
            ) : null}
            <Button variant="ghost" size="lg" loading={pending && action === "send"} disabled={title.trim().length < 5 || pending} onClick={sendPlain} className="w-full justify-center sm:w-auto">
              Enviar sem analisar
            </Button>
          </>
        )}
      </div>
      <p className="text-[12.5px] text-faint">
        {`Análises gratuitas deste mês: ${Math.min(freeUsed, FREE_PER_MONTH)} de ${FREE_PER_MONTH}.`}
        {paidLeft > 0 ? ` Você tem ${paidLeft === 1 ? "1 análise paga liberada" : `${paidLeft} análises pagas liberadas`}.` : ""}
        {!review ? " A análise leva uns 20 segundos." : ""}{" "}
        {review ? (
          <button type="button" onClick={restart} className="cursor-pointer text-muted underline underline-offset-2 hover:text-ink">
            Começar outro tema
          </button>
        ) : null}
      </p>
    </div>
  );
}

export function RemoveTopicButton({ id, title }: { id: string; title: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Tirar da fila: ${title}`}
      title="Tirar da fila"
      onClick={() => {
        if (!confirm("Tirar este tema da fila?")) return;
        start(async () => {
          const r = await removeTopic(id);
          if (r.ok) router.refresh();
          else alert(r.message);
        });
      }}
      className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-muted transition-colors hover:bg-sunken hover:text-danger disabled:opacity-50"
    >
      <X className="size-4" aria-hidden />
    </button>
  );
}
