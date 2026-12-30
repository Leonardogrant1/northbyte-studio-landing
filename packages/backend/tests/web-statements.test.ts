import { afterEach, describe, expect, test, vi } from "vitest";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import {
  describeStatement, emptyInboxText, formatDay, formatEurCents, formatFx, formatPercent, formatPeriod, formatUsdCents, itemFigures, itemLabel, newDocumentsText, vatLines,
  type StatementItem, type StatementSummary,
} from "../../../apps/web/src/lib/statements";
import { openInNewTab } from "../../../apps/web/src/lib/open-in-new-tab";

const doc = (o: Partial<StatementSummary> = {}) => ({
  _id: "a", kind: "statement", status: "pending", number: "GS-2027-0001", documentType: "credit_note",
  periodYear: 2027, periodMonth: 1, netEurCents: 7120, grossEurCents: 7120, issuedAt: Date.UTC(2027, 2, 1, 6), hasPdf: true, ...o,
}) as StatementSummary;
const storno = doc({
  kind: "cancellation", status: "cancelled", number: "GS-2027-0002", cancelsNumber: "GS-2027-0001", issuedAt: Date.UTC(2027, 2, 5), grossEurCents: -7120,
});
const item = (o: Partial<StatementItem> = {}) => ({
  key: "k", kind: "sale", appName: "JEMP", paidAt: 0, isRenewal: false, rateType: "percentage", rateAmount: 20,
  usdCents: 138, eurCents: 127, fxRate: 1.08, vatRate: 0, taxNoteKey: "private", isBlocked: false,
  price: 9.99, taxPercentage: 0.1597, storeCommissionPercentage: 0.15, proceedsUsd: 9.99 * (1 - 0.1597 - 0.15), ...o,
}) as StatementItem;

describe("Formate", () => {
  test("Beträge deutsch, mit Vorzeichen, ohne -0", () => {
    expect(formatEurCents(123450)).toBe("1.234,50\u00a0€");
    expect(formatEurCents(-7120)).toBe("−71,20\u00a0€");
    expect(formatUsdCents(-5)).toBe("−0,05\u00a0$");
    expect(formatEurCents(-0)).toBe("0,00\u00a0€");
  });
  test("Tage in Berliner Zeit, Monat, Prozent und Kurs", () => {
    expect(formatDay(Date.UTC(2026, 11, 31, 23, 30))).toBe("01.01.2027");
    expect(formatDay(Date.UTC(2027, 6, 31, 22, 0))).toBe("01.08.2027");
    expect(formatPeriod(2027, 3)).toBe("März 2027");
    expect(formatPercent(0.19 * 100)).toBe("19\u00a0%");
    expect(formatPercent(7.5)).toBe("7,5\u00a0%");
    expect(formatFx(1.08, "2027-03-01")).toBe("1 € = 1,0800 $ (EZB-Referenzkurs vom 01.03.2027)");
  });
});

describe("describeStatement", () => {
  test("Status", () => {
    expect(describeStatement(doc())).toEqual({
      title: "Januar 2027", subtitle: "Gutschrift GS-2027-0001 vom 01.03.2027", status: { tone: "pending", label: "Ausstehend" },
    });
    expect(describeStatement(doc({ status: "paid", paidAt: Date.UTC(2027, 2, 3) })).status?.label).toBe("Bezahlt am 03.03.2027");
    expect(describeStatement(doc({ status: "cancelled" })).status?.label).toBe("Storniert");
    expect(describeStatement(doc({ status: "cancelled", cancelledByNumber: "GS-2027-0002" })).status?.label).toBe("Storniert durch GS-2027-0002");
    expect(describeStatement(doc({ documentType: "commission_statement" })).subtitle).toContain("Provisionsabrechnung");
  });
  test("Storno-Dokument: eigene Zeile mit Nummer des Originals, ohne Status", () => {
    expect(describeStatement(storno)).toEqual({
      title: "Stornierung zu GS-2027-0001", subtitle: "GS-2027-0002 vom 05.03.2027 · Januar 2027", status: null,
    });
    expect(describeStatement({ ...storno, cancelsNumber: undefined }).title).toBe("Stornierung");
  });
});

