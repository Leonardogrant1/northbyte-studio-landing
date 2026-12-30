// Anzeige von Abrechnungen: Formate, Bezeichnungen und Beträge je Zeile. Ohne React und ohne Convex-Server-Code.
import type { FunctionReturnType } from "convex/server";
import type { api } from "@repo/backend/convex/_generated/api";
import { UNKNOWN_APP } from "@repo/backend/convex/affiliate_statements/calc";
import { translate, type Language } from "./i18n";

type StatementList = NonNullable<FunctionReturnType<typeof api.affiliate_statements.mine.list>>;
export type StatementSummary = StatementList["documents"][number];
export type PreparingStatement = StatementList["preparing"][number];
export type StatementDetails = NonNullable<FunctionReturnType<typeof api.affiliate_statements.mine.get>>;
export type StatementItem = StatementDetails["items"][number];

const TZ = "Europe/Berlin";
/** Ein Format je Sprache, englisch wie in PDF und E-Mails. */
const perLanguage = <T,>(make: (locale: string) => T, english = "en-GB"): Record<Language, T> => ({ de: make("de-DE"), en: make(english) });
const currency = (code: string) => perLanguage((locale) => new Intl.NumberFormat(locale, { style: "currency", currency: code }), "en-US");
const eur = currency("EUR");
const usd = currency("USD");
const count = perLanguage((locale) => new Intl.NumberFormat(locale));
const percent = perLanguage((locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }));
const rate = perLanguage((locale) => new Intl.NumberFormat(locale, { minimumFractionDigits: 4, maximumFractionDigits: 4 }));
const dayFormat = (timeZone: string) =>
    perLanguage((locale) => new Intl.DateTimeFormat(locale, { timeZone, day: "2-digit", month: locale === "de-DE" ? "2-digit" : "short", year: "numeric" }));
const day = dayFormat(TZ);
const calendarDay = dayFormat("UTC");
const month = perLanguage((locale) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "long", year: "numeric" }));

// Echtes Minuszeichen wie im PDF; `|| 0` macht aus -0 eine 0
const money = (format: Intl.NumberFormat, cents: number) => format.format(cents / 100 || 0).replace("-", "−");

/** Ganze Cent -> "−1.234,50 €" bzw. "−€1,234.50" */
export const formatEurCents = (cents: number, language: Language = "de") => money(eur[language], cents);
/** Ganze Cent -> "−1.234,50 $" bzw. "−$1,234.50" */
export const formatUsdCents = (cents: number, language: Language = "de") => money(usd[language], cents);
export const formatCount = (value: number, language: Language = "de") => count[language].format(value);
/** 20 -> "20 %" bzw. "20%" */
export const formatPercent = (value: number, language: Language = "de") => `${percent[language].format(value)}${language === "de" ? "\u00a0" : ""}%`;
/** Zeitpunkt als Berliner Kalendertag: "01.03.2027" bzw. "01 Mar 2027" */
export const formatDay = (ms: number, language: Language = "de") => day[language].format(ms);
/** monthNumber 1-12 -> "Januar 2027" */
export const formatPeriod = (year: number, monthNumber: number, language: Language = "de") => month[language].format(Date.UTC(year, monthNumber - 1, 1));

/** Kurs und Kursdatum (YYYY-MM-DD) in einem Satz. */
export function formatFx(fxRate: number, fxDate: string, language: Language = "de"): string {
    const value = rate[language].format(fxRate);
    const date = calendarDay[language].format(Date.parse(fxDate));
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
export function describeStatement(s: StatementSummary, language: Language = "de") {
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

/** Name der App; der Platzhalter für eine gelöschte kommt immer deutsch vom Backend. */
export const appLabel = (appName: string, language: Language = "de") => (appName === UNKNOWN_APP ? translate(language)(UNKNOWN_APP, "Unknown app") : appName);

/** Hinweis über der Statistik auf noch nicht geöffnete Dokumente; null ohne neue. */
export function newDocumentsText(documents: readonly StatementSummary[], language: Language = "de"): string | null {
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
export function emptyInboxText(nowMs: number, language: Language = "de"): string {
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
export function afterSaveText({ drafts, noVatId }: { drafts: number; noVatId: boolean }, nowMs: number, language: Language = "de"): string {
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
export function vatLines(vat: StatementDetails["vat"], language: Language = "de"): { label: string; vatCents: number }[] {
    const t = translate(language);
    return vat.filter((v) => v.rate > 0).map((v) => ({
        label: `${formatPercent(v.rate * 100, language)} ${t("USt.", "VAT")}${vat.length > 1 ? ` ${t("auf", "on")} ${formatEurCents(v.netCents, language)}` : ""}`,
        vatCents: v.vatCents,
    }));
}

export function itemLabel(item: Pick<StatementItem, "kind" | "isRenewal">, language: Language = "de"): string {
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
