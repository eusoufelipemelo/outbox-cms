import "server-only";
import { cache } from "react";
import { db } from "@/lib/supabase/admin";
import { addDays, todayKey } from "@/components/agenda/dates";
import { clientSearchTotals } from "@/lib/google/search-console";
import { cleanDomain } from "@/lib/utils";
import { CONTACT_KINDS, FROM_GOOGLE, VISIT_SOURCES, type ContactKind, type Placar, type PresenceSnapshot, type VisitSource } from "./types";

// Placar de Presença no Google de um cliente: nota, leituras, visitas, contatos e o "antes".
// Todas as consultas toleram a falta das tabelas novas (migração 023), para não derrubar a tela.

const MISSING = /does not exist|schema cache|Could not find/i;

type SnapRow = { id: string; kind: "antes" | "mes"; taken_at: string; score: number | null; metrics: PresenceSnapshot["metrics"] | null; notes: string | null };
const toSnapshot = (r: SnapRow): PresenceSnapshot => ({ id: r.id, kind: r.kind, takenAt: r.taken_at, score: r.score, metrics: r.metrics ?? {}, notes: r.notes });

export const getPlacar = cache(async function getPlacar(clientId: string, days = 30): Promise<Placar> {
  const today = todayKey();
  const start = addDays(today, -days + 1);
  const prevStart = addDays(start, -days);
  const startTs = `${start}T00:00:00-03:00`;
  const prevTs = `${prevStart}T00:00:00-03:00`;

  const { data: siteRows } = await db().from("sites").select("id, url").eq("client_id", clientId);
  const siteIds = ((siteRows ?? []) as { id: string; url: string }[]).map((s) => s.id);
  const domains = ((siteRows ?? []) as { id: string; url: string }[]).map((s) => cleanDomain(s.url)).filter(Boolean);
  const ids = siteIds.length ? siteIds : ["00000000-0000-0000-0000-000000000000"];

  const [viewsRes, visitsRes, contactsRes, firstRes, diagRes, beforeRes, clientRes, search] = await Promise.all([
    db().from("post_views").select("day, views").in("site_id", ids).gte("day", prevStart).limit(20000),
    db().from("site_visits").select("day, source, visits").in("site_id", ids).gte("day", prevStart).limit(20000),
    db().from("contact_events").select("at, kind, source").in("site_id", ids).gte("at", prevTs).limit(20000),
    db().from("site_visits").select("day").in("site_id", ids).order("day", { ascending: true }).limit(1),
    db()
      .from("diagnostics")
      .select("id, scores, finished_at")
      .eq("client_id", clientId)
      .eq("status", "done")
      .order("finished_at", { ascending: false })
      .limit(1),
    db().from("presence_snapshots").select("id, kind, taken_at, score, metrics, notes").eq("client_id", clientId).eq("kind", "antes").limit(1),
    db().from("clients").select("avg_ticket, margin_pct, close_rate").eq("id", clientId).maybeSingle(),
    clientSearchTotals(clientId).catch((e) => {
      console.error("[placar] search console:", e instanceof Error ? e.message : e);
      return null;
    }),
  ]);

  const ready = ![visitsRes.error, contactsRes.error, beforeRes.error, clientRes.error].some((e) => e && MISSING.test(e.message));

  // leituras dos artigos
  const reads = { value: 0, previous: 0 };
  for (const r of (viewsRes.data ?? []) as { day: string; views: number }[]) {
    if (r.day >= start) reads.value += r.views;
    else reads.previous += r.views;
  }

  // visitas por origem
  const visits = { value: 0, previous: 0 };
  const visitsGoogle = { value: 0, previous: 0 };
  const bySourceV = new Map<VisitSource, number>();
  let lastSignal = "";
  for (const r of (visitsRes.data ?? []) as { day: string; source: VisitSource; visits: number }[]) {
    const cur = r.day >= start;
    const google = FROM_GOOGLE.includes(r.source);
    if (cur) {
      visits.value += r.visits;
      if (google) visitsGoogle.value += r.visits;
      bySourceV.set(r.source, (bySourceV.get(r.source) ?? 0) + r.visits);
    } else {
      visits.previous += r.visits;
      if (google) visitsGoogle.previous += r.visits;
    }
    if (r.day > lastSignal) lastSignal = r.day;
  }

  // contatos
  const contacts = { value: 0, previous: 0 };
  const contactsGoogle = { value: 0, previous: 0 };
  const byKind = new Map<ContactKind, number>();
  const bySourceC = new Map<VisitSource, number>();
  for (const r of (contactsRes.data ?? []) as { at: string; kind: ContactKind; source: VisitSource }[]) {
    const cur = r.at >= startTs;
    const google = FROM_GOOGLE.includes(r.source);
    if (cur) {
      contacts.value++;
      if (google) contactsGoogle.value++;
      byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + 1);
      bySourceC.set(r.source, (bySourceC.get(r.source) ?? 0) + 1);
    } else {
      contacts.previous++;
      if (google) contactsGoogle.previous++;
    }
    const day = r.at.slice(0, 10);
    if (day > lastSignal) lastSignal = day;
  }

  type DiagRow = { id: string; scores: { overall: number | null } | null; finished_at: string | null };
  let diag = ((diagRes.data ?? []) as DiagRow[])[0];
  // diagnóstico feito sem escolher o cliente: acha pelo endereço do site
  if (!diag && domains.length) {
    const { data } = await db()
      .from("diagnostics")
      .select("id, scores, finished_at")
      .eq("status", "done")
      .or(domains.map((d) => `url.ilike.%${d.replace(/[%,()]/g, "")}%`).join(","))
      .order("finished_at", { ascending: false })
      .limit(1);
    diag = ((data ?? []) as DiagRow[])[0];
  }
  const before = ((beforeRes.data ?? []) as SnapRow[])[0];
  const c = (clientRes.data ?? null) as { avg_ticket: number | null; margin_pct: number | null; close_rate: number | null } | null;
  const firstDay = ((firstRes.data ?? []) as { day: string }[])[0]?.day ?? null;

  return {
    ready,
    days,
    installed: Boolean(lastSignal && lastSignal >= addDays(today, -13)),
    firstSignalAt: firstDay,
    score: { value: diag?.scores?.overall ?? null, at: diag?.finished_at ?? null, diagnosticId: diag?.id ?? null },
    reads,
    visits: {
      ...visits,
      fromGoogle: visitsGoogle,
      bySource: VISIT_SOURCES.map((source) => ({ source, value: bySourceV.get(source) ?? 0 })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value),
    },
    contacts: {
      ...contacts,
      fromGoogle: contactsGoogle,
      byKind: CONTACT_KINDS.map((kind) => ({ kind, value: byKind.get(kind) ?? 0 })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value),
      bySource: VISIT_SOURCES.map((source) => ({ source, value: bySourceC.get(source) ?? 0 })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value),
    },
    search: search ? { impressions: search.impressions, clicks: search.clicks, prevImpressions: search.prevImpressions, prevClicks: search.prevClicks } : null,
    before: before ? toSnapshot(before) : null,
    business: {
      avgTicket: c?.avg_ticket != null ? Number(c.avg_ticket) : null,
      marginPct: c?.margin_pct != null ? Number(c.margin_pct) : null,
      closeRate: c?.close_rate != null ? Number(c.close_rate) : null,
    },
  };
});
