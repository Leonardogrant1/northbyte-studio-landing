// Liest Text samt Position aus einem erzeugten PDF. Braucht die Node-Umgebung von vitest.
import fontkit from "@pdf-lib/fontkit";
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { NOTO_SANS_BOLD, NOTO_SANS_REGULAR } from "../convex/affiliate_statements/fonts";

export type Item = { page: number; x: number; y: number; right: number; size: number; text: string };

export async function extract(bytes: Uint8Array): Promise<{ pages: number; items: Item[]; text: string }> {
  const doc = await PDFDocument.load(bytes);
  const scratch = await PDFDocument.create();
  scratch.registerFontkit(fontkit);
  const metrics = {
    regular: await scratch.embedFont(NOTO_SANS_REGULAR),
    bold: await scratch.embedFont(NOTO_SANS_BOLD),
  };
  const decode = (s: PDFRawStream) => new TextDecoder("latin1").decode(decodePDFRawStream(s).decode());
  const items: Item[] = [];

  doc.getPages().forEach((page, pageIndex) => {
    const fonts = new Map<string, { chars: Map<string, string>; bold: boolean }>();
    const fontDict = page.node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
    for (const [name] of fontDict.entries()) {
      const font = fontDict.lookup(name, PDFDict);
      const cmap = decode(font.lookup(PDFName.of("ToUnicode")) as PDFRawStream);
      const chars = new Map<string, string>();
      for (const m of cmap.matchAll(/^<([0-9A-F]{4})> <([0-9A-F]+)>$/gim)) {
        chars.set(m[1].toUpperCase(), String.fromCharCode(...m[2].match(/.{4}/g)!.map((h) => parseInt(h, 16))));
      }
      fonts.set(name.asString(), { chars, bold: String(font.get(PDFName.of("BaseFont"))).includes("Bold") });
    }
    const contents = page.node.Contents()!;
    const streams = contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref) as PDFRawStream)
      : [contents as unknown as PDFRawStream];
    const code = streams.map(decode).join("\n");
    for (const m of code.matchAll(/(\/\S+) ([\d.]+) Tf[\s\S]*?1 0 0 1 (\S+) (\S+) Tm\s*<([0-9A-Fa-f]*)> Tj/g)) {
      const font = fonts.get(m[1])!;
      const text = (m[5].toUpperCase().match(/.{4}/g) ?? []).map((g) => font.chars.get(g) ?? "?").join("");
      const size = Number(m[2]);
      const x = Number(m[3]);
      const right = x + (font.bold ? metrics.bold : metrics.regular).widthOfTextAtSize(text, size);
      items.push({ page: pageIndex, x, y: Number(m[4]), right, size, text });
    }
  });
  return { pages: doc.getPageCount(), items, text: items.map((i) => i.text).join("\n") };
}
