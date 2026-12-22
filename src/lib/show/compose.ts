import "server-only";
import { z } from "zod";
import { db } from "@/lib/supabase/admin";
import { generate } from "@/lib/ai/server";
import { findCorrupted } from "@/lib/ai/corrupted";
import { generateImage, imagesEnabled } from "@/lib/ai/image";
import { pick } from "@/lib/settings-store";
import { loadSettings } from "@/lib/settings";
import { sendMessage, telegramEnabled } from "@/lib/automation/telegram";
import { publishIgPost, upload } from "@/lib/instagram/compose";
import { igAccount } from "@/lib/instagram/oauth";
import { latestAiNews, POLITICAL, type NewsItem } from "./news";
import { programById, programFor, type Program } from "./programs";
import { avatarData, editorialClosing, editorialCover, editorialSlide, EDITORIAL_COVER, EDITORIAL_IMAGE, PORTRAIT_COVER, fitJpeg, photoData, tweetJpeg, tweetSlide, TWEET_IMAGE, zoomedData, type Author } from "./art";
import { IG_CAROUSEL_MAX, type SlideSpec } from "./spec";
import { completeDraft } from "./complete";
import { deliverPreviews, hasShowPost, RELEASED_BY_HAND } from "./preview";

/**
 * Programa diário do Instagram da OutBox: um carrossel no formato tweet por dia, com o programa
 * da grade. Fica pronto 1 hora antes, vai para o Telegram com o botão de cancelar (janela de veto)
 * e é publicado sozinho no horário.
 */

const TZ = "America/Sao_Paulo";
const VETO_MINUTES = 60;

/** Estilo das imagens de apoio: claras, editoriais, no clima do modo claro da OutBox. */
const SHOW_IMAGE_STYLE =
  " Clean, bright editorial photograph with soft natural light, set in the real place the scene describes (a workshop, a clinic, a shop counter, a kitchen, a street, a home desk, a warehouse), not a generic white studio or empty white office, with a small touch of orange (#F15532) as an accent in an object or light." +
  " Real proportions, nothing floating or oversized. No text, letters, numbers, logos, brand marks or watermarks; no readable screens or app interfaces; no real or famous people.";

const MEME_IMAGE_STYLE =
  " Playful, original 3D cartoon illustration with expressive characters, bright clean background, soft studio light, a touch of orange (#F15532)." +
  " Funny but tasteful. No text, letters, speech bubbles, logos or real people.";

export type ShowContext = { clientId: string; author: Author; chatId: string | null; /** A capa de hoje é a foto do Felipe com a manchete (também nos dias de tweet). */ photoCover?: boolean };

