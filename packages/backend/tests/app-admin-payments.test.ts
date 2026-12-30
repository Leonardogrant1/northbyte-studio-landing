import { describe, expect, test } from "vitest";
// Payments für Admins: Die App hat eine kleinere Kopie der Web-Logik. Dieser Test hält beide gleich.
import * as app from "../../../apps/mobile/src/lib/adminPayments";
import { isAdminPaymentsUrl, isPaymentsUrl } from "../../../apps/mobile/src/lib/paymentsUrl";
import * as web from "../../../apps/web/src/lib/admin-payments";

const at = (iso: string) => Date.parse(iso);
const row = (o: Partial<app.PaymentRow> = {}) => ({
  _id: "a", kind: "statement", status: "pending", number: "GS-2027-0001", documentType: "credit_note", periodYear: 2027, periodMonth: 1,
  netEurCents: 7120, grossEurCents: 7120, issuedAt: at("2027-03-01T05:00Z"), hasPdf: true, affiliateName: "Lena", ...o,
}) as app.PaymentRow;
const storno = row({ kind: "cancellation", status: "cancelled", number: "GS-2027-0002", cancelsNumber: "GS-2027-0001", grossEurCents: -7120 });
const iban = { payoutMethod: "iban" as const, accountHolder: "Lena Muster", iban: "DE89370400440532013000", bic: "COBADEFFXXX", paypalEmail: undefined };
const paypal = { payoutMethod: "paypal" as const, accountHolder: undefined, iban: undefined, bic: undefined, paypalEmail: "lena@example.com" };
const payTo = (o: object = {}) => ({ account: iban, masked: { method: "iban", last4: "3000" }, billingUpdatedAt: 1, accountChangedAt: undefined, ...o }) as app.PayTo;
const statement = (o: object = {}) => ({ issuedAt: at("2027-03-01T05:00Z"), payout: { method: "iban", last4: "3000" }, payTo: payTo(), ...o }) as app.AdminStatement;

describe("Monate", () => {
  test("neuester Monat wie im Web", () => {
    for (let ms = at("2026-12-30T12:00Z"); ms < at("2029-04-01T00:00Z"); ms += 86_400_000) expect(app.latestPeriod(ms)).toEqual(web.latestPeriod(ms));
    expect(app.latestPeriod(at("2027-03-31T23:00Z"))).toEqual({ year: 2027, month: 2 });
  });
  test("blättern über den Jahreswechsel, nicht vor Januar 2027 und nicht über den neuesten hinaus", () => {
    const latest = { year: 2028, month: 1 };
    expect(app.shiftPeriod({ year: 2027, month: 12 }, 1, latest)).toEqual(latest);
    expect(app.shiftPeriod(latest, -1, latest)).toEqual({ year: 2027, month: 12 });
    expect(app.shiftPeriod(latest, 1, latest)).toBeNull();
    expect(app.shiftPeriod({ year: 2027, month: 1 }, -1, latest)).toBeNull();
  });
});

describe("Liste", () => {
  const rows = [
    row({ status: "paid", affiliateName: "Anna" }), storno, row({ status: "draft", affiliateName: "Ben", number: undefined }),
    row({ affiliateName: "Zoe", grossEurCents: 100 }), row({ affiliateName: "Lena" }),
  ];
  test("Summe und Reihenfolge wie im Web: nur Ausstehendes zählt", () => {
    expect(app.sumPending(rows)).toEqual({ count: 2, eurCents: 7220 });
    expect(app.sumPending(rows)).toEqual(web.sumPending(rows));
    expect(app.sortRows(rows)).toEqual(web.sortRows(rows));
  });
  test("bezahlen lässt sich nur eine ausstehende Abrechnung, nie ein Storno", () => {
    expect(rows.map(app.isPayable)).toEqual([false, false, false, true, true]);
    expect(app.isPayable(row({ kind: "cancellation", status: "pending" }))).toBe(false);
  });
  test("Unterzeile und Status", () => {
    expect(app.describePayment(row(), "de")).toEqual({ subtitle: "Januar 2027 · GS-2027-0001", tone: "pending", label: "Ausstehend" });
    expect(app.describePayment(row({ status: "draft", number: undefined }), "de")).toEqual({ subtitle: "Januar 2027", tone: "draft", label: "Entwurf, noch nicht ausgestellt" });
    expect(app.describePayment(storno, "de")).toMatchObject({ tone: "cancelled", label: "Storno-Dokument" });
    expect(app.describePayment(row({ status: "paid", paidAt: at("2027-03-02T10:00Z") }), "en").label).toBe("Paid on 02 Mar 2027");
  });
  test("jeder bekannte Entwurfsgrund hat einen eigenen Text, unbekannte einen allgemeinen", () => {
    const reasons = ["no_issuer", "billing_incomplete", "app_missing", "unprintable_characters", "issuer_rule_missing", "eu_without_vat_id", "invalid_country"];
    for (const language of ["de", "en"] as const) expect(new Set([...reasons, "neu"].map((r) => app.draftText(r, language))).size).toBe(8);
    expect(app.draftText(undefined, "de")).toBe(app.draftText("neu", "de"));
  });
});

