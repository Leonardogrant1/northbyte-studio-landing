// @vitest-environment node
// Alle Personen, Nummern und Konten sind erfunden. Mit PDF_SAMPLES_DIR=<Ordner> werden die Beispiele zum Ansehen gespeichert.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { decodePDFRawStream, PDFArray, PDFDocument, type PDFRawStream } from "pdf-lib";
import { describe, expect, test, vi } from "vitest";
import { totals } from "../convex/affiliate_statements/calc";
import { NOTO_SANS_BOLD, NOTO_SANS_REGULAR } from "../convex/affiliate_statements/fonts";
import {
  maskEmail, renderStatement, statementLanguage, unsupportedCharacters, type StatementPdfData, type StatementPdfLine,
} from "../convex/affiliate_statements/render";
import { LOGO_HEIGHT, LOGO_WIDTH } from "../convex/affiliate_statements/logo";
import { TAX_NOTES } from "../convex/affiliate_statements/tax";
import { extract, type Item } from "./pdf-text";

/** Nichts ragt aus dem Rand, und nichts auf derselben Höhe überlappt. */
function expectCleanLayout(items: Item[]) {
  expect(items.length).toBeGreaterThan(20);
  for (const i of items) {
    expect(i.x, i.text).toBeGreaterThanOrEqual(39.9);
    expect(i.right, i.text).toBeLessThanOrEqual(555.4);
    expect(i.y, i.text).toBeGreaterThanOrEqual(30);
    expect(i.y, i.text).toBeLessThanOrEqual(800);
  }
  for (const [n, a] of items.entries()) {
    for (const b of items.slice(n + 1)) {
      if (a.page !== b.page || Math.abs(a.y - b.y) >= Math.min(a.size, b.size) * 0.8) continue;
      expect(a.right <= b.x + 0.1 || b.right <= a.x + 0.1, `„${a.text}“ überlappt „${b.text}“`).toBe(true);
    }
  }
}

// ---------- Beispieldaten ----------

const FULL_IBAN = "DE02120300000000202051"; // öffentliches Testkonto
const FX = 1.0843;
const day = (d: number, month = 1) => Date.UTC(2027, month - 1, d, 11);

const cents = (usd: number, fx: number) => Math.round((usd * 10000) / Math.round(fx * 10000));

function line(over: Partial<StatementPdfLine> & { negative?: boolean } = {}): StatementPdfLine {
  const { negative, ...rest } = over;
  const price = rest.priceUsdCents ?? 999;
  const known = !("taxShare" in rest) || rest.taxShare !== undefined;
  const taxShare = known ? (rest.taxShare ?? 0.1597) : undefined;
  const storeFeeShare = known ? (rest.storeFeeShare ?? 0.126) : undefined;
  const proceeds = rest.proceedsUsdCents ?? Math.round(price * (known ? 1 - taxShare! - storeFeeShare! : 0.85));
  const fxRate = rest.fxRate ?? FX;
  const fixed = rest.rateType === "fixed";
  const rateAmount = rest.rateAmount ?? (fixed ? 1.5 : 20);
  const usd = fixed ? Math.round(rateAmount * 100) : Math.round((proceeds * rateAmount) / 100);
  const sign = negative ? -1 : 1;
  return {
    appName: "Moodleaf", paidAt: day(12), isRenewal: false, kind: "sale", rateType: "percentage",
    vatRate: 0.19, taxNoteKey: "regular", usdCents: sign * usd, eurCents: sign * cents(usd, fxRate), ...rest,
    ...(fixed ? { priceUsdCents: undefined, proceedsUsdCents: undefined, taxShare: undefined, storeFeeShare: undefined }
      : { priceUsdCents: price, proceedsUsdCents: proceeds, taxShare, storeFeeShare }),
    fxRate, rateAmount,
  };
}

