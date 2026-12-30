import { describe, expect, test } from "vitest";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import {
  accountRows, accountSwitch, blockableKeys, closedText, collectBalances, describeBalance, describeDraft, describeRow, describeRun, firstUncoveredMonth, latestPeriod, mailErrorTexts, maskedText, paidSaleText, periodsUntil, runStatus,
  sameAccount, sortRows, sumPending, warningsFor, type OverviewRow, type Overview, type PayTo,
} from "../../../apps/web/src/lib/admin-payments";
import type { Offset } from "../convex/affiliate_statements/admin";
import type { DraftReason } from "../convex/affiliate_statements/issue";

const at = (iso: string) => Date.parse(iso);
const row = (o: Partial<OverviewRow> = {}) => ({
  _id: "a", kind: "statement", status: "pending", number: "GS-2027-0001", documentType: "credit_note", periodYear: 2027, periodMonth: 1,
  netEurCents: 7120, grossEurCents: 7120, issuedAt: at("2027-03-01T05:00Z"), hasPdf: true, profileId: "p", affiliateName: "Lena",
  isMailReachable: true, hasBlockedLines: false, ...o,
}) as OverviewRow;
const storno = row({ kind: "cancellation", status: "cancelled", number: "GS-2027-0002", cancelsNumber: "GS-2027-0001", grossEurCents: -7120 });

describe("Zeitraum", () => {
  test("vor dem ersten Lauf Januar 2027, danach der vorletzte Monat", () => {
    expect(latestPeriod(at("2026-12-30T10:00Z"))).toEqual({ year: 2027, month: 1 });
    expect(latestPeriod(at("2027-03-01T05:00Z"))).toEqual({ year: 2027, month: 1 });
    expect(latestPeriod(at("2027-04-02T05:00Z"))).toEqual({ year: 2027, month: 2 });
  });
  test("Auswahl: neueste zuerst, über den Jahreswechsel", () => {
    expect(periodsUntil({ year: 2027, month: 2 })).toEqual([{ year: 2027, month: 2 }, { year: 2027, month: 1 }]);
    expect(periodsUntil({ year: 2028, month: 1 })).toHaveLength(13);
  });
  test("Lauf: am 1. um 05:00 UTC, nie vor März 2027", () => {
    expect(describeRun(at("2026-12-30T10:00Z"))).toBe("Der erste Lauf ist am 01.03.2027. Er stellt die Abrechnungen für Januar 2027 aus.");
    expect(describeRun(at("2027-03-01T04:59Z"))).toContain("Der erste Lauf ist am 01.03.2027");
    expect(describeRun(at("2027-03-01T05:00Z"))).toBe("Der nächste Lauf ist am 01.04.2027. Er stellt die Abrechnungen für Februar 2027 aus.");
    expect(describeRun(at("2027-12-15T05:00Z"))).toBe("Der nächste Lauf ist am 01.01.2028. Er stellt die Abrechnungen für November 2027 aus.");
  });
  describe("letzter Lauf", () => {
    const last = (month: number, o: object = {}) => ({ period: { year: 2027, month }, finishedAt: at("2027-03-01T05:02Z"), issued: 3, drafts: 1, failed: 0, ...o });
    test("Text mit Anzahl; Fehler nur, wenn es welche gab", () => {
      expect(runStatus(last(1), at("2027-03-10T10:00Z"))).toEqual({ text: "Letzter Lauf: 1. März für Januar 2027, 3 ausgestellt, 1 Entwurf.", missing: null, failed: 0 });
      expect(runStatus(last(1, { drafts: 0, issued: 0 }), at("2027-03-10T10:00Z")).text).toBe("Letzter Lauf: 1. März für Januar 2027, 0 ausgestellt.");
      expect(runStatus(last(1, { drafts: 2, failed: 1 }), at("2027-03-10T10:00Z"))).toMatchObject({ text: "Letzter Lauf: 1. März für Januar 2027, 3 ausgestellt, 2 Entwürfe, 1 fehlgeschlagen.", failed: 1 });
    });
    test("fehlt nach dem Termin, nie vor März 2027 und erst, wenn der Lauf fertig sein muss", () => {
      const missing = (iso: string, l: ReturnType<typeof last> | null) => runStatus(l, at(iso)).missing;
      for (const early of ["2026-12-30T10:00Z", "2027-01-01T06:00Z", "2027-02-28T23:30Z", "2027-03-01T05:10Z"]) {
        expect(runStatus(null, at(early))).toEqual({ text: null, missing: null, failed: 0 });
      }
      expect(missing("2027-03-01T05:15Z", null)).toBe("Januar 2027");
      expect(missing("2027-03-31T10:00Z", null)).toBe("Januar 2027");
      expect(missing("2027-04-01T05:10Z", last(1))).toBeNull();
      expect(missing("2027-04-01T05:15Z", last(1))).toBe("Februar 2027");
      expect(missing("2027-04-01T05:15Z", last(2))).toBeNull();
      expect(missing("2028-01-01T06:00Z", last(10))).toBe("November 2027");
      expect(missing("2027-04-01T04:00Z", last(2))).toBeNull(); // von Hand vor dem Termin gestartet
    });
  });
  test("Monate ohne Aussteller", () => {
    const issuer = (iso: string) => ({ validFromMs: at(iso) });
    expect(firstUncoveredMonth([])).toBeNull(); // eigener Hinweis
    expect(firstUncoveredMonth([issuer("2026-12-31T23:00Z"), issuer("2027-05-31T22:00Z")])).toBeNull();
    expect(firstUncoveredMonth([issuer("2027-05-31T22:00Z")])).toBe("Juni 2027");
  });
});

