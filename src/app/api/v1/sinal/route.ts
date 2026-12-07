import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "@/lib/supabase/admin";
import { normalizeDomain } from "@/lib/content";
import { CONTACT_KINDS, VISIT_SOURCES, type ContactKind, type VisitSource } from "@/lib/placar/types";
import { apiError, authSite, json, preflight, safely } from "../_lib/http";

// POST /api/v1/sinal?site=cliente.com.br — recebe os sinais do /placar.js:
//   {"t":"v","s":"google","l":"/","p":"/"}               → uma visita (1 por visitante a cada 30 min)
//   {"t":"c","k":"whatsapp","s":"google","l":"/","p":"/contato"} → um contato (1 por visitante e tipo a cada 10 min)
// Só aceita envio que vem do próprio domínio do site (cabeçalho Origin). Não guarda IP.

const VISIT_MS = 30 * 60 * 1000;
const CONTACT_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 30_000;
const g = globalThis as typeof globalThis & { __obxSinal?: Map<string, number> };
const seen = (g.__obxSinal ??= new Map<string, number>());

function firstTime(key: string, windowMs: number): boolean {
  const now = Date.now();
  const until = seen.get(key);
  if (until && until > now) return false;
  if (seen.size >= MAX_ENTRIES) {
    for (const [k, exp] of seen) if (exp <= now) seen.delete(k);
    if (seen.size >= MAX_ENTRIES) seen.clear();
  }
  seen.set(key, now + windowMs);
  return true;
}

function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "anon";
}

function hostOf(value: string | null): string {
  if (!value) return "";
  try {
    return normalizeDomain(new URL(value).hostname);
  } catch {
    return "";
  }
}

const cleanPath = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : null);

export async function POST(req: NextRequest) {
  return safely(async () => {
    const auth = await authSite(req);
    if (auth.error) return auth.error;
    const site = auth.site;

    // O sinal precisa vir do próprio site (o navegador sempre manda Origin num POST).
    const origin = hostOf(req.headers.get("origin")) || hostOf(req.headers.get("referer"));
    if (!origin || origin !== normalizeDomain(site.url)) return apiError(403, "Sinal de outro domínio.");

    const raw = await req.text();
    if (raw.length > 2000) return apiError(413, "Sinal grande demais.");
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return apiError(400, "Sinal inválido.");
    }
    const source: VisitSource = VISIT_SOURCES.includes(body.s as VisitSource) ? (body.s as VisitSource) : "outros";
    const visitor = createHash("sha256")
      .update(`${clientIp(req)}|${req.headers.get("user-agent") ?? ""}|${site.id}`)
      .digest("hex")
      .slice(0, 16);

    // limite simples contra abuso: 60 sinais por visitante a cada 10 min
    const burst = `burst|${visitor}|${Math.floor(Date.now() / 600_000)}`;
    const n = (seen.get(burst) ?? 0) + 1;
    seen.set(burst, n);
    if (n > 60) return json({ ok: true, counted: false }, { cache: "no-store" });

    if (body.t === "v") {
      if (!firstTime(`v|${visitor}`, VISIT_MS)) return json({ ok: true, counted: false }, { cache: "no-store" });
      const { error } = await db().rpc("increment_site_visit", { p_site: site.id, p_source: source });
      if (error) console.error("[api/v1/sinal] visita:", error.message);
      return json({ ok: true, counted: !error }, { cache: "no-store" });
    }

    if (body.t === "c") {
      const kind = body.k as ContactKind;
      if (!CONTACT_KINDS.includes(kind)) return apiError(400, "Tipo de contato inválido.");
      if (!firstTime(`c|${visitor}|${kind}`, CONTACT_MS)) return json({ ok: true, counted: false }, { cache: "no-store" });
      const { error } = await db()
        .from("contact_events")
        .insert({ site_id: site.id, kind, source, page: cleanPath(body.p), landing: cleanPath(body.l), visitor });
      if (error) console.error("[api/v1/sinal] contato:", error.message);
      return json({ ok: true, counted: !error }, { cache: "no-store" });
    }

    return apiError(400, "Sinal inválido.");
  });
}

export function OPTIONS() {
  return preflight();
}
