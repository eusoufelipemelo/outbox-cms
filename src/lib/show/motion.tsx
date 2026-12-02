import "server-only";
/* eslint-disable @next/next/no-img-element -- JSX desenhado em imagem pelo next/og, não é página */
import { ImageResponse } from "next/og";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

/**
 * Movimento nas laminas do programa diário (regra do Felipe, 02/12/2026): cada lâmina vira um vídeo
 * curto em que um elemento do mundo do Google entra e se mexe por cima da lâmina (barra de busca
 * digitando, pino do Maps caindo, estrelas preenchendo, velocímetro subindo...). A lâmina em si
 * (texto e foto) continua igual. Saída: MP4 H.264 1080×1350, 4 s, com faixa de áudio muda (o
 * Instagram aceita melhor vídeo com áudio).
 */

export const MOTIONS = ["busca", "pino", "estrelas", "velocimetro", "grafico", "check", "notificacao", "ia"] as const;
export type MotionKind = (typeof MOTIONS)[number];
export type Motion = { kind: MotionKind; label?: string };

const W = 1080;
const H = 1350;
const FPS = 30;
const DUR = 4; // segundos
const ANIM = 2.4; // a animação acontece até aqui; depois fica parada
const OW = 920; // tamanho da camada animada
const OH = 300;

const G = { blue: "#1a73e8", red: "#ea4335", yellow: "#fbbc04", green: "#34a853", ink: "#202124", muted: "#5f6368", line: "#dadce0" };

const root = process.cwd();
const fonts = Promise.all([readFile(join(root, "src/assets/fonts/Archivo-Medium.ttf")), readFile(join(root, "src/assets/fonts/Archivo-Bold.ttf"))]);

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
/** 0→1 com um pequeno "quique" no fim (pino caindo). */
function bounce(x: number): number {
  const t = clamp(x);
  if (t < 0.6) return easeOut(t / 0.6) * 1.08;
  return 1.08 - 0.08 * easeOut((t - 0.6) / 0.4);
}
/** Progresso de um trecho [a, b] do tempo t (em segundos). */
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));

const Card = ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) => (
  <div style={{ display: "flex", alignItems: "center", background: "#ffffff", borderRadius: 999, boxShadow: "0 2px 10px rgba(32,33,36,0.28), 0 18px 40px -16px rgba(32,33,36,0.45)", ...style }}>{children}</div>
);

const Lupa = ({ size = 40, color = G.muted }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    <circle cx="11" cy="11" r="7" fill="none" stroke={color} strokeWidth="2.4" />
    <path d="M16.5 16.5 21 21" stroke={color} strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);

function Estrela({ fill, size = 64 }: { fill: number; size?: number }) {
  const p = "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path d={p} fill="#e8eaed" />
      <path d={p} fill={G.yellow} opacity={fill} />
    </svg>
  );
}

