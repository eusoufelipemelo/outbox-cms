import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { env } from "@/lib/env";
import { finishLogin } from "@/lib/google/oauth";
import { finishGscLogin, GSC_STATE_PREFIX } from "@/lib/google/search-console";

/** Retorno do login no Google: confere o state e guarda a autorização. */
export async function GET(req: NextRequest) {
  await requireAdmin();
  const jar = await cookies();
  const { searchParams } = req.nextUrl;

  // login do Search Console (começa em /api/google/search-console e volta para Pautas)
  if (searchParams.get("state")?.startsWith(GSC_STATE_PREFIX)) {
    const expectedGsc = jar.get("gsc_state")?.value;
    jar.delete({ name: "gsc_state", path: "/api/google" });
    const backGsc = (q: string) => NextResponse.redirect(`${env.appUrl}/pautas?${q}`);
    if (searchParams.get("error")) return backGsc("gsc=negado");
    const gscCode = searchParams.get("code");
    if (!gscCode || !expectedGsc || searchParams.get("state") !== expectedGsc) return backGsc("gsc=estado");
    try {
      await finishGscLogin(gscCode);
      return backGsc("gsc=conectado");
    } catch (err) {
      console.error("[search-console] login:", err instanceof Error ? err.message : err);
      return backGsc("gsc=token");
    }
  }

  const expected = jar.get("gbp_state")?.value;
  jar.delete({ name: "gbp_state", path: "/api/google" });
  const back = (q: string) => NextResponse.redirect(`${env.appUrl}/google-empresas?${q}`);

  if (searchParams.get("error")) return back("erro=negado");
  const code = searchParams.get("code");
  if (!code || !expected || searchParams.get("state") !== expected) return back("erro=estado");
  try {
    await finishLogin(code);
    return back("conectado=1");
  } catch (err) {
    console.error("[google] login:", err instanceof Error ? err.message : err);
    return back("erro=token");
  }
}
