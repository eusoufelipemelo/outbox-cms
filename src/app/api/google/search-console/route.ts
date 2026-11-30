import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { env } from "@/lib/env";
import { loadSettings } from "@/lib/settings";
import { oauthConfigured } from "@/lib/google/oauth";
import { GSC_STATE_PREFIX, gscAuthUrl } from "@/lib/google/search-console";

/** Início do login no Google para o Search Console (só administradores). Volta pelo mesmo /api/google/callback. */
export async function GET() {
  await requireAdmin();
  await loadSettings();
  if (!oauthConfigured()) return NextResponse.redirect(`${env.appUrl}/pautas?gsc=configuracao`);
  const state = `${GSC_STATE_PREFIX}${randomBytes(16).toString("hex")}`;
  (await cookies()).set("gsc_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google", maxAge: 600 });
  return NextResponse.redirect(gscAuthUrl(state));
}
