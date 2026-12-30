// Anzeige von Abrechnungen: Formate, Bezeichnungen und Beträge je Zeile. Ohne React und ohne Convex-Server-Code.
// Kopie von apps/web/src/lib/statements.ts, weil die App nichts aus der Web-App einbinden kann, und ohne Intl, das Hermes nicht auf
// jedem Gerät gleich formatiert. packages/backend/tests/app-statements.test.ts hält beide gleich.
import type { FunctionReturnType } from "convex/server";
import type { api } from "@backend/api";
import { translate, type Language } from "./translate";

type StatementList = NonNullable<FunctionReturnType<typeof api.affiliate_statements.mine.list>>;
export type StatementSummary = StatementList["documents"][number];
export type PreparingStatement = StatementList["preparing"][number];
export type StatementDetails = NonNullable<FunctionReturnType<typeof api.affiliate_statements.mine.get>>;
export type StatementItem = StatementDetails["items"][number];

const DECIMAL = { de: ",", en: "." };
const THOUSANDS = { de: ".", en: "," };
const MONTHS = {
  de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];
const HOUR_MS = 3_600_000;
const NBSP = "\u00a0";

/** Zahl mit fester Anzahl Nachkommastellen, ohne Vorzeichen. */
function decimal(value: number, digits: number, language: Language): string {
  const [whole, fraction] = value.toFixed(digits).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS[language]) + (fraction ? DECIMAL[language] + fraction : "");
}

// Echtes Minuszeichen wie im PDF
function money(cents: number, symbol: string, language: Language): string {
  const amount = decimal(Math.abs(cents) / 100, 2, language);
  return (cents < 0 ? "−" : "") + (language === "de" ? `${amount}${NBSP}${symbol}` : `${symbol}${amount}`);
}

/** Ganze Cent -> "−1.234,50 €" bzw. "−€1,234.50" */
export const formatEurCents = (cents: number, language: Language) => money(cents, "€", language);
/** Ganze Cent -> "−1.234,50 $" bzw. "−$1,234.50" */
export const formatUsdCents = (cents: number, language: Language) => money(cents, "$", language);
/** 20 -> "20 %" bzw. "20%", höchstens zwei Nachkommastellen */
export const formatPercent = (value: number, language: Language) =>
  `${String(Number(value.toFixed(2))).replace(".", DECIMAL[language])}${language === "de" ? NBSP : ""}%`;

/** Letzter Sonntag eines Monats (0-11), 1 Uhr UTC: dann wird in der EU die Uhr umgestellt. */
const clockChange = (year: number, month: number) => {
  const last = new Date(Date.UTC(year, month + 1, 0, 1));
  return last.getTime() - last.getUTCDay() * 24 * HOUR_MS;
};

const pad = (n: number) => String(n).padStart(2, "0");
const calendarDay = (date: Date, language: Language) => {
  const [day, month, year] = [pad(date.getUTCDate()), date.getUTCMonth(), date.getUTCFullYear()];
  return language === "de" ? `${day}.${pad(month + 1)}.${year}` : `${day} ${MONTHS_SHORT[month]} ${year}`;
};

/** Zeitpunkt als Berliner Kalendertag, egal wo das Gerät ist: "01.03.2027" bzw. "01 Mar 2027" */
export function formatDay(ms: number, language: Language): string {
  const year = new Date(ms).getUTCFullYear();
  const isSummer = ms >= clockChange(year, 2) && ms < clockChange(year, 9);
  return calendarDay(new Date(ms + (isSummer ? 2 : 1) * HOUR_MS), language);
}

/** monthNumber 1-12 -> "Januar 2027" */
export const formatPeriod = (year: number, monthNumber: number, language: Language) => `${MONTHS[language][monthNumber - 1]} ${year}`;

/** Kurs und Kursdatum (YYYY-MM-DD) in einem Satz. */
export function formatFx(fxRate: number, fxDate: string, language: Language): string {
  const value = decimal(fxRate, 4, language);
  const date = calendarDay(new Date(Date.parse(fxDate)), language);
  return translate(language)(`1 € = ${value} $ (EZB-Referenzkurs vom ${date})`, `€1 = $${value} (ECB reference rate of ${date})`);
}