/** Desenha a camada animada no instante t (segundos). */
function camada(m: Motion, t: number): React.ReactElement {
  const label = (m.label ?? "").slice(0, 34);
  const entra = easeOut(seg(t, 0, 0.5)); // entrada do cartão
  const sobe = (1 - entra) * 40;
  const base: React.CSSProperties = { display: "flex", width: OW, height: OH, alignItems: "flex-end", justifyContent: "flex-start", fontFamily: "Archivo" };

  switch (m.kind) {
    case "busca": {
      const texto = label || "perto de mim";
      const n = Math.round(texto.length * seg(t, 0.45, 2.0));
      const cursor = Math.floor(t * 2.5) % 2 === 0;
      return (
        <div style={base}>
          <Card style={{ width: 860, height: 112, padding: "0 40px", opacity: entra, transform: `translateY(${sobe}px)` }}>
            <Lupa size={44} />
            <div style={{ display: "flex", marginLeft: 24, fontSize: 40, fontWeight: 500, color: G.ink }}>
              {texto.slice(0, n)}
              <div style={{ display: "flex", width: 4, height: 46, marginLeft: 3, background: cursor ? G.blue : "transparent" }} />
            </div>
          </Card>
        </div>
      );
    }
    case "pino": {
      const queda = bounce(seg(t, 0.1, 1.1));
      const onda = seg(t, 0.9, 2.4);
      const y = (1 - queda) * -220;
      return (
        <div style={{ ...base, alignItems: "flex-end" }}>
          <div style={{ display: "flex", position: "relative", width: 260, height: 300, justifyContent: "center", alignItems: "flex-end" }}>
            <div style={{ display: "flex", position: "absolute", bottom: 18, width: 70 + onda * 150, height: 22 + onda * 46, borderRadius: 999, border: `5px solid ${G.red}`, opacity: 0.55 * (1 - onda) }} />
            <div style={{ display: "flex", position: "absolute", bottom: 26, width: 60, height: 18, borderRadius: 999, background: "rgba(0,0,0,0.22)", opacity: queda }} />
            <svg width="140" height="200" viewBox="0 0 24 34" style={{ position: "absolute", bottom: 34, transform: `translateY(${y}px)` }}>
              <path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.8 12 34 12 34s12-13.2 12-22.1C24 5.3 18.6 0 12 0z" fill={G.red} />
              <circle cx="12" cy="12" r="4.6" fill="#a50e0e" />
            </svg>
          </div>
          {label ? (
            <Card style={{ height: 96, padding: "0 32px", marginBottom: 40, opacity: easeOut(seg(t, 1.0, 1.6)), borderRadius: 24 }}>
              <div style={{ display: "flex", fontSize: 36, fontWeight: 700, color: G.ink }}>{label}</div>
            </Card>
          ) : null}
        </div>
      );
    }
    case "estrelas": {
      return (
        <div style={base}>
          <Card style={{ height: 130, padding: "0 36px", borderRadius: 32, opacity: entra, transform: `translateY(${sobe}px)` }}>
            {label ? <div style={{ display: "flex", fontSize: 48, fontWeight: 700, color: G.ink, marginRight: 24 }}>{label}</div> : null}
            {[0, 1, 2, 3, 4].map((i) => (
              <Estrela key={i} fill={easeOut(seg(t, 0.4 + i * 0.28, 0.75 + i * 0.28))} />
            ))}
          </Card>
        </div>
      );
    }
    case "velocimetro": {
      const v = easeOut(seg(t, 0.4, 2.2));
      const ang = -90 + v * 180;
      const numero = Math.round(v * 100);
      const cor = numero < 50 ? G.red : numero < 90 ? G.yellow : G.green;
      return (
        <div style={base}>
          <Card style={{ width: 420, height: 270, borderRadius: 40, flexDirection: "column", justifyContent: "center", opacity: entra, transform: `translateY(${sobe}px)` }}>
            <svg width="300" height="160" viewBox="0 0 200 106">
              <path d="M10 100 A90 90 0 0 1 55 22" fill="none" stroke={G.red} strokeWidth="16" />
              <path d="M58 20 A90 90 0 0 1 142 20" fill="none" stroke={G.yellow} strokeWidth="16" />
              <path d="M145 22 A90 90 0 0 1 190 100" fill="none" stroke={G.green} strokeWidth="16" />
              <g transform={`rotate(${ang} 100 100)`}>
                <path d="M100 100 L100 22" stroke={G.ink} strokeWidth="6" strokeLinecap="round" />
              </g>
              <circle cx="100" cy="100" r="10" fill={G.ink} />
            </svg>
            <div style={{ display: "flex", fontSize: 54, fontWeight: 700, color: cor, marginTop: 4 }}>{label ? `${numero}${label.replace(/^\d+/, "")}` : String(numero)}</div>
          </Card>
        </div>
      );
    }
    case "grafico": {
      const p = easeOut(seg(t, 0.4, 2.2));
      const pts = [
        [20, 150], [110, 128], [200, 138], [290, 96], [380, 104], [470, 62], [560, 30],
      ];
      const total = 600;
      return (
        <div style={base}>
          <Card style={{ width: 640, height: 260, borderRadius: 36, flexDirection: "column", alignItems: "flex-start", padding: "26px 34px", opacity: entra, transform: `translateY(${sobe}px)` }}>
            {label ? <div style={{ display: "flex", fontSize: 32, fontWeight: 700, color: G.ink }}>{label}</div> : null}
            <svg width="580" height="170" viewBox="0 0 580 170">
              <path d="M10 160 L570 160" stroke={G.line} strokeWidth="3" />
              <polyline points={pts.map((q) => q.join(",")).join(" ")} fill="none" stroke={G.blue} strokeWidth="8" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={`${total * p} ${total}`} />
              <circle cx="560" cy="30" r="12" fill={G.green} opacity={seg(t, 2.0, 2.3)} />
            </svg>
          </Card>
        </div>
      );
    }
    case "check": {
      const itens = (label ? label.split(/\s*[|;]\s*/) : []).filter(Boolean).slice(0, 3);
      const linhas = itens.length ? itens : ["", "", ""];
      return (
        <div style={base}>
          <Card style={{ width: 560, borderRadius: 32, flexDirection: "column", alignItems: "flex-start", padding: "26px 32px", opacity: entra, transform: `translateY(${sobe}px)` }}>
            {linhas.map((txt, i) => {
              const ok = easeOut(seg(t, 0.5 + i * 0.5, 0.8 + i * 0.5));
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", marginTop: i ? 18 : 0 }}>
                  <div style={{ display: "flex", width: 48, height: 48, borderRadius: 12, border: `4px solid ${ok > 0.5 ? G.green : G.line}`, background: ok > 0.5 ? G.green : "#fff", alignItems: "center", justifyContent: "center" }}>
                    <svg width="30" height="30" viewBox="0 0 24 24" style={{ opacity: ok }}>
                      <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                  {txt ? (
                    <div style={{ display: "flex", marginLeft: 18, fontSize: 32, fontWeight: 500, color: G.ink }}>{txt}</div>
                  ) : (
                    <div style={{ display: "flex", marginLeft: 18, width: 300 - i * 50, height: 18, borderRadius: 9, background: "#e8eaed" }} />
                  )}
                </div>
              );
            })}
          </Card>
        </div>
      );
    }
    case "notificacao": {
      const e = easeOut(seg(t, 0.3, 0.9));
      return (
        <div style={{ ...base, alignItems: "flex-start" }}>
          <Card style={{ width: 860, height: 140, borderRadius: 34, padding: "0 30px", opacity: e, transform: `translateY(${(1 - e) * -60}px)` }}>
            <div style={{ display: "flex", width: 76, height: 76, borderRadius: 20, background: G.green, alignItems: "center", justifyContent: "center" }}>
              <svg width="44" height="44" viewBox="0 0 24 24">
                <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <div style={{ display: "flex", flexDirection: "column", marginLeft: 24 }}>
              <div style={{ display: "flex", fontSize: 28, fontWeight: 700, color: G.ink }}>OutBox</div>
              <div style={{ display: "flex", fontSize: 32, fontWeight: 500, color: G.ink, marginTop: 4 }}>{label || "Novo post publicado"}</div>
            </div>
          </Card>
        </div>
      );
    }
    case "ia": {
      const digitando = t < 1.4;
      const pontos = [0, 1, 2].map((i) => 0.35 + 0.65 * Math.abs(Math.sin(t * 6 - i * 0.7)));
      const texto = label || "Pronto, aqui está.";
      const n = Math.round(texto.length * seg(t, 1.4, 2.3));
      return (
        <div style={base}>
          <Card style={{ minWidth: 300, maxWidth: 860, height: 116, borderRadius: 36, padding: "0 36px", opacity: entra, transform: `translateY(${sobe}px)` }}>
            <div style={{ display: "flex", width: 56, height: 56, borderRadius: 999, background: G.blue, marginRight: 22, alignItems: "center", justifyContent: "center" }}>
              <svg width="30" height="30" viewBox="0 0 24 24">
                <path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" fill="#fff" />
              </svg>
            </div>
            {digitando ? (
              <div style={{ display: "flex" }}>
                {pontos.map((o, i) => (
                  <div key={i} style={{ display: "flex", width: 18, height: 18, borderRadius: 9, background: G.muted, opacity: o, marginRight: 10 }} />
                ))}
              </div>
            ) : (
              <div style={{ display: "flex", fontSize: 36, fontWeight: 500, color: G.ink }}>{texto.slice(0, n)}</div>
            )}
          </Card>
        </div>
      );
    }
  }
}

