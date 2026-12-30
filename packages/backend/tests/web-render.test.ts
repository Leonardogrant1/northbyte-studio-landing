// @vitest-environment node
import { describe, expect, test } from "vitest";
import { totals, UNKNOWN_APP } from "../convex/affiliate_statements/calc";
import { renderStatement, type StatementPdfData } from "../convex/affiliate_statements/render";
import { createElement as h, type ReactNode } from "../../../apps/web/node_modules/react";
import { renderToStaticMarkup } from "../../../apps/web/node_modules/react-dom/server";
import { EnvironmentSwitch } from "../../../apps/web/src/components/admin/EnvironmentSwitch";
import { BillingForm } from "../../../apps/web/src/components/affiliate/BillingForm";
import { BillingSummary } from "../../../apps/web/src/components/affiliate/BillingSummary";
import { NoProfile } from "../../../apps/web/src/components/affiliate/EmptyBox";
import { LoadError, Loading } from "../../../apps/web/src/components/affiliate/LoadBoundary";
import { PaymentNotices } from "../../../apps/web/src/components/affiliate/PaymentNotices";
import { PayoutList } from "../../../apps/web/src/components/affiliate/PayoutList";
import { StatementBreakdown } from "../../../apps/web/src/components/affiliate/StatementBreakdown";
import { extract } from "./pdf-text";
import { LanguageContext } from "../../../apps/web/src/hooks/useLanguage";
import { checkBilling, NO_ERRORS, toBillingValues } from "../../../apps/web/src/lib/billing-form";
import type { Language } from "../../../apps/web/src/lib/i18n";
import { describeStatement, newDocumentsText, type StatementSummary } from "../../../apps/web/src/lib/statements";

const at = Date.UTC(2027, 2, 1, 12);
const item = {
  key: "a", kind: "sale", appName: "JEMP", paidAt: at, isRenewal: true, rateType: "percentage", rateAmount: 20, usdCents: 137, eurCents: 126,
  fxRate: 1.0843, vatRate: 0.19, price: 9.99, taxPercentage: 0.16, storeCommissionPercentage: 0.15, proceedsUsd: 6.85, isBlocked: false,
};
const base = {
  _id: "s1", kind: "statement", status: "pending", number: "GS-2027-0002", documentType: "credit_note", periodYear: 2027, periodMonth: 1, netEurCents: 126, grossEurCents: 150,
  issuedAt: at, hasPdf: true, payout: { method: "iban", last4: "3000" }, usdCents: 137, vat: [{ rate: 0.19, netCents: 126, vatCents: 24 }], fxRate: 1.0843, fxDate: "2027-03-01", cancels: null, cancelledBy: null,
};
const documents = [
  base, { ...base, _id: "s2", hasPdf: false, openedAt: 1, status: "paid", paidAt: at, paidTo: { method: "paypal", maskedEmail: "l@example.org" } },
  { ...base, _id: "s3", kind: "cancellation", status: "cancelled", cancelsNumber: "GS-2027-0001" }, { ...base, _id: "s4", status: "cancelled", cancelledAt: at, cancelledByNumber: "GS-2027-0003" },
];
const items = [item, { ...item, key: "b", kind: "refund", isRenewal: false, fxRate: 1.07 }, { ...item, key: "c", kind: "blocked", isBlocked: true }, { ...item, key: "d", isBlocked: true, taxPercentage: undefined, appName: UNKNOWN_APP }];
const billing = {
  name: "Lena", street: "Weg 1", zip: "1010", city: "Wien", country: "AT", taxStatus: "foreign_business", vatId: "ATU12345678", payoutMethod: "iban", accountHolder: "Lena", iban: "DE89370400440532013000", contactEmail: "lena@example.org",
};
const none = () => {};