describe("Liste", () => {
  test("Offenes zuerst, dann Entwürfe, Bezahltes, Storniertes; darin nach Name und Nummer", () => {
    const rows = [
      row({ _id: "storno" as OverviewRow["_id"], kind: "cancellation", status: "cancelled", affiliateName: "Ben", number: "GS-2027-0008" }),
      row({ _id: "original" as OverviewRow["_id"], status: "cancelled", affiliateName: "Ben", number: "GS-2027-0007" }),
      row({ _id: "bezahlt" as OverviewRow["_id"], status: "paid", affiliateName: "Anna" }),
      row({ _id: "entwurf" as OverviewRow["_id"], status: "draft", affiliateName: "Anna", number: undefined }),
      row({ _id: "zoe" as OverviewRow["_id"], affiliateName: "Zoe" }),
      row({ _id: "oezlem" as OverviewRow["_id"], affiliateName: "Özlem" }),
    ];
    expect(sortRows(rows).map((r) => r._id)).toEqual(["oezlem", "zoe", "entwurf", "bezahlt", "original", "storno"]);
    expect(rows[0]!._id).toBe("storno"); // Eingabe bleibt unverändert
  });
  test("Konto nur gekürzt", () => {
    expect(maskedText({ method: "iban", last4: "3000" })).toBe("IBAN endet auf 3000");
    expect(maskedText({ method: "paypal", maskedEmail: "c•••@example.org" })).toBe("PayPal c•••@example.org");
  });
});

