// Logik der Admin-Seite „Payments“, ohne React und ohne Convex-Server-Code.
import type { FunctionReturnType } from "convex/server";
import type { api } from "@repo/backend/convex/_generated/api";
import type { Offset } from "@repo/backend/convex/affiliate_statements/admin";
import type { MailErrorCode } from "@repo/backend/convex/affiliate_statements/mail";
import type { DraftReason } from "@repo/backend/convex/affiliate_statements/issue";
import { berlinMonth, duePeriod, monthStartMs, START_MS } from "@repo/backend/convex/affiliate_statements/period";
import { describeStatement, formatDay, formatEurCents, formatPeriod } from "./statements";

export type Overview = FunctionReturnType<typeof api.affiliate_statements.admin.listOpen>;
export type OverviewRow = Overview["documents"][number];
export type OpenBalance = Overview["openBalances"][number];
export type AdminStatement = NonNullable<FunctionReturnType<typeof api.affiliate_statements.admin.get>>;
export type AdminItem = AdminStatement["items"][number];
export type BlockedSale = FunctionReturnType<typeof api.affiliate_statements.admin.listBlocked>[number];
export type PayTo = NonNullable<AdminStatement["payTo"]>;
export type Account = NonNullable<AdminStatement["paidAccount"]>;
export type Period = { year: number; month: number }; // month 1-12

// ── Zeitraum und Lauf ────────────────────────────────────────────────────

const FIRST = berlinMonth(START_MS);
const index = ({ year, month }: Period) => year * 12 + month;
export const samePeriod = (a: Period, b: Period) => index(a) === index(b);
export const periodOf = (s: { periodYear: number; periodMonth: number }): Period => ({ year: s.periodYear, month: s.periodMonth });

/** Neuester Monat, der schon abgerechnet sein kann; vor dem ersten Lauf der erste überhaupt. */
export function latestPeriod(now: number): Period {
    const { year, month } = duePeriod(now);
    return index({ year, month }) < index(FIRST) ? FIRST : { year, month };
}

/** Alle Monate bis `latest`, neueste zuerst. */
export function periodsUntil(latest: Period): Period[] {
    const periods: Period[] = [];
    for (let i = index(latest); i >= index(FIRST); i--) periods.push({ year: Math.floor((i - 1) / 12), month: ((i - 1) % 12) + 1 });
    return periods;
}

/** Der Cron läuft am 1. um 05:00 UTC (convex/crons.ts). */
const runAt = (year: number, month: number) => Date.UTC(year, month - 1, 1, 5);

/** Wann als Nächstes ausgestellt wird. Ob der letzte Lauf geklappt hat, sagt runStatus. */
export function describeRun(now: number): string {
    const first = runAt(FIRST.year, FIRST.month + 2);
    const { year, month } = berlinMonth(now);
    let next = first;
    if (now >= first) next = now < runAt(year, month) ? runAt(year, month) : runAt(year, month + 1);
    const due = duePeriod(next);
    return `Der ${next === first ? "erste" : "nächste"} Lauf ist am ${formatDay(next)}. Er stellt die Abrechnungen für ${formatPeriod(due.year, due.month)} aus.`;
}

export type LastRun = FunctionReturnType<typeof api.affiliate_statements.admin.lastRun>;

/** Ein Lauf dauert höchstens 10 Minuten, danach ist er fertig oder abgebrochen. */
const RUN_TIME = 15 * 60_000;
const dayAndMonth = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "long" });

/** Letzter fertiger Lauf als Text. `missing`: Monat, dessen Lauf fällig war und nicht fertig wurde. `failed`: Affiliates mit Fehler. */
export function runStatus(last: LastRun["last"], now: number): { text: string | null; missing: string | null; failed: number } {
    const { year, month } = berlinMonth(now);
    const due = duePeriod(runAt(year, now >= runAt(year, month) + RUN_TIME ? month : month - 1));
    const isMissing = index(due) >= index(FIRST) && (!last || index(last.period) < index(due));
    const missing = isMissing ? formatPeriod(due.year, due.month) : null;
    if (!last) return { text: null, missing, failed: 0 };
    const { period, finishedAt, issued, drafts, failed } = last;
    const counts = [
        `${issued} ausgestellt`,
        ...(drafts > 0 ? [`${drafts} ${drafts === 1 ? "Entwurf" : "Entwürfe"}`] : []),
        ...(failed > 0 ? [`${failed} fehlgeschlagen`] : []),
    ];
    return { text: `Letzter Lauf: ${dayAndMonth.format(finishedAt)} für ${formatPeriod(period.year, period.month)}, ${counts.join(", ")}.`, missing, failed };
}

