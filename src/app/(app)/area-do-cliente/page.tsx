import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { listClientAccess } from "@/lib/data/client-access";
import { clientAreaUrl } from "@/lib/approval/client-approval";
import { PageHeader } from "@/components/ui/panel";
import { ClientAccessManager } from "@/components/client-access/client-access-manager";
import { PixRequests } from "@/components/client-access/pix-requests";

export const metadata: Metadata = { title: "Área do cliente" };

export default async function ClientAreaAdminPage() {
  await requireAdmin();
  const [{ accounts, invites }, companies, pixRes] = await Promise.all([
    listClientAccess(),
    db().from("clients").select("id, name").neq("status", "archived").order("name"),
    db().from("topic_reviews").select("id, title, payment_requested_at, clients(name)").eq("payment_pending", true).order("payment_requested_at"),
  ]);
  type PixRow = { id: string; title: string; payment_requested_at: string | null; clients: { name: string } | { name: string }[] | null };
  const pix = ((pixRes.data ?? []) as unknown as PixRow[]).map((r) => ({
    id: r.id,
    client: (Array.isArray(r.clients) ? r.clients[0] : r.clients)?.name ?? "Cliente",
    title: r.title,
    txid: `ANL${r.id.replace(/-/g, "").slice(0, 12).toUpperCase()}`,
    requestedAt: r.payment_requested_at ?? new Date().toISOString(),
  }));
  return (
    <>
      <PageHeader
        title="Área do cliente"
        description="Onde os seus clientes aprovam artigos, pedem ajustes e sugerem temas. Aqui você libera e bloqueia quem entra."
      />
      {pix.length ? <PixRequests items={pix} /> : null}
      <ClientAccessManager
        url={clientAreaUrl()}
        accounts={accounts}
        invites={invites}
        companies={(companies.data ?? []) as { id: string; name: string }[]}
      />
    </>
  );
}
