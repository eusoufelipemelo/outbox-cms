"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { marcarProspect } from "../actions";

export type SendItem = {
  id: string;
  name: string;
  where: string;
  stage: string;
  followup: boolean;
  state: "todo" | "sent" | "skipped" | "optout";
  message: string;
  send: string | null;
  raioX: string;
};

const DONE_LABEL = { sent: "Enviada", skipped: "Pulada", optout: "Não contatar" } as const;

/** Lista do envio: a próxima mensagem aberta, com o texto e o botão grande; as feitas viram uma linha. */
export function SendList({ items: initial }: { items: SendItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [pending, start] = useTransition();

  // volta do WhatsApp: relê a fila para marcar a que acabou de ser enviada
  useEffect(() => {
    const onShow = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [router]);

  const done = items.filter((i) => i.state !== "todo").length;
  const next = items.find((i) => i.state === "todo");

  const mark = (id: string, kind: "respondeu" | "pulado" | "saiu", state: SendItem["state"]) =>
    start(async () => {
      setItems((list) => list.map((i) => (i.id === id ? { ...i, state } : i)));
      const r = await marcarProspect(id, kind);
      if (!r.ok) router.refresh();
    });

  const sent = (id: string) => setItems((list) => list.map((i) => (i.id === id ? { ...i, state: "sent" } : i)));

  return (
    <>
      <div className="mt-3" aria-label={`${done} de ${items.length} feitas`}>
        <div className="flex gap-1" aria-hidden="true">
          {items.map((i) => (
            <span key={i.id} className={`h-1.5 flex-1 rounded-full ${i.state === "todo" ? "bg-line-strong" : "bg-ink"}`} />
          ))}
        </div>
        <p className="mt-2 text-[15px] text-muted">
          {next ? `${done} de ${items.length} feitas. Toque em Enviar, mande no WhatsApp e volte para a próxima.` : `Pronto: as ${items.length} mensagens de hoje foram feitas.`}
        </p>
      </div>

      <ol className="mt-6 space-y-3">
        {items.map((i) => {
          if (i.state !== "todo") {
            return (
              <li key={i.id} className="flex items-center gap-3 px-1 py-1 text-[15px] text-muted">
                <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 fill-current" aria-hidden="true">
                  <path d="M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7z" />
                </svg>
                <span className="min-w-0 flex-1 truncate">{i.name}</span>
                <span className="shrink-0">{DONE_LABEL[i.state]}</span>
              </li>
            );
          }
          const isNext = i.id === next?.id;
          return (
            <li key={i.id} className={`rounded-[var(--radius-panel)] bg-surface ${isNext ? "border border-line-strong p-4 shadow-[var(--shadow-pop)]" : "border border-line px-4 py-3"}`}>
              <div className="flex items-baseline justify-between gap-3">
                <a href={i.raioX} target="_blank" rel="noopener" className="min-w-0 truncate text-[17px] font-semibold text-ink">
                  {i.name}
                </a>
                <span className="shrink-0 text-[13px] text-muted">{i.stage}</span>
              </div>
              <p className="text-[14px] text-muted">{i.where}</p>

              {isNext ? (
                <>
                  <p className="mt-3 whitespace-pre-line rounded-[18px] rounded-br-[6px] bg-[#e7f7dd] px-3.5 py-2.5 text-[15px] leading-snug text-text">{i.message}</p>
                  {i.send ? (
                    <a
                      href={i.send}
                      target="_blank"
                      rel="noopener"
                      onClick={() => setTimeout(() => sent(i.id), 400)}
                      className="mt-4 flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-ink text-[17px] font-semibold text-on-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      Enviar no WhatsApp
                    </a>
                  ) : (
                    <p className="mt-4 text-[15px] text-warn">Esta empresa não tem WhatsApp no Google. Pule para a próxima.</p>
                  )}
                  <div className="mt-3 flex justify-between text-[15px]">
                    <button type="button" disabled={pending} onClick={() => mark(i.id, "pulado", "skipped")} className="min-h-11 px-2 text-muted">
                      Pular
                    </button>
                    {i.followup ? (
                      <button type="button" disabled={pending} onClick={() => mark(i.id, "respondeu", "sent")} className="min-h-11 px-2 text-muted">
                        Já respondeu
                      </button>
                    ) : null}
                    <button type="button" disabled={pending} onClick={() => mark(i.id, "saiu", "optout")} className="min-h-11 px-2 text-danger">
                      Não contatar
                    </button>
                  </div>
                </>
              ) : null}
            </li>
          );
        })}
      </ol>
    </>
  );
}
