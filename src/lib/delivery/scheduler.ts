import "server-only";
import { db } from "@/lib/supabase/admin";
import { backfillSnapshots, publishPost } from "./index";

export type ScheduledRun = { postId: string; title: string; ok: boolean; sites: number; failed: number; message?: string };

const BATCH = 20;

const flags = globalThis as typeof globalThis & { __outboxSnapshotsReady?: boolean; __outboxSnapshotsWarned?: boolean };

/**
 * Uma vez por processo (no primeiro ciclo do agendador ou do cron): grava o snapshot dos destinos
 * que já estavam no ar antes da migração 002. Nunca lança; tenta de novo no próximo ciclo se falhar.
 */
async function ensureSnapshots(): Promise<void> {
  if (flags.__outboxSnapshotsReady) return;
  try {
    const written = await backfillSnapshots();
    flags.__outboxSnapshotsReady = true;
    if (written) console.log(`[snapshots] ${written} destinos no ar receberam o snapshot inicial`);
  } catch (err) {
    if (!flags.__outboxSnapshotsWarned) {
      flags.__outboxSnapshotsWarned = true;
      console.error(
        "[snapshots] não foi possível preencher os snapshots (rodou supabase/migrations/002_snapshots.sql?):",
        err instanceof Error ? err.message : err,
      );
    }
  }
}

/**
 * Publica os artigos `scheduled` cujo `scheduled_at` já passou, em todos os seus destinos.
 * Cada artigo é "reivindicado" com um update condicional (status scheduled → published), então
 * o intervalo interno e o cron externo podem rodar ao mesmo tempo sem publicar duas vezes.
 */