function statement(lines: StatementPdfLine[], over: Partial<StatementPdfData> = {}): StatementPdfData {
  return {
    kind: "statement", documentType: "credit_note", language: "de", number: "GS-2027-0007",
    issuedAt: Date.UTC(2027, 2, 1, 7), period: { year: 2027, month: 1 },
    issuer: {
      name: "Beispiel Studio", street: "Musterallee 12", zip: "10115", city: "Berlin", country: "DE",
      taxNumber: "12/345/67890", vatId: "DE999999999",
    },
    recipient: {
      name: "Lena Musterfrau", street: "Am Beispielweg 3", zip: "50667", city: "Köln", country: "DE",
      taxNumber: "98/765/43210",
    },
    lines, totals: totals(lines.map((l) => ({ ...l, paymentKey: "" }))),
    fxRate: FX, fxDate: "2027-02-26", payout: { method: "iban", last4: FULL_IBAN.slice(-4) }, ...over,
  };
}

function negate(d: StatementPdfData): StatementPdfData {
  const lines = d.lines.map((l) => ({ ...l, usdCents: -l.usdCents, eurCents: -l.eurCents }));
  return {
    ...d, kind: "cancellation", number: "GS-2027-0008", cancelledNumber: d.number, issuedAt: Date.UTC(2027, 2, 9, 9),
    lines, totals: totals(lines.map((l) => ({ ...l, paymentKey: "" }))),
  };
}

const APPS = ["Moodleaf", "Habit Garden", "Fokus Timer Pro", "Zählwerk – Kalorien und Makros einfach verfolgen"];
const many = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    line({
      appName: APPS[i % 4], paidAt: day(1 + (i % 31)), isRenewal: i % 3 === 1, priceUsdCents: [999, 4999, 299, 12999][i % 4],
      ...(i % 9 === 8 ? { kind: "refund" as const, negative: true } : {}),
    }));

const withNote = (key: string) => ({ vatRate: 0, taxNoteKey: key });

const samples: Record<string, StatementPdfData> = {
  // Sale, Verlängerung, Erstattung, zwei gleiche Korrekturen, alter Satz und Kurs, eine Zeile ohne Steuerdaten
  regular: statement([
    line({ paidAt: day(3) }),
    line({ paidAt: day(9), isRenewal: true, appName: APPS[3], priceUsdCents: 4999 }),
    line({ paidAt: day(14), priceUsdCents: 12999, appName: "Habit Garden" }),
    line({ paidAt: day(14), priceUsdCents: 12999, appName: "Habit Garden", kind: "refund", negative: true }),
    line({ paidAt: day(20), taxShare: undefined, appName: "Fokus Timer Pro" }),
    line({ paidAt: day(21), appName: "Lerne Spanisch mit Karteikarten, Podcasts und täglichen Übungen Premium", priceUsdCents: 7999 }),
    line({ paidAt: day(5), kind: "reversal", fxRate: 1.0921, ...withNote("small_business") }),
    line({ paidAt: day(5), kind: "reversal", fxRate: 1.0921, ...withNote("small_business") }),
    line({ paidAt: day(6), kind: "blocked", negative: true, fxRate: 1.0921, ...withNote("small_business") }),
  ]),
  small_business: statement(
    [line({ paidAt: day(2), ...withNote("small_business") }), line({ paidAt: day(17), isRenewal: true, ...withNote("small_business") })],
    {
      number: "GS-2027-0009", payout: { method: "paypal", maskedEmail: maskEmail("lukasz.beispiel@example.org") },
      recipient: {
        name: "Łukasz Şahin – Agentur für außergewöhnlich lange Firmennamen und digitale Kommunikation",
        street: "Straße der Beispielhaften Hausnummern 128 a, Hinterhaus, 3. Obergeschoss", zip: "20095", city: "Hamburg",
        country: "DE", taxNumber: "11/222/33333",
      },
    },
  ),
  private: statement(
    [4, 11, 25].map((d) => line({ paidAt: day(d), taxShare: undefined, ...withNote("private") })),
    {
      number: "GS-2027-0010", documentType: "commission_statement",
      recipient: { name: "Mia Beispiel", street: "Testgasse 5", zip: "1010", city: "Wien", country: "AT" },
    },
  ),
  fixed: statement([
    line({ paidAt: day(4), rateType: "fixed" }),
    line({ paidAt: day(8), rateType: "fixed", isRenewal: true }),
    line({ paidAt: day(15), rateType: "fixed", appName: APPS[3] }),
  ], { number: "GS-2027-0011" }),
  lines_60: statement(many(60), { number: "GS-2027-0012" }),
  english: statement(
    [line({ paidAt: day(6), ...withNote("third_country") }), line({ paidAt: day(19), isRenewal: true, priceUsdCents: 123456, ...withNote("third_country") }),
      line({ paidAt: day(22), priceUsdCents: 4999, kind: "refund", negative: true, ...withNote("third_country") })],
    {
      number: "GS-2027-0013", language: "en",
      recipient: { name: "Example Creators Ltd", street: "1 Sample Street", zip: "EX1 2MP", city: "Exampleton", country: "GB", vatId: "GB000000000" },
    },
  ),
};
samples.cancellation = negate(samples.regular);
// Empfängername ist fett, App-Name normal: beide Schnitte mit allen drei Schriften
const NAMES = ["Nguyễn Thị Hồng", "Γιώργος Παπαδόπουλος", "Олександр Шевченко"];
samples.scripts = statement(NAMES.map((appName, i) => line({ appName, paidAt: day(3 + i) })), {
  number: "GS-2027-0014", recipient: { ...samples.regular.recipient, name: NAMES.join(" ") },
});