/** Beginnt der früheste Aussteller zu spät, ist das sein erster Monat. null, wenn alles abgedeckt ist oder es keinen gibt. */
export function firstUncoveredMonth(issuers: readonly { validFromMs: number }[]): string | null {
    if (issuers.length === 0) return null;
    const earliest = Math.min(...issuers.map((i) => i.validFromMs));
    if (earliest <= START_MS) return null;
    const { year, month } = berlinMonth(earliest);
    return formatPeriod(year, month);
}

// ── Entwürfe ─────────────────────────────────────────────────────────────

type DraftText = { label: string; why: string; next: string };

const DRAFTS: Record<DraftReason, DraftText> = {
    no_issuer: {
        label: "Kein Aussteller",
        why: "Für den Monat dieser Zahlungen gibt es keinen Aussteller.",
        next: "Leg einen Aussteller an, der spätestens in diesem Monat beginnt. Danach wird automatisch neu gerechnet und ausgestellt, wenn sonst nichts fehlt.",
    },
    billing_incomplete: {
        label: "Daten fehlen",
        why: "Die Abrechnungsdaten sind unvollständig, oder die Zustimmung zu Gutschriften fehlt.",
        next: "Erinnere den Affiliate, oder trag die Daten unten selbst ein. Danach wird automatisch neu gerechnet und ausgestellt, wenn sonst nichts fehlt.",
    },
    app_missing: {
        label: "App fehlt",
        why: "Eine App aus dieser Abrechnung wurde gelöscht. Ohne ihren Namen lässt sich das Dokument nicht erstellen.",
        next: "Sperrst du die Zeilen mit „Unbekannte App“, wird der Rest ausgestellt. Die gesperrte Provision musst du dann selbst mit dem Affiliate klären.",
    },
    unprintable_characters: {
        label: "Zeichen nicht druckbar",
        why: "Ein Name oder eine Adresse enthält Zeichen, die das PDF nicht darstellen kann, zum Beispiel ein Emoji.",
        next: "Prüf die Abrechnungsdaten unten, den Aussteller und die Namen der Apps. Nach einer Änderung am App-Namen musst du den Lauf erneut starten.",
    },
    issuer_rule_missing: {
        label: "Steuerregel fehlt",
        why: "Für das Land des Ausstellers ist noch nicht festgelegt, welche Steuern gelten.",
        next: "Klär die Regel mit der Steuerberatung. Danach muss sie im Code ergänzt werden. Bis dahin bleibt es beim Entwurf.",
    },
    eu_without_vat_id: {
        label: "USt-IdNr. klären",
        why: "Das Unternehmen sitzt in einem anderen EU-Land und hat keine USt-IdNr. angegeben. Dafür gibt es noch keine Steuerregel.",
        next: "Frag nach der USt-IdNr. und trag sie unten ein. Gibt es keine, klär den Fall mit der Steuerberatung.",
    },
    invalid_country: {
        label: "Land prüfen",
        why: "Das Land passt nicht zum Steuerstatus.",
        next: "Prüf Land und Steuerstatus in den Abrechnungsdaten unten. Danach wird automatisch neu gerechnet und ausgestellt, wenn sonst nichts fehlt.",
    },
};

const UNKNOWN_DRAFT: DraftText = {
    label: "Grund unbekannt",
    why: "Diese Abrechnung konnte noch nicht ausgestellt werden.",
    next: "Prüf Abrechnungsdaten und Aussteller und starte den Lauf erneut.",
};

/** Grund eines Entwurfs. Das Backend speichert ihn als Text, unbekannte Werte sind also möglich. */
export const describeDraft = (reason: string | undefined): DraftText =>
    reason !== undefined && Object.hasOwn(DRAFTS, reason) ? DRAFTS[reason as DraftReason] : UNKNOWN_DRAFT;

// ── Dokumente ────────────────────────────────────────────────────────────