function documentTypeLabel(s: StatementSummary, language: Language): string {
  const t = translate(language);
  return s.documentType === "commission_statement" ? t("Provisionsabrechnung", "Commission statement") : t("Gutschrift", "Self-billing credit note");
}

/**
 * Überschrift, Unterzeile und Status eines Dokuments. Zuerst zählt `kind`:
 * Ein Storno-Dokument trägt selbst den Status „cancelled“ und hat hier keinen.
 */
export function describeStatement(s: StatementSummary, language: Language) {
  const t = translate(language);
  const period = formatPeriod(s.periodYear, s.periodMonth, language);
  /** "GS-2027-0001 vom 01.03.2027" bzw. "GS-2027-0001, 01 Mar 2027" */
  const reference = [s.number, s.issuedAt !== undefined && t("vom ", "") + formatDay(s.issuedAt, language)].filter(Boolean).join(t(" ", ", "));
  if (s.kind === "cancellation") {
    return {
      title: t("Stornierung", "Cancellation") + (s.cancelsNumber ? ` ${t("zu", "of")} ${s.cancelsNumber}` : ""),
      subtitle: `${reference} · ${period}`,
      status: null,
    };
  }
  const status =
    s.status === "paid"
      ? { tone: "paid" as const, label: t("Bezahlt", "Paid") + (s.paidAt === undefined ? "" : ` ${t("am", "on")} ${formatDay(s.paidAt, language)}`) }
      : s.status === "cancelled"
        ? { tone: "cancelled" as const, label: t("Storniert", "Cancelled") + (s.cancelledByNumber ? ` ${t("durch", "by")} ${s.cancelledByNumber}` : "") }
        : { tone: "pending" as const, label: t("Ausstehend", "Pending") };
  return { title: period, subtitle: `${documentTypeLabel(s, language)} ${reference}`.trim(), status };
}

const UNKNOWN_APP = "Unbekannte App"; // wie in affiliate_statements/calc.ts

/** Name der App; der Platzhalter für eine gelöschte kommt immer deutsch vom Backend. */
export const appLabel = (appName: string, language: Language) => (appName === UNKNOWN_APP ? translate(language)(UNKNOWN_APP, "Unknown app") : appName);

/** Hinweis auf der Startseite auf noch nicht geöffnete Dokumente; null ohne neue. */
export function newDocumentsText(documents: readonly StatementSummary[], language: Language): string | null {
  const t = translate(language);
  const unread = documents.filter((d) => d.openedAt === undefined);
  if (unread.length === 0) return null;
  if (unread.length > 1) return `${unread.length} ${t("neue Dokumente", "new documents")}`;
  const { title } = describeStatement(unread[0], language);
  const name = unread[0].kind === "cancellation" ? title : `${documentTypeLabel(unread[0], language)} ${t("", "for ")}${title}`;
  return `${t("Neues Dokument", "New document")}: ${name}`;
}

const FIRST_RUN_MS = Date.UTC(2027, 1, 28, 23); // 1. März 2027, 00:00 Berlin

/** Text im leeren Postfach. Der erste Termin steht dort nur, solange er noch bevorsteht. */
export function emptyInboxText(nowMs: number, language: Language): string {
  if (language === "en") {
    const rule = "at the start of each month we settle the month before last, if you earned commission in it.";
    return nowMs < FIRST_RUN_MS
      ? `The first statement will be issued in early March 2027 for January. After that, ${rule}`
      : rule.replace("at", "At");
  }
  const rule = "jeden Monatsanfang den vorletzten Monat ab, wenn du dort Provision verdient hast.";
  return nowMs < FIRST_RUN_MS
    ? `Die erste Abrechnung gibt es Anfang März 2027 für Januar. Danach rechnen wir ${rule}`
    : `Wir rechnen ${rule}`;
}