// Prozentuale und feste Provision, mit und ohne Steuerdaten, alle Arten
samples.mixed = statement([
  line({ paidAt: day(3) }),
  line({ paidAt: day(4), priceUsdCents: 4999, isRenewal: true }),
  line({ paidAt: day(5), taxShare: undefined, appName: "Habit Garden" }),
  line({ paidAt: day(6), rateType: "fixed", appName: "Fokus Timer Pro" }),
  line({ paidAt: day(7), priceUsdCents: 2999, kind: "refund", negative: true }),
  line({ paidAt: day(8), rateType: "fixed", kind: "blocked", negative: true, appName: "Fokus Timer Pro" }),
  line({ paidAt: day(9), priceUsdCents: 12999, kind: "reversal" }),
], { number: "GS-2027-0015" });

// ---------- Tests ----------

/** Zeilen der Zusammenfassung auf Seite 1: Beschriftung -> [Anzahl?, Betrag?]. */
function summaryOf(items: Item[]): Record<string, string[]> {
  const page1 = items.filter((i) => i.page === 0);
  const top = page1.find((i) => /^(Zusammenfassung|Summary)$/.test(i.text))!.y;
  const end = page1.find((i) => /siehe Anlage|See annex/.test(i.text))!.y;
  const rows: Record<string, string[]> = {};
  for (const label of page1.filter((i) => i.x < 41 && i.y < top - 1 && i.y > end + 1)) {
    rows[label.text] = page1.filter((i) => i !== label && Math.abs(i.y - label.y) < 0.1).map((i) => i.text);
  }
  return rows;
}
const parse = (text: string, lang: string) =>
  Number(text.replace("−", "-").replace(lang === "de" ? /\./g : /,/g, "").replace(/[.,]/g, ""));

