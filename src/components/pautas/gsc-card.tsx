"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button, buttonClass } from "@/components/ui/button";
import { disconnectSearchConsole } from "@/lib/data/gsc-actions";

type Props = {
  connected: boolean;
  email: string | null;
  isAdmin: boolean;
  found: number;
  total: number;
  missing: string[];
  error: string | null;
  notice: string | null;
};

/** Conexão do Search Console: os dados reais de busca de cada site entram nas pautas. */
export function GscCard({ connected, email, isAdmin, found, total, missing, error, notice }: Props) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const disconnect = () =>
    start(async () => {
      if (!confirm("Desconectar o Search Console? As pautas voltam a usar só as sugestões do Google.")) return;
      const r = await disconnectSearchConsole();
      if (r.ok) {
        toast.success(r.message ?? "Desconectado");
        router.refresh();
      } else toast.error(r.error ?? "Não foi possível desconectar.");
    });

  return (
    <section className="mb-6 rounded-[var(--radius-panel)] border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-[70ch]">
          <h2 className="text-[17px] font-semibold text-ink sm:text-[15.5px]">Search Console</h2>
          <p className="mt-0.5 text-sm text-muted">
            {connected
              ? `Conectado como ${email ?? "conta Google"}. ${found} de ${total} sites de clientes encontrados: as pautas desses clientes usam o que já está quase na primeira página e o que está subindo.`
              : "Conecte a conta Google que tem os sites dos clientes no Search Console. As pautas passam a usar as buscas reais de cada site: o que está quase na primeira página e o que está subindo."}
          </p>
          {connected && missing.length ? (
            <p className="mt-2 text-[13px] text-faint">
              Fora do Search Console desta conta: {missing.slice(0, 8).join(", ")}
              {missing.length > 8 ? ` e mais ${missing.length - 8}` : ""}.
            </p>
          ) : null}
        </div>
        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-2">
            <a href="/api/google/search-console" className={buttonClass(connected ? "secondary" : "primary", "sm")}>
              {connected ? "Trocar conta" : "Conectar Search Console"}
            </a>
            {connected ? (
              <Button variant="ghost" size="sm" loading={pending} onClick={disconnect}>
                Desconectar
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {error ? <p className="mt-3 rounded-[var(--radius-control)] bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}
      {notice ? <p className="mt-3 rounded-[var(--radius-control)] bg-ok-soft px-3 py-2 text-[13px] text-ok">{notice}</p> : null}
    </section>
  );
}