/** Wie es nach dem ersten vollständigen Speichern weitergeht. `drafts`: Abrechnungen, die bis dahin auf die Daten gewartet haben. */
export function afterSaveText({ drafts, noVatId }: { drafts: number; noVatId: boolean }, nowMs: number, language: Language): string {
  const t = translate(language);
  // Ohne USt-IdNr. gibt es keine Steuerregel, der Entwurf bleibt dann liegen (tax.ts)
  if (noVatId) {
    return t(
      "Ohne USt-IdNr. müssen wir die Abrechnung erst klären. Danach findest du sie unter „Dokumente“.",
      "Without a VAT ID, we first have to clarify how to bill this. After that, you will find your statement under “Documents”.",
    );
  }
  if (drafts > 0) {
    return drafts === 1
      ? t("Deine offene Abrechnung erstellen wir jetzt automatisch. Du findest sie in Kürze unter „Dokumente“.", "We are now creating your open statement automatically. You will find it under “Documents” shortly.")
      : t("Deine offenen Abrechnungen erstellen wir jetzt automatisch. Du findest sie in Kürze unter „Dokumente“.", "We are now creating your open statements automatically. You will find them under “Documents” shortly.");
  }
  return `${emptyInboxText(nowMs, language)} ${t("Du findest sie dann unter „Dokumente“.", "You will then find your statement under “Documents”.")}`;
}

/** Zeilen für die Umsatzsteuer; bei mehreren Sätzen mit dem Betrag, auf den sie anfällt. */
export function vatLines(vat: StatementDetails["vat"], language: Language): { label: string; vatCents: number }[] {
  const t = translate(language);
  return vat.filter((v) => v.rate > 0).map((v) => ({
    label: `${formatPercent(v.rate * 100, language)} ${t("USt.", "VAT")}${vat.length > 1 ? ` ${t("auf", "on")} ${formatEurCents(v.netCents, language)}` : ""}`,
    vatCents: v.vatCents,
  }));
}

export function itemLabel(item: Pick<StatementItem, "kind" | "isRenewal">, language: Language): string {
  const t = translate(language);
  if (item.kind === "sale") return item.isRenewal ? t("Verlängerung", "Renewal") : t("Verkauf", "Sale");
  return { refund: t("Erstattung", "Refund"), reversal: t("Korrektur", "Correction"), blocked: t("Gesperrt", "Blocked") }[item.kind];
}

// Gleiche Rundung wie toCents im Backend, damit Anzeige und PDF übereinstimmen
const toCents = (value: number) => Math.round(Number((value * 100).toFixed(6)));

/**
 * Umsatz bis Netto einer Zeile in USD-Cent mit Vorzeichen, gerechnet wie im PDF (render.ts): Umsatz + Abzüge = Netto.
 * null bei fester Provision. Ohne bekannte Aufteilung sind `tax` und `fee` null, dann gilt nur `deductions`.
 */
export function itemFigures(item: StatementItem, docKind: StatementSummary["kind"]) {
  if (item.rateType === "fixed" || item.price === undefined || item.proceedsUsd === undefined) return null;
  const price = toCents(item.price);
  const net = toCents(item.proceedsUsd);
  // Verkauf plus, Erstattung und Sperre minus, bei einem Storno umgekehrt; eine Korrektur geht in beide Richtungen
  const positive = item.kind === "reversal"
    ? (item.usdCents || item.eurCents) >= 0
    : (item.kind === "sale") === (docKind === "statement");
  const sign = positive ? 1 : -1;
  const tax = item.taxPercentage === undefined ? null : Math.round(price * item.taxPercentage);
  const fee = tax === null || item.storeCommissionPercentage === undefined ? null : price - net - tax;
  const split = tax !== null && fee !== null && Math.abs(fee - price * item.storeCommissionPercentage!) <= 1.5;
  return {
    revenue: sign * price,
    tax: split ? -sign * tax : null,
    fee: split ? -sign * fee : null,
    deductions: sign * (net - price),
    net: sign * net,
  };
}
