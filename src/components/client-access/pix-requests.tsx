"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { declineExtraAnalysis, releaseExtraAnalysis } from "@/lib/data/topic-review-actions";

export type PixRequest = { id: string; client: string; title: string; txid: string; requestedAt: string };

/** PIX de análise extra avisados pelos clientes: confira no extrato pelo identificador e libere. */
export function PixRequests({ items }: { items: PixRequest[] }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const act = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message ?? "Pronto");
        router.refresh();
      } else toast.error(r.error ?? "Não foi possível concluir.");
    });

  return (
    <section className="mb-8 rounded-[var(--radius-panel)] border border-line bg-surface">
      <header className="border-b border-line px-4 py-3.5 sm:px-5 sm:py-4">
        <h2 className="text-[17px] font-semibold text-ink sm:text-[15.5px]">PIX de análise extra para conferir</h2>
        <p className="mt-0.5 text-sm text-muted">O cliente avisou que pagou R$ 53,20. Procure o identificador no extrato do banco e libere a nova análise.</p>
      </header>
      <ul className="divide-y divide-line">
        {items.map((it) => (
          <li key={it.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-ink">{it.client}</p>
              <p className="truncate text-[13.5px] text-muted">Tema: {it.title}</p>
              <p className="text-[12.5px] text-faint">
                Identificador <span className="font-mono text-text">{it.txid}</span>, avisado em {new Date(it.requestedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" loading={pending} onClick={() => act(() => releaseExtraAnalysis(it.id))}>
                Liberar análise
              </Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => confirm("Recusar? Use quando o PIX não aparecer no extrato.") && act(() => declineExtraAnalysis(it.id))}>
                Recusar
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
