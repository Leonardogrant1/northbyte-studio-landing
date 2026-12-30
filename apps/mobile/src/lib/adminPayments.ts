// Logik der Payments-Bildschirme für Admins, ohne React und ohne Convex-Server-Code. Gleiche Regeln wie
// apps/web/src/lib/admin-payments.ts; packages/backend/tests/app-admin-payments.test.ts hält beide gleich.
import type { FunctionReturnType } from "convex/server";
import type { api } from "@backend/api";
import { describeStatement, formatDay, formatEurCents, formatPeriod } from "./statements";
import { translate, type Language } from "./translate";

export type PaymentsOverview = FunctionReturnType<typeof api.affiliate_statements.admin.listOpen>;
export type PaymentRow = PaymentsOverview["documents"][number];
export type AdminStatement = NonNullable<FunctionReturnType<typeof api.affiliate_statements.admin.get>>;
export type PayTo = NonNullable<AdminStatement["payTo"]>;
type Account = NonNullable<AdminStatement["paidAccount"]>;
type Masked = PayTo["masked"];
export type Period = { year: number; month: number }; // month 1-12
export type Tone = "draft" | "pending" | "paid" | "cancelled";

// ── Zeitraum ─────────────────────────────────────────────────────────────

const FIRST: Period = { year: 2027, month: 1 };
const HOUR_MS = 3_600_000;
const index = ({ year, month }: Period) => year * 12 + month - 1;
const fromIndex = (i: number): Period => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });

/** Neuester Monat, der schon abgerechnet sein kann: der vorletzte, frühestens der erste überhaupt. Im Sommer springt er eine Stunde nach Mitternacht um. */
export function latestPeriod(now: number): Period {
  const berlin = new Date(now + HOUR_MS);
  return fromIndex(Math.max(index({ year: berlin.getUTCFullYear(), month: berlin.getUTCMonth() + 1 }) - 2, index(FIRST)));
}

/** Monat davor oder danach; null außerhalb der abgerechneten Monate. */
export function shiftPeriod(period: Period, by: 1 | -1, latest: Period): Period | null {
  const i = index(period) + by;
  return i < index(FIRST) || i > index(latest) ? null : fromIndex(i);
}

// ── Liste ────────────────────────────────────────────────────────────────

/** Eine Abrechnung lässt sich bezahlen. Storno-Dokumente nie, egal welcher Status dransteht. */
export const isPayable = (s: Pick<PaymentRow, "kind" | "status">) => s.kind === "statement" && s.status === "pending";

const RANK: Record<PaymentRow["status"], number> = { pending: 0, draft: 1, paid: 2, cancelled: 3 };
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Was zu tun ist zuerst, dann nach Name und Nummer. */
export const sortRows = (rows: readonly PaymentRow[]): PaymentRow[] =>
  [...rows].sort((a, b) =>
    RANK[a.status] - RANK[b.status] || compare(a.affiliateName.toLowerCase(), b.affiliateName.toLowerCase()) || compare(a.number ?? "", b.number ?? ""));

/** Zahl und Summe dessen, was noch zu überweisen ist. */
export function sumPending(rows: readonly PaymentRow[]): { count: number; eurCents: number } {
  const pending = rows.filter(isPayable);
  return { count: pending.length, eurCents: pending.reduce((sum, r) => sum + r.grossEurCents, 0) };
}

type Describable = Parameters<typeof describeStatement>[0];

/** Unterzeile und Status eines Dokuments. Entwürfe haben noch keine Nummer. */
export function describePayment(s: Describable | (Omit<Describable, "status"> & { status: PaymentRow["status"] }), language: Language): { subtitle: string; tone: Tone; label: string } {
  const t = translate(language);
  const period = formatPeriod(s.periodYear, s.periodMonth, language);
  if (s.status === "draft") return { subtitle: period, tone: "draft", label: t("Entwurf, noch nicht ausgestellt", "Draft, not issued yet") };
  const { status } = describeStatement(s as Describable, language);
  return {
    subtitle: [period, s.number].filter(Boolean).join(" · "),
    tone: status?.tone ?? "cancelled",
    label: status?.label ?? t("Storno-Dokument", "Cancellation document"),
  };
}

// ── Entwürfe ─────────────────────────────────────────────────────────────

/** Warum ein Entwurf noch nicht ausgestellt ist. Das Backend speichert den Grund als Text, unbekannte Werte sind also möglich. */
export function draftText(reason: string | undefined, language: Language): string {
  const t = translate(language);
  switch (reason) {
    case "no_issuer": return t("Für diesen Monat gibt es noch keinen Aussteller.", "There is no issuer for this month yet.");
    case "billing_incomplete": return t("Die Abrechnungsdaten sind unvollständig, oder die Zustimmung zu Gutschriften fehlt.", "The billing details are incomplete, or consent to credit notes is missing.");
    case "app_missing": return t("Eine App aus dieser Abrechnung wurde gelöscht.", "An app in this statement was deleted.");
    case "unprintable_characters": return t("Ein Name oder eine Adresse enthält Zeichen, die das PDF nicht darstellen kann.", "A name or address contains characters the PDF cannot show.");
    case "issuer_rule_missing": return t("Für das Land des Ausstellers fehlt die Steuerregel.", "The tax rule for the issuer's country is missing.");
    case "eu_without_vat_id": return t("Das Unternehmen sitzt in einem anderen EU-Land und hat keine USt-IdNr. angegeben.", "The business is in another EU country and has not given a VAT ID.");
    case "invalid_country": return t("Das Land passt nicht zum Steuerstatus.", "The country does not match the tax status.");
    default: return t("Diese Abrechnung konnte noch nicht ausgestellt werden.", "This statement could not be issued yet.");
  }
}

