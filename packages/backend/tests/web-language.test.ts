import { describe, expect, test } from "vitest";
import { ConvexError } from "convex/values";
import { validateBilling } from "../convex/affiliate_billing/validate";
import { formatEur, formatMonth } from "../convex/affiliate_statements/mailText";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import {
  checkBilling, countryName, countryOptions, maskedPayout, serverErrors, taxStatusOptions, toBillingInput, toBillingValues,
} from "../../../apps/web/src/lib/billing-form";
import { preferredLanguage, translate } from "../../../apps/web/src/lib/i18n";
import {
  describeStatement, emptyInboxText, formatCount, formatDay, formatEurCents, formatFx, formatPercent, formatPeriod, formatUsdCents, itemLabel,
  newDocumentsText, vatLines, type StatementItem, type StatementSummary,
} from "../../../apps/web/src/lib/statements";

describe("Sprache", () => {
  test("Deutsch nur, wenn die erste Sprache des Browsers Deutsch ist", () => {
    for (const first of ["de", "de-DE", "de-AT", "de-CH", "DE-de"]) expect(preferredLanguage([first, "en"])).toBe("de");
    for (const languages of [["en-US", "de"], ["fr"], ["den"], ["nds"], [""], []]) expect(preferredLanguage(languages)).toBe("en");
  });
  test("translate", () => {
    expect(translate("de")("Hallo", "Hi")).toBe("Hallo");
    expect(translate("en")("Hallo", "Hi")).toBe("Hi");
  });
});

describe("Formate auf Englisch", () => {
  test("wie in PDF und E-Mail", () => {
    expect(formatEurCents(123450, "en")).toBe("€1,234.50");
    expect(formatEurCents(123450, "en")).toBe(formatEur(123450, "en"));
    expect(formatEurCents(-7120, "en")).toBe("−€71.20");
    expect(formatUsdCents(-5, "en")).toBe("−$0.05");
    expect(formatPercent(7.5, "en")).toBe("7.5%");
    expect(formatCount(12345, "en")).toBe("12,345");
    expect(formatCount(12345, "de")).toBe("12.345");
    expect(formatPeriod(2027, 3, "en")).toBe(formatMonth(2027, 3, "en"));
    expect(formatFx(1.08, "2027-03-01", "en")).toBe("€1 = $1.0800 (ECB reference rate of 01 Mar 2027)");
  });
  test("Tage bleiben in Berliner Zeit", () => {
    expect(formatDay(Date.UTC(2026, 11, 31, 23, 30), "en")).toBe("01 Jan 2027");
    expect(formatDay(Date.UTC(2027, 6, 31, 22, 0), "en")).toBe("01 Aug 2027");
  });
  test("ohne Angabe Deutsch", () => {
    expect([formatEurCents(100), formatDay(0), formatPeriod(2027, 3), formatPercent(5)]).toEqual(
      [formatEurCents(100, "de"), formatDay(0, "de"), formatPeriod(2027, 3, "de"), formatPercent(5, "de")],
    );
  });
});

const doc = (o: Partial<StatementSummary> = {}) => ({
  kind: "statement", status: "pending", number: "GS-2027-0001", documentType: "credit_note",
  periodYear: 2027, periodMonth: 1, issuedAt: Date.UTC(2027, 2, 1, 6), ...o,
}) as StatementSummary;

describe("Texte auf Englisch", () => {
  const storno = doc({ kind: "cancellation", status: "cancelled", number: "GS-2027-0002", cancelsNumber: "GS-2027-0001" });
  test("Dokumente", () => {
    expect(describeStatement(doc(), "en")).toEqual({
      title: "January 2027", subtitle: "Self-billing credit note GS-2027-0001, 01 Mar 2027", status: { tone: "pending", label: "Pending" },
    });
    expect(describeStatement(doc({ status: "paid", paidAt: Date.UTC(2027, 2, 3) }), "en").status?.label).toBe("Paid on 03 Mar 2027");
    expect(describeStatement(doc({ status: "cancelled", cancelledByNumber: "GS-2027-0002" }), "en").status?.label).toBe("Cancelled by GS-2027-0002");
    expect(describeStatement(doc({ documentType: "commission_statement" }), "en").subtitle).toContain("Commission statement");
    expect(describeStatement(storno, "en")).toEqual({
      title: "Cancellation of GS-2027-0001", subtitle: "GS-2027-0002, 01 Mar 2027 · January 2027", status: null,
    });
  });
  test("Hinweise, Zeilen, Umsatzsteuer", () => {
    expect(newDocumentsText([doc()], "en")).toBe("New document: Self-billing credit note for January 2027");
    expect(newDocumentsText([storno], "en")).toBe("New document: Cancellation of GS-2027-0001");
    expect(newDocumentsText([doc(), doc()], "en")).toBe("2 new documents");
    const kinds = (["sale", "refund", "reversal", "blocked"] as const).map((kind) => itemLabel({ kind, isRenewal: false } as StatementItem, "en"));
    expect(kinds).toEqual(["Sale", "Refund", "Correction", "Blocked"]);
    expect(vatLines([{ rate: 0.19, netCents: 1200, vatCents: 228 }, { rate: 0, netCents: 1, vatCents: 0 }], "en")[0].label).toBe("19% VAT on €12.00");
    expect(emptyInboxText(0, "en")).toMatch(/^The first statement/);
    expect(emptyInboxText(Date.UTC(2028, 0, 1), "en")).not.toMatch(/first|2027/);
  });
});

describe("Formular auf Englisch", () => {
  test("Länder je Sprache benannt und sortiert", () => {
    expect(countryName("DE", "en")).toBe("Germany");
    const names = countryOptions("private", "en").map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
    expect(names).toContain("Austria");
    expect(countryOptions("private").slice(0, 3).map((c) => c.name)).toEqual(["Deutschland", "Österreich", "Schweiz"]);
  });
  test("deutsche Begriffe in Klammern, wo der englische nicht eindeutig ist", () => {
    expect(taxStatusOptions("en").find((o) => o.value === "small_business")?.label).toBe("Small business (Kleinunternehmer, § 19 UStG)");
    expect(taxStatusOptions("en").map((o) => o.value)).toEqual(taxStatusOptions("de").map((o) => o.value));
  });
  test("eigene Prüfung und Server-Meldungen", () => {
    const values = toBillingValues(null);
    const errors = checkBilling(values, true, "en")!;
    const texts = validateBilling(toBillingInput(values)).map((e) => e.message.en);
    expect(errors.message).toBe("Please check the highlighted fields.");
    for (const text of Object.values(errors.fields).filter((t) => t !== errors.fields.consent)) expect(texts).toContain(text);
    expect(errors.fields.consent).toMatch(/^Please agree/);

    const fields = [{ field: "name", message: { de: "Fehlt.", en: "Missing." } }];
    expect(serverErrors(new ConvexError({ message: "Fehlt.", fields }), values, "en")).toEqual({ message: "Missing.", fields: { name: "Missing." }, focus: "name" });
    // Ohne englische Fassung lieber allgemein als deutsch
    expect(serverErrors(new ConvexError("Nur deutsch."), values, "en").message).toMatch(/^Could not save/);
  });
  test("Konto gekürzt", () => {
    expect(maskedPayout({ payoutMethod: "iban", iban: "DE89370400440532013000" } as Parameters<typeof maskedPayout>[0], "en")).toBe("IBAN ending in 3000");
  });
});
