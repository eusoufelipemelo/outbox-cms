"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { gscDisconnect } from "@/lib/google/search-console";
import type { ActionResult } from "@/lib/types";

export async function disconnectSearchConsole(): Promise<ActionResult> {
  await requireAdmin();
  await gscDisconnect();
  revalidatePath("/pautas");
  return { ok: true, message: "Search Console desconectado" };
}