describe("Aufbau", () => {
  test.each(Object.keys(samples))("%s: Seite 1 ohne Einzelzeilen, Anlage ab Seite 2, Summen gleich", async (name) => {
    const data = samples[name];
    const { items, text } = await extract(await renderStatement(data));
    const isRow = (i: Item) => i.x < 41 && /^\d\d[. ].*2027$/.test(i.text);
    expect(items.filter((i) => i.page === 0 && isRow(i))).toHaveLength(0);
    expect(items.filter((i) => i.page > 0 && isRow(i))).toHaveLength(data.lines.length);
    const annex = data.language === "de" ? `Anlage zu ${data.number}: Einzelaufstellung` : `Annex to ${data.number}: itemized list`;
    expect(items.find((i) => i.page === 1)!.text).toBe(annex);
    expect(text).toMatch(/Einzelaufstellung siehe Anlage|See annex/);
    // Summen, Hinweise und Gesamtbetrag stehen alle auf Seite 1
    expect(items.filter((i) => /^(Gesamtbetrag|Total amount|Umrechnung.*|Conversion.*|Auszahlung.*|Payout.*|Dieses Dokument.*)$/.test(i.text)).map((i) => i.page)).toEqual([0, 0, 0]);

    // Gedruckte Spalten der Anlage aufsummieren und mit Seite 1 vergleichen
    const usdHeads = items.filter((i) => i.page === 1 && i.text === "USD");
    const column = (right: number) =>
      items.filter((i) => i.page > 0 && Math.abs(i.right - right) < 0.1 && /^−?[\d.,]+$/.test(i.text)).reduce((s, i) => s + parse(i.text, data.language), 0);
    const summary = summaryOf(items);
    const last = (label: RegExp) => {
      const key = Object.keys(summary).find((k) => label.test(k));
      return key ? parse(summary[key].at(-1)!, data.language) : undefined;
    };
    expect(column(usdHeads.at(-1)!.right)).toBe(last(/^(Provision|Commission)$/));
    if (name !== "fixed") {
      expect(column(usdHeads.at(-2)!.right)).toBe(last(/^(Netto|Net)\b/));
      const revenue = Object.values(summary).filter((v) => v.length === 2 && v[1] !== undefined).reduce((s, v) => s + parse(v[1], data.language), 0);
      expect(column(usdHeads[0].right)).toBe(revenue);
    }
  });

  test("gemischtes Dokument, von Hand gerechnet", async () => {
    // Umsatz: 9,99 + 9,99 = 19,98; 49,99; -29,99; 129,99 (Fixprovision zählt nur in der Anzahl) -> 169,97
    // Steuern 15,97 %: 1,60 + 7,98 - 4,79 + 20,76 = 25,55
    // Netto: 7,14 + 35,71 + 8,49 - 21,42 + 92,85 = 122,77; ohne Aufschlüsselung 9,99 - 8,49 = 1,50
    // Gebühr: 169,97 - 25,55 - 1,50 - 122,77 = 20,15
    // Provision: 1,43 + 7,14 + 1,70 + 1,50 - 4,28 - 1,50 + 18,57 = 24,56
    const { items } = await extract(await renderStatement(samples.mixed));
    expect(summaryOf(items)).toEqual({
      "Verkäufe (Umsatz ohne Fixprovision)": ["3", "19,98"],
      "Verlängerungen (Umsatz ohne Fixprovision)": ["1", "49,99"],
      "Erstattungen (Umsatz ohne Fixprovision)": ["1", "−29,99"],
      "Korrekturen (Umsatz ohne Fixprovision)": ["1", "129,99"],
      "Gesperrte Zahlungen (Umsatz ohne Fixprovision)": ["1", "0,00"],
      "Steuern (geschätzt)": ["−25,55"],
      "Store-Gebühr (geschätzt)": ["−20,15"],
      "Abzüge ohne Aufschlüsselung": ["−1,50"],
      "Netto (ohne Fixprovision)": ["122,77"],
      Provision: ["24,56"],
    });
  });

  test("nur Fixprovision: Anzahl und Provision", async () => {
    const { items } = await extract(await renderStatement(samples.fixed));
    expect(summaryOf(items)).toEqual({ Verkäufe: ["2"], Verlängerungen: ["1"], Provision: ["4,50"] });
  });

  test("Nullzeilen entfallen, Netto und Provision bleiben", async () => {
    const lines = [line(), line({ kind: "refund", negative: true })];
    const { items } = await extract(await renderStatement(statement(lines)));
    expect(summaryOf(items)).toEqual({ Verkäufe: ["1", "9,99"], Erstattungen: ["1", "−9,99"], Netto: ["0,00"], Provision: ["0,00"] });
  });

  test("Summen und Hinweise wandern gemeinsam, wenn Seite 1 voll ist", async () => {
    for (let n = 1; n <= 40; n++) {
      const d = samples.regular;
      const { items } = await extract(await renderStatement({ ...d, recipient: { ...d.recipient, name: "Beispielname GmbH & Partner ".repeat(n * 2) } }));
      expectCleanLayout(items);
      const page = (re: RegExp) => items.find((i) => re.test(i.text))!.page;
      expect(page(/^Umrechnung/)).toBe(page(/^Gesamtbetrag$/));
      expect(page(/^Auszahlung/)).toBe(page(/^Gesamtbetrag$/));
    }
  }, 60_000);

  test("Name, Steuernummer und USt-IdNr. des Empfängers werden nie gekürzt", async () => {
    const long = (p: string) => Array.from({ length: 40 }, (_, i) => `${p}${i}`).join("");
    const d = statement([line()]);
    const recipient = { ...d.recipient, name: long("Name"), taxNumber: long("Nr"), vatId: long("ID") };
    const { items } = await extract(await renderStatement({ ...d, recipient }));
    const block = items.filter((i) => i.page === 0 && i.x > 300 && i.x < 311).map((i) => i.text).join("").replace(/\s/g, "");
    for (const v of [recipient.name, recipient.taxNumber, recipient.vatId]) expect(block).toContain(v);
  });

  test("gleiche Daten ergeben gleiche Bytes, auch später", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2027, 2, 1) });
    try {
      const first = await renderStatement(samples.regular);
      vi.setSystemTime(Date.UTC(2028, 5, 5));
      const second = await renderStatement(samples.regular);
      expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
      const doc = await PDFDocument.load(first, { updateMetadata: false });
      expect([doc.getProducer(), doc.getCreator()]).toEqual(["Statement PDF", "Statement PDF"]);
      expect(doc.getModificationDate()!.getTime()).toBe(samples.regular.issuedAt);
    } finally {
      vi.useRealTimers();
    }
  });

  test("Vorzeichen kommt aus der Art, auch bei 0 Cent Provision", async () => {
    const refund = line({ priceUsdCents: 2, kind: "refund", negative: true });
    const row = async (d: StatementPdfData) => (await extract(await renderStatement(d))).text;
    expect(refund.usdCents).toBe(-0);
    expect(await row(statement([refund]))).toContain("−0,02");
    expect(await row(negate(statement([refund])))).not.toContain("−0,02");
  });
});