export type Tone = "draft" | "pending" | "paid" | "cancelled";
type Describable = Pick<OverviewRow, "kind" | "status" | "draftReason" | "cancelsNumber" | "cancelledByNumber"> & Parameters<typeof describeStatement>[0];

/** Eine Abrechnung lässt sich bezahlen und stornieren. Storno-Dokumente nie, egal welcher Status dransteht. */
export const isPayable = (s: Pick<OverviewRow, "kind" | "status">) => s.kind === "statement" && s.status === "pending";

/** Unterzeile und Status. Zuerst zählt `kind`: Storno-Dokumente tragen selbst den Status „cancelled“. */
export function describeRow(s: Describable): { subtitle: string; status: { tone: Tone; label: string }; payable: boolean } {
    const period = formatPeriod(s.periodYear, s.periodMonth);
    const payable = isPayable(s);
    if (s.kind === "cancellation") {
        return { subtitle: `${period} · ${describeStatement(s).title}`, status: { tone: "cancelled", label: `Storno-Dokument ${s.number ?? ""}`.trim() }, payable };
    }
    if (s.status === "draft") return { subtitle: `${period} · Entwurf`, status: { tone: "draft", label: describeDraft(s.draftReason).label }, payable };
    const type = s.documentType === "commission_statement" ? "Provisionsabrechnung" : "Gutschrift";
    const { tone, label } = describeStatement(s).status!;
    return {
        subtitle: `${period} · ${type} ${s.number ?? ""}`.trim(),
        status: { tone, label: tone === "cancelled" && s.cancelledByNumber ? `Storniert durch ${s.cancelledByNumber}` : label },
        payable,
    };
}

/** Name im Verwendungszweck und in Dialogen; ausgestellte Dokumente haben immer eine Nummer. */
export const documentName = (s: Pick<OverviewRow, "number">) => s.number ?? "ohne Nummer";

export function openedText({ openedAt }: Pick<OverviewRow, "openedAt">): string {
    return openedAt === undefined ? "Noch nicht geöffnet" : `Geöffnet am ${formatDay(openedAt)}`;
}

const MAILS: Record<AdminStatement["mailError"][number]["what"], string> = { issued: "zur Abrechnung", paid: "zur Auszahlung", cancelled: "zum Storno" };
const MAIL_REASONS: Record<MailErrorCode, string> = {
    not_configured: "Auf dem Server fehlen die Zugangsdaten für den Versand.",
    login_rejected: "Der Mailserver hat unsere Zugangsdaten abgelehnt.",
    unreachable: "Der Mailserver war auch nach mehreren Versuchen nicht erreichbar.",
    rejected: "Der Mailserver hat sie abgelehnt. Prüf unten die Adresse.",
    failed: "Der Grund ist unbekannt.",
};
/** Welche E-Mail nicht rausging und warum. Der Code ist als Text gespeichert, unbekannte Werte sind also möglich. */
export const mailErrorTexts = (errors: readonly { what: keyof typeof MAILS; code: string }[]): string[] =>
    errors.map(({ what, code }) =>
        `Die E-Mail ${MAILS[what]} kam nicht raus. ${Object.hasOwn(MAIL_REASONS, code) ? MAIL_REASONS[code as MailErrorCode] : MAIL_REASONS.failed}`);

type Balance = Pick<OpenBalance, "balanceIssuers"> & { openBalanceEurCents: number };

const REST = "Was danach übrig bleibt, musst du selbst klären.";
/** Nachgezahltes oder Erlassenes kennt das Backend nicht, es rechnet das Minus später trotzdem ab. */
const NOT_RECORDED = "Eine Einigung wird hier nicht vermerkt. Kommt später doch noch Provision dazu, wird das Minus trotzdem verrechnet.";

const BALANCE_TEXTS: Record<Offset, string> = {
    full: "Wird mit weiteren Provisionen verrechnet, du musst nichts tun.",
    partial: `Wird mit den noch offenen Verkäufen verrechnet. ${REST}`,
    none: `Kann nicht mehr automatisch verrechnet werden. Bitte klär es direkt mit dem Affiliate. ${NOT_RECORDED}`,
};

/**
 * Minusbetrag für Listen (`short`) und mit dem, was zu tun ist (`text`, `todo`). Verrechnet wird nur beim selben Aussteller,
 * deshalb steht bei mehreren jeder mit Namen da.
 */
