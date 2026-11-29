import "server-only";
import sharp from "sharp";

/**
 * Junta as lâminas (JPEG) num PDF, uma por página, no tamanho original. É assim que a LinkedIn
 * mostra carrossel: post de documento, que a pessoa passa para o lado.
 */
export async function slidesToPdf(images: Buffer[]): Promise<Buffer> {
  const pages = await Promise.all(
    images.map(async (img) => {
      // JPEG simples (não progressivo) em RGB: o formato que todo leitor de PDF entende
      const { data, info } = await sharp(img).flatten({ background: "#ffffff" }).toColourspace("srgb").jpeg({ quality: 90, progressive: false, mozjpeg: false }).toBuffer({ resolveWithObject: true });
      return { data, width: info.width, height: info.height };
    }),
  );

  const chunks: Buffer[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Buffer | string) => {
    const buf = typeof b === "string" ? Buffer.from(b, "binary") : b;
    chunks.push(buf);
    length += buf.length;
  };
  const obj = (n: number, body: (Buffer | string)[]) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    for (const b of body) push(b);
    push("\nendobj\n");
  };

  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  // 1: catálogo, 2: árvore de páginas, depois 3 objetos por página (página, conteúdo, imagem)
  const pageIds = pages.map((_, i) => 3 + i * 3);
  obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2, [`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`]);
  pages.forEach((p, i) => {
    const pageId = 3 + i * 3;
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const draw = `q ${p.width} 0 0 ${p.height} 0 0 cm /Im0 Do Q`;
    obj(pageId, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.width} ${p.height}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`]);
    obj(contentId, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
    obj(imageId, [
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.data.length} >>\nstream\n`,
      p.data,
      "\nendstream",
    ]);
  });
  const total = 3 + pages.length * 3;
  const xref = length;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}