describe("Beispiele", () => {
  test.each(Object.keys(samples))("%s: gültiges PDF, nichts überlappt, keine volle IBAN", async (name) => {
    const data = samples[name];
    const bytes = await renderStatement(data);
    expect(new TextDecoder("latin1").decode(bytes.slice(0, 4))).toBe("%PDF");
    if (process.env.PDF_SAMPLES_DIR) {
      mkdirSync(process.env.PDF_SAMPLES_DIR, { recursive: true });
      writeFileSync(join(process.env.PDF_SAMPLES_DIR, `${name}.pdf`), bytes);
    }
    const { pages, items, text } = await extract(bytes);
    expectCleanLayout(items);
    expect(text.replace(/\s/g, "")).not.toContain(FULL_IBAN);
    expect(text.replace(/\s/g, "")).not.toMatch(/[A-Z]{2}\d{2}[A-Z0-9]{11,}/);
    for (let p = 0; p < pages; p++) {
      const footer = items.filter((i) => i.page === p && i.y < 40).map((i) => i.text).join(" ");
      expect(footer).toContain(data.number);
      expect(footer).toMatch(data.language === "de" ? `Seite ${p + 1} von ${pages}` : `Page ${p + 1} of ${pages}`);
      expect(footer).toMatch(/(Gesamtbetrag|Total amount) \S+ EUR/);
    }
  });
});