export function describeBalance({ openBalanceEurCents, balanceIssuers }: Balance): { short: string; text: string; todo: boolean } {
    const has = (offset: Offset) => balanceIssuers.some((i) => i.offset === offset);
    const next = has("none") ? "bitte klären" : has("partial") ? "wird teils verrechnet" : "wird verrechnet";
    return {
        short: `${formatEurCents(openBalanceEurCents)} offen, ${next}`,
        text: balanceIssuers.map(({ name, offset }) => (name ? `${name}: ` : "") + BALANCE_TEXTS[offset]).join(" ") || BALANCE_TEXTS.full,
        todo: has("none") || has("partial"),
    };
}

/** Was mit dem Betrag passiert, wenn trotz Sperre oder Erstattung alles ausgezahlt wird. */
const PAID_ANYWAY: Record<Offset, string> = {
    full: "Zahlst du trotzdem alles aus, wird der Betrag später verrechnet.",
    partial: `Zahlst du trotzdem alles aus, wird der Betrag mit den noch offenen Verkäufen verrechnet. ${REST}`,
    none: `Zahlst du trotzdem alles aus, kann der Betrag nicht mehr automatisch verrechnet werden. Dann musst du ihn direkt mit dem Affiliate klären. ${NOT_RECORDED}`,
};

const PAID_SALE: Record<Offset, string> = {
    full: "Er wird mit weiteren Provisionen verrechnet.",
    partial: `Er wird mit den noch offenen Verkäufen verrechnet. ${REST}`,
    none: `Er kann nicht mehr automatisch verrechnet werden. Bitte klär ihn direkt mit dem Affiliate. ${NOT_RECORDED}`,
};
/** Was mit dem Betrag („er“) passiert, wenn ein schon ausgezahlter Sale gesperrt wird. */
export const paidSaleText = (offset: Offset) => PAID_SALE[offset];

/** Was der Admin vor dem Bezahlen wissen muss. */
export function warningsFor(
    s: Pick<AdminStatement, "openBalanceEurCents" | "balanceIssuers" | "hasBlockedLines" | "hasRefundedLines" | "offsetLater">,
): { title: string; text: string }[] {
    const warnings: { title: string; text: string }[] = [];
    if (s.openBalanceEurCents !== undefined) {
        const { short, text } = describeBalance({ openBalanceEurCents: s.openBalanceEurCents, balanceIssuers: s.balanceIssuers });
        warnings.push({
            title: short,
            text: `Der Affiliate schuldet uns noch diesen Betrag, zum Beispiel nach einer Erstattung. In dieser Abrechnung ist er nicht abgezogen. ${text}`,
        });
    }
    const paidAnyway = PAID_ANYWAY[s.offsetLater];
    if (s.hasBlockedLines) {
        warnings.push({
            title: "Enthält einen gesperrten Sale",
            text: `Diese Abrechnung zahlt einen Sale aus, der inzwischen gesperrt ist. Soll er nicht ausgezahlt werden, storniere sie: Die neue kommt ohne ihn. ${paidAnyway}`,
        });
    }
    if (s.hasRefundedLines) {
        warnings.push({
            title: "Enthält einen erstatteten Sale",
            text: `Ein Kunde hat sein Geld nach dem Ausstellen zurückbekommen. Soll der Affiliate dafür nichts bekommen, storniere die Abrechnung: Die neue zieht ihn ab. ${paidAnyway}`,
        });
    }
    return warnings;
}

const moment = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });

/** Jemand anderes war schneller: wer, wann und was jetzt zu tun ist. */
export function closedText(log: readonly Pick<AdminStatement["statusLog"][number], "status" | "at" | "byName">[]): { title: string; text: string } {
    const last = log.at(-1);
    if (!last || last.status === "pending") return { title: "Nicht mehr offen", text: "Diese Abrechnung lässt sich gerade nicht bezahlen." };
    const when = `am ${formatDay(last.at)} um ${moment.format(last.at)} Uhr`;
    const paid = last.status === "paid";
    const what = paid ? "als bezahlt markiert" : "storniert";
    const who = last.byName ? `${last.byName} hat diese Abrechnung ${when} ${what}.` : `Diese Abrechnung wurde ${when} ${what}.`;
    return paid
        ? { title: "Schon als bezahlt markiert", text: `${who} Hast du auch überwiesen, ist das Geld doppelt raus.` }
        : { title: "Schon storniert", text: `${who} Hast du schon überwiesen, klär es direkt mit dem Affiliate.` };
}