/** Alle Zustände der Bausteine auf einmal. `any`, weil die Testdaten nur die angezeigten Felder haben. */
function everything(language: Language): ReactNode[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const el = (type: any, props: any = {}) => h(type, props);
  const form = { onChange: none, saving: false, onSubmit: none, onCancel: none, language, consent: { kind: "checkbox", checked: false, onChange: none } };
  const statuses = ["regular", "small_business", "foreign_business", "private"] as const;
  return [
    ...statuses.flatMap((taxStatus) =>
      (["iban", "paypal"] as const).map((payoutMethod) => {
        const values = { ...toBillingValues(null), taxStatus, payoutMethod } as ReturnType<typeof toBillingValues>;
        return el(BillingForm, { ...form, values, errors: checkBilling(values, true, language) });
      })),
    el(BillingForm, { ...form, values: toBillingValues(null), errors: NO_ERRORS, saving: true, offline: true, conflict: { message: "x", onReload: none } }),
    el(BillingForm, { ...form, values: toBillingValues(null), errors: NO_ERRORS, consent: { kind: "given", at } }),
    el(BillingSummary, { billing, onEdit: none }), el(NoProfile), el(LoadError, { message: "x", onRetry: none }), el(Loading, { offline: true }), el(Loading, { offline: false }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    el(PaymentNotices, { dataMissing: true, newDocuments: newDocumentsText(documents as any, language) }), el(PaymentNotices, { dataMissing: false, newDocuments: newDocumentsText([documents[0]] as any, language) }),
    el(PayoutList, { documents, preparing: [{ periodYear: 2027, periodMonth: 3 }], onOpen: none, onOpenPdf: none, loadingPdfId: "s1", renderDetails: none }),
    el(PayoutList, { documents: [], preparing: [], onOpen: none, onOpenPdf: none, loadingPdfId: null, renderDetails: none }),
    el(StatementBreakdown, { statement: { ...base, items } }), el(EnvironmentSwitch, { value: "production", onChange: none }),
  ];
}
const render = (language: Language | null) =>
  everything(language ?? "de").map((part) => renderToStaticMarkup(language ? h(LanguageContext, { value: language }, part) : part)).join("");
/** Sichtbare und vorgelesene Texte, ohne die Länderliste (web-billing-form.test.ts). */
const texts = (page: string) => {
  const html = page.replace(/<option.*?<\/option>/g, "");
  return new Set([...html.matchAll(/>([^<]+)</g), ...html.matchAll(/(?:aria-label|title|placeholder)="([^"]+)"/g)].map((m) => m[1].trim()).filter((text) => /\p{L}{2}/u.test(text)));
};

describe("Sprache der Affiliate-Seiten", () => {
  const de = texts(render("de"));
  const en = texts(render("en"));

  test("auf Englisch bleibt kein deutscher Text stehen", () => {
    expect(de.size).toBeGreaterThan(100);
    // In beiden Sprachen gleich
    const same = [...en].filter((text) => de.has(text)).sort();
    expect(same).toEqual(["App", "BIC", "IBAN", "JEMP", "Lena", "Name", "PayPal", "Production", "Sandbox", "l•••@example.org"]);
    // Deutsche Rechtsbegriffe stehen nur in Klammern
    const german = [...en].filter((text) => /[äöüß„]|\b(und|oder|der|die|das|den|deine?|nicht|für|mit|von|noch|wird|bitte|wir)\b/i.test(text.replace(/\([^)]*\)/g, "")));
    expect(german).toEqual([]);
  });
  test("ohne Provider Deutsch, wie auf den Admin-Seiten", () => {
    expect(render(null)).toBe(render("de"));
  });
});

describe("Bezeichnungen wie im PDF", () => {
  const pdf = async (language: Language, documentType: StatementPdfData["documentType"]) => {
    const party = { name: "Lena", street: "Weg 1", zip: "10115", city: "Berlin", country: "DE" };
    const line: StatementPdfData["lines"][number] = {
      appName: "JEMP", paidAt: at, isRenewal: false, kind: "sale", rateType: "fixed", rateAmount: 1.5, usdCents: 150, eurCents: 138, fxRate: 1.0843, vatRate: 0, taxNoteKey: "third_country",
    };
    const { text } = await extract(await renderStatement({
      kind: "statement", documentType, language, number: "GS-2027-0002", issuedAt: at, period: { year: 2027, month: 1 }, issuer: party, recipient: party,
      lines: [line], totals: totals([{ ...line, paymentKey: "" }]), fxRate: 1.0843, fxDate: "2027-03-01", payout: { method: "iban", last4: "3000" },
    }));
    return text.split("\n");
  };
  test.each([["de", "credit_note"], ["de", "commission_statement"], ["en", "credit_note"], ["en", "commission_statement"]] as const)("Dokumentart %s %s", async (language, documentType) => {
    const { subtitle } = describeStatement({ ...base, documentType } as unknown as StatementSummary, language);
    // Die Dokumentart steht im PDF allein in einer Zeile
    expect(await pdf(language, documentType)).toContain(subtitle.split(" GS-")[0]);
  });
  test("„credit note“ steht auf Englisch nie ohne „self-billing“", () => {
    const loose = [...texts(render("en"))].filter((text) => /(?<!self-billing )credit note/i.test(text));
    expect(loose).toEqual([]);
    expect(render("en")).toContain("I agree that NorthByte Studio issues self-billing credit notes (Gutschriften) for my commissions on my behalf.");
  });
  test("gelöschte App", () => {
    expect(render("de")).toContain("Unbekannte App");
    expect(render("en")).toContain("Unknown app");
  });
});