describe("Zeile", () => {
  test("Status je Art: zuerst kind", () => {
    expect(describeRow(row())).toEqual({ subtitle: "Januar 2027 · Gutschrift GS-2027-0001", status: { tone: "pending", label: "Ausstehend" }, payable: true });
    expect(describeRow(row({ status: "paid", paidAt: at("2027-03-03T10:00Z") }))).toMatchObject({ status: { label: "Bezahlt am 03.03.2027" }, payable: false });
    expect(describeRow(row({ status: "cancelled", cancelledByNumber: "GS-2027-0002" }))).toMatchObject({ status: { label: "Storniert durch GS-2027-0002" }, payable: false });
    expect(describeRow(storno)).toEqual({ subtitle: "Januar 2027 · Stornierung zu GS-2027-0001", status: { tone: "cancelled", label: "Storno-Dokument GS-2027-0002" }, payable: false });
    // Auch mit falschem Status nie bezahlbar
    expect(describeRow({ ...storno, status: "pending" }).payable).toBe(false);
    expect(describeRow(row({ status: "draft", number: undefined, documentType: undefined, draftReason: "no_issuer" }))).toEqual({
      subtitle: "Januar 2027 · Entwurf", status: { tone: "draft", label: "Kein Aussteller" }, payable: false,
    });
  });
  test("jeder Entwurfsgrund hat Bezeichnung, Erklärung und nächsten Schritt; unbekannte auch", () => {
    const reasons: Record<DraftReason, string> = {
      no_issuer: "Kein Aussteller", billing_incomplete: "Daten fehlen", app_missing: "App fehlt", unprintable_characters: "Zeichen nicht druckbar",
      issuer_rule_missing: "Steuerregel fehlt", eu_without_vat_id: "USt-IdNr. klären", invalid_country: "Land prüfen",
    };
    for (const [reason, label] of Object.entries(reasons)) expect(describeDraft(reason).label).toBe(label);
    for (const reason of [...Object.keys(reasons), "neu", "toString", undefined]) {
      const { label, why, next } = describeDraft(reason);
      for (const text of [label, why, next]) expect(text.length).toBeGreaterThan(5);
    }
    expect(describeDraft("toString").label).toBe("Grund unbekannt");
  });
  const owed = { openBalanceEurCents: -1142, hasBlockedLines: false, hasRefundedLines: false, offsetLater: "full" as Offset };
  const issuer = (offset: Offset, name: string | null = null) => ({ name, offset });
  const AMOUNT = "−11,42\u00a0€ offen";
  const FULL = "Wird mit weiteren Provisionen verrechnet, du musst nichts tun.";
  const PARTIAL = "Wird mit den noch offenen Verkäufen verrechnet. Was danach übrig bleibt, musst du selbst klären.";
  const STUCK = "Kann nicht mehr automatisch verrechnet werden. Bitte klär es direkt mit dem Affiliate.";
  const NOTE = "Eine Einigung wird hier nicht vermerkt. Kommt später doch noch Provision dazu, wird das Minus trotzdem verrechnet.";
  test("Hinweise vor dem Bezahlen: Minusbetrag, gesperrte und erstattete Sales", () => {
    const none = { ...owed, openBalanceEurCents: undefined, balanceIssuers: [], hasBlockedLines: true, hasRefundedLines: true };
    expect(warningsFor({ ...none, hasBlockedLines: false, hasRefundedLines: false })).toEqual([]);
    const all = warningsFor({ ...none, ...owed, balanceIssuers: [issuer("full")], hasBlockedLines: true, hasRefundedLines: true });
    expect(all.map((w) => w.title)).toEqual([`${AMOUNT}, wird verrechnet`, "Enthält einen gesperrten Sale", "Enthält einen erstatteten Sale"]);
    const texts = (offsetLater: Offset) => warningsFor({ ...none, offsetLater }).map((w) => w.text);
    for (const text of texts("full")) expect(text).toContain("wird der Betrag später verrechnet.");
    for (const text of texts("partial")) expect(text).toContain("mit den noch offenen Verkäufen verrechnet. Was danach übrig bleibt, musst du selbst klären.");
    for (const text of texts("none")) {
      expect(text).not.toMatch(/später verrechnet|offenen Verkäufen/);
      expect(text).toContain("direkt mit dem Affiliate");
      expect(text).toContain(NOTE);
    }
    expect(warningsFor({ ...none, ...owed, balanceIssuers: [issuer("none")] })[0].text).toContain(STUCK);
  });
  test("Minusbetrag: ganz, zum Teil und nicht verrechenbar; bei mehreren Ausstellern je Name", () => {
    const describe = (...balanceIssuers: ReturnType<typeof issuer>[]) => describeBalance({ openBalanceEurCents: -1142, balanceIssuers });
    for (const b of [describe(), describe(issuer("full"))]) expect(b).toEqual({ short: `${AMOUNT}, wird verrechnet`, text: FULL, todo: false });
    expect(describe(issuer("partial"))).toEqual({ short: `${AMOUNT}, wird teils verrechnet`, text: PARTIAL, todo: true });
    expect(describe(issuer("none"))).toEqual({ short: `${AMOUNT}, bitte klären`, text: `${STUCK} ${NOTE}`, todo: true });
    expect(describe(issuer("none", "Alt")).text).toBe(`Alt: ${STUCK} ${NOTE}`);
    expect(describe(issuer("none", "Alt"), issuer("full", "Neu"))).toEqual({ short: `${AMOUNT}, bitte klären`, text: `Alt: ${STUCK} ${NOTE} Neu: ${FULL}`, todo: true });
  });
  test("bezahlter Sale wird gesperrt: gleiche Regel", () => {
    expect(paidSaleText("full")).toBe("Er wird mit weiteren Provisionen verrechnet.");
    expect(paidSaleText("partial")).toBe("Er wird mit den noch offenen Verkäufen verrechnet. Was danach übrig bleibt, musst du selbst klären.");
    expect(paidSaleText("none")).toBe(`Er kann nicht mehr automatisch verrechnet werden. Bitte klär ihn direkt mit dem Affiliate. ${NOTE}`);
  });
});