async function frameCamada(m: Motion, t: number): Promise<Buffer> {
  const [medium, bold] = await fonts;
  const png = await new ImageResponse(camada(m, t), {
    width: OW,
    height: OH,
    fonts: [
      { name: "Archivo", data: medium, weight: 500, style: "normal" },
      { name: "Archivo", data: bold, weight: 700, style: "normal" },
    ],
  }).arrayBuffer();
  return Buffer.from(png);
}

/** Onde a camada animada fica em cada tipo de lâmina (sobre a foto, sem cobrir o texto). */
export type Lugar = { left: number; top: number };

/**
 * Gera o vídeo da lâmina: a lâmina parada (JPEG 1080×1350) com a camada animada por cima.
 * Devolve o MP4 e o quadro final (capa do vídeo).
 */
export async function laminaEmMovimento(base: Buffer, m: Motion, lugar: Lugar): Promise<{ mp4: Buffer; poster: Buffer }> {
  const fundo = await sharp(base).resize(W, H).removeAlpha().raw().toBuffer();
  const total = FPS * DUR;
  const ultimoAnimado = Math.ceil(ANIM * FPS);
  const dir = await mkdtemp(join(tmpdir(), "lamina-"));
  const saida = join(dir, "lamina.mp4");
  try {
    const ff = spawn(
      "ffmpeg",
      [
        "-y", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-framerate", String(FPS), "-i", "-",
        "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
        "-t", String(DUR), "-shortest",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-profile:v", "high", "-r", String(FPS),
        "-c:a", "aac", "-b:a", "64k",
        "-movflags", "+faststart",
        saida,
      ],
      { stdio: ["pipe", "ignore", "pipe"] },
    );
    let erro = "";
    ff.stderr.on("data", (d) => (erro += String(d)));
    const fim = new Promise<void>((resolve, reject) => {
      ff.on("error", reject);
      ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg saiu com ${code}: ${erro.slice(0, 300)}`))));
    });

    let ultimoQuadro: Buffer | null = null;
    for (let f = 0; f < total; f++) {
      if (f <= ultimoAnimado || !ultimoQuadro) {
        const t = Math.min(f, ultimoAnimado) / FPS;
        const cam = await frameCamada(m, t);
        ultimoQuadro = await sharp(fundo, { raw: { width: W, height: H, channels: 3 } })
          .composite([{ input: cam, left: lugar.left, top: lugar.top }])
          .removeAlpha()
          .raw()
          .toBuffer();
      }
      if (!ff.stdin.write(ultimoQuadro)) await new Promise((r) => ff.stdin.once("drain", r));
    }
    ff.stdin.end();
    await fim;
    const mp4 = await readFile(saida);
    const poster = await sharp(ultimoQuadro!, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    return { mp4, poster };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Posições: sobre a parte de baixo da foto de cada tipo de lâmina, sem cobrir o texto. */
export const LUGAR_TWEET: Lugar = { left: 100, top: 1350 - 96 - 300 - 24 };
export const LUGAR_CAPA: Lugar = { left: 80, top: 860 - 300 - 40 };
export function lugarEditorial(imageFirst: boolean, temFoto: boolean): Lugar {
  if (!temFoto) return { left: 80, top: 1350 - 300 - 120 };
  return imageFirst ? { left: 100, top: 120 + 520 - 300 - 10 } : { left: 100, top: 1350 - 80 - 300 - 24 };
}

/** Texto padrão de cada elemento, quando a IA não mandar. */
const PADRAO: Record<MotionKind, string> = {
  busca: "negócio perto de mim",
  pino: "Seu negócio aqui",
  estrelas: "4,9",
  velocimetro: "",
  grafico: "Buscas subindo",
  check: "Fotos | Horário | Avaliações",
  notificacao: "Novo post publicado",
  ia: "Seu texto está pronto",
};

/** Pistas no texto da lâmina que pedem cada elemento (a ordem importa: a primeira que bater vence). */
const PISTAS: [MotionKind, RegExp][] = [
  ["estrelas", /avalia|estrela|depoimento|nota no google/i],
  ["grafico", /trends|tend[eê]ncia|sobe|subindo|cresc|evolu|aumenta/i],
  ["velocimetro", /velocidade|r[aá]pid|lent|pagespeed|diagn[oó]stico|nota de 0|nota 100|0 a 100/i],
  ["pino", /\bmaps?\b|mapa|perto de|cidade|bairro|endere[cç]o|local/i],
  ["busca", /busca|procura|pesquis|digita|google/i],
  ["ia", /\bia\b|intelig[eê]ncia|chatgpt|gemini|claude|comando|prompt/i],
  ["check", /checklist|passo|tarefa|lista|confere|ajuste/i],
  ["notificacao", /post|publica|novidade|artigo|blog|carross/i],
];

const RODIZIO: MotionKind[] = ["busca", "pino", "estrelas", "velocimetro", "grafico", "check", "notificacao", "ia"];

/** O texto do elemento faz sentido? (a IA já mandou "Lâmina 5" no lugar da nota das estrelas) */
function labelValido(kind: MotionKind, label: string | undefined): boolean {
  const t = label?.trim() ?? "";
  if (!t || t.length > 34) return false;
  if (/l[âa]mina|slide|carrossel|\b\d+\s*\/\s*\d+\b/i.test(t)) return false;
  if (kind === "estrelas") return /^[1-5][,.]\d$/.test(t);
  if (kind === "velocimetro") return false;
  return /\p{L}{2,}/u.test(t);
}

/**
 * Escolhe o elemento de cada lâmina: pela pista no texto, depois pela escolha da IA, sem repetir o
 * da lâmina anterior e sem usar o mesmo mais de 2 vezes no post.
 */
export function escolherMovimentos(laminas: { texto: string; ia?: string; label?: string }[]): Motion[] {
  const usados: Record<string, number> = {};
  const saida: Motion[] = [];
  laminas.forEach((l, i) => {
    const anterior = saida[i - 1]?.kind;
    const livre = (k: MotionKind) => k !== anterior && (usados[k] ?? 0) < 2;
    const candidatos: MotionKind[] = [
      ...PISTAS.filter(([, re]) => re.test(l.texto)).map(([k]) => k),
      ...(l.ia && ehMotion(l.ia) ? [l.ia] : []),
      ...RODIZIO.slice(i % RODIZIO.length),
      ...RODIZIO,
    ];
    const kind = candidatos.find(livre) ?? RODIZIO[i % RODIZIO.length];
    usados[kind] = (usados[kind] ?? 0) + 1;
    // o texto da IA só vale se ela escolheu este mesmo elemento
    const label = l.ia === kind && labelValido(kind, l.label) ? l.label!.trim() : PADRAO[kind];
    saida.push({ kind, label });
  });
  return saida;
}

export function ehMotion(kind: string | undefined): kind is MotionKind {
  return !!kind && (MOTIONS as readonly string[]).includes(kind);
}
