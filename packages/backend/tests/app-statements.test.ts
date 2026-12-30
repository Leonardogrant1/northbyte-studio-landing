import { describe, expect, test } from "vitest";
import { UNKNOWN_APP } from "../convex/affiliate_statements/calc";
// Die App kann nichts aus der Web-App einbinden und hat deshalb eine Kopie ohne Intl. Dieser Test hält beide gleich.
import * as app from "../../../apps/mobile/src/lib/statements";
import { affiliateStatus as appStatus } from "../../../apps/mobile/src/lib/affiliateStatus";
import { isPaymentsUrl } from "../../../apps/mobile/src/lib/paymentsUrl";
import { affiliateStatus as webStatus, type AffiliateQueries } from "../../../apps/web/src/lib/affiliate-status";
import * as web from "../../../apps/web/src/lib/statements";

const LANGUAGES = ["de", "en"] as const;
const DAY = 86_400_000;
const doc = (o: Partial<web.StatementSummary> = {}) => ({
  _id: "a", kind: "statement", status: "pending", number: "GS-2027-0001", documentType: "credit_note",
  periodYear: 2027, periodMonth: 1, netEurCents: 7120, grossEurCents: 7120, issuedAt: Date.UTC(2027, 2, 1, 6), hasPdf: true, ...o,
}) as web.StatementSummary;
const storno = doc({ kind: "cancellation", status: "cancelled", number: "GS-2027-0002", cancelsNumber: "GS-2027-0001", grossEurCents: -7120 });

describe("Formate wie im Web", () => {
  test("Beträge, Anteile und Kurs", () => {
    for (const language of LANGUAGES) {
      for (const cents of [0, -0, 1, -5, 99, 100, 7120, -7120, 123_450, -99_999_999, 100_000_000]) {
        expect(app.formatEurCents(cents, language)).toBe(web.formatEurCents(cents, language));
        expect(app.formatUsdCents(cents, language)).toBe(web.formatUsdCents(cents, language));
      }
      for (const value of [0, 7.5, 0.19 * 100, 0.07 * 100, 12.345, 33.333, 100]) expect(app.formatPercent(value, language)).toBe(web.formatPercent(value, language));
      for (const [rate, date] of [[1.08, "2027-03-01"], [1.08437, "2027-12-31"], [0.9, "2028-02-29"]] as const) {
        expect(app.formatFx(rate, date, language)).toBe(web.formatFx(rate, date, language));
      }
    }
  });
  test("Tage in Berliner Zeit, auch um Mitternacht und an den Zeitumstellungen", () => {
    for (const language of LANGUAGES) {
      for (let ms = Date.UTC(2026, 11, 30); ms < Date.UTC(2030, 0, 3); ms += DAY) {
        for (const at of [ms + 22 * 3_600_000 - 1, ms + 22 * 3_600_000, ms + 23 * 3_600_000 - 1, ms + 23 * 3_600_000]) {
          expect(app.formatDay(at, language)).toBe(web.formatDay(at, language));
        }
      }
      for (let month = 1; month <= 12; month++) expect(app.formatPeriod(2027, month, language)).toBe(web.formatPeriod(2027, month, language));
    }
  });
});

describe("Texte wie im Web", () => {
  const documents = [
    doc(), doc({ openedAt: 1 }), doc({ status: "paid", paidAt: Date.UTC(2027, 2, 3) }), doc({ status: "paid" }), doc({ status: "cancelled" }),
    doc({ status: "cancelled", cancelledByNumber: "GS-2027-0002" }), doc({ documentType: "commission_statement" }), doc({ issuedAt: undefined, number: undefined }),
    storno, { ...storno, cancelsNumber: undefined },
  ];
  test("Titel, Unterzeile und Status je Dokument", () => {
    for (const language of LANGUAGES) for (const d of documents) expect(app.describeStatement(d, language)).toEqual(web.describeStatement(d, language));
    // Die Art zählt vor dem Status: Ein Storno ist kein „storniertes“ Dokument
    expect(app.describeStatement(storno, "de")).toMatchObject({ title: "Stornierung zu GS-2027-0001", status: null });
    expect(app.describeStatement(doc(), "en").subtitle).toBe("Self-billing credit note GS-2027-0001, 01 Mar 2027");
  });
  test("Hinweise und leeres Postfach", () => {
    for (const language of LANGUAGES) {
      for (const d of documents) expect(app.newDocumentsText([d], language)).toBe(web.newDocumentsText([d], language));
      expect(app.newDocumentsText(documents, language)).toBe(web.newDocumentsText(documents, language));
      expect(app.newDocumentsText([], language)).toBeNull();
      for (const now of [Date.UTC(2027, 1, 28, 23) - 1, Date.UTC(2027, 1, 28, 23)]) {
        expect(app.emptyInboxText(now, language)).toBe(web.emptyInboxText(now, language));
        for (const drafts of [0, 1, 2]) for (const noVatId of [true, false]) {
          expect(app.afterSaveText({ drafts, noVatId }, now, language)).toBe(web.afterSaveText({ drafts, noVatId }, now, language));
        }
      }
      for (const name of ["JEMP", UNKNOWN_APP]) expect(app.appLabel(name, language)).toBe(web.appLabel(name, language));
    }
  });
});