export async function processScheduledPosts(): Promise<ScheduledRun[]> {
  await ensureSnapshots();
  const now = new Date().toISOString();
  const { data, error } = await db()
    .from("posts")
    .select("id, title, published_at, scheduled_at")
    .eq("status", "scheduled")
    .lte("scheduled_at", now)
    .order("scheduled_at", { ascending: true })
    .limit(BATCH);
  if (error) throw new Error(`Não foi possível buscar artigos agendados: ${error.message}`);

  const runs: ScheduledRun[] = [];
  for (const post of (data ?? []) as { id: string; title: string; published_at: string | null; scheduled_at: string | null }[]) {
    const { data: claimed, error: claimErr } = await db()
      .from("posts")
      .update({ status: "published", published_at: post.published_at ?? now, scheduled_at: null })
      .eq("id", post.id)
      .eq("status", "scheduled")
      .select("id");
    if (claimErr || !claimed?.length) continue;

    try {
      // destinos despublicados ficam no histórico, mas não voltam ao ar sozinhos
      const { data: links } = await db().from("post_sites").select("site_id").eq("post_id", post.id).neq("status", "unpublished");
      const siteIds = (links ?? []).map((l: { site_id: string }) => l.site_id);
      const results = siteIds.length ? await publishPost(post.id, { siteIds }) : [];
      const failed = results.filter((r) => !r.ok).length;

      if (failed === results.length) {
        // Nada foi ao ar (tudo falhou ou nenhum destino): volta a rascunho (mantendo a data) para a equipe
        // ver o problema, sem repetir a cada minuto e sem marcar como publicado um artigo que não está em site nenhum.
        await db().from("posts").update({ status: "draft", scheduled_at: post.scheduled_at, published_at: post.published_at }).eq("id", post.id);
      }
      runs.push({
        postId: post.id,
        title: post.title,
        ok: failed < results.length,
        sites: results.length,
        failed,
        ...(results.length === 0 ? { message: "nenhum destino escolhido; voltou para rascunho" } : {}),
      });
    } catch (err) {
      // Erro inesperado (banco fora, etc.): devolve para a fila e tenta no próximo ciclo.
      await db().from("posts").update({ status: "scheduled", scheduled_at: post.scheduled_at, published_at: post.published_at }).eq("id", post.id);
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[scheduler] falha ao publicar ${post.id}:`, message);
      runs.push({ postId: post.id, title: post.title, ok: false, sites: 0, failed: 0, message });
    }
  }
  return runs;
}

type SchedulerState = { timer: ReturnType<typeof setInterval> | null; running: boolean };
type AutomationState = { timer: ReturnType<typeof setInterval> | null; running: boolean };
const g = globalThis as typeof globalThis & { __outboxScheduler?: SchedulerState; __outboxAutomations?: AutomationState };

async function tick() {
  const state = g.__outboxScheduler;
  if (!state || state.running) return;
  state.running = true;
  try {
    const runs = await processScheduledPosts();
    // programa diário do Instagram: publica no horário (o veto fica aberto até lá)
    const { publishDueShow } = await import("@/lib/show/compose");
    await publishDueShow().catch((err) => console.error("[programa] publicar:", err instanceof Error ? err.message : err));
    for (const r of runs) {
      console.log(`[scheduler] "${r.title}" → ${r.sites - r.failed}/${r.sites} destinos${r.message ? ` (${r.message})` : ""}`);
    }
  } catch (err) {
    console.error("[scheduler]", err instanceof Error ? err.message : err);
  } finally {
    state.running = false;
  }
}

/**
 * Automações (a cada 5 min, em ciclo próprio): escrever um artigo leva minutos, e isso não pode
 * atrasar a publicação dos agendamentos.
 */
async function automationTick() {
  const state = g.__outboxAutomations;
  if (!state || state.running) return;
  state.running = true;
  try {
    const { processAutomations } = await import("@/lib/automation/run");
    const flag = globalThis as typeof globalThis & { __igRefreshAt?: number };
    if (!flag.__igRefreshAt || Date.now() - flag.__igRefreshAt > 12 * 3_600_000) {
      flag.__igRefreshAt = Date.now();
      const { refreshIgTokens } = await import("@/lib/instagram/oauth");
      const renewed = await refreshIgTokens().catch(() => 0);
      if (renewed) console.log(`[instagram] ${renewed} token(s) renovado(s)`);
      const { refreshLiToken } = await import("@/lib/linkedin/oauth");
      if (await refreshLiToken().catch(() => false)) console.log("[linkedin] token renovado");
    }
    for (const r of await processAutomations()) {
      console.log(`[automação] ${r.automationId}: ${r.ok ? "ok" : "falhou"} — ${r.message}`);
    }
    // prospecção da OutBox: garimpo e fila do dia (1x por dia útil), aviso do bloco das 8h30 e resumo das 18h
    const prospect = await import("@/lib/prospect/garimpo");
    const cards = await import("@/lib/prospect/cards");
    const day = await prospect.processProspecting().catch((err) => {
      console.error("[prospecção]", err instanceof Error ? err.message : err);
      return null;
    });
    if (day) console.log(`[prospecção] ${day}`);
    await cards.sendDailyBlock().catch((err) => console.error("[prospecção] bloco do dia:", err instanceof Error ? err.message : err));
    await cards.sendDailySummary().catch((err) => console.error("[prospecção] resumo:", err instanceof Error ? err.message : err));
    // títulos que não recebem clique: confere uma vez a cada 6 h (cada cliente é revisado no máximo 1 vez por semana)
    const titleFlag = globalThis as typeof globalThis & { __titlesAt?: number };
    if (!titleFlag.__titlesAt || Date.now() - titleFlag.__titlesAt > 6 * 3_600_000) {
      titleFlag.__titlesAt = Date.now();
      const { processTitleRefreshes } = await import("@/lib/automation/titles");
      await processTitleRefreshes().catch((err) => console.error("[títulos]", err instanceof Error ? err.message : err));
    }
    const { processIgAutomations } = await import("@/lib/instagram/independent");
    await processIgAutomations().catch((err) => console.error("[instagram] calendário:", err instanceof Error ? err.message : err));
    const { prepareShow } = await import("@/lib/show/compose");
    const show = await prepareShow().catch((err) => {
      console.error("[programa] preparar:", err instanceof Error ? err.message : err);
      return null;
    });
    if (show) console.log(`[programa] ${show}`);
  } catch (err) {
    console.error("[automação]", err instanceof Error ? err.message : err);
  } finally {
    state.running = false;
  }
}

/** Inicia o agendador interno (a cada 60 s). Idempotente por processo. */
export function startScheduler(intervalMs = 60_000): void {
  if (g.__outboxScheduler) return;
  const state: SchedulerState = { timer: null, running: false };
  g.__outboxScheduler = state;
  state.timer = setInterval(() => void tick(), intervalMs);
  state.timer.unref?.();
  const first = setTimeout(() => void tick(), 15_000);
  first.unref?.();
  console.log(`[scheduler] agendador interno ativo (a cada ${Math.round(intervalMs / 1000)} s)`);

  const auto: AutomationState = { timer: null, running: false };
  g.__outboxAutomations = auto;
  auto.timer = setInterval(() => void automationTick(), 5 * 60_000);
  auto.timer.unref?.();
  const firstAuto = setTimeout(() => void automationTick(), 45_000);
  firstAuto.unref?.();
  console.log("[automação] ciclo interno ativo (a cada 5 min)");
}