describe("Inhalt", () => {
  test("eine Zeile geht auf: Umsatz, Abzüge, Netto, Satz, Provision", async () => {
    // 9,99 - 1,60 - 1,25 = 7,14; 20 % = 1,43 USD; / 1,0843 = 1,32 EUR; 19 % = 0,25
    const { items, text } = await extract(await renderStatement(statement([line()])));
    const row = items.filter((i) => i.y === items.find((o) => o.text === "Verkauf")!.y).map((i) => i.text);
    expect(row).toEqual(["12.01.2027", "Moodleaf", "Verkauf", "9,99", "−1,60", "−1,25", "7,14", "20 %", "1,43", "1,32"]);
    expect(text).toContain("0,25 EUR");
    expect(text).toContain("1,57 EUR");
    expect(text).toContain("1 EUR = 1,0843 USD (EZB-Referenzkurs vom 26.02.2027)");
    expect(text).toContain("Endziffern 2051");
    expect(text).toContain("Januar 2027");
  });

  test("ohne Steuerdaten nur Abzüge gesamt", async () => {
    const { text } = await extract(await renderStatement(samples.private));
    expect(text).toContain("Provisionsabrechnung");
    expect(text).toContain("Abzüge");
    expect(text).not.toContain("geschätzt");
  });

  test("Anteile, die nicht zum Netto passen, werden nicht als Aufteilung gezeigt", async () => {
    const { text } = await extract(await renderStatement(statement([line({ proceedsUsdCents: 850 })])));
    expect(text).toContain("−1,49");
    expect(text).not.toContain("geschätzt");
  });

  test("fixed zeigt keinen Umsatz, auch wenn er mitgegeben wird", async () => {
    const lines = samples.fixed.lines.map((l) => ({ ...l, priceUsdCents: 7777, proceedsUsdCents: 6666 }));
    const { text } = await extract(await renderStatement(statement(lines)));
    expect(text).not.toMatch(/Umsatz(?!steuer)|Netto$|77,77|66,66/m);
    expect(text).toContain("1,50 USD");
  });

  test("abweichender Kurs, mehrere USt.-Sätze, jeder Hinweis einmal, gleiche Korrekturen alle", async () => {
    const { text } = await extract(await renderStatement(samples.regular));
    expect(text.match(/Kurs der ursprünglichen Abrechnung: 1 EUR = 1,0921 USD · USt\. 0 %/g)).toHaveLength(3);
    expect(text.match(/^Korrektur$/gm)).toHaveLength(2);
    expect(text.match(/^Gesperrt$/gm)).toHaveLength(1);
    expect(text).toContain("Provision netto (USt. 0 %)");
    expect(text).toContain("Provision netto (USt. 19 %)");
    const flat = text.replace(/\n/g, " ");
    for (const key of ["regular", "small_business"]) expect(flat.split(TAX_NOTES[key].de)).toHaveLength(2);
  });

  test("Stornierung nennt das Original und kein Konto", async () => {
    const { text } = await extract(await renderStatement(samples.cancellation));
    expect(text).toContain("Stornierung zu GS-2027-0007");
    expect(text).toMatch(/−\S+ EUR/);
    expect(text).not.toContain("Auszahlung");
  });

  test("Englisch: Texte, Zahlen und Datum", async () => {
    const { text } = await extract(await renderStatement(samples.english));
    expect(text).toContain("Self-billing credit note");
    expect(text).toContain("1,234.56");
    expect(text).toContain("06 Jan 2027");
    expect(text).toContain("United Kingdom");
    expect(text).not.toMatch(/Gutschrift|Gesamtbetrag/);
  });

  test("Datum in Europe/Berlin", async () => {
    const { text } = await extract(await renderStatement(statement([line({ paidAt: Date.UTC(2027, 0, 31, 22, 59) }), line({ paidAt: Date.UTC(2026, 11, 31, 23) })])));
    expect(text).toContain("31.01.2027");
    expect(text).toContain("01.01.2027");
  });
});

