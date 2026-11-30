import { requireUser } from "@/lib/auth";
import { signOut } from "@/app/(entrada)/actions";
import { AppNav } from "@/components/shell/nav";
import { countPendingProfiles } from "@/lib/data/team";
import { countPendingClientAccounts } from "@/lib/data/client-access";
import { db } from "@/lib/supabase/admin";
import { countChangeRequests, countSuggestedTopics } from "@/lib/data/approvals";
import { ProfileGate } from "@/components/shell/profile-gate";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const [pendingCount, clientsRes, changeCount, clientCount, topicCount, pixCount] = await Promise.all([
    user.role === "admin" ? countPendingProfiles() : Promise.resolve(0),
    // lista curta para a busca rápida (⌘K) achar clientes de qualquer tela
    db().from("clients").select("id, name, segment, city, state").neq("status", "archived").order("name"),
    countChangeRequests(),
    user.role === "admin" ? countPendingClientAccounts() : Promise.resolve(0),
    countSuggestedTopics(),
    // PIX de análise extra avisados pelos clientes, esperando a conferência
    user.role === "admin"
      ? db().from("topic_reviews").select("id", { count: "exact", head: true }).eq("payment_pending", true).then((r) => r.count ?? 0)
      : Promise.resolve(0),
  ]);
  return (
    <div className="app-ios min-h-dvh">
      <AppNav
        user={{ name: user.name, email: user.email, role: user.role, avatarUrl: user.avatarUrl, jobTitle: user.jobTitle }}
        pendingCount={pendingCount}
        changeCount={changeCount + topicCount}
        clientCount={clientCount + pixCount}
        signOut={signOut}
        clients={(clientsRes.data ?? []) as { id: string; name: string; segment: string | null; city: string | null; state: string | null }[]}
      />
      <ProfileGate complete={user.profileComplete} />
      <main className="pb-tabbar lg:pl-[268px] print:pl-0">
        <div className="mx-auto w-full max-w-[1240px] px-4 pt-5 pb-8 sm:px-6 lg:px-10 lg:py-10">{children}</div>
      </main>
    </div>
  );
}
