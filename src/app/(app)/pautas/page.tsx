import type { Metadata } from "next";
import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { aiStatus } from "@/lib/ai/server";
import { listClientOptions } from "@/lib/data/clients";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/panel";
import { IdeasBoard } from "@/components/pautas/ideas-board";
import { GscCard } from "@/components/pautas/gsc-card";
import { gscConnection, listProperties, propertyFor } from "@/lib/google/search-console";
import { oauthConfigured } from "@/lib/google/oauth";
import { db } from "@/lib/supabase/admin";

const GSC_MESSAGES: Record<string, string> = {
  negado: "A conexão foi cancelada na tela do Google.",
  estado: "A conexão expirou ou veio de outra aba. Clique em Conectar Search Console de novo.",
  token: "O Google não devolveu a autorização. Tente de novo; se repetir, confira se a \"Google Search Console API\" está ativa no projeto do Google Cloud.",
  configuracao: "Falta o Client ID e o Client Secret do Google no Painel admin.",
};

/** Quantos sites de clientes a conta do Search Console enxerga. */
async function gscStatus() {
  const conn = gscConnection();
  if (!conn.connected) return { ...conn, found: 0, total: 0, missing: [] as string[], error: null as string | null };
  const { data } = await db().from("sites").select("url, clients!inner(name, status)").neq("clients.status", "archived");
  type Row = { url: string; clients: { name: string } | { name: string }[] };
  const sites = ((data ?? []) as unknown as Row[]).map((s) => ({ url: s.url, name: (Array.isArray(s.clients) ? s.clients[0] : s.clients)?.name ?? s.url }));
  try {
    const props = await listProperties();
    const missing = sites.filter((s) => !propertyFor(s.url, props)).map((s) => s.name);
    return { ...conn, found: sites.length - missing.length, total: sites.length, missing, error: null };
  } catch (err) {
    return { ...conn, found: 0, total: sites.length, missing: [], error: err instanceof Error ? err.message : "Não foi possível ler o Search Console." };
  }
}

export const metadata: Metadata = { title: "Pautas" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function PautasPage({ searchParams }: Props) {
  const user = await requireUser();
  const sp = await searchParams;
  const requested = Array.isArray(sp.cliente) ? sp.cliente[0] : sp.cliente;
  const clients = await listClientOptions();
  const ai = aiStatus();

  const header = (
    <PageHeader
      title="Pautas"
      description="Ideias de artigos para cada cliente, pensadas para aparecer no Google e nas respostas de IAs. Escolha uma e a IA escreve o artigo completo."
    />
  );

  if (clients.length === 0) {
    return (
      <>
        {header}
        <EmptyState
          icon={<Lightbulb className="size-7" aria-hidden />}
          title="Cadastre um cliente para gerar pautas"
          description="As pautas partem do segmento, dos serviços, da cidade e das palavras-chave de cada cliente."
          action={
            <Link href="/clientes/novo" className={buttonClass("primary")}>
              Cadastrar cliente
            </Link>
          }
        />
      </>
    );
  }

  const initialClientId =
    requested && clients.some((c) => c.id === requested) ? requested : clients.length === 1 ? clients[0].id : "";

  const gsc = await gscStatus();
  const gscParam = typeof sp.gsc === "string" ? sp.gsc : null;

  return (
    <>
      {header}
      {oauthConfigured() ? (
        <GscCard
          connected={gsc.connected}
          email={gsc.email}
          isAdmin={user.role === "admin"}
          found={gsc.found}
          total={gsc.total}
          missing={gsc.missing}
          error={gsc.error ?? (gscParam && GSC_MESSAGES[gscParam]) ?? null}
          notice={gscParam === "conectado" ? "Search Console conectado." : null}
        />
      ) : null}
      <IdeasBoard clients={clients} initialClientId={initialClientId} aiEnabled={ai.enabled} />
    </>
  );
}