describe("Kontowechsel nach dem Ausstellen", () => {
  const issuedAt = at("2027-03-01T05:00Z");
  const paypal = (maskedEmail: string) => ({ method: "paypal" as const, maskedEmail });
  const payTo = (o: object) => ({ account: { payoutMethod: "paypal" }, billingUpdatedAt: 1, masked: paypal("l•••@example.org"), ...o }) as PayTo;
  test("zählt ab dem Ausstellen, auch wenn beide Konten gekürzt gleich aussehen", () => {
    const s = { issuedAt, payout: paypal("l•••@example.org") };
    expect(accountSwitch({ ...s, payTo: null })).toBeNull();
    expect(accountSwitch({ ...s, payTo: payTo({}) })).toBeNull();
    expect(accountSwitch({ ...s, payTo: payTo({ accountChangedAt: issuedAt }) })).toBeNull();
    expect(accountSwitch({ ...s, payTo: payTo({ accountChangedAt: issuedAt + 1 }) })).toEqual({ day: "01.03.2027", old: "PayPal l•••@example.org", current: "PayPal l•••@example.org" });
  });
  test("ohne gespeicherten Zeitpunkt zählt der Vergleich mit dem Dokument, bei PayPal samt Anfang der Adresse", () => {
    const s = { issuedAt, payout: paypal("c•••@example.org") };
    expect(accountSwitch({ ...s, payTo: payTo({}) })).toEqual({ day: null, old: "PayPal c•••@example.org", current: "PayPal l•••@example.org" });
    expect(accountSwitch({ ...s, payout: { method: "iban", last4: "3000" }, payTo: payTo({}) })).toMatchObject({ old: "IBAN endet auf 3000" });
  });
});

describe("Inzwischen erledigt", () => {
  const change = (status: "paid" | "pending" | "cancelled", byName: string | null) => ({ status, at: at("2027-03-02T09:05Z"), byName });
  test("sagt, wer es wann war, und warnt vor doppeltem Geld", () => {
    expect(closedText([change("paid", "Mia"), change("pending", "Mia"), change("paid", "Leo")])).toEqual({
      title: "Schon als bezahlt markiert",
      text: "Leo hat diese Abrechnung am 02.03.2027 um 10:05 Uhr als bezahlt markiert. Hast du auch überwiesen, ist das Geld doppelt raus.",
    });
    expect(closedText([change("cancelled", "Leo")])).toEqual({
      title: "Schon storniert",
      text: "Leo hat diese Abrechnung am 02.03.2027 um 10:05 Uhr storniert. Hast du schon überwiesen, klär es direkt mit dem Affiliate.",
    });
    expect(closedText([change("paid", null)]).text).toMatch(/^Diese Abrechnung wurde am 02\.03\.2027 um 10:05 Uhr als bezahlt markiert\./);
    expect(closedText([]).title).toBe("Nicht mehr offen");
  });
});