describe("Konto", () => {
  test("Angaben wie im Web; kopiert wird die IBAN ohne Leerzeichen und der Betrag mit Komma", () => {
    for (const account of [iban, paypal]) expect(app.accountRows(account, "de")).toEqual(web.accountRows(account));
    const rows = app.transferRows({ grossEurCents: 123_450, number: "GS-2027-0001" }, iban, "en");
    expect(rows.map((r) => r.copy)).toEqual(["Lena Muster", "DE89370400440532013000", "COBADEFFXXX", "1234,50", "GS-2027-0001"]);
  });
  test("Kontowechsel seit dem Ausstellen wie im Web", () => {
    const cases = [
      statement(), statement({ payTo: null }), statement({ payout: undefined }),
      statement({ payTo: payTo({ masked: { method: "iban", last4: "9999" } }) }),
      statement({ payTo: payTo({ accountChangedAt: at("2027-03-02T10:00Z") }) }),
      statement({ payTo: payTo({ accountChangedAt: at("2027-02-02T10:00Z") }) }),
    ];
    for (const s of cases) expect(app.accountSwitch(s, "de")).toEqual(web.accountSwitch(s));
    expect(cases.map((s) => app.accountSwitch(s, "de") !== null)).toEqual([false, false, false, true, true, false]);
  });
  test("ein neues Konto muss bestätigt werden, und die Bestätigung gilt nur für genau diesen Stand", () => {
    expect(app.needsConfirmation(statement(), 1, null)).toBe(false);
    // geändert, während der Bildschirm offen ist
    const changed = statement({ payTo: payTo({ billingUpdatedAt: 2 }) });
    expect(app.needsConfirmation(changed, 1, null)).toBe(true);
    expect(app.needsConfirmation(changed, 1, 1)).toBe(true);
    expect(app.needsConfirmation(changed, 1, 2)).toBe(false);
    // schon vor dem Öffnen gewechselt
    const switched = statement({ payTo: payTo({ accountChangedAt: at("2027-03-02T10:00Z") }) });
    expect(app.needsConfirmation(switched, 1, null)).toBe(true);
    expect(app.needsConfirmation(switched, 1, 1)).toBe(false);
  });
  test("Warnungen in denselben Fällen wie im Web", () => {
    const none = { openBalanceEurCents: undefined, balanceIssuers: [], hasBlockedLines: false, hasRefundedLines: false, offsetLater: "full" as const };
    for (const o of [{}, { openBalanceEurCents: -500 }, { hasBlockedLines: true }, { hasRefundedLines: true }, { openBalanceEurCents: -500, hasBlockedLines: true, hasRefundedLines: true }]) {
      expect(app.warningsFor({ ...none, ...o }, "de")).toHaveLength(web.warningsFor({ ...none, ...o }).length);
    }
  });
});

test("Pushes öffnen nur die eigenen Bildschirme", () => {
  for (const url of ["/payments", "/payment/j57abc123DEF"]) {
    expect(isAdminPaymentsUrl(url)).toBe(true);
    expect(isPaymentsUrl(url)).toBe(false);
  }
  for (const url of ["/", "/payment", "/payment/", "/payment/a/b", "/payments/x", "/payout/a", "https://evil.example/payments", "//evil.example/payment/a"]) expect(isAdminPaymentsUrl(url)).toBe(false);
});
