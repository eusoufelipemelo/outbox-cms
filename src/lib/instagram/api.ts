import "server-only";
import type { IgAccount } from "./oauth";

/**
 * Publicação no Instagram (Content Publishing API): cria o contêiner de mídia, espera ficar
 * pronto e publica. Imagens precisam estar em URL pública e em JPEG.
 */

const BASE = "https://graph.instagram.com";

export class IgError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "IgError";
  }
}

// Trava do limite da API (app "Em desenvolvimento" na Meta: ~200 chamadas por hora).
// - A Meta informa o consumo nos cabeçalhos X-App-Usage / X-Business-Use-Case-Usage (0 a 100%).
// - Acima de USO_MAX não começamos uma publicação nova.
// - Depois de um erro de limite, NENHUMA chamada ao Instagram por 1 hora (insistir pode marcar a conta).
const USO_MAX = 70;
const PAUSA_MS = 60 * 60_000;
const g = globalThis as unknown as { __igPausaAte?: number; __igUso?: number };

export function igPausadoAte(): number | null {
  return g.__igPausaAte && g.__igPausaAte > Date.now() ? g.__igPausaAte : null;
}

function lerUso(res: Response): number {
  let max = 0;
  for (const h of ["x-app-usage", "x-business-use-case-usage", "x-ad-account-usage"]) {
    const raw = res.headers.get(h);
    if (!raw) continue;
    for (const m of raw.matchAll(/"(?:call_count|total_cputime|total_time|acc_id_util_pct)"\s*:\s*(\d+(?:\.\d+)?)/g)) max = Math.max(max, Number(m[1]));
  }
  return max;
}

function horaBR(ms: number) {
  return new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
}

async function call<T>(acc: IgAccount, path: string, params: Record<string, string> = {}, method: "GET" | "POST" = "POST"): Promise<T> {
  const pausa = igPausadoAte();
  if (pausa) throw new IgError(`Instagram em pausa até ${horaBR(pausa)} por causa do limite da API. Nada foi enviado.`, 429);
  const body = new URLSearchParams({ ...params, access_token: acc.token });
  const url = method === "GET" ? `${BASE}/${path}?${body}` : `${BASE}/${path}`;
  const res = await fetch(url, { method, ...(method === "POST" ? { body } : {}), signal: AbortSignal.timeout(60_000) });
  g.__igUso = lerUso(res);
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } };
  if (!res.ok || json.error) {
    const e = json.error;
    const msg = e?.error_user_msg ?? e?.message ?? `HTTP ${res.status}`;
    console.error(`[instagram] erro ${e?.code ?? res.status}/${e?.error_subcode ?? "-"} em ${method} ${path.split("/").pop()}: ${msg} (uso ${g.__igUso}%)`);
    if (e?.code === 190) throw new IgError("A autorização do Instagram venceu. Peça ao cliente para conectar a conta de novo.", 401);
    if (e?.code === 4 || e?.code === 9 || e?.code === 17 || e?.code === 32 || e?.code === 613 || res.status === 429) {
      g.__igPausaAte = Date.now() + PAUSA_MS;
      throw new IgError(`Limite da API do Instagram atingido (código ${e?.code ?? 429}). Pausado até ${horaBR(g.__igPausaAte)}, sem novas tentativas.`, 429);
    }
    throw new IgError(`Instagram: ${msg}`.slice(0, 300), res.status || 502);
  }
  return json;
}