// ── Konto ────────────────────────────────────────────────────────────────

export type CopyLine = { label: string; text: string; copy: string };

/** Angaben für die Überweisung: `text` zum Lesen, `copy` für die Zwischenablage. */
export function accountRows({ payoutMethod, accountHolder, iban, bic, paypalEmail }: Account, language: Language): CopyLine[] {
  const plain = (label: string, value: string | undefined) => (value ? [{ label, text: value, copy: value }] : []);
  if (payoutMethod === "paypal") return plain("PayPal", paypalEmail);
  return [
    ...plain(translate(language)("Kontoinhaber", "Account holder"), accountHolder),
    ...(iban ? [{ label: "IBAN", text: iban.replace(/(.{4})(?=.)/g, "$1 "), copy: iban }] : []),
    ...plain("BIC", bic),
  ];
}

/** Konto, Betrag und Verwendungszweck. Der Betrag wird immer mit Komma kopiert, so nehmen ihn deutsche Banken an. */
export function transferRows(s: Pick<AdminStatement, "grossEurCents" | "number">, account: Account, language: Language): CopyLine[] {
  const t = translate(language);
  return [
    ...accountRows(account, language),
    { label: t("Betrag", "Amount"), text: formatEurCents(s.grossEurCents, language), copy: (s.grossEurCents / 100).toFixed(2).replace(".", ",") },
    ...(s.number ? [{ label: t("Verwendungszweck", "Reference"), text: s.number, copy: s.number }] : []),
  ];
}

export const maskedText = (a: Masked, language: Language) =>
  a.method === "iban" ? `${translate(language)("IBAN endet auf", "IBAN ending in")} ${a.last4}` : `PayPal ${a.maskedEmail}`;

/**
 * Heutiges Konto gegenüber dem beim Ausstellen, beide gekürzt; null, wenn es dasselbe ist. `day`: wann es sich geändert hat.
 * Für Änderungen, bevor das festgehalten wurde, fehlt der Tag, dann zählt der Vergleich mit dem Dokument.
 */
export function accountSwitch(
  { issuedAt, payout, payTo }: Pick<AdminStatement, "issuedAt" | "payout" | "payTo">, language: Language,
): { day: string | null; old: string | null; current: string } | null {
  if (!payTo) return null;
  const old = payout ? maskedText(payout, language) : null;
  const current = maskedText(payTo.masked, language);
  const changedAt = payTo.accountChangedAt;
  if (changedAt !== undefined && issuedAt !== undefined && changedAt > issuedAt) return { day: formatDay(changedAt, language), old, current };
  return old !== null && old.toLowerCase() !== current.toLowerCase() ? { day: null, old, current } : null;
}

/**
 * Darf bezahlt werden? `confirmedFor`: Stand der Daten, den der Admin ausdrücklich bestätigt hat; `openedWith`: Stand beim Öffnen.
 * Ein neues Konto braucht immer eine Bestätigung, egal ob es sich vor oder nach dem Öffnen geändert hat.
 */
export function needsConfirmation(s: Pick<AdminStatement, "issuedAt" | "payout" | "payTo">, openedWith: number | null, confirmedFor: number | null): boolean {
  if (!s.payTo) return false;
  const { billingUpdatedAt } = s.payTo;
  if (confirmedFor === billingUpdatedAt) return false;
  return accountSwitch(s, "de") !== null || billingUpdatedAt !== openedWith;
}

/** Was der Admin vor dem Bezahlen wissen muss. Einzelheiten und Storno gibt es im Web. */
export function warningsFor(
  s: Pick<AdminStatement, "openBalanceEurCents" | "hasBlockedLines" | "hasRefundedLines">, language: Language,
): { title: string; text: string }[] {
  const t = translate(language);
  return [
    ...(s.openBalanceEurCents !== undefined
      ? [{
          title: t(`${formatEurCents(s.openBalanceEurCents, language)} offen`, `${formatEurCents(s.openBalanceEurCents, language)} outstanding`),
          text: t(
            "Der Affiliate schuldet uns noch diesen Betrag, zum Beispiel nach einer Erstattung. In dieser Abrechnung ist er nicht abgezogen.",
            "The affiliate still owes us this amount, for example after a refund. It is not deducted in this statement.",
          ),
        }]
      : []),
    ...(s.hasBlockedLines
      ? [{
          title: t("Enthält einen gesperrten Sale", "Contains a blocked sale"),
          text: t("Soll er nicht ausgezahlt werden, storniere die Abrechnung im Web: Die neue kommt ohne ihn.", "If it should not be paid, cancel the statement on the web: the new one leaves it out."),
        }]
      : []),
    ...(s.hasRefundedLines
      ? [{
          title: t("Enthält einen erstatteten Sale", "Contains a refunded sale"),
          text: t("Soll der Affiliate dafür nichts bekommen, storniere die Abrechnung im Web: Die neue zieht ihn ab.", "If the affiliate should not be paid for it, cancel the statement on the web: the new one deducts it."),
        }]
      : []),
  ];
}
