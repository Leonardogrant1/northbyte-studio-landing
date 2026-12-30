// Erzeugt das PDF einer Abrechnung oder Stornierung: Seite 1 mit Zusammenfassung und Summen,
// danach die Anlage mit jeder einzelnen Zahlung. Reine Funktion: kein Convex-Zugriff, keine Node-APIs.
// Beträge sind ganze Cent, Kurse USD je EUR, USt.-Sätze und Anteile Brüche (0.19 = 19 %).
import fontkit from "@pdf-lib/fontkit";
import {
  concatTransformationMatrix, decodeFromBase64, drawObject, drawSvgPath, PDFDocument, PDFOperator, PDFOperatorNames, popGraphicsState,
  pushGraphicsState, rgb, type PDFFont, type PDFPage,
} from "pdf-lib";
import { totals as computeTotals, type LineKind } from "./calc";
import { NOTO_SANS_BOLD, NOTO_SANS_REGULAR } from "./fonts";
import { LOGO_HEIGHT, LOGO_PATHS, LOGO_WIDTH } from "./logo";
import { TAX_NOTES } from "./tax";

export type StatementLanguage = "de" | "en";

export type StatementParty = {
  name: string;
  street: string;
  zip: string;
  city: string;
  country: string; // ISO-2
  taxNumber?: string;
  vatId?: string;
};

export type StatementPdfLine = {
  appName: string;
  paidAt: number; // ms, Datum der ursprünglichen Zahlung
  isRenewal: boolean;
  kind: LineKind;
  /** Preis und Netto der Zahlung, immer positiv; das Vorzeichen ergibt sich aus `kind`. Pflicht bei `percentage`, bei `fixed` nie gedruckt. */
  priceUsdCents?: number;
  proceedsUsdCents?: number;
  /** Anteile am Preis. Fehlt einer, steht nur „Abzüge gesamt“ da. */
  taxShare?: number;
  storeFeeShare?: number;
  rateType: "percentage" | "fixed";
  /** Wie `commissionAmount` in der Datenbank: 20 = 20 %, bei `fixed` USD je Zahlung (1.5 = 1,50 USD). */
  rateAmount: number;
  /** Provision mit Vorzeichen, so wie sie gedruckt wird; bei einer Stornierung also schon umgekehrt. */
  usdCents: number;
  eurCents: number;
  vatRate: number;
  taxNoteKey: string;
  fxRate: number; // Kurs dieser Zeile; weicht bei Korrekturen vom Kurs der Abrechnung ab
};

export type StatementPayout =
  | { method: "iban"; last4: string }
  | { method: "paypal"; maskedEmail: string };

export type StatementPdfData = {
  /** Bei `cancellation` übergibt der Aufrufer Zeilen und Summen bereits mit umgekehrtem Vorzeichen. */
  kind: "statement" | "cancellation";
  documentType: "credit_note" | "commission_statement";
  language: StatementLanguage;
  number: string;
  /** Nummer des stornierten Dokuments, Pflicht bei `cancellation`. */
  cancelledNumber?: string;
  issuedAt: number; // ms
  period: { year: number; month: number }; // month 1-12
  issuer: StatementParty;
  recipient: StatementParty;
  lines: StatementPdfLine[];
  totals: {
    usdCents: number;
    netEurCents: number;
    vat: { rate: number; netCents: number; vatCents: number }[];
    grossEurCents: number;
  };
  fxRate: number;
  fxDate: string; // YYYY-MM-DD
  payout: StatementPayout;
};

/** Deutsch für DE, AT und CH, sonst Englisch. */
export function statementLanguage(country: string): StatementLanguage {
  return ["DE", "AT", "CH"].includes(country.trim().toUpperCase()) ? "de" : "en";
}

/** lena@example.org -> l•••@example.org */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return at > 0 ? `${[...email][0]}•••${email.slice(at)}` : "•••";
}

/** Einzeilig, zusammengesetzte Zeichen (NFC), ohne unsichtbare Zeichen. */
const normalizeText = (text: string) =>
  text.normalize("NFC").replace(/[\u2010\u2011]/g, "-").replace(/[\s\p{Cc}]+/gu, " ").replace(/[\p{Cf}\uFE00-\uFE0F]/gu, "").trim();

let coveredCache: Set<number> | undefined;
/** Zeichen der eingebetteten Schrift; Regular und Bold haben denselben Umfang. */
const covered = () =>
  (coveredCache ??= new Set((fontkit.create(decodeFromBase64(NOTO_SANS_REGULAR)) as unknown as { characterSet: number[] }).characterSet));

/** Druckbarer Text; was die Schrift nicht kann, wird zu U+FFFD. */
const clean = (text: string) =>
  [...normalizeText(text)].map((ch) => (covered().has(ch.codePointAt(0)!) ? ch : "\uFFFD")).join("");

