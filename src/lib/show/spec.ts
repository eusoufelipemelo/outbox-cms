/**
 * Receita de cada lâmina do programa diário, guardada no post (ig_posts.slides[i].spec) para
 * redesenhar uma lâmina sozinha depois (trocar texto ou foto) sem refazer o carrossel inteiro.
 * As fotos ficam guardadas por URL.
 */
/** Ajustes pedidos depois: `scale` aumenta ou diminui o texto; `zoom` aproxima a foto. */
export type SlideTweaks = { scale?: number; zoom?: number; /** Legado: lâminas antigas tinham elemento animado (vira vídeo); não é mais gerado. */ motion?: { kind: string; label?: string } };

export type SlideSpec = SlideTweaks &
  (
  | { kind: "cover"; headline: string; kicker: string; image: string | null; prompt?: string; /** Foto do Felipe (book) na lâmina inteira, em vez do objeto gerado pela IA. */ portrait?: boolean; photoId?: string | null }
  | { kind: "editorial"; title: string; text: string; highlight: string; image: string | null; prompt?: string; dark: boolean; imageFirst: boolean }
  | { kind: "closing"; text: string; cta: string; photo: string | null; photoId?: string | null }
  | { kind: "tweet"; text: string; bold: string; image: string | null; prompt?: string; program: string; look: "show" | "meme"; index: number; total: number });

/** O Instagram aceita no máximo 10 itens por carrossel publicado pela API. */
export const IG_CAROUSEL_MAX = 10;