describe("Summen", () => {
  test("nur ausstehende Abrechnungen, keine Entwürfe und Stornos", () => {
    expect(sumPending([row(), row({ grossEurCents: 5 }), row({ status: "draft" }), row({ status: "paid" }), storno, { ...storno, status: "pending" }])).toEqual({ count: 2, eurCents: 7125 });
    expect(sumPending([])).toEqual({ count: 0, eurCents: 0 });
  });
  test("Minusbeträge: je Affiliate einmal, aus Zeilen und Liste", () => {
    const overview = {
      documents: [row({ openBalanceEurCents: -50 }), row({ openBalanceEurCents: -50, status: "draft" }), row({ profileId: "q" as never })],
      openBalances: [{ profileId: "t", affiliateName: "Tom", openBalanceEurCents: -1359 }],
    } as unknown as Overview;
    expect(collectBalances(overview).map((b) => [b.affiliateName, b.openBalanceEurCents])).toEqual([["Lena", -50], ["Tom", -1359]]);
  });
});

describe("Konto", () => {
  const iban = { payoutMethod: "iban" as const, accountHolder: "Lena Muster", iban: "DE89370400440532013000" };
  test("Zeilen zum Kopieren: IBAN lesbar, kopiert ohne Leerzeichen", () => {
    expect(accountRows(iban)).toEqual([
      { label: "Kontoinhaber", text: "Lena Muster", copy: "Lena Muster" },
      { label: "IBAN", text: "DE89 3704 0044 0532 0130 00", copy: "DE89370400440532013000" },
    ]);
    expect(accountRows({ ...iban, bic: "COBADEFFXXX" })[2]).toEqual({ label: "BIC", text: "COBADEFFXXX", copy: "COBADEFFXXX" });
    expect(accountRows({ payoutMethod: "paypal", paypalEmail: "lena@example.org" })).toEqual([{ label: "PayPal", text: "lena@example.org", copy: "lena@example.org" }]);
  });
  test("gleiches Konto: jede sichtbare Angabe zählt", () => {
    expect(sameAccount(iban, { ...iban })).toBe(true);
    expect(sameAccount(iban, { ...iban, accountHolder: "Tom" })).toBe(false);
    expect(sameAccount(iban, { ...iban, bic: "COBADEFFXXX" })).toBe(false);
    expect(sameAccount(iban, { payoutMethod: "paypal", paypalEmail: "a@example.org" })).toBe(false);
  });
});

test("Sperren: je Zahlung nur an der ersten Zeile", () => {
  const item = (key: string, paymentId: string) => ({ key, paymentId }) as never;
  expect([...blockableKeys([item("1", "a"), item("2", "a"), item("3", "b")])]).toEqual(["1", "3"]);
});

test("E-Mail-Fehler: Art und Grund lesbar, auch bei unbekanntem Code", () => {
  expect(mailErrorTexts([{ what: "issued", code: "rejected" }, { what: "paid", code: "not_configured" }, { what: "cancelled", code: "neu" }])).toEqual([
    "Die E-Mail zur Abrechnung kam nicht raus. Der Mailserver hat sie abgelehnt. Prüf unten die Adresse.",
    "Die E-Mail zur Auszahlung kam nicht raus. Auf dem Server fehlen die Zugangsdaten für den Versand.",
    "Die E-Mail zum Storno kam nicht raus. Der Grund ist unbekannt.",
  ]);
});
