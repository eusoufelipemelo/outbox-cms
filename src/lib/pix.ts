import "server-only";
import QRCode from "qrcode";

/**
 * PIX estático (BR Code, padrão EMV do Banco Central) com valor e identificador.
 * O cliente lê o QR ou cola o código no app do banco; a OutBox confere o pagamento no extrato
 * pelo identificador (txid) e libera a análise extra no CMS.
 */

export const PIX_KEY = "felipe@outboxgroup.com.br";
export const EXTRA_ANALYSIS_PRICE = 53.2;

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** Sem acento e em maiúsculas, como o BR Code pede para nome e cidade. */
const plain = (v: string, max: number) =>
  v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, max)
    .trim();

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), exigido no fim do BR Code. */
function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function pixPayload(input: { key?: string; amount: number; name: string; city: string; txid: string; description?: string }): string {
  const account = field("00", "br.gov.bcb.pix") + field("01", input.key ?? PIX_KEY) + (input.description ? field("02", plain(input.description, 40)) : "");
  const txid = input.txid.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const body =
    field("00", "01") +
    field("26", account) +
    field("52", "0000") +
    field("53", "986") +
    field("54", input.amount.toFixed(2)) +
    field("58", "BR") +
    field("59", plain(input.name, 25) || "OUTBOX") +
    field("60", plain(input.city, 15) || "SAO PAULO") +
    field("62", field("05", txid)) +
    "6304";
  return body + crc16(body);
}

/** QR Code do PIX em SVG (para mostrar na tela) e o "copia e cola". */
export async function pixCharge(input: { amount: number; txid: string; description?: string; name?: string; city?: string }) {
  const payload = pixPayload({
    amount: input.amount,
    txid: input.txid,
    description: input.description,
    name: input.name ?? "OUTBOX SOLUCOES DIGITAIS",
    city: input.city ?? "SANTA CRUZ RIO PARDO",
  });
  const svg = await QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#000000", light: "#ffffff" } });
  return { payload, svg, key: PIX_KEY, amount: input.amount, txid: input.txid.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) };
}
