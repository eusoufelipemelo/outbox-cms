"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { NICHES, type Niche } from "@/lib/prospect/config";
import { createRaioX } from "@/lib/prospect/avulso";
import { raioXUrl } from "@/lib/prospect/cards";

export type RaioXState = { ok: true; url: string; name: string; profile: boolean } | { ok: false; error: string } | null;

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Gera o Raio-X de uma empresa escolhida pela equipe (fora do garimpo diário). */
export async function gerarRaioX(_prev: RaioXState, form: FormData): Promise<RaioXState> {
  await requireUser();
  const name = text(form, "name");
  const city = text(form, "city");
  const query = text(form, "query");
  const site = text(form, "website");
  const niche = text(form, "niche") as Niche;
  if (name.length < 2 || name.length > 120) return { ok: false, error: "Escreva o nome da empresa." };
  if (city.length < 2 || city.length > 60) return { ok: false, error: "Escreva a cidade da empresa." };
  if (query.length < 5 || query.length > 120)
    return {
      ok: false,
      error: "Escreva a busca que o cliente faz no Google, por exemplo: móveis planejados em Brasília.",
    };
  if (!NICHES[niche]) return { ok: false, error: "Escolha o nicho." };
  let website: string | null = null;
  if (site) {
    try {
      website = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).toString();
    } catch {
      return {
        ok: false,
        error: "O endereço do site não parece certo. Exemplo: boavistabrasilia.com.br",
      };
    }
  }
  try {
    const { code, profile } = await createRaioX({
      name,
      city,
      query,
      website,
      niche,
    });
    revalidatePath("/prospeccao");
    return { ok: true, url: raioXUrl(code), name, profile };
  } catch (err) {
    return {
      ok: false,
      error: `Não deu para gerar o Raio-X: ${err instanceof Error ? err.message : "erro desconhecido"}. Tente de novo em alguns minutos.`,
    };
  }
}