/** Antes de publicar: uma chamada leve para ler o consumo atual. Acima de USO_MAX, não começa. */
async function conferirFolga(acc: IgAccount): Promise<void> {
  type Limite = { data?: { quota_usage?: number; config?: { quota_total?: number } }[] };
  let r: Limite = {};
  try {
    r = await call<Limite>(acc, `${acc.igUserId}/content_publishing_limit`, { fields: "quota_usage,config" }, "GET");
  } catch (err) {
    // limite ou autorização vencida param tudo; qualquer outro erro desta consulta não impede a publicação
    if (err instanceof IgError && (err.status === 429 || err.status === 401)) throw err;
  }
  const uso = g.__igUso ?? 0;
  if (uso >= USO_MAX) throw new IgError(`A API do Instagram está com ${uso}% do limite da hora usado. Para não insistir, o post não foi enviado; tente de novo em 1 hora.`, 429);
  const q = r.data?.[0];
  if (q?.quota_usage != null && q.config?.quota_total != null && q.quota_usage >= q.config.quota_total) {
    throw new IgError(`A conta já publicou ${q.quota_usage} posts pela API nas últimas 24 h (máximo ${q.config.quota_total}).`, 429);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitReady(acc: IgAccount, containerId: string, tentativas = 12): Promise<void> {
  for (let i = 0; i < tentativas; i++) {
    const r = await call<{ status_code?: string }>(acc, containerId, { fields: "status_code" }, "GET");
    if (!r.status_code || r.status_code === "FINISHED" || r.status_code === "PUBLISHED") return;
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new IgError("O Instagram recusou a mídia (formato ou tamanho). Imagem: JPEG até 8 MB. Vídeo: MP4 H.264.", 422);
    await sleep(5000);
  }
  throw new IgError("O Instagram demorou demais para processar a imagem. Tente de novo.", 504);
}

async function publish(acc: IgAccount, creationId: string): Promise<{ id: string; permalink: string | null }> {
  await waitReady(acc, creationId);
  const r = await call<{ id: string }>(acc, `${acc.igUserId}/media_publish`, { creation_id: creationId });
  const info = await call<{ permalink?: string }>(acc, r.id, { fields: "permalink" }, "GET").catch(() => ({ permalink: undefined }));
  return { id: r.id, permalink: info.permalink ?? null };
}

/** Post de uma imagem no feed. */
export async function publishImage(acc: IgAccount, imageUrl: string, caption: string) {
  await conferirFolga(acc);
  const c = await call<{ id: string }>(acc, `${acc.igUserId}/media`, { image_url: imageUrl, caption });
  return publish(acc, c.id);
}

/** Carrossel (2 a 10 itens). Cada item é imagem ou, quando tem `video`, vídeo (lâmina com movimento). */
export async function publishCarousel(acc: IgAccount, items: (string | { url: string; video?: string | null })[], caption: string) {
  const list = items.slice(0, 10).map((it) => (typeof it === "string" ? { url: it, video: null } : { url: it.url, video: it.video ?? null }));
  if (list.length < 2 && !list[0]?.video) return publishImage(acc, list[0].url, caption);
  await conferirFolga(acc);
  // cria todos os itens primeiro (o Instagram processa os vídeos em paralelo)...
  const children: string[] = [];
  for (const it of list) {
    const c = it.video
      ? await call<{ id: string }>(acc, `${acc.igUserId}/media`, { media_type: "VIDEO", video_url: it.video, is_carousel_item: "true" })
      : await call<{ id: string }>(acc, `${acc.igUserId}/media`, { image_url: it.url, is_carousel_item: "true" });
    children.push(c.id);
  }
  // ...e só depois confere o estado de todos, com calma: consultar a cada 3 s estoura o limite da API
  // (aconteceu em 02/12/2026 com 9 vídeos: "Limite de publicações atingido").
  await waitAllReady(acc, children, list.some((it) => it.video));
  const parent = await call<{ id: string }>(acc, `${acc.igUserId}/media`, { media_type: "CAROUSEL", children: children.join(","), caption });
  return publish(acc, parent.id);
}

/**
 * Espera vários contêineres ficarem prontos gastando o MÍNIMO de chamadas:
 * confere UM contêiner por vez (o primeiro pendente) a cada 20 s (imagens: 5 s). Quando ele fica pronto,
 * passa ao próximo, que em geral já terminou junto. 10 vídeos ≈ 10 a 30 consultas, não centenas
 * (consultar todos a cada 15 s estourou o limite em 02 e 03/12/2026).
 */
async function waitAllReady(acc: IgAccount, ids: string[], hasVideo: boolean): Promise<void> {
  const pending = [...ids];
  const interval = hasVideo ? 20_000 : 5_000;
  const deadline = Date.now() + (hasVideo ? 10 * 60_000 : 2 * 60_000);
  await sleep(hasVideo ? 30_000 : 3_000);
  while (pending.length) {
    const r = await call<{ status_code?: string }>(acc, pending[0], { fields: "status_code" }, "GET");
    if (!r.status_code || r.status_code === "FINISHED" || r.status_code === "PUBLISHED") {
      pending.shift();
      continue;
    }
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new IgError("O Instagram recusou uma das mídias (imagem: JPEG até 8 MB; vídeo: MP4 H.264).", 422);
    if (Date.now() > deadline) throw new IgError("O Instagram demorou demais para processar os vídeos. Tente de novo mais tarde.", 504);
    await sleep(interval);
  }
}

/** Story de imagem (a API não põe figurinhas, links nem música). */
export async function publishStory(acc: IgAccount, imageUrl: string) {
  await conferirFolga(acc);
  const c = await call<{ id: string }>(acc, `${acc.igUserId}/media`, { image_url: imageUrl, media_type: "STORIES" });
  return publish(acc, c.id);
}