describe("Branding", () => {
  /** Rechtecke, an denen das Logo platziert ist, je Seite. */
  async function logos(bytes: Uint8Array) {
    const doc = await PDFDocument.load(bytes);
    return doc.getPages().map((page) => {
      const contents = page.node.Contents()!;
      const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref) as PDFRawStream) : [contents as unknown as PDFRawStream];
      const code = streams.map((s) => new TextDecoder("latin1").decode(decodePDFRawStream(s).decode())).join("\n");
      return [...code.matchAll(/([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm\s*\/Logo\S* Do/g)].map((m) => {
        const [sx, sy, x, y] = m.slice(1).map(Number);
        return { sx, sy, x, y, right: x + sx * LOGO_WIDTH, top: y + sy * LOGO_HEIGHT };
      });
    });
  }

  test("Logo auf jeder Seite, unverzerrt, im Rand, ohne Text darunter; Marke in der Fußzeile", async () => {
    // sehr lange Dokumentnummer: Titel und Anlagen-Kopf müssen dem Logo ausweichen
    const long = { ...samples.cancellation, number: "GS-2027-" + "0".repeat(60), cancelledNumber: "GS-2027-" + "1".repeat(60) };
    for (const data of [...Object.values(samples), long]) {
      const bytes = await renderStatement(data);
      const { items, pages } = await extract(bytes);
      const placed = await logos(bytes);
      expect(placed).toHaveLength(pages);
      placed.forEach((onPage, p) => {
        expect(onPage).toHaveLength(1);
        const [logo] = onPage;
        expect(logo.sx).toBe(logo.sy);
        expect(logo.right).toBeLessThanOrEqual(555.4);
        expect(logo.top).toBeLessThanOrEqual(820);
        for (const i of items.filter((o) => o.page === p)) {
          const apart = i.right <= logo.x || i.y >= logo.top || i.y + i.size * 0.75 <= logo.y;
          expect(apart, `„${i.text}“ liegt auf dem Logo`).toBe(true);
        }
        expect(items.some((i) => i.page === p && i.y < 40 && i.text.includes("NorthByte Studio · northbyte.studio"))).toBe(true);
      });
    }
  });

  test("Seite 1 bleibt eine Seite: zwei USt.-Sätze, drei Hinweise, alle Zeilen, lange Anschrift", async () => {
    const d = statement([...samples.mixed.lines, line({ kind: "reversal", fxRate: 1.0921, ...withNote("small_business") })], {
      recipient: samples.small_business.recipient,
    });
    expect(d.totals.vat).toHaveLength(2);
    const { items, pages } = await extract(await renderStatement(d));
    expect(pages).toBe(2);
    expect(items.find((i) => i.text.startsWith("Auszahlung"))!.page).toBe(0);
    expect(items.find((i) => i.page === 1)!.text).toMatch(/^Anlage zu/);
  });

  test("Marke ersetzt nie den Aussteller", async () => {
    const { items } = await extract(await renderStatement(samples.regular));
    expect(items.some((i) => i.page === 0 && i.text === "Beispiel Studio" && i.y > 600)).toBe(true);
    expect(items.filter((i) => i.text.includes("NorthByte")).every((i) => i.y < 40)).toBe(true);
  });

  test("gleiche Bytes mit Logo, für jedes Beispiel", async () => {
    for (const data of Object.values(samples)) {
      const [a, b] = [await renderStatement(data), await renderStatement(data)];
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    }
  });
});