/**
 * Zeichen, die im PDF nur als Ersatzzeichen erscheinen würden, jedes einmal. Leer = alles lesbar.
 * Für eine Warnung an den Admin, bevor ein Dokument ausgestellt wird.
 */
export function unsupportedCharacters(text: string): string[] {
  return [...new Set(normalizeText(text))].filter((ch) => ch === "\uFFFD" || !covered().has(ch.codePointAt(0)!));
}

const TEXT = {
  de: {
    credit_note: "Gutschrift",
    commission_statement: "Provisionsabrechnung",
    cancellationOf: "Stornierung zu",
    issuer: "Aussteller",
    recipient: "Empfänger",
    taxNumber: "Steuernummer",
    vatId: "USt-IdNr.",
    number: "Nummer",
    issuedAt: "Ausstellungsdatum",
    period: "Abrechnungsmonat",
    date: "Datum",
    app: "App",
    type: "Art",
    revenue: "Umsatz",
    taxes: "Steuern",
    storeFee: "Store-Gebühr",
    estimated: "(geschätzt)",
    deductions: ["Abzüge", "gesamt"],
    net: "Netto",
    rate: "Satz",
    commission: "Provision",
    sale: "Verkauf",
    renewal: "Verlängerung",
    refund: "Erstattung",
    reversal: "Korrektur",
    blocked: "Gesperrt",
    lineRate: "Kurs der ursprünglichen Abrechnung",
    vat: "USt.",
    summary: "Zusammenfassung",
    count: "Anzahl",
    sales: "Verkäufe",
    renewals: "Verlängerungen",
    refunds: "Erstattungen",
    reversals: "Korrekturen",
    blockedOnes: "Gesperrte Zahlungen",
    revenueScope: "(Umsatz ohne Fixprovision)",
    netScope: "(ohne Fixprovision)",
    unsplit: "Abzüge ohne Aufschlüsselung",
    seeAnnex: "Einzelaufstellung siehe Anlage.",
    annex: (nr: string) => `Anlage zu ${nr}: Einzelaufstellung`,
    netSum: "Provision netto",
    total: "Gesamtbetrag",
    fx: (rate: string, date: string) =>
      `Umrechnung: 1 EUR = ${rate} USD (EZB-Referenzkurs vom ${date}). Jede Zeile wird einzeln auf Cent gerundet.`,
    iban: (last4: string) => `Auszahlung per Überweisung auf das Konto mit den Endziffern ${last4}.`,
    paypal: (mail: string) => `Auszahlung per PayPal an ${mail}.`,
    cancels: (nr: string) => `Dieses Dokument hebt die Abrechnung ${nr} vollständig auf.`,
    page: (n: number, of: number) => `Seite ${n} von ${of}`,
  },
  en: {
    credit_note: "Self-billing credit note",
    commission_statement: "Commission statement",
    cancellationOf: "Cancellation of",
    issuer: "Issuer",
    recipient: "Recipient",
    taxNumber: "Tax number",
    vatId: "VAT ID",
    number: "Number",
    issuedAt: "Issue date",
    period: "Billing month",
    date: "Date",
    app: "App",
    type: "Type",
    revenue: "Revenue",
    taxes: "Taxes",
    storeFee: "Store fee",
    estimated: "(estimated)",
    deductions: ["Total", "deductions"],
    net: "Net",
    rate: "Rate",
    commission: "Commission",
    sale: "Sale",
    renewal: "Renewal",
    refund: "Refund",
    reversal: "Correction",
    blocked: "Blocked",
    lineRate: "Exchange rate of the original statement",
    vat: "VAT",
    summary: "Summary",
    count: "Count",
    sales: "Sales",
    renewals: "Renewals",
    refunds: "Refunds",
    reversals: "Corrections",
    blockedOnes: "Blocked payments",
    revenueScope: "(revenue excluding fixed commission)",
    netScope: "(excluding fixed commission)",
    unsplit: "Deductions without breakdown",
    seeAnnex: "See annex for the itemized list.",
    annex: (nr: string) => `Annex to ${nr}: itemized list`,
    netSum: "Commission, net",
    total: "Total amount",
    fx: (rate: string, date: string) =>
      `Conversion: 1 EUR = ${rate} USD (ECB reference rate of ${date}). Each line is rounded to the cent.`,
    iban: (last4: string) => `Payout by bank transfer to the account ending in ${last4}.`,
    paypal: (mail: string) => `Payout via PayPal to ${mail}.`,
    cancels: (nr: string) => `This document cancels statement ${nr} in full.`,
    page: (n: number, of: number) => `Page ${n} of ${of}`,
  },
} as const;

// ---------- Formate ----------