/** Zahl und Summe dessen, was noch zu überweisen ist. */
export function sumPending(rows: readonly OverviewRow[]): { count: number; eurCents: number } {
    const pending = rows.filter(isPayable);
    return { count: pending.length, eurCents: pending.reduce((sum, r) => sum + r.grossEurCents, 0) };
}

/** Alle Affiliates mit Minusbetrag, je einmal: Wer ein Dokument in der Liste hat, trägt ihn dort. */
export function collectBalances({ documents, openBalances }: Overview): OpenBalance[] {
    const all = new Map<string, OpenBalance>();
    for (const { profileId, affiliateName, openBalanceEurCents, balanceIssuers } of documents) {
        if (openBalanceEurCents !== undefined) all.set(profileId, { profileId, affiliateName, openBalanceEurCents, balanceIssuers });
    }
    for (const b of openBalances) all.set(b.profileId, b);
    return [...all.values()];
}

/** Schlüssel der Zeilen mit Knopf zum Sperren: Eine Zahlung kann mehrere Zeilen haben, gesperrt wird sie nur einmal. */
export function blockableKeys(items: readonly Pick<AdminItem, "key" | "paymentId">[]): Set<string> {
    const first = new Map<string, string>();
    for (const { key, paymentId } of items) if (!first.has(paymentId)) first.set(paymentId, key);
    return new Set(first.values());
}

// ── Konto ────────────────────────────────────────────────────────────────

/** Angaben für die Überweisung: `text` zum Lesen, `copy` für die Zwischenablage. */
export function accountRows({ payoutMethod, accountHolder, iban, bic, paypalEmail }: Account): { label: string; text: string; copy: string }[] {
    const plain = (label: string, value: string | undefined) => (value ? [{ label, text: value, copy: value }] : []);
    if (payoutMethod === "paypal") return plain("PayPal", paypalEmail);
    return [
        ...plain("Kontoinhaber", accountHolder),
        ...(iban ? [{ label: "IBAN", text: iban.replace(/(.{4})(?=.)/g, "$1 "), copy: iban }] : []),
        ...plain("BIC", bic),
    ];
}

export const sameAccount = (a: Account, b: Account) => JSON.stringify(accountRows(a)) === JSON.stringify(accountRows(b));

/** Gekürzt, für Verlauf und Hinweise. */
export const maskedText = (a: NonNullable<AdminStatement["payout"]>) => (a.method === "iban" ? `IBAN endet auf ${a.last4}` : `PayPal ${a.maskedEmail}`);

/**
 * Heutiges Konto gegenüber dem beim Ausstellen, beide gekürzt; null, wenn es dasselbe ist. `day`: wann es sich geändert hat.
 * Für Änderungen, bevor das festgehalten wurde, fehlt der Tag, dann zählt der Vergleich mit dem Dokument.
 */
export function accountSwitch({ issuedAt, payout, payTo }: Pick<AdminStatement, "issuedAt" | "payout" | "payTo">): { day: string | null; old: string | null; current: string } | null {
    if (!payTo) return null;
    const old = payout ? maskedText(payout) : null;
    const current = maskedText(payTo.masked);
    const changedAt = payTo.accountChangedAt;
    if (changedAt !== undefined && issuedAt !== undefined && changedAt > issuedAt) return { day: formatDay(changedAt), old, current };
    return old !== null && old.toLowerCase() !== current.toLowerCase() ? { day: null, old, current } : null;
}

const RANK: Record<OverviewRow["status"], number> = { pending: 0, draft: 1, paid: 2, cancelled: 3 };
/** Was zu tun ist zuerst, dann nach Name; Original und Storno eines Affiliates stehen nach Nummer beieinander. */
export const sortRows = (rows: readonly OverviewRow[]): OverviewRow[] =>
    [...rows].sort((a, b) =>
        RANK[a.status] - RANK[b.status] || a.affiliateName.localeCompare(b.affiliateName, "de") || (a.number ?? "").localeCompare(b.number ?? ""));