/** Cliente OutBox, conta do Instagram conectada e o autor dos posts (foto e nome do Felipe). */
export async function showContext(): Promise<ShowContext> {
  const { data: c } = await db().from("clients").select("id, telegram_chat_id").ilike("name", "OutBox%").neq("status", "archived").limit(1).maybeSingle();
  const client = c as { id: string; telegram_chat_id: string | null } | null;
  if (!client) throw new Error("Cliente OutBox não encontrado.");
  const acc = await igAccount(client.id);
  if (!acc) throw new Error("O Instagram da OutBox não está conectado.");
  const { data: p } = await db()
    .from("profiles")
    .select("name, avatar_url")
    .eq("role", "admin")
    .eq("status", "active")
    .not("avatar_url", "is", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  const profile = p as { name: string | null; avatar_url: string | null } | null;
  return {
    clientId: client.id,
    chatId: client.telegram_chat_id,
    author: {
      name: profile?.name?.trim() || "Felipe Melo",
      handle: acc.username ?? "eusoufelipemelo",
      avatar: await avatarData(profile?.avatar_url ?? null),
      photo: await photoData(profile?.avatar_url ?? null),
    },
  };
}

const slideSchema = z.object({
  title: z.string().describe("Título curto da lâmina, 2 a 4 palavras, no máximo 26 caracteres (conte). Ex.: 'Foto real vende'. Sem ponto final."),
  text: z.string().describe("Texto da lâmina: UMA frase curta e direta, no máximo 12 palavras (até 80 caracteres). Sem rótulo no começo (nada de 'O caso:', 'Fechamento:', nome do quadro), sem markdown, sem asteriscos."),
  bold: z.string().describe("Frase de impacto com no máximo 6 palavras (até 40 caracteres), com ideia NOVA: não repete nem resume o texto da mesma lâmina. Sem asteriscos."),
  image_prompt: z.string().describe("Cena da imagem de apoio em inglês, 1 frase concreta e visual que combine com o tema da lâmina (ex.: a red map pin on a city street map, a magnifying glass over a shop window, a speedometer needle in the green, a smartphone on a shop counter). Nunca cite nomes de pessoas (nem o do autor), marcas, empresas ou produtos; objetos genéricos e sem logotipo; nada escrito."),
});

const postSchema = z.object({
  cover: slideSchema.describe("Capa: só o gancho que faz parar de rolar (curiosidade ou benefício), em uma frase que faz sentido sozinha (nunca responde a uma pergunta que não foi feita). O negrito chama para arrastar."),
  slides: z.array(slideSchema).describe("Lâminas de conteúdo, em ordem. Cada uma traz uma informação nova; nenhuma repete a capa ou outra lâmina."),
  closing: z.string().describe("Frase final da última lâmina (sem imagem), até 110 caracteres, sem rótulo e sem asteriscos."),
  caption: z.string().describe("Legenda em português do Brasil, curta e direta: 2 ou 3 parágrafos curtos (250 a 600 caracteres), com a ideia principal, uma pergunta e um convite para comentar. Sem hashtags e sem a palavra Fonte (o sistema coloca)."),
  hashtags: z.array(z.string()).describe("6 a 12 hashtags sem #, em português, sobre o tema do post (IA, sites, Google, SEO local, pequenas empresas)."),
  sources: z.array(z.string()).describe("Links das notícias usadas (exatamente como vieram na lista). Vazio se o programa não usa notícias."),
  headline: z.string().describe("Manchete da capa editorial: 5 a 10 palavras, no máximo 60 caracteres (conte), forte e curiosa, como chamada de TV. Uma frase só. Sem aspas, sem ponto final, sem emoji."),
  cover_image_prompt: z.string().describe("Objeto principal da foto da capa, em inglês, 3 a 8 palavras, concreto e fotografável, que simboliza o assunto (ex.: 'a smartphone glowing on a dark desk', 'a robotic hand holding a paper receipt'). Sem pessoas, sem telas com texto, sem nomes, marcas ou palavras escritas."),

});

/** Pedido de imagem sem nome de gente (o modelo desenhava sósias, ex.: "Felipe Melo" virou o jogador) e sem pedido de texto. */
function imagePrompt(prompt: string, authorName: string): string {
  let p = prompt;
  for (const part of [authorName, ...authorName.split(/\s+/)].filter((x) => x.length > 2)) {
    p = p.replace(new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "");
  }
  p = p.replace(/["“”][^"“”]{1,60}["“”]/g, ""); // títulos entre aspas viram letreiro na imagem
  return `${p.replace(/\s+/g, " ").trim()} Anonymous generic people only (never a specific or famous person, faces not the focus). Absolutely no text, words, titles, letters or captions anywhere in the image.`;
}

/** Tira markdown, rótulos e repetição; corta no fim de uma frase para caber na lâmina. */
function clean(text: string, max: number, program?: string): string {
  let t = text.replace(/\*\*?|__|#{1,6}\s/g, "").replace(/\s+/g, " ").trim();
  if (program) t = t.replace(new RegExp(`^${program.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[:!.\\s-]*`, "i"), "").trim();
  t = t.replace(/^(o caso|o detalhe que importa|fechamento|resumo|contexto|minha opini[aã]o|gancho|capa)\s*:\s*/i, "");
  // "Mito ou Verdade? Comenta aí." sem o nome do quadro virava "? Comenta aí." (e a lâmina saía com um "?" solto)
  t = t.replace(/^[\s?!.,;:—–-]+/, "");
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (t.length <= max) return t;
  // passou do limite: fica com as frases inteiras que cabem; nunca corta no meio com reticências
  const sentences = t.match(/[^.!?]+[.!?]+/g) ?? [];
  let out = "";
  for (const sn of sentences) {
    if ((out + sn).trim().length > max) break;
    out += sn;
  }
  return out.trim() || t.slice(0, t.lastIndexOf(" ", max)).replace(/[,;:\s]+$/, "");
}

/** Texto de verdade (pelo menos 3 palavras), não só pontuação ou um pedaço solto. */
function meaningful(t: string | null | undefined): boolean {
  return (t?.match(/\p{L}{2,}/gu)?.length ?? 0) >= 3;
}

function slideText(s: { text: string; bold: string }, program: string): { text: string; bold: string } {
  // Pouco texto (regra de 02/12/2026): no máximo uma frase curta e um negrito curto.
  let bold = clean(s.bold, 50, program);
  const text = clean(s.text, 92, program);
  // o negrito às vezes vem repetido (ou só reescrito) dentro do texto: tira o negrito, nunca um pedaço do texto
  if (bold && (text.includes(bold) || overlap(text, bold) >= 0.6)) bold = "";
  if (!text) return { text: bold, bold: "" };
  return { text, bold };
}

function newsBlock(news: NewsItem[]): string {
  return news.map((n, i) => `${i + 1}. [${n.source}] ${n.title}${n.summary ? ` — ${n.summary.slice(0, 240)}` : ""}\n   ${n.link}`).join("\n");
}

async function recentTitles(clientId: string): Promise<string[]> {
  const { data } = await db().from("ig_posts").select("slides").eq("client_id", clientId).eq("source", "show").order("created_at", { ascending: false }).limit(14);
  return ((data ?? []) as { slides: { title?: string }[] }[]).map((r) => r.slides?.[0]?.title ?? "").filter(Boolean);
}

type PostDraft = z.infer<typeof postSchema>;

/** Texto com "autocorreção" da IA ("pera, corrigindo", "ou melhor"): sinal de número inventado. Reescreve. */
const SELF_FIX = /(corrigindo|\bpera[,.]|\bops[,.!]|ou melhor,|\bdigo,|\berrata)/i;
function selfCorrects(p: PostDraft): boolean {
  return SELF_FIX.test([p.headline, ...[p.cover, ...p.slides].flatMap((x) => [x.title, x.text, x.bold]), p.closing, p.caption].join(" "));
}

/** Regra do Felipe (02/12/2026): nunca dizer que o site não é necessário. */
const SEM_SITE = /(n[aã]o\s+(precisa|precisam|é preciso|e preciso|depende)\s+(de\s+|ter\s+(um\s+)?)?site|sem\s+(precisar\s+de\s+|ter\s+(um\s+)?)?site|site\s+(é|e)\s+opcional|dispensa\s+(o\s+)?site|nem\s+precisa\s+de\s+site|com\s+ou\s+sem\s+site)/i;
function negaSite(p: PostDraft): boolean {
  return SEM_SITE.test([p.headline, ...[p.cover, ...p.slides].flatMap((x) => [x.title, x.text, x.bold]), p.closing, p.caption].join(" "));
}

function isPolitical(p: PostDraft): boolean {
  const all = [p.headline, p.cover.text, p.cover.bold, ...p.slides.flatMap((x) => [x.text, x.bold]), p.closing, p.caption, ...p.hashtags].join(" ");
  return POLITICAL.test(all);
}

const STOP = new Set("a o e é de da do das dos em no na nos nas um uma uns umas que para pra por com sem se seu sua seus suas você isso isto esse essa este esta mais menos muito já não sim ao aos à às como mas ou eu me meu minha te ele ela eles elas foi ser ter tem vai agora hoje".split(" "));

function words(t: string): Set<string> {
  return new Set(
    t
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

/** Quanto duas frases dizem a mesma coisa (palavras em comum sobre a menor). */
function overlap(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.min(x.size, y.size);
}

/** Duas lâminas contando a mesma coisa (ex.: capa e lâmina 2 com a mesma notícia em outras palavras). */
function repeats(p: PostDraft): boolean {
  const all = [p.cover, ...p.slides].map((x) => `${x.text} ${x.bold}`);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (overlap(all[i], all[j]) >= 0.4) return true;
  return false;
}

/** A IA às vezes "quebra" no meio da resposta: reescreve, e se insistir não deixa nada sair. */
const WRITE_ATTEMPTS = 3;
async function writePost(...args: Parameters<typeof askPost>): Promise<PostDraft> {
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt++) {
    const draft = await askPost(...args);
    const bad = findCorrupted(draft);
    if (!bad) {
      const [program, ctx] = args;
      const isCapa = program.format === "capa";
      return completeDraft(draft, { headline: isCapa || Boolean(ctx.photoCover), coverObject: isCapa && !ctx.photoCover }, program.name);
    }
    console.warn(`[programa] texto corrompido (tentativa ${attempt}) em ${bad.path}, ${bad.why}: ${JSON.stringify(bad.text)}`);
  }
  throw new Error(`A IA devolveu texto corrompido ${WRITE_ATTEMPTS} vezes seguidas.`);
}

async function askPost(program: Program, ctx: ShowContext, news: NewsItem[], used: string[], strict: boolean, repeat = false): Promise<PostDraft> {
  const max = Math.min(program.slides[1], IG_CAROUSEL_MAX - 2);
  const min = Math.min(program.slides[0], max);
  return generate(
    postSchema,
    {
      system: `Você escreve os carrosséis do Instagram de ${ctx.author.name} (@${ctx.author.handle}), dono da agência OutBox e criador do método Google Sem Mistério, que ensina IA, sites e Google (SEO e GEO) para donos de pequenas e médias empresas no Brasil.
REGRA PRINCIPAL: POUCO TEXTO. O mercado enche os posts de texto; aqui é o contrário. Cada lâmina tem UMA ideia, dita em uma frase curta (no máximo 12 palavras) e um negrito de no máximo 6 palavras. Direto ao ponto, sem enrolação, fácil para qualquer pessoa entender. Se der para dizer com menos palavras, diga.
Sem números, porcentagens ou estatísticas inventadas: só use números que estejam no briefing do quadro.
REGRA ABSOLUTA DO NEGÓCIO: o SITE é essencial. A OutBox vende site, gestão de blog e Google Empresa. Nunca diga nem insinue que não precisa de site, que dá para aparecer no Google sem site, que o site é opcional ou que o Perfil da Empresa substitui o site. Quando falar de site, mostre que ele é indispensável para aparecer no Google e nas IAs.
Formato tweet: cada lâmina é um parágrafo curto e direto, em primeira pessoa, como se o Felipe estivesse conversando, seguido de uma frase de impacto em negrito.
Tom: brasileiro, próximo, confiante, sem jargão, sem exagero, sem emoji nas lâminas. Use "você".
O perfil é como um programa de TV com vários quadros. O quadro de hoje é "${program.name}".
Regras de verdade: notícias, números, preços, datas e nomes só se estiverem na lista de notícias; nunca invente fatos, lançamentos ou citações. Cite a fonte no texto de forma natural ("segundo a OpenAI", "a Google anunciou").
Escolha de notícia: prefira lançamentos, recursos novos, usos práticos e avanços que ajudam empresas e pessoas. Fuja de processos, escândalos, demissões e polêmicas.
REGRA ABSOLUTA: nada político. Não cite governos, políticos, partidos, eleições, leis, regulação, tarifas, guerras ou disputas entre países, nem de passagem.${strict ? "\nATENÇÃO: a versão anterior saiu com assunto político e foi descartada. Escolha outra notícia e outro ângulo, 100% sobre tecnologia e negócios." : ""}
Nunca se corrija no meio do texto ("pera, corrigindo", "quer dizer", "ops"): escreva o dado certo de primeira, exatamente como está na notícia.
Pouco texto: quem rola o feed lê em 2 segundos. Uma ideia por lâmina. Nada de parágrafo.
Nada de repetição: a capa só fisga; a primeira lâmina de conteúdo já entrega a informação; cada lâmina avança a história; o negrito nunca repete o texto da própria lâmina.${repeat ? "\nATENÇÃO: a versão anterior foi descartada (repetiu informação entre lâminas, se corrigiu no meio do texto, faltou lâmina ou disse que o site não é necessário)." : ""}
Sem markdown: nada de asteriscos, títulos ou rótulos. O negrito é o campo "bold", separado.
Português do Brasil correto.`,
      user: `Quadro de hoje: ${program.name}
O que o quadro faz: ${program.brief}
Quantidade de lâminas de conteúdo: ${min === max ? `exatamente ${max}` : `${min} a ${max}`} (fora a capa e o fechamento). Cada uma com uma informação nova.
Formato de hoje: ${program.format === "capa" ? "EDITORIAL (capa com foto e manchete gigante; lâminas com título laranja, texto curto e a frase de impacto em laranja). Capriche na manchete e nos títulos. O campo cover não é usado" : ctx.photoCover ? "TWEET com capa de foto (a capa é uma foto do Felipe com a manchete gigante, campo headline; depois vêm as lâminas em formato tweet). Capriche na manchete: ela é o gancho. O campo cover não é usado e os títulos não aparecem" : "TWEET (a capa é o campo cover; manchete e títulos não aparecem)"}.
Frase de fechamento sugerida: ${program.closing}
Evite repetir estes posts recentes: ${used.join(" | ") || "nenhum"}
${program.news ? `\nNotícias de IA das últimas horas (use só estas):\n${newsBlock(news)}` : ""}

Escreva o carrossel.`,
    },
    { maxTokens: 10_000, timeoutMs: 200_000, effort: "medium", task: "programa" },
  );
}

/**
 * Book fotográfico do Felipe: fotos na Mídia do cliente OutBox com "book felipe" na descrição.
 * Cada fechamento usa uma diferente, evitando as usadas nos últimos posts. Sem book, usa a foto do perfil.
 */
export async function bookPhoto(clientId: string, avoid: string[] = [], forCover = false): Promise<{ id: string; url: string; data: string } | null> {
  const { data } = await db().from("media").select("id, url, alt").eq("client_id", clientId).ilike("alt", "%book felipe%").limit(200);
  // na capa o rosto precisa aparecer grande: a foto em reunião fica só para o fechamento
  const all = ((data ?? []) as { id: string; url: string; alt: string }[]).filter((m) => !forCover || !/reuni[aã]o/i.test(m.alt));
  if (!all.length) return null;
  const { data: recent } = await db().from("ig_posts").select("slides").eq("client_id", clientId).eq("source", "show").order("created_at", { ascending: false }).limit(Math.min(10, Math.max(1, all.length - 1)));
  const used = new Set(((recent ?? []) as { slides: { photo_id?: string }[] }[]).flatMap((r) => r.slides.map((sl) => sl.photo_id).filter(Boolean) as string[]));
  for (const id of avoid) used.add(id);
  const pool = all.filter((m) => !used.has(m.id));
  const pickFrom = pool.length ? pool : all;
  const chosen = pickFrom[Math.floor(Math.random() * pickFrom.length)];
  const img = await photoData(chosen.url);
  return img ? { id: chosen.id, url: chosen.url, data: img } : null;
}

/** Teste pedido pelo Felipe em 21/12/2026: a foto dele na capa dos próximos 6 posts. Depois volta sozinho à capa de objeto. */
const PHOTO_COVER_TEST = { since: "2026-12-21T00:00:00-03:00", posts: 6 };

/** Ainda faltam posts do teste? Só contam os que foram ao ar (cancelado e rascunho não gastam a vez). */
async function photoCoverDue(clientId: string): Promise<boolean> {
  const { data, error } = await db().from("ig_posts").select("slides").eq("client_id", clientId).eq("source", "show").eq("status", "published").gte("created_at", new Date(PHOTO_COVER_TEST.since).toISOString()).limit(60);
  if (error) {
    console.warn("[programa] não deu para contar as capas com foto:", error.message);
    return false;
  }
  const done = (data as { slides: { spec?: SlideSpec }[] }[]).filter((r) => r.slides?.[0]?.spec?.kind === "cover" && r.slides[0].spec.portrait).length;
  return done < PHOTO_COVER_TEST.posts;
}

const CLOSING_CTA = "Quer ajuda com IA, site ou Google? Link na bio.";

/** A capa é sempre um objeto: pessoa gerada pela IA na capa parece o Felipe (ou um sósia de alguém). */
const PERSON = /\b(man|men|woman|women|person|people|guy|girl|boy|face|faces|portrait|businessman|businesswoman|entrepreneur|worker|human|humans|someone|crowd|team|employee|owner|he|she|his|her)\b/i;
const COVER_FALLBACK = "a vintage brass magnifying glass resting on an open notebook";

/** Foto de capa do editorial: still-life realista do objeto que simboliza o assunto, sem texto. */
function coverPrompt(object: string, authorName: string): string {
  const thing = PERSON.test(object) ? COVER_FALLBACK : object;
  return `Photorealistic moody studio still-life photograph of ${imagePrompt(thing, authorName).replace(/ Anonymous generic people only.*$/, "")}, large and centered in the upper half of the frame, dramatic soft side light, a subtle warm orange (#F15532) rim light, deep charcoal background fading to near-black at the bottom, shallow depth of field. No people. Plain unbranded surfaces. The image contains no text, no letters, no numbers, no signs, no logos and no screens.`;
}

/** Gera a foto de apoio já no tamanho da lâmina, guarda e devolve a URL. */
export async function makeSupportImage(clientId: string, scene: string, authorName: string, look: "show" | "meme", editorial: boolean): Promise<string> {
  const style = look === "meme" ? MEME_IMAGE_STYLE : SHOW_IMAGE_STYLE;
  const { bytes } = await generateImage({ prompt: `${imagePrompt(scene, authorName)} Generic unbranded objects only.${style}`, aspect: editorial ? "3:2" : "16:9", size: "1K", signal: AbortSignal.timeout(150_000) });
  const buf = editorial ? await fitJpeg(bytes, EDITORIAL_IMAGE.width * 2, EDITORIAL_IMAGE.height * 2) : await tweetJpeg(bytes);
  return upload(clientId, buf, "programa-foto");
}

/** Gera a foto da capa do editorial, guarda e devolve a URL. */
export async function makeCoverImage(clientId: string, object: string, authorName: string): Promise<string> {
  const { bytes } = await generateImage({ prompt: coverPrompt(object, authorName), aspect: "4:3", size: "2K", signal: AbortSignal.timeout(150_000) });
  return upload(clientId, await fitJpeg(bytes, EDITORIAL_COVER.width, EDITORIAL_COVER.height), "programa-capa-foto");
}

/** Desenha uma lâmina a partir da receita guardada. */
export async function renderSpec(spec: SlideSpec, author: Author): Promise<Buffer> {
  const zoom = spec.zoom ?? 1;
  switch (spec.kind) {
    case "cover":
      return editorialCover(author, {
        headline: spec.headline,
        kicker: spec.kicker,
        image: spec.portrait ? await zoomedData(spec.image, PORTRAIT_COVER.width, PORTRAIT_COVER.height, zoom, "top") : await zoomedData(spec.image, EDITORIAL_COVER.width, EDITORIAL_COVER.height, zoom),
        scale: spec.scale,
        portrait: spec.portrait,
      });
    case "editorial":
      return editorialSlide(
        { title: spec.title, text: spec.text, highlight: spec.highlight, image: await zoomedData(spec.image, EDITORIAL_IMAGE.width * 2, EDITORIAL_IMAGE.height * 2, zoom), scale: spec.scale },
        spec.dark,
        spec.imageFirst,
      );
    case "closing": {
      const photo = spec.photo ? await photoData(spec.photo, zoom) : null;
      return editorialClosing(photo ? { ...author, photo } : author, { text: spec.text, cta: spec.cta, scale: spec.scale });
    }
    case "tweet":
      return tweetSlide(author, spec.program, { text: spec.text, bold: spec.bold, image: await zoomedData(spec.image, TWEET_IMAGE.width * 2, TWEET_IMAGE.height * 2, zoom), scale: spec.scale }, spec.index, spec.total);
  }
}

/** Título e texto curtos da lâmina, para as listas do CMS. */
export function slideLabel(spec: SlideSpec, programName: string, i: number): { title: string; text: string } {
  switch (spec.kind) {
    case "cover":
      return { title: `${programName}: ${spec.headline}`, text: "" };
    case "editorial":
      return { title: clean(spec.title, 40), text: clean(spec.text, 90) };
    case "closing":
      return { title: spec.text.slice(0, 90), text: "" };
    case "tweet":
      return { title: i === 0 ? `${programName}: ${spec.text.slice(0, 90)}` : spec.text.slice(0, 90), text: spec.bold ?? "" };
  }
}

/** Gera um post do programa e guarda em ig_posts (source "show"). */
export async function createShowPost(input: { program?: Program; status: "draft" | "awaiting"; scheduledAt?: Date | null }): Promise<{ id: string; urls: string[]; media: string[]; title: string; program: Program }> {
  await loadSettings();
  const program = input.program ?? programFor(new Date());
  const base = await showContext();
  const coverPhoto = (await photoCoverDue(base.clientId)) ? await bookPhoto(base.clientId, [], true).catch(() => null) : null;
  const ctx: ShowContext = { ...base, photoCover: Boolean(coverPhoto) };
  if (!imagesEnabled()) throw new Error("Geração de imagens desligada (Painel admin → Imagens).");

  let news: NewsItem[] = [];
  if (program.news) {
    news = await latestAiNews(48);
    if (news.length < 5) news = await latestAiNews(120);
    if (!news.length) throw new Error("Nenhuma notícia de IA encontrada nas fontes agora.");
  }
  const used = await recentTitles(ctx.clientId);

  // regra fixa: nada político. Se o texto sair político, reescreve; se insistir, troca por um quadro sem notícia.
  let out = await writePost(program, ctx, news, used, false);
  if (isPolitical(out)) out = await writePost(program, ctx, news, used, true);
  else if (repeats(out) || selfCorrects(out) || negaSite(out)) {
    const again = await writePost(program, ctx, news, used, false, true);
    if (!isPolitical(again) && !repeats(again) && !selfCorrects(again) && !negaSite(again)) out = again;
  }
  if (negaSite(out)) {
    const terceira = await writePost(program, ctx, news, used, false, true);
    if (negaSite(terceira)) throw new Error("O texto insistiu em dizer que o site não é necessário; nada foi publicado.");
    out = terceira;
  }
  if (isPolitical(out)) {
    if (!program.news) throw new Error("O texto saiu com assunto político duas vezes; nada foi publicado.");
    const fallback = programById("prompt")!;
    console.warn(`[programa] ${program.name} saiu político duas vezes; trocado por ${fallback.name}`);
    return createShowPost({ ...input, program: fallback });
  }

  // editorial: capa com foto + manchete e lâminas claras/escuras; tweet: tudo no formato tweet
  const isCapa = program.format === "capa";
  const look: "show" | "meme" = program.id === "meme" ? "meme" : "show";
  // nunca passa de 10 itens (limite da API do Instagram): capa + conteúdo + fechamento
  // Regra do Felipe: sempre 10 lâminas. Capa: capa + 8 + fechamento. Tweet: 9 + fechamento.
  const comCapa = isCapa || Boolean(coverPhoto);
  const room = comCapa ? IG_CAROUSEL_MAX - 2 : IG_CAROUSEL_MAX - 1;
  const montar = (d: PostDraft) =>
    (comCapa ? d.slides.slice(0, room) : [d.cover, ...d.slides].slice(0, room))
      // só entra lâmina com texto de verdade (nada de lâmina com um "?" solto)
      .map((sl) => ({ sl, t: slideText(sl, program.name) }))
      .filter(({ t }) => meaningful(t.text));
  let slides = montar(out);
  if (slides.length < room) {
    // faltou lâmina: escreve de novo uma vez para fechar as 10
    const again = await writePost(program, ctx, news, used, false, true);
    const s2 = montar(again);
    if (s2.length > slides.length && !isPolitical(again)) {
      out = again;
      slides = s2;
    }
    if (slides.length < room) console.warn(`[programa] ${program.name}: saíram ${slides.length} lâminas de conteúdo (esperado ${room}).`);
  }
  if (slides.length < 2) throw new Error("O texto do post saiu incompleto; nada foi publicado.");
  // no editorial metade das lâminas leva foto (as 3 primeiras, as pares e a última); no tweet, todas
  const wantsImage = (i: number) => !isCapa || i <= 2 || i % 2 === 0 || i === slides.length - 1;
  const images: (string | null)[] = new Array(slides.length).fill(null);
  let coverImage: string | null = null;
  const jobs: (() => Promise<void>)[] = [];
  slides.forEach(({ sl }, i) => {
    if (!wantsImage(i)) return;
    jobs.push(async () => {
      images[i] = await makeSupportImage(ctx.clientId, sl.image_prompt, ctx.author.name, look, isCapa);
    });
  });
  if (isCapa && !coverPhoto) {
    jobs.unshift(async () => {
      coverImage = await makeCoverImage(ctx.clientId, out.cover_image_prompt, ctx.author.name);
    });
  }
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      await job().catch((err) => console.error("[programa] imagem falhou:", err instanceof Error ? err.message : err));
    }
  }
  await Promise.all([worker(), worker(), worker()]);

  // o fechamento não passa pelo corte do nome do quadro ("Mito ou verdade? Comenta aí." é a frase inteira)
  const closingClean = clean(out.closing, 160);
  const closingText = meaningful(closingClean) ? closingClean : program.closing;
  // a capa nunca sai sem manchete: se a IA não mandar, usa o gancho da capa ou o título da 1ª lâmina
  const headline = (clean(out.headline, 110, program.name) || clean(out.cover.bold, 110, program.name) || clean(out.slides[0]?.title ?? "", 110) || program.name)
    .replace(/[.!"“”]+$/g, "")
    .replace(/^["“]/, "");
  if (!out.headline?.trim()) console.warn("[programa] manchete veio vazia; usando a reserva:", headline);
  const firstSource = out.sources.map((u) => news.find((n) => n.link === u)?.source).find(Boolean);
  const book = isCapa ? await bookPhoto(ctx.clientId, coverPhoto ? [coverPhoto.id] : []).catch(() => null) : null;
  const kicker = firstSource ? `${program.name} | Fonte: ${firstSource}` : program.name;
  const coverSpec: SlideSpec = coverPhoto
    ? { kind: "cover", headline, kicker, image: coverPhoto.url, portrait: true, photoId: coverPhoto.id, prompt: out.cover_image_prompt }
    : { kind: "cover", headline, kicker, image: coverImage, prompt: out.cover_image_prompt };

  let specs: SlideSpec[];
  if (isCapa) {
    specs = [
      coverSpec,
      ...slides.map(({ sl, t }, i): SlideSpec => ({
        kind: "editorial",
        title: clean(sl.title, 70).replace(/[.]+$/, ""),
        text: t.text,
        highlight: t.bold,
        image: images[i],
        prompt: sl.image_prompt,
        dark: i % 2 === 1,
        imageFirst: i % 2 === 1,
      })),
      { kind: "closing", text: closingText, cta: CLOSING_CTA, photo: book?.url ?? null, photoId: book?.id ?? null },
    ];
  } else {
    // com a foto na capa, os tweets começam na lâmina 2
    const antes = coverPhoto ? 1 : 0;
    const total = slides.length + 1 + antes;
    specs = [
      ...(coverPhoto ? [coverSpec] : []),
      ...slides.map(({ sl, t }, i): SlideSpec => ({ kind: "tweet", text: t.text, bold: t.bold, image: images[i], prompt: sl.image_prompt, program: program.name, look, index: i + 1 + antes, total })),
      { kind: "tweet", text: closingText, bold: `Segue @${ctx.author.handle}`, image: null, program: program.name, look, index: total, total },
    ];
  }
  // Lâminas como imagem (pedido do Felipe, 09/12/2026): sem vídeo nem elemento animado por cima.
  const buffers = await Promise.all(specs.map((sp) => renderSpec(sp, ctx.author)));
  const urls = await Promise.all(buffers.map((b, i) => upload(ctx.clientId, b, `programa-${program.id}-${i + 1}`)));

  const sources = out.sources.filter((u) => news.some((n) => n.link === u));
  const tags = [...new Set(out.hashtags.map((h) => h.replace(/^#/, "").replace(/\s+/g, "").toLowerCase()).filter(Boolean))].slice(0, 12);
  const sourceLine = sources.length
    ? `\n\nFonte${sources.length > 1 ? "s" : ""}: ${sources.map((u) => news.find((n) => n.link === u)?.source ?? "").filter(Boolean).join(", ")}`
    : "";
  // a IA às vezes já põe hashtags e "Fonte:" no texto: tira para não sair repetido
  const body = out.caption
    .split("\n")
    .map((l) => l.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, "").trimEnd())
    .filter((l) => !/^\s*fontes?\s*:/i.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const caption = `${body}${sourceLine}\n\n#${program.name.replace(/\s+/g, "")} ${tags.map((t) => `#${t}`).join(" ")}`.slice(0, 2200);
  const meta = specs.map((spec, i) => ({
    url: urls[i],
    ...slideLabel(spec, program.name, i),
    spec,
    ...((spec.kind === "closing" || spec.kind === "cover") && spec.photoId ? { photo_id: spec.photoId } : {}),
  }));

  const { data, error } = await db()
    .from("ig_posts")
    .insert({
      client_id: ctx.clientId,
      kind: "carousel",
      slides: meta,
      caption,
      status: input.status,
      source: "show",
      scheduled_at: input.scheduledAt ? input.scheduledAt.toISOString() : null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Não foi possível salvar o post: ${error?.message ?? "sem retorno"}`);
  return { id: (data as { id: string }).id, urls, media: urls, title: meta[0].title ?? program.name, program };
}

// ---------- Agenda: gera 1 hora antes, manda para o veto no Telegram, publica no horário ----------

function brtParts(date: Date) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  return f; // AAAA-MM-DD
}

/** Instante do horário do programa no dia de `now` (Brasília é UTC-3). */
export function slotFor(now: Date, hour: number): Date {
  return new Date(`${brtParts(now)}T${String(hour).padStart(2, "0")}:00:00-03:00`);
}

export function showSettings(): { enabled: boolean; hour: number } {
  const hour = Number(pick("show_hour") ?? "12");
  return { enabled: pick("show_enabled") === "on", hour: Number.isFinite(hour) && hour >= 0 && hour <= 23 ? Math.floor(hour) : 12 };
}

const flag = globalThis as typeof globalThis & { __showBusy?: boolean; /** Horário (ISO) do programa que falhou e já foi avisado no Telegram. */ __showFailed?: string };

async function sendPreviews(): Promise<void> {
  try {
    const ctx = await showContext();
    await deliverPreviews(ctx.chatId ?? null);
  } catch (err) {
    console.error("[programa] prévia:", err instanceof Error ? err.message : err);
  }
}

/** Ciclo de 5 min: faltando até 1 hora para o horário e sem post do dia, gera e manda para o veto. */
export async function prepareShow(now = new Date()): Promise<string | null> {
  await loadSettings();
  // prévia que não chegou no Telegram: tenta de novo a cada ciclo, até chegar
  if (!flag.__showBusy) await sendPreviews();
  const cfg = showSettings();
  if (!cfg.enabled || flag.__showBusy) return null;
  const slot = slotFor(now, cfg.hour);
  const opens = slot.getTime() - VETO_MINUTES * 60_000;
  const hh = `${String(cfg.hour).padStart(2, "0")}h`;
  // passou do horário e o post não ficou pronto: avisa uma vez, em vez de o dia passar em silêncio
  if (now.getTime() > slot.getTime() && flag.__showFailed === slot.toISOString()) {
    flag.__showFailed = undefined;
    const { data: made } = await db().from("ig_posts").select("id").eq("source", "show").gte("created_at", new Date(opens).toISOString()).limit(1);
    if (!made?.length) await avisarPrograma(`⚠️ O post do programa de hoje NÃO saiu: não consegui gerar um texto e imagens bons até as ${hh}. Nada foi publicado.`);
    return null;
  }
  if (now.getTime() < opens || now.getTime() > slot.getTime()) return null;

  if (await hasShowPost(slot, new Date(opens))) return null;

  flag.__showBusy = true;
  try {
    // só a geração entra aqui: se a prévia falhar depois, o post espera por ela (ver preview.ts)
    const post = await createShowPost({ status: "awaiting", scheduledAt: slot }).catch(async (err) => {
      if (flag.__showFailed !== slot.toISOString()) {
        flag.__showFailed = slot.toISOString();
        const msg = err instanceof Error ? err.message : "erro desconhecido";
        await avisarPrograma(`⏳ O post do programa de hoje ainda não ficou pronto.\n${msg.slice(0, 300)}\n\nNada foi publicado. Vou tentar de novo a cada 5 minutos até as ${hh}.`);
      }
      throw err;
    });
    await sendPreviews();
    return `programa ${post.program.name} pronto para as ${cfg.hour}h`;
  } finally {
    flag.__showBusy = false;
  }
}

/**
 * Ciclo de 60 s: publica o post do programa quando chega o horário (se não foi cancelado).
 * Sem a prévia entregue no Telegram, o post não sai sozinho: fica esperando por ela.
 *
 * Se falhar, NÃO insiste: avisa no Telegram e tenta UMA única vez mais, com folga
 * (limite da API: 70 min depois, quando a pausa de 1 h já passou; demora do Instagram: 20 min).
 * Mídia recusada ou autorização vencida não tentam de novo: só avisam.
 */
const SEGUNDA = "1ª tentativa falhou: ";

export async function publishDueShow(now = new Date()): Promise<number> {
  const { data } = await db()
    .from("ig_posts")
    .select("id, error")
    .eq("source", "show")
    .eq("status", "awaiting")
    .not("scheduled_at", "is", null)
    .not("telegram_message_id", "is", null)
    .lte("scheduled_at", now.toISOString())
    .limit(2);
  let done = 0;
  for (const row of (data ?? []) as { id: string; error: string | null }[]) {
    const segunda = (row.error ?? "").startsWith(SEGUNDA);
    const r = await publishIgPost(row.id);
    console.log(`[programa] ${row.id}: ${r.ok ? "publicado" : r.message}${segunda ? " (2ª tentativa)" : ""}`);
    if (r.ok) {
      done++;
      if (segunda) await avisarPrograma(`✅ O post do programa saiu na 2ª tentativa.${r.permalink ? `\n${r.permalink}` : ""}`);
      continue;
    }
    const msg = r.message;
    // falhas que voltam antes de chegar ao Instagram (ex.: conta desconectada) deixam o post "aguardando":
    // marca como falhou para o ciclo de 60 s não pegar de novo
    await db().from("ig_posts").update({ status: "failed", error: msg.slice(0, 500) }).eq("id", row.id).eq("status", "awaiting");
    const semRepetir = /recusou|autoriza|conectou|já foi publicado|já está sendo|corrompido/i.test(msg);
    if (segunda || semRepetir) {
      await avisarPrograma(`⚠️ O post do programa NÃO foi publicado.\n${msg}\n\nNada mais será tentado sozinho. Dá para publicar pelo "Publicar agora" no CMS quando quiser.`);
      continue;
    }
    const espera = /limite|pausa/i.test(msg) ? 70 : 20;
    const quando = new Date(Date.now() + espera * 60_000);
    await db()
      .from("ig_posts")
      .update({ status: "awaiting", scheduled_at: quando.toISOString(), error: (SEGUNDA + msg).slice(0, 500) })
      .eq("id", row.id)
      .eq("status", "failed");
    const hh = quando.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
    await avisarPrograma(`⏳ O post do programa não saiu agora.\n${msg}\n\nVou tentar UMA única vez mais às ${hh}, sem insistir.`, row.id);
  }
  return done;
}

async function avisarPrograma(texto: string, postId?: string): Promise<void> {
  try {
    const ctx = await showContext().catch(() => null);
    if (!ctx?.chatId || !telegramEnabled()) return;
    await sendMessage(ctx.chatId, texto, postId ? [[{ text: "🚫 Não tentar de novo", callback_data: `showno:${postId}` }]] : undefined);
  } catch (err) {
    console.error("[programa] aviso no Telegram falhou:", err instanceof Error ? err.message : err);
  }
}

/**
 * "Manter horário": o post do programa vai ao ar no horário do programa, sem publicar agora.
 * Já agendado: só confirma. Rascunho (ex.: cancelado no Telegram): agenda para o próximo horário livre.
 */
export async function keepShowSchedule(postId: string, now = new Date()): Promise<{ at: Date; already: boolean }> {
  const { data } = await db().from("ig_posts").select("id, status, source, scheduled_at").eq("id", postId).maybeSingle();
  const row = data as { id: string; status: string; source: string | null; scheduled_at: string | null } | null;
  if (!row) throw new Error("Post não encontrado.");
  if (row.source !== "show") throw new Error("Só os posts do programa diário têm horário fixo.");
  if (row.status === "published" || row.status === "publishing") throw new Error("Este post já foi publicado.");
  // quem mantém o horário no CMS já viu o post: libera mesmo que a prévia não tenha chegado
  await db().from("ig_posts").update({ telegram_message_id: RELEASED_BY_HAND }).eq("id", postId).is("telegram_message_id", null);
  if (row.status === "awaiting" && row.scheduled_at && Date.parse(row.scheduled_at) > now.getTime()) return { at: new Date(row.scheduled_at), already: true };

  await loadSettings();
  const { hour } = showSettings();
  let slot = slotFor(now, hour);
  if (slot.getTime() <= now.getTime() + 60_000) slot = slotFor(new Date(now.getTime() + 24 * 3_600_000), hour);
  const { data: taken } = await db().from("ig_posts").select("id").eq("source", "show").eq("status", "awaiting").eq("scheduled_at", slot.toISOString()).neq("id", postId).limit(1);
  if (taken?.length) throw new Error("Já existe outro post agendado para esse horário. Exclua ou cancele o outro antes.");
  const { error } = await db().from("ig_posts").update({ status: "awaiting", scheduled_at: slot.toISOString(), error: null }).eq("id", postId).neq("status", "published");
  if (error) throw new Error("Não foi possível agendar o post.");
  return { at: slot, already: false };
}