describe("Hinweis auf neue Dokumente", () => {
  test("eines mit Namen, mehrere als Anzahl, geöffnete zählen nicht", () => {
    expect(newDocumentsText([])).toBeNull();
    expect(newDocumentsText([doc({ openedAt: 1 })])).toBeNull();
    expect(newDocumentsText([doc(), doc({ openedAt: 1 })])).toBe("Neues Dokument: Gutschrift Januar 2027");
    expect(newDocumentsText([doc({ documentType: "commission_statement" })])).toBe("Neues Dokument: Provisionsabrechnung Januar 2027");
    expect(newDocumentsText([storno])).toBe("Neues Dokument: Stornierung zu GS-2027-0001");
    expect(newDocumentsText([storno, doc(), doc()])).toBe("3 neue Dokumente");
  });
});

describe("leeres Postfach", () => {
  test("erster Termin nur bis zum 1. März 2027, Berliner Zeit", () => {
    const march = Date.UTC(2027, 1, 28, 23);
    expect(emptyInboxText(march - 1)).toBe(
      "Die erste Abrechnung gibt es Anfang März 2027 für Januar. Danach rechnen wir jeden Monatsanfang den vorletzten Monat ab, wenn du dort Provision verdient hast.",
    );
    expect(emptyInboxText(march)).toBe("Wir rechnen jeden Monatsanfang den vorletzten Monat ab, wenn du dort Provision verdient hast.");
  });
});

describe("Umsatzsteuer", () => {
  test("Bemessungsgrundlage nur bei mehreren Sätzen, 0 % ohne eigene Zeile", () => {
    const full = { rate: 0.19, netCents: 1200, vatCents: 228 };
    expect(vatLines([full])).toEqual([{ label: "19\u00a0% USt.", vatCents: 228 }]);
    expect(vatLines([full, { rate: 0, netCents: 500, vatCents: 0 }])).toEqual([{ label: "19\u00a0% USt. auf 12,00\u00a0€", vatCents: 228 }]);
    expect(vatLines([{ rate: 0, netCents: 500, vatCents: 0 }])).toEqual([]);
  });
});

describe("PDF im neuen Tab", () => {
  afterEach(() => vi.unstubAllGlobals());
  const tab = () => {
    const t = { closed: false, opener: {}, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() }, close: vi.fn() };
    vi.stubGlobal("window", { open: () => t });
    return t;
  };
  test("lädt die Adresse in den Tab", async () => {
    const t = tab();
    expect(await openInNewTab(async () => "https://example.org/a.pdf")).toBe("opened");
    expect(t.location.replace).toHaveBeenCalledWith("https://example.org/a.pdf");
  });
  test("inzwischen geschlossen: nicht geöffnet", async () => {
    const t = tab();
    expect(await openInNewTab(async () => { t.closed = true; return "https://example.org/a.pdf"; })).toBe("closed");
    expect(t.location.replace).not.toHaveBeenCalled();
  });
});

describe("Zeilen", () => {
  test("Bezeichnung", () => {
    expect(itemLabel(item())).toBe("Verkauf");
    expect(itemLabel(item({ isRenewal: true }))).toBe("Verlängerung");
    expect(itemLabel(item({ kind: "refund", isRenewal: true }))).toBe("Erstattung");
    expect(itemLabel(item({ kind: "blocked" }))).toBe("Gesperrt");
  });
  test("Umsatz minus Abzüge ergibt das Netto", () => {
    expect(itemFigures(item(), "statement")).toEqual({ revenue: 999, tax: -160, fee: -149, deductions: -309, net: 690 });
  });
  test("Vorzeichen bei Erstattung, Sperre, Korrektur und Storno", () => {
    const revenue = (o: Partial<StatementItem>, kind: StatementSummary["kind"] = "statement") => itemFigures(item(o), kind)!.revenue;
    expect(revenue({ kind: "refund" })).toBe(-999);
    expect(revenue({ kind: "blocked" })).toBe(-999);
    expect(revenue({ kind: "reversal" })).toBe(999);
    expect(revenue({ kind: "reversal", usdCents: -138, eurCents: -127 })).toBe(-999);
    expect(revenue({}, "cancellation")).toBe(-999);
    expect(revenue({ kind: "refund" }, "cancellation")).toBe(999);
  });
  test("ohne Aufteilung nur Abzüge gesamt, bei fester Provision nichts", () => {
    expect(itemFigures(item({ taxPercentage: undefined }), "statement")).toMatchObject({ tax: null, fee: null, deductions: -309 });
    // Anteile passen nicht zum Netto: wie im PDF nicht aufteilen
    expect(itemFigures(item({ storeCommissionPercentage: 0.3 }), "statement")).toMatchObject({ tax: null, fee: null });
    expect(itemFigures(item({ rateType: "fixed" }), "statement")).toBeNull();
  });
});