describe("Schrift und Umbruch", () => {
  const named = (name: string) => {
    const d = statement([line({ appName: name })]);
    return { ...d, recipient: { ...d.recipient, name } };
  };
  test("Łukasz Şahin bleibt erhalten", async () => {
    const { text } = await extract(await renderStatement(named("Łukasz Şahin")));
    expect(text.match(/Łukasz Şahin/g)!.length).toBeGreaterThanOrEqual(2);
  });
  test("unbekannte und unsichtbare Zeichen werfen nicht", async () => {
    const { text } = await extract(await renderStatement(named("A\u200bnna 王 😀\nZ\u0000e\u0308")));
    expect(text).toContain("Anna \uFFFD \uFFFD Z ë");
  });
  test.each(NAMES)("%s wird vollständig gedruckt, normal und fett", async (name) => {
    // auch zerlegt geschrieben (NFD), wie es etwa von macOS kommt
    for (const written of [name, name.normalize("NFD")]) {
      const { text } = await extract(await renderStatement(named(written)));
      expect(text.replace(/\n/g, " ").split(name)).toHaveLength(3);
      expect(text).not.toContain("\uFFFD");
      expect(unsupportedCharacters(written)).toEqual([]);
    }
  });
  test("unsupportedCharacters nennt jedes unlesbare Zeichen einmal", () => {
    expect(unsupportedCharacters("王小明 und 王 😀")).toEqual(["王", "小", "明", "😀"]);
    expect(unsupportedCharacters("Łukasz\u200b Şahin\n& Söhne, 5 €")).toEqual([]);
    expect(unsupportedCharacters("")).toEqual([]);
  });
  test("Regular und Bold können dieselben Zeichen", async () => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const [a, b] = [await doc.embedFont(NOTO_SANS_REGULAR), await doc.embedFont(NOTO_SANS_BOLD)];
    expect(a.getCharacterSet()).toEqual(b.getCharacterSet());
  });
  test("lange Namen ohne Leerzeichen und sehr große Beträge überlappen nicht", async () => {
    const long = "Donaudampfschifffahrtsgesellschaftskapitän".repeat(6);
    const d = named(long);
    const lines = [line({ appName: long, priceUsdCents: 1234567890 }), line({ appName: long, priceUsdCents: 1234567890, taxShare: undefined })];
    const { items, text } = await extract(await renderStatement({ ...statement(lines), recipient: { ...d.recipient, street: long, city: long } }));
    expectCleanLayout(items);
    expect(text).toContain("…");
  });
  test("200 Zeilen: mehrere Seiten, Tabellenkopf wiederholt, keine Zeile fehlt", async () => {
    const { pages, items } = await extract(await renderStatement(statement(many(200))));
    expect(pages).toBeGreaterThan(1);
    expectCleanLayout(items);
    const rows = items.filter((i) => /^\d\d\.\d\d\.2027$/.test(i.text) && i.x < 41);
    expect(rows).toHaveLength(200);
    for (const p of new Set(rows.map((r) => r.page))) {
      expect(items.filter((i) => i.page === p && i.text === "Umsatz")).toHaveLength(1);
    }
  });
  test("jede Zeilenzahl von 1 bis 70: Summen bleiben im Seitenrand", async () => {
    for (let n = 1; n <= 70; n += 3) expectCleanLayout((await extract(await renderStatement(statement(many(n))))).items);
  }, 60_000);
});

describe("Schutz", () => {
  test("volle Kontodaten werden auch bei falscher Übergabe gekürzt", async () => {
    const iban = await extract(await renderStatement(statement([line()], { payout: { method: "iban", last4: FULL_IBAN } })));
    expect(iban.text).not.toContain(FULL_IBAN);
    expect(iban.text).toContain("Endziffern 2051");
    const mail = await extract(await renderStatement(statement([line()], { payout: { method: "paypal", maskedEmail: "lena@example.org" } })));
    expect(mail.text).toContain("l•••@example.org");
    expect(mail.text).not.toContain("lena@");
  });
  test("falsche Summen, Storno ohne Original und positives Storno werfen", async () => {
    const d = statement([line()]);
    await expect(renderStatement({ ...d, totals: { ...d.totals, grossEurCents: d.totals.grossEurCents + 1 } })).rejects.toThrow("Summen");
    await expect(renderStatement({ ...samples.cancellation, cancelledNumber: undefined })).rejects.toThrow("Original");
    await expect(renderStatement({ ...d, kind: "cancellation", cancelledNumber: "GS-1" })).rejects.toThrow("positivem");
    await expect(renderStatement(statement([line({ kind: "refund" })]))).rejects.toThrow("Vorzeichen");
    await expect(renderStatement(statement([{ ...line(), priceUsdCents: undefined }]))).rejects.toThrow("Preis");
  });
  test("Sprache nach Land", () => {
    expect(["DE", "at", "CH", "PL", "US"].map(statementLanguage)).toEqual(["de", "de", "de", "en", "en"]);
  });
});