/** Zahl in kleinsten Einheiten mit festen Nachkommastellen, ohne Gleitkomma und unabhängig von der Laufzeit. */
function formatUnits(units: number, decimals: number, lang: StatementLanguage): string {
  const digits = String(Math.abs(Math.round(units))).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+$)/g, lang === "de" ? "." : ",");
  const fraction = decimals ? (lang === "de" ? "," : ".") + digits.slice(-decimals) : "";
  return `${units < 0 ? "−" : ""}${whole}${fraction}`;
}

const formatCents = (cents: number, lang: StatementLanguage) => formatUnits(cents, 2, lang);
const formatRate = (rate: number, lang: StatementLanguage) => formatUnits(Math.round(rate * 10000), 4, lang);

/** 19 -> "19 %", 7.5 -> "7,5 %" */
function formatPercent(percent: number, lang: StatementLanguage): string {
  const text = formatUnits(Math.round(percent * 100), 2, lang).replace(/[.,]?0+$/, "");
  return lang === "de" ? `${text} %` : `${text}%`;
}

function formatDate(ms: number, lang: StatementLanguage, timeZone = "Europe/Berlin"): string {
  return new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-GB", {
    timeZone, day: "2-digit", month: lang === "de" ? "2-digit" : "short", year: "numeric",
  }).format(new Date(ms));
}

function formatMonth(p: { year: number; month: number }, lang: StatementLanguage): string {
  return new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-GB", { timeZone: "UTC", month: "long", year: "numeric" })
    .format(new Date(Date.UTC(p.year, p.month - 1, 1)));
}