describe("Aufschlüsselung wie im Web", () => {
  const item = (o: Partial<web.StatementItem>) => ({
    key: "k", kind: "sale", appName: "JEMP", paidAt: 0, isRenewal: false, rateType: "percentage", rateAmount: 20, usdCents: 138, eurCents: 127,
    fxRate: 1.08, vatRate: 0, taxNoteKey: "private", isBlocked: false, price: 9.99, taxPercentage: 0.1597, storeCommissionPercentage: 0.15,
    proceedsUsd: 9.99 * (1 - 0.1597 - 0.15), ...o,
  }) as web.StatementItem;
  test("Bezeichnung und Beträge je Zeile", () => {
    const variants: Partial<web.StatementItem>[] = [
      {}, { isRenewal: true }, { usdCents: -138, eurCents: -127 }, { taxPercentage: undefined }, { storeCommissionPercentage: undefined },
      { storeCommissionPercentage: 0.3 }, { rateType: "fixed" }, { price: undefined }, { price: 1234.565, proceedsUsd: 850.005 },
    ];
    for (const kind of ["sale", "refund", "reversal", "blocked"] as const) for (const variant of variants) {
      const i = item({ ...variant, kind });
      for (const docKind of ["statement", "cancellation"] as const) expect(app.itemFigures(i, docKind)).toEqual(web.itemFigures(i, docKind));
      for (const language of LANGUAGES) expect(app.itemLabel(i, language)).toBe(web.itemLabel(i, language));
    }
  });
  test("Umsatzsteuer", () => {
    const rates = [{ rate: 0.19, netCents: 1200, vatCents: 228 }, { rate: 0, netCents: 500, vatCents: 0 }];
    for (const language of LANGUAGES) for (const vat of [[], rates, rates.slice(0, 1), rates.slice(1)]) {
      expect(app.vatLines(vat, language)).toEqual(web.vatLines(vat, language));
    }
  });
});

test("Zähler, fehlende Daten und reine Pauschale wie im Web", () => {
  const loads = [undefined, null, new Error("x")];
  const profiles = [...loads, { commissionType: "percentage" }, { commissionType: "flat" }];
  const statements = [...loads, { preparing: [], documents: [] }, { preparing: [], documents: [doc(), doc({ openedAt: 1 })] }, { preparing: [{}], documents: [] }];
  const billings = [...loads, { billing: null, meta: { complete: false } }, { billing: {}, meta: { complete: false } }, { billing: {}, meta: { complete: true } }];
  for (const profile of profiles) for (const s of statements) for (const mine of billings) {
    const queries = { profile, statements: s, mine } as unknown as AffiliateQueries;
    expect(appStatus(queries)).toEqual(webStatus(queries));
  }
});

test("Ziele der Pushes zu Abrechnungen", () => {
  for (const url of ["/billing", "/payout/j57abc123DEF"]) expect(isPaymentsUrl(url)).toBe(true);
  for (const url of ["/", "/payout", "/payout/", "/payout/a/b", "/payout/../settings", "/payout/a?x=1", "/billing/x", "https://evil.example/billing", "//evil.example/payout/a"]) {
    expect(isPaymentsUrl(url)).toBe(false);
  }
});
