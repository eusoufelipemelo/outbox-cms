"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { getPlacar } from "./data";
import type { ActionResult } from "@/lib/types";
import type { SnapshotMetrics } from "./types";

// Ações da equipe no Placar: as 3 perguntas do negócio e o registro do "antes".

const MISSING = /does not exist|schema cache|Could not find/i;
const NOT_READY = "O banco ainda não tem as tabelas do placar. Rode a migração 023 no Supabase.";

function num(v: FormDataEntryValue | null, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}): number | null | "invalid" {
  const s = String(v ?? "").trim().replace(/\s|R\$|%/g, "");
  if (!s) return null;
  // aceita 1.500,50 e 1500.50
  const normalized = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < min || n > max) return "invalid";
  return n;
}

export async function saveBusinessNumbers(clientId: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  await requireUser();
  const avg = num(formData.get("avg_ticket"), { max: 100_000_000 });
  const margin = num(formData.get("margin_pct"), { max: 100 });
  const close = num(formData.get("close_rate"), { max: 10 });
  const fieldErrors: Record<string, string> = {};
  if (avg === "invalid") fieldErrors.avg_ticket = "Use só números, como 4.500.";
  if (margin === "invalid") fieldErrors.margin_pct = "Um número de 0 a 100.";
  if (close === "invalid") fieldErrors.close_rate = "Um número de 0 a 10.";
  if (Object.keys(fieldErrors).length) return { ok: false, error: "Confira os números.", fieldErrors };

  const { error } = await db()
    .from("clients")
    .update({
      avg_ticket: avg,
      margin_pct: margin,
      // guardado em porcentagem: "3 de cada 10" vira 30
      close_rate: close === null ? null : Math.round((close as number) * 1000) / 100,
    })
    .eq("id", clientId);
  if (error) return { ok: false, error: MISSING.test(error.message) ? NOT_READY : error.message };
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Números do negócio salvos" };
}

export async function registerBefore(clientId: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const placar = await getPlacar(clientId);
  if (!placar.ready) return { ok: false, error: NOT_READY };

  const fields = ["gbpViews", "gbpCalls", "gbpRoutes", "gbpWebsite", "gbpReviews"] as const;
  const manual: Partial<SnapshotMetrics> = {};
  const fieldErrors: Record<string, string> = {};
  for (const f of fields) {
    const v = num(formData.get(f), { max: 10_000_000 });
    if (v === "invalid") fieldErrors[f] = "Só números inteiros.";
    else manual[f] = v === null ? null : Math.round(v);
  }
  const rating = num(formData.get("gbpRating"), { max: 5 });
  if (rating === "invalid") fieldErrors.gbpRating = "Uma nota de 0 a 5, como 4,8.";
  else manual.gbpRating = rating;
  if (Object.keys(fieldErrors).length) return { ok: false, error: "Confira os números do Perfil.", fieldErrors };

  // Visitas e contatos só entram no antes quando o script já mediu o período
  // inteiro. Com poucos dias de medição, um "0" faria o painel do cliente
  // comparar com um antes que nunca foi medido.
  const measuredDays = placar.firstSignalAt
    ? (Date.now() - new Date(`${placar.firstSignalAt}T00:00:00-03:00`).getTime()) / 86_400_000
    : 0;
  const measured = measuredDays >= 27;
  const metrics: SnapshotMetrics = {
    reads: placar.reads.value,
    visits: measured ? placar.visits.value : null,
    visitsFromGoogle: measured ? placar.visits.fromGoogle.value : null,
    contacts: measured ? placar.contacts.value : null,
    contactsFromGoogle: measured ? placar.contacts.fromGoogle.value : null,
    impressions: placar.search?.impressions ?? null,
    clicks: placar.search?.clicks ?? null,
    ...manual,
  };
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 600) || null;

  const row = { taken_at: new Date().toISOString(), diagnostic_id: placar.score.diagnosticId, score: placar.score.value, metrics, notes, created_by: user.id };
  const { error } = placar.before
    ? await db().from("presence_snapshots").update(row).eq("id", placar.before.id)
    : await db().from("presence_snapshots").insert({ ...row, client_id: clientId, kind: "antes" });
  if (error) return { ok: false, error: MISSING.test(error.message) ? NOT_READY : error.message };
  revalidatePath(`/clientes/${clientId}`);
  revalidatePath("/cliente");
  return { ok: true, message: placar.before ? "O antes foi atualizado" : "O antes foi registrado" };
}