function countryName(code: string, lang: StatementLanguage): string {
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

// ---------- Prüfung ----------

/** Ein ausgestelltes Dokument ist endgültig: lieber kein PDF als eines mit falschen Zahlen. */
function assertConsistent(data: StatementPdfData) {
  const t = data.totals;
  const expected = computeTotals(data.lines.map((l) => ({ ...l, paymentKey: "" })));
  const vatMatches =
    t.vat.length === expected.vat.length &&
    expected.vat.every((e) => t.vat.some((v) => v.rate === e.rate && v.netCents === e.netCents && v.vatCents === e.vatCents));
  if (
    t.usdCents !== expected.usdCents || t.netEurCents !== expected.netEurCents ||
    t.grossEurCents !== expected.grossEurCents || !vatMatches
  ) {
    throw new Error(`Summen passen nicht zu den Zeilen (${data.number})`);
  }
  if (data.kind === "cancellation") {
    if (!data.cancelledNumber) throw new Error(`Stornierung ohne Nummer des Originals (${data.number})`);
    if (t.grossEurCents > 0) throw new Error(`Stornierung mit positivem Betrag (${data.number})`);
  }
  for (const l of data.lines) {
    const sign = lineSign(l, data.kind);
    if (l.usdCents * sign < 0 || l.eurCents * sign < 0) {
      throw new Error(`Vorzeichen passt nicht zur Art „${l.kind}“ (${data.number})`);
    }
    if (l.rateType === "percentage" && (l.priceUsdCents === undefined || l.proceedsUsdCents === undefined)) {
      throw new Error(`Preis oder Netto fehlt bei prozentualer Provision (${data.number})`);
    }
  }
}

// ---------- Beträge je Zeile und Zusammenfassung ----------

/**
 * Verkauf plus, Erstattung und Sperre minus, bei einer Stornierung umgekehrt.
 * Nur eine Korrektur gibt es laut calc.ts in beide Richtungen, dort entscheidet der Betrag.
 */
function lineSign(l: StatementPdfLine, docKind: StatementPdfData["kind"]): 1 | -1 {
  if (l.kind === "reversal") return (l.usdCents || l.eurCents) < 0 ? -1 : 1;
  return (l.kind === "sale") === (docKind === "statement") ? 1 : -1;
}

/** Gedruckte Beträge einer Zeile in USD-Cent, mit Vorzeichen: revenue + tax + fee + unsplit = net. */
type Figures = { revenue: number; tax: number; fee: number; unsplit: number; net: number };
const NO_FIGURES: Figures = { revenue: 0, tax: 0, fee: 0, unsplit: 0, net: 0 };

const addFigures = (a: Figures, b: Figures): Figures => ({
  revenue: a.revenue + b.revenue, tax: a.tax + b.tax, fee: a.fee + b.fee, unsplit: a.unsplit + b.unsplit, net: a.net + b.net,
});

/** null bei Fixprovision: dort wird kein Umsatz gezeigt. `split` = Steuern und Gebühr sind einzeln bekannt. */
function lineFigures(l: StatementPdfLine, docKind: StatementPdfData["kind"]): (Figures & { split: boolean }) | null {
  if (l.rateType === "fixed") return null;
  const sign = lineSign(l, docKind);
  const price = l.priceUsdCents!;
  const net = l.proceedsUsdCents!;
  const split = splitDeductions(l);
  return {
    revenue: sign * price,
    tax: split ? -sign * split.tax : 0,
    fee: split ? -sign * split.fee : 0,
    unsplit: split ? 0 : sign * (net - price),
    net: sign * net,
    split: split !== null,
  };
}

type Group = { count: number; revenue: number };
type GroupKey = "sales" | "renewals" | "refunds" | "reversals" | "blockedOnes";
const GROUPS: GroupKey[] = ["sales", "renewals", "refunds", "reversals", "blockedOnes"];

function groupOf(l: StatementPdfLine): GroupKey {
  if (l.kind === "sale") return l.isRenewal ? "renewals" : "sales";
  return ({ refund: "refunds", reversal: "reversals", blocked: "blockedOnes" } as const)[l.kind];
}

function summarize(data: StatementPdfData) {
  const groups = Object.fromEntries(GROUPS.map((k) => [k, { count: 0, revenue: 0 }])) as Record<GroupKey, Group>;
  let sum = NO_FIGURES;
  for (const l of data.lines) {
    const figures = lineFigures(l, data.kind);
    const group = groups[groupOf(l)];
    group.count += 1;
    if (figures) {
      group.revenue += figures.revenue;
      sum = addFigures(sum, figures);
    }
  }
  return { groups, sum };
}

// ---------- Layout ----------

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 40;
const RIGHT = PAGE.width - MARGIN;
const WIDTH = PAGE.width - 2 * MARGIN;
const BOTTOM = 62; // darunter nur die Fußzeile
const CELL = 7.5; // Schriftgröße in der Tabelle
const GAP = 5; // Abstand zwischen Spalten
const BLACK = rgb(0, 0, 0);
const GREY = rgb(0.38, 0.38, 0.38);
const RULE = rgb(0.75, 0.75, 0.75);
// Farbton des Marken-Akzents rgb(128 218 254), abgedunkelt auf rund 8:1 Kontrast zu Weiß; auch in Graustufen gut lesbar
const ACCENT = rgb(8 / 255, 88 / 255, 120 / 255);
// Nur die Marke. Rechtlicher Aussteller ist immer der Block „Aussteller“ auf Seite 1.
const BRAND = "NorthByte Studio · northbyte.studio";
// Logo oben rechts, neben dem Titel: kostet weder auf Seite 1 noch in der Anlage eine Zeile
const LOGO = { first: { width: 124, top: 34 }, annex: { width: 76, top: 30 } };

const hexColor = (hex: string) => {
  const [red, green, blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return rgb(red, green, blue);
};

type Column = {
  key: "date" | "app" | "type" | "revenue" | "taxes" | "storeFee" | "deductions" | "net" | "rate" | "usd" | "eur";
  head: readonly string[];
  width: number;
  right?: boolean;
};
type PlacedColumn = Column & { x: number };

function buildColumns(lines: StatementPdfLine[], lang: StatementLanguage): PlacedColumn[] {
  const t = TEXT[lang];
  const percentage = lines.filter((l) => l.rateType === "percentage");
  const split = percentage.some((l) => splitDeductions(l) !== null);
  const columns: Column[] = [
    { key: "date", head: [t.date], width: 44 },
    { key: "app", head: [t.app], width: 0 },
    { key: "type", head: [t.type], width: 50 },
  ];
  if (percentage.length > 0) {
    columns.push({ key: "revenue", head: [t.revenue, "USD"], width: 38, right: true });
    if (split) {
      columns.push(
        { key: "taxes", head: [t.taxes, t.estimated, "USD"], width: 41, right: true },
        { key: "storeFee", head: [t.storeFee, t.estimated, "USD"], width: 48, right: true },
      );
    } else {
      columns.push({ key: "deductions", head: [...t.deductions, "USD"], width: 45, right: true });
    }
    columns.push({ key: "net", head: [t.net, "USD"], width: 38, right: true });
  }
  const hasFixed = lines.some((l) => l.rateType === "fixed");
  columns.push(
    { key: "rate", head: [t.rate], width: hasFixed ? 44 : 26, right: true },
    { key: "usd", head: [t.commission, "USD"], width: 43, right: true },
    { key: "eur", head: [t.commission, "EUR"], width: 43, right: true },
  );
  // Die App-Spalte bekommt den restlichen Platz.
  const used = columns.reduce((s, c) => s + c.width, 0) + GAP * (columns.length - 1);
  let x = MARGIN;
  return columns.map((c) => {
    const width = c.key === "app" ? WIDTH - used : c.width;
    const placed = { ...c, width, x };
    x += width + GAP;
    return placed;
  });
}

/**
 * Steuern und Store-Gebühr in Cent. Das Netto ist fest, die Gebühr ist der Rest: so geht jede Zeile auf.
 * null, wenn die Anteile fehlen oder nicht zum Netto passen (mehr als Rundung).
 */
function splitDeductions(l: StatementPdfLine): { tax: number; fee: number } | null {
  if (l.priceUsdCents === undefined || l.proceedsUsdCents === undefined) return null;
  if (l.taxShare === undefined || l.storeFeeShare === undefined) return null;
  const tax = Math.round(l.priceUsdCents * l.taxShare);
  const fee = l.priceUsdCents - l.proceedsUsdCents - tax;
  return Math.abs(fee - l.priceUsdCents * l.storeFeeShare) <= 1.5 ? { tax, fee } : null;
}

export async function renderStatement(data: StatementPdfData): Promise<Uint8Array> {
  assertConsistent(data);
  const lang = data.language;
  const t = TEXT[lang];

  // Feste Metadaten: dieselben Daten ergeben immer dieselben Bytes.
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(fontkit);
  // Die Schriften sind schon reduziert, daher vollständig einbetten.
  const regular = await doc.embedFont(NOTO_SANS_REGULAR);
  const bold = await doc.embedFont(NOTO_SANS_BOLD);

  const title =
    data.kind === "cancellation" ? `${t.cancellationOf} ${clean(data.cancelledNumber!)}` : t[data.documentType];
  const number = clean(data.number);
  doc.setTitle(data.kind === "cancellation" ? `${number} (${title})` : `${title} ${number}`);
  doc.setAuthor(clean(data.issuer.name));
  doc.setCreator("Statement PDF");
  doc.setProducer("Statement PDF");
  doc.setLanguage(lang);
  doc.setCreationDate(new Date(data.issuedAt));
  doc.setModificationDate(new Date(data.issuedAt));

  let page: PDFPage = doc.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - 58; // Grundlinie der nächsten Zeile

  // --- Logo: einmal als Vektorgrafik eingebettet, auf jeder Seite nur platziert ---

  const logoRef = doc.context.register(
    doc.context.formXObject(
      LOGO_PATHS.flatMap(({ color, mode, d }) =>
        drawSvgPath(d, {
          x: 0, y: LOGO_HEIGHT, scale: 1,
          color: mode === "fill" ? hexColor(color) : undefined,
          borderColor: mode === "stroke" ? hexColor(color) : undefined,
          borderWidth: mode === "stroke" ? 2 : 0,
        }),
      ),
      { BBox: [0, 0, LOGO_WIDTH, LOGO_HEIGHT] },
    ),
  );
  const drawLogo = ({ width, top }: { width: number; top: number }) => {
    const scale = width / LOGO_WIDTH;
    page.pushOperators(
      PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, ["/Figure", "<< /Alt (NorthByte Studio) >>"]),
      pushGraphicsState(),
      concatTransformationMatrix(scale, 0, 0, scale, RIGHT - width, PAGE.height - top - LOGO_HEIGHT * scale),
      drawObject(page.node.newXObject("Logo", logoRef)),
      popGraphicsState(),
      PDFOperator.of(PDFOperatorNames.EndMarkedContent),
    );
  };

  // --- Textwerkzeuge ---

  type Style = { size: number; font?: PDFFont; color?: ReturnType<typeof rgb> };
  const widthOf = (text: string, s: Style) => (s.font ?? regular).widthOfTextAtSize(text, s.size);

  const draw = (text: string, x: number, atY: number, s: Style, on = page) => {
    if (text) on.drawText(text, { x, y: atY, size: s.size, font: s.font ?? regular, color: s.color ?? BLACK });
  };

  /** Rechtsbündig; wird bei sehr großen Zahlen kleiner statt in die Nachbarspalte zu laufen. */
  const drawRight = (text: string, rightX: number, atY: number, s: Style, maxWidth = Infinity, on = page) => {
    const w = widthOf(text, s);
    const size = w > maxWidth ? (s.size * maxWidth) / w : s.size;
    draw(text, rightX - widthOf(text, { ...s, size }), atY, { ...s, size }, on);
  };

  const ellipsize = (text: string, maxWidth: number, s: Style): string => {
    if (widthOf(text, s) <= maxWidth) return text;
    const chars = [...text];
    while (chars.length && widthOf(chars.join("").trimEnd() + "…", s) > maxWidth) chars.pop();
    return chars.join("").trimEnd() + "…";
  };

  /** Umbruch an Leerzeichen, überlange Wörter mitten im Wort; ab maxLines wird gekürzt. */
  const wrap = (raw: string, maxWidth: number, s: Style, maxLines = Infinity): string[] => {
    const lines: string[] = [];
    let current = "";
    for (const word of clean(raw).split(" ")) {
      const candidate = current ? `${current} ${word}` : word;
      if (widthOf(candidate, s) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      current = "";
      for (const ch of word) {
        if (current && widthOf(current + ch, s) > maxWidth) {
          lines.push(current);
          current = "";
        }
        current += ch;
      }
    }
    if (current) lines.push(current);
    if (lines.length <= maxLines) return lines;
    // Rest an die letzte erlaubte Zeile hängen, damit sicher mit … gekürzt wird
    return [...lines.slice(0, maxLines - 1), ellipsize(lines.slice(maxLines - 1).join(" "), maxWidth, s)];
  };

  const rule = (atY: number, color = RULE, thickness = 0.5, fromX = MARGIN) =>
    page.drawLine({ start: { x: fromX, y: atY }, end: { x: RIGHT, y: atY }, color, thickness });

  let runningHead = `${title} · ${number}`; // Kopf der Folgeseiten
  const newPage = () => {
    page = doc.addPage([PAGE.width, PAGE.height]);
    drawLogo(LOGO.annex);
    y = PAGE.height - 50;
    draw(ellipsize(runningHead, WIDTH - LOGO.annex.width - 16, { size: 8 }), MARGIN, y, { size: 8, color: GREY });
    y -= 24;
  };
  const ensure = (height: number) => {
    if (y - height < BOTTOM) newPage();
  };

  // --- Kopf ---

  drawLogo(LOGO.first);
  for (const line of wrap(title, WIDTH - LOGO.first.width - 16, { size: 18, font: bold }, 2)) {
    draw(line, MARGIN, y, { size: 18, font: bold, color: ACCENT });
    y -= 24;
  }
  y -= 10;

  const half = (WIDTH - 24) / 2;
  type PartyRow = { text: string; style: Style; lead: number };
  /** Name, Adresse und Steuernummern werden nie gekürzt, nur umbrochen. */
  const partyRows = (p: StatementParty, scale: number): PartyRow[] => {
    const block = (raw: string, style: Style, lead: number) => wrap(raw, half, style).map((text) => ({ text, style, lead }));
    const small: Style = { size: 9 * scale };
    return [
      ...block(p.name, { size: 9.5 * scale, font: bold }, 13 * scale),
      ...block(p.street, small, 12.5 * scale),
      ...block(`${p.zip} ${p.city}`, small, 12.5 * scale),
      ...block(countryName(p.country, lang), small, 12.5 * scale),
      ...(p.taxNumber ? block(`${t.taxNumber}: ${p.taxNumber}`, small, 12.5 * scale) : []),
      ...(p.vatId ? block(`${t.vatId}: ${p.vatId}`, small, 12.5 * scale) : []),
    ];
  };
  const drawParty = (label: string, p: StatementParty, x: number, top: number): number => {
    // Nur bei absurd langen Angaben kleiner, damit nichts unten aus der Seite läuft
    let scale = 1;
    let rows = partyRows(p, scale);
    while (rows.reduce((sum, row) => sum + row.lead, 0) > 480 && scale > 0.2) rows = partyRows(p, (scale -= 0.1));
    draw(label, x, top, { size: 7.5, color: GREY });
    let py = top - 14;
    for (const row of rows) {
      draw(row.text, x, py, row.style);
      py -= row.lead;
    }
    return py;
  };
  y = Math.min(
    drawParty(t.issuer, data.issuer, MARGIN, y),
    drawParty(t.recipient, data.recipient, MARGIN + half + 24, y),
  ) - 12;

  const meta = [
    [t.number, number],
    [t.issuedAt, formatDate(data.issuedAt, lang)],
    [t.period, formatMonth(data.period, lang)],
  ];
  const metaWidth = WIDTH / meta.length;
  meta.forEach(([label, value], i) => {
    const x = MARGIN + i * metaWidth;
    draw(label, x, y, { size: 7.5, color: GREY });
    draw(ellipsize(value, metaWidth - 10, { size: 9.5, font: bold }), x, y - 13, { size: 9.5, font: bold });
  });
  y -= 42;

  // --- Zusammenfassung ---

  const { groups, sum } = summarize(data);
  const fixedCount = data.lines.filter((l) => l.rateType === "fixed").length;
  const allFixed = fixedCount === data.lines.length;
  const mixed = fixedCount > 0 && !allFixed;
  const usedGroups = GROUPS.filter((k) => groups[k].count > 0);
  if (
    sum.revenue + sum.tax + sum.fee + sum.unsplit !== sum.net ||
    usedGroups.reduce((n, k) => n + groups[k].revenue, 0) !== sum.revenue
  ) {
    throw new Error(`Zusammenfassung geht nicht auf (${data.number})`);
  }

  type SummaryRow = { label: string; count?: number; cents?: number; strong?: boolean };
  const summaryRows: SummaryRow[] = usedGroups.map((k) => ({
    label: mixed ? `${t[k]} ${t.revenueScope}` : t[k],
    count: groups[k].count,
    cents: allFixed ? undefined : groups[k].revenue,
  }));
  if (sum.tax) summaryRows.push({ label: `${t.taxes} ${t.estimated}`, cents: sum.tax });
  if (sum.fee) summaryRows.push({ label: `${t.storeFee} ${t.estimated}`, cents: sum.fee });
  if (sum.unsplit) summaryRows.push({ label: t.unsplit, cents: sum.unsplit });
  if (!allFixed) summaryRows.push({ label: mixed ? `${t.net} ${t.netScope}` : t.net, cents: sum.net, strong: true });
  summaryRows.push({ label: t.commission, cents: data.totals.usdCents, strong: true });

  const countRight = RIGHT - 100;
  const summaryHead: Style = { size: 8, font: bold, color: ACCENT };
  ensure(summaryRows.length * 15 + 50);
  draw(t.summary, MARGIN, y, summaryHead);
  drawRight(t.count, countRight, y, summaryHead);
  drawRight("USD", RIGHT, y, summaryHead);
  y -= 6;
  rule(y, ACCENT, 0.8);
  y -= 13;
  summaryRows.forEach((row, n) => {
    // Linie vor Netto und Provision
    if (row.strong && !summaryRows[n - 1]?.strong) {
      y -= 4;
      rule(y + 11.5);
    }
    const style: Style = { size: 9, font: row.strong ? bold : regular };
    draw(row.label, MARGIN, y, style);
    if (row.count !== undefined) drawRight(String(row.count), countRight, y, style);
    if (row.cents !== undefined) drawRight(formatCents(row.cents, lang), RIGHT, y, style, 90);
    y -= 15;
  });
  draw(t.seeAnnex, MARGIN, y, { size: 8, color: GREY });
  y -= 26;

  // --- Summen und Hinweise: bleiben zusammen auf einer Seite ---

  const total = `${formatCents(data.totals.grossEurCents, lang)} EUR`;
  const eur = (cents: number) => `${formatCents(cents, lang)} EUR`;
  const sums: [string, string][] = [];
  const vatRows = data.totals.vat;
  if (vatRows.length === 1 && vatRows[0].rate === 0) {
    sums.push([t.netSum, eur(vatRows[0].netCents)]);
  } else {
    for (const v of vatRows) {
      const percent = formatPercent(v.rate * 100, lang);
      sums.push([`${t.netSum} (${t.vat} ${percent})`, eur(v.netCents)]);
      sums.push([`${t.vat} ${percent}`, eur(v.vatCents)]);
    }
  }
  const fxDate = formatDate(Date.parse(`${data.fxDate}T12:00:00Z`), lang, "UTC");
  const notes: string[] = [t.fx(formatRate(data.fxRate, lang), fxDate)];
  for (const key of new Set(data.lines.map((l) => l.taxNoteKey))) {
    const note = TAX_NOTES[key];
    if (!note) throw new Error(`Unbekannter Steuerhinweis: ${key}`);
    notes.push(note[lang]);
  }
  if (data.kind === "cancellation") {
    notes.push(t.cancels(data.cancelledNumber!)); // keine Auszahlung, daher kein Konto
  } else if (data.payout.method === "iban") {
    // Zur Sicherheit auch hier gekürzt, falls doch mehr als 4 Stellen ankommen
    notes.push(t.iban(data.payout.last4.replace(/\s/g, "").slice(-4)));
  } else {
    const mail = data.payout.maskedEmail;
    notes.push(t.paypal(/[•*]/.test(mail) ? mail : maskEmail(mail)));
  }
  const noteLines = notes.map((note) => wrap(note, WIDTH, { size: 8.5 }));

  const sumsX = RIGHT - 230;
  ensure(sums.length * 14 + 38 + noteLines.reduce((h, lines) => h + lines.length * 12 + 4, 0));
  for (const [label, value] of sums) {
    draw(label, sumsX, y, { size: 9 });
    drawRight(value, RIGHT, y, { size: 9 }, 105);
    y -= 14;
  }
  rule(y + 6, ACCENT, 0.8, sumsX);
  y -= 8;
  draw(t.total, sumsX, y, { size: 11, font: bold });
  drawRight(total, RIGHT, y, { size: 11, font: bold }, 140);
  y -= 30;

  for (const lines of noteLines) {
    for (const line of lines) {
      draw(line, MARGIN, y, { size: 8.5 });
      y -= 12;
    }
    y -= 4;
  }

  // --- Anlage: beginnt immer auf einer neuen Seite ---

  page = doc.addPage([PAGE.width, PAGE.height]);
  y = PAGE.height - 58;
  runningHead = t.annex(number);
  drawLogo(LOGO.annex);
  for (const text of wrap(runningHead, WIDTH - LOGO.annex.width - 16, { size: 13, font: bold }, 2)) {
    draw(text, MARGIN, y, { size: 13, font: bold, color: ACCENT });
    y -= 18;
  }
  y -= 14;

  const columns = buildColumns(data.lines, lang);
  const column = (key: Column["key"]) => columns.find((c) => c.key === key);
  const appColumn = column("app")!;
  const headStyle: Style = { size: 7, font: bold, color: ACCENT };
  const headLines = Math.max(...columns.map((c) => c.head.length));

  const tableHead = () => {
    for (const c of columns) {
      c.head.forEach((text, i) => {
        const lineY = y - (headLines - c.head.length + i) * 9; // unten bündig
        if (c.right) drawRight(text, c.x + c.width, lineY, headStyle, c.width);
        else draw(text, c.x, lineY, headStyle);
      });
    }
    y -= (headLines - 1) * 9 + 5;
    rule(y, ACCENT, 0.8);
    y -= 11;
  };

  const severalVatRates = data.totals.vat.length > 1;
  const kindLabel = (l: StatementPdfLine) => (l.kind === "sale" ? (l.isRenewal ? t.renewal : t.sale) : t[l.kind]);

  // Was die Anlage tatsächlich druckt, zum Abgleich mit Seite 1
  let printed = NO_FIGURES;
  let printedUsd = 0;

  const drawLine = (l: StatementPdfLine) => {
    const cell: Style = { size: CELL };
    const small: Style = { size: 6.5, color: GREY };
    const appLines = wrap(l.appName, appColumn.width, cell, 2);
    const details: string[] = [];
    if (l.fxRate !== data.fxRate) details.push(`${t.lineRate}: 1 EUR = ${formatRate(l.fxRate, lang)} USD`);
    if (severalVatRates) details.push(`${t.vat} ${formatPercent(l.vatRate * 100, lang)}`);

    const height = Math.max(1, appLines.length) * 9.5 + (details.length ? 9 : 0);
    if (y - height < BOTTOM) {
      newPage();
      tableHead();
    }

    const right = (key: Column["key"], text: string) => {
      const c = column(key);
      if (c) drawRight(text, c.x + c.width, y, cell, c.width);
    };
    draw(formatDate(l.paidAt, lang), columns[0].x, y, cell);
    appLines.forEach((line, i) => draw(line, appColumn.x, y - i * 9.5, cell));
    const type = column("type")!;
    draw(ellipsize(kindLabel(l), type.width, cell), type.x, y, cell);

    // Abzüge stehen mit Minus da: Umsatz + Steuern + Gebühr = Netto, bei Erstattungen alles umgekehrt.
    const figures = lineFigures(l, data.kind);
    if (figures) {
      right("revenue", formatCents(figures.revenue, lang));
      if (figures.split) {
        right("taxes", formatCents(figures.tax, lang));
        right("storeFee", formatCents(figures.fee, lang));
      } else {
        const text = formatCents(figures.unsplit, lang);
        const fee = column("storeFee");
        // Nur diese Zeile ohne Steuerdaten: eine Zahl über beide Spalten
        if (fee) drawRight(`${t.deductions.join(" ")} ${text}`, fee.x + fee.width, y, cell, column("taxes")!.width + GAP + fee.width);
        else right("deductions", text);
      }
      right("net", formatCents(figures.net, lang));
      printed = addFigures(printed, figures);
    } else {
      for (const key of ["revenue", "taxes", "storeFee", "deductions", "net"] as const) right(key, "–");
    }
    printedUsd += l.usdCents;
    right("rate", l.rateType === "percentage"
      ? formatPercent(l.rateAmount, lang)
      : `${formatCents(Math.round(l.rateAmount * 100), lang)} USD`);
    right("usd", formatCents(l.usdCents, lang));
    right("eur", formatCents(l.eurCents, lang));

    if (details.length) {
      const text = details.join(" · ");
      draw(ellipsize(text, RIGHT - appColumn.x, small), appColumn.x, y - Math.max(1, appLines.length) * 9.5 + 0.5, small);
    }
    y -= height;
    rule(y + 3.5, RULE, 0.3);
    y -= 5;
  };

  tableHead();
  for (const l of data.lines) drawLine(l);
  if (printedUsd !== data.totals.usdCents || (Object.keys(printed) as (keyof Figures)[]).some((k) => printed[k] !== sum[k])) {
    throw new Error(`Anlage und Seite 1 stimmen nicht überein (${data.number})`);
  }

  // --- Fußzeile auf jeder Seite, erst jetzt ist die Seitenzahl bekannt ---

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const style: Style = { size: 7.5, color: GREY };
    p.drawLine({ start: { x: MARGIN, y: 44 }, end: { x: RIGHT, y: 44 }, color: RULE, thickness: 0.5 });
    const right = `${BRAND} · ${t.page(i + 1, pages.length)}`;
    drawRight(right, RIGHT, 32, style, Infinity, p);
    draw(ellipsize(`${number} · ${t.total} ${total}`, WIDTH - widthOf(right, style) - 12, style), MARGIN, 32, style, p);
  });

  return await doc.save();
}
