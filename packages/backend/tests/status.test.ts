import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { api, internal } from "../convex/_generated/api";
import { Doc, Id } from "../convex/_generated/dataModel";
import { BillingInput } from "../convex/affiliate_billing/validate";
import { type Offset, settlePayment } from "../convex/affiliate_statements/admin";
import { duePeriod } from "../convex/affiliate_statements/period";
import schema from "../convex/schema";
import { modules, useConvexTestEnv } from "./helpers";

// Das geplante PDF ist hier nicht Thema (siehe pdf-generate.test.ts); echtes Rendern würde an den angehaltenen Timern hängen
vi.mock("../convex/affiliate_statements/render", async (original) => ({
  ...(await original<typeof import("../convex/affiliate_statements/render")>()),
  renderStatement: async () => new Uint8Array([1]),
}));

useConvexTestEnv();

const at = (iso: string) => Date.parse(iso);
const RUN_MAR = at("2027-03-01T05:00Z");
const RUN_APR = at("2027-04-01T05:00Z");
const JAN_SALE = at("2027-01-10T10:00Z");
const FEB_SALE = at("2027-02-10T10:00Z");
const JAN_START = at("2026-12-31T23:00Z");

const IBAN = "DE89370400440532013000";
const NEW_IBAN = "AT611904300234573201";
const billing: BillingInput = {
  name: "Lena Muster", street: "Weg 1", zip: "10115", city: "Berlin", country: "DE",
  taxStatus: "regular", taxNumber: "12/345/67890", payoutMethod: "iban", accountHolder: "Lena Muster", iban: IBAN,
};
const issuer = {
  name: "NorthByte", street: "Allee 2", zip: "20095", city: "Hamburg", country: "DE",
  taxNumber: "11/222/33333", numberPrefix: "GS", validFromMs: JAN_START,
};
const ecbXml = `<Cube><Cube time='2027-02-26'><Cube currency='USD' rate='1.25'/></Cube></Cube>`;

const adminApi = api.affiliate_statements.admin;
const mineApi = api.affiliate_statements.mine;
const run = internal.affiliate_statements.run;

let now: { mockReturnValue(ms: number): unknown };
const fetchMock = vi.fn();
beforeEach(() => {
  now = vi.spyOn(Date, "now").mockReturnValue(RUN_MAR);
  fetchMock.mockReset().mockImplementation(async () => new Response(ecbXml));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Preis 102, 70 % nach Gebühr, 20 % Provision = 14,28 USD = 11,42 EUR netto, 13,59 EUR brutto (Kurs 1,25)
async function setup(opts: { billing?: boolean; issuer?: boolean } = {}) {
  const t = convexTest({ schema, modules });
  const ids = await t.run(async (ctx) => {
    const user = (clerkId: string, type: Doc<"users">["type"], name?: string) =>
      ctx.db.insert("users", { clerkId, type, name, createdAt: 1, updatedAt: 1 });
    const admin = await user("admin", "admin", "Leo");
    await user("support", "support");
    await user("creator", "creator");
    const owner = await user("owner", "affiliate", "Lena");
    const other = await user("other", "affiliate", "Tom");
    const base = { commissionType: "percentage" as const, commissionAmount: 20, isActive: true };
    const profileId = await ctx.db.insert("affiliate_profiles", { ...base, userId: owner, affiliateCode: "A" });
    const otherProfileId = await ctx.db.insert("affiliate_profiles", { ...base, userId: other, affiliateCode: "B" });
    const appId = await ctx.db.insert("apps", { name: "Testapp", tagline: "", slug: "app", description: "", status: "live" });
    if (opts.issuer !== false) await ctx.db.insert("billing_issuer", issuer);
    if (opts.billing !== false) {
      await ctx.db.insert("affiliate_billing", { affiliateId: profileId, ...billing, consentAt: 1, updatedAt: 1 });
      await ctx.db.insert("affiliate_billing", { affiliateId: otherProfileId, ...billing, consentAt: 1, updatedAt: 1 });
    }
    return { admin, owner, profileId, otherProfileId, appId };
  });
  const as = (subject: string) => t.withIdentity({ subject });
  const addSale = (convertedAt = JAN_SALE, patch: Partial<Doc<"affiliate_referral">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("affiliate_referral", {
        affiliateId: ids.profileId, appId: ids.appId, status: "converted", hasConverted: true, convertedAt, price: 102,
        takehomePercentage: 0.7, commissionType: "percentage", commissionAmount: 20, createdAt: 1, ...patch,
      }));
  const addRenewal = async (createdAt: number) => {
    const referralId = await addSale(1, { hasConverted: undefined, convertedAt: undefined });
    return await t.run((ctx) =>
      ctx.db.insert("affiliate_renewal", {
        referralId, affiliateId: ids.profileId, appId: ids.appId, transactionId: `tx-${createdAt}`, commissionable: true, price: 102,
        takehomePercentage: 0.7, commissionType: "percentage", commissionAmount: 20, createdAt,
      }));
  };
  const patchRow = (id: Id<any>, patch: object) => t.run((ctx) => ctx.db.patch(id, patch as any));
  const patchBilling = (patch: Partial<Doc<"affiliate_billing">>) =>
    t.run(async (ctx) => {
      const row = await ctx.db.query("affiliate_billing").withIndex("by_affiliate", (q) => q.eq("affiliateId", ids.profileId)).unique();
      await ctx.db.patch(row!._id, patch);
    });
  const refund = (id: Id<"affiliate_referral">) => patchRow(id, { hasConverted: false, refundedAt: 5, status: "refunded" });
  const issue = (ms = RUN_MAR, profileId = ids.profileId) => {
    now.mockReturnValue(ms);
    const { year, month, endMs } = duePeriod(ms);
    return t.mutation(internal.affiliate_statements.issue.issueForProfile, { profileId, endMs, year, month, fxRate: 1.25, fxDate: "2027-02-26" });
  };
  const statements = () => t.run((ctx) => ctx.db.query("affiliate_statement").collect());
  const get = async (id: Id<"affiliate_statement">) => (await t.run((ctx) => ctx.db.get(id)))!;
  const itemsOf = (id: Id<"affiliate_statement">) =>
    t.run((ctx) => ctx.db.query("affiliate_statement_item").withIndex("by_statement", (q) => q.eq("statementId", id)).collect());
  /** Wartende Aufrufe, ohne PDFs und Benachrichtigungen (siehe statement-notifications.test.ts). */
  const jobs = async () =>
    (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect()))
      .filter((j) => j.state.kind === "pending" && !/(pdf(\.js)?:generate|dispatch(\.js)?:notify|mail(\.js)?:send)$/.test(j.name));
  /** Führt sofort Geplantes aus, z.B. die neue Abrechnung nach einem Storno. */
  const flush = async () => {
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
  };
  /** Verkauf anlegen, ausstellen, Id der Abrechnung liefern. */
  const issued = async (ms = RUN_MAR) => (await issue(ms)).issued[0];
  /** Mit dem heutigen Stand der Abrechnungsdaten, wie ihn admin.get liefert. */
  const markPaid = async (statementId: Id<"affiliate_statement">, reference?: string) => {
    const row = await t.run((ctx) => ctx.db.query("affiliate_billing").withIndex("by_affiliate", (q) => q.eq("affiliateId", ids.profileId)).unique());
    return await as("admin").mutation(adminApi.markPaid, { statementId, reference, billingUpdatedAt: row?.updatedAt ?? 0 });
  };
  const markUnpaid = (statementId: Id<"affiliate_statement">) => as("admin").mutation(adminApi.markUnpaid, { statementId });
  const cancel = (statementId: Id<"affiliate_statement">) => as("admin").mutation(adminApi.cancel, { statementId });
  const block = (paymentId: Id<"affiliate_referral"> | Id<"affiliate_renewal">, reason?: string) =>
    as("admin").mutation(adminApi.setBlocked, { paymentId, blocked: true, reason });
  const unblock = (paymentId: Id<"affiliate_referral"> | Id<"affiliate_renewal">) =>
    as("admin").mutation(adminApi.setBlocked, { paymentId, blocked: false });
  return {
    t, ...ids, as, addSale, addRenewal, patchRow, patchBilling, refund, issue, issued, statements, get, itemsOf, jobs, flush,
    markPaid, markUnpaid, cancel, block, unblock,
  };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** Text der Ablehnung; schlägt fehl, wenn es kein ConvexError mit Text ist. */
async function refusal(p: Promise<unknown>): Promise<string> {
  const e = await p.then(() => { throw new Error("nicht abgelehnt"); }, (err) => err);
  expect(e).toBeInstanceOf(ConvexError);
  expect(e.data).toBeTypeOf("string");
  return e.data;
}

/** Summe aller gültigen Zeilen (ausgestellt, nicht storniert) in EUR-Cent. */
async function validSum(s: Setup) {
  const valid = (await s.statements()).filter((x) => x.kind === "statement" && (x.status === "pending" || x.status === "paid"));
  const lines = await Promise.all(valid.map((x) => s.itemsOf(x._id)));
  return lines.flat().reduce((sum, l) => sum + l.eurCents, 0);
}

describe("Zugriff", () => {
  test("Admin-Funktionen: Support, Creator, Affiliates und Ausgeloggte bekommen einen Fehler, nichts ändert sich", async () => {
    const s = await setup();
    const paymentId = await s.addSale();
    const statementId = await s.issued();
    const before = await s.statements();
    for (const who of ["support", "creator", "owner", "other", null]) {
      const c = who ? s.as(who) : s.t;
      const calls = [
        () => c.query(adminApi.list, { year: 2027, month: 1 }),
        () => c.query(adminApi.listOpen, {}),
        () => c.query(adminApi.listBlocked, {}),
        () => c.query(adminApi.get, { statementId }),
        () => c.query(adminApi.lastRun, {}),
        () => c.mutation(adminApi.rerun, {}),
        () => c.mutation(adminApi.resendMail, { statementId }),
        () => c.mutation(adminApi.retryPdf, { statementId }),
        () => c.mutation(adminApi.remind, { profileId: s.profileId }),
        () => c.mutation(adminApi.markPaid, { statementId, billingUpdatedAt: 1 }),
        () => c.mutation(adminApi.markUnpaid, { statementId }),
        () => c.mutation(adminApi.cancel, { statementId }),
        () => c.mutation(adminApi.setBlocked, { paymentId, blocked: true, reason: "x" }),
      ];
      for (const call of calls) await expect(call()).rejects.toThrow(who ? "Unauthorized" : "Unauthenticated");
    }
    expect(await s.statements()).toEqual(before);
    expect(await s.jobs()).toEqual([]);
  });

  test("eigene Funktionen: nur der Eigentümer; PDF-Link auch für Admins", async () => {
    const s = await setup();
    await s.addSale();
    const statementId = await s.issued();
    const pdf = await s.t.run((ctx) => ctx.storage.store(new Blob(["pdf"])));
    await s.patchRow(statementId, { pdfStorageId: pdf });

    for (const who of ["support", "creator", "other", "admin", null]) {
      const c = who ? s.as(who) : s.t;
      expect(await c.query(mineApi.get, { statementId })).toBeNull();
      expect(await c.query(mineApi.list, {})).toEqual(who === "other" ? { preparing: [], documents: [] } : null);
      expect(await refusal(c.mutation(mineApi.markOpened, { statementId }))).toBe("Abrechnung nicht gefunden.");
      const url = await c.query(mineApi.getPdfUrl, { statementId });
      if (who === "admin") expect(url).toBeTypeOf("string");
      else expect(url).toBeNull();
    }
    expect(await s.get(statementId)).not.toHaveProperty("openedAt");
    expect(await s.as("owner").query(mineApi.get, { statementId })).toMatchObject({ _id: statementId, hasPdf: true });
    expect(await s.as("owner").query(mineApi.getPdfUrl, { statementId })).toBeTypeOf("string");
  });
});

describe("Statuswechsel", () => {
  test("pending → paid → pending, mit wer und wann; Inhalt bleibt unverändert", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issued();
    const before = await s.get(id);
    const lines = await s.itemsOf(id);

    now.mockReturnValue(RUN_MAR + 1000);
    await s.markPaid(id, "  SEPA 42 ");
    const account = { payoutMethod: "iban", accountHolder: "Lena Muster", iban: IBAN };
    const paid = await s.get(id);
    expect(paid).toEqual({
      ...before, status: "paid", paidAt: RUN_MAR + 1000, paidMethod: "manual", paidReference: "SEPA 42",
      paidAccount: account, paidTo: { method: "iban", last4: "3000" },
      statusLog: [{ status: "paid", at: RUN_MAR + 1000, by: s.admin, reference: "SEPA 42", account: { method: "iban", last4: "3000" } }],
    });
    now.mockReturnValue(RUN_MAR + 2000);
    await s.markUnpaid(id);
    expect(await s.get(id)).toEqual({
      ...before,
      statusLog: [
        { status: "paid", at: RUN_MAR + 1000, by: s.admin, reference: "SEPA 42", account: { method: "iban", last4: "3000" } },
        { status: "pending", at: RUN_MAR + 2000, by: s.admin },
      ],
    });
    // Die zurückgenommene Zahlung bleibt für den Admin nachvollziehbar, ohne volles Konto
    expect((await s.as("admin").query(adminApi.get, { statementId: id }))!.statusLog[0]).toEqual({
      status: "paid", at: RUN_MAR + 1000, byName: "Leo", reference: "SEPA 42", account: { method: "iban", last4: "3000" },
    });
    expect(await s.itemsOf(id)).toEqual(lines);
    await s.markPaid(id, "   ");
    expect(await s.get(id)).not.toHaveProperty("paidReference");
  });

  test("markPaid nimmt das aktuelle Konto, die Kopie auf der Abrechnung bleibt", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issued();
    await s.patchBilling({ iban: NEW_IBAN, bic: "BKAUATWW" });
    await s.markPaid(id);
    expect(await s.get(id)).toMatchObject({
      paidAccount: { iban: NEW_IBAN, bic: "BKAUATWW" }, paidTo: { method: "iban", last4: "3201" }, payout: { last4: "3000" },
    });
  });

  test("ohne gültige Abrechnungsdaten nicht bezahlbar, Meldung ohne Daten", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issued();
    await s.patchBilling({ iban: "DE00123" });
    const text = await refusal(s.markPaid(id));
    expect(text).toContain("gültige Abrechnungsdaten");
    expect(text).not.toContain("DE00");
    await s.t.run(async (ctx) => { for (const b of await ctx.db.query("affiliate_billing").collect()) await ctx.db.delete(b._id); });
    expect(await refusal(s.markPaid(id))).toContain("gültige Abrechnungsdaten");
    expect((await s.get(id)).status).toBe("pending");
  });

  test("verbotene Wechsel werfen und ändern nichts", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issued();
    expect(await refusal(s.markUnpaid(id))).toBeTruthy();

    await s.markPaid(id);
    expect(await refusal(s.cancel(id))).toBeTruthy();
    expect(await refusal(s.markPaid(id))).toBeTruthy();
    await s.markUnpaid(id);
    await s.cancel(id);
    const all = await s.statements();
    const storno = all.find((x) => x.kind === "cancellation")!;
    for (const target of [id, storno._id]) {
      for (const action of [s.markPaid, s.markUnpaid, s.cancel]) expect(await refusal(action(target))).toBeTruthy();
    }
    expect(await s.statements()).toEqual(all);
  });

  test("Entwurf: weder bezahlen, zurücksetzen, stornieren noch PDF", async () => {
    const s = await setup({ billing: false });
    await s.addSale();
    await s.issue();
    const [draft] = await s.statements();
    expect(draft.status).toBe("draft");
    for (const action of [s.markPaid, s.markUnpaid, s.cancel]) expect(await refusal(action(draft._id))).toContain("Entwurf");
    expect(await refusal(s.as("admin").mutation(adminApi.retryPdf, { statementId: draft._id }))).toContain("Entwurf");
    expect(await s.statements()).toEqual([draft]);
  });

  test("gelöschte Abrechnung: lesbare Meldung, Abfragen null", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issued();
    await s.t.run((ctx) => ctx.db.delete(id));
    for (const action of [s.markPaid, s.markUnpaid, s.cancel]) expect(await refusal(action(id))).toBe("Abrechnung nicht gefunden.");
    expect(await s.as("admin").query(adminApi.get, { statementId: id })).toBeNull();
    expect(await s.as("owner").query(mineApi.get, { statementId: id })).toBeNull();
    expect(await s.as("admin").query(mineApi.getPdfUrl, { statementId: id })).toBeNull();
  });
});

describe("Storno", () => {
  test("eigenes Dokument mit nächster Nummer und negierten Zeilen, danach neue Abrechnung", async () => {
    const s = await setup();
    const sale = await s.addSale();
    const gone = await s.addSale(JAN_SALE + 1);
    await s.refund(gone);
    const id = await s.issued();
    const original = await s.get(id);
    const originalLines = await s.itemsOf(id);
    // Spätere Änderungen dürfen nicht in den Storno gelangen
    await s.patchBilling({ name: "Neu", taxStatus: "small_business" });

    now.mockReturnValue(RUN_MAR + 5000);
    const cancellationId = await s.cancel(id);
    expect(await s.get(id)).toEqual({
      ...original, status: "cancelled", cancelledAt: RUN_MAR + 5000, statusLog: [{ status: "cancelled", at: RUN_MAR + 5000, by: s.admin }],
    });
    expect(await s.itemsOf(id)).toEqual(originalLines);

    const storno = await s.get(cancellationId);
    expect(storno).toMatchObject({
      kind: "cancellation", status: "cancelled", number: "GS-2027-0002", cancels: id, issuedAt: RUN_MAR + 5000,
      periodYear: 2027, periodMonth: 1, usdCents: -1428, netEurCents: -1142, grossEurCents: -1359,
      vat: [{ rate: 0.19, netCents: -1142, vatCents: -217 }], fxRate: 1.25, fxDate: "2027-02-26",
    });
    for (const f of ["issuer", "recipient", "taxStatus", "documentType", "issuerId", "affiliateId"] as const) expect(storno[f]).toEqual(original[f]);
    const strip = ({ _id, _creationTime, statementId, ...rest }: Doc<"affiliate_statement_item">) => rest;
    expect((await s.itemsOf(cancellationId)).map(strip)).toEqual(
      originalLines.map((l) => ({ ...strip(l), usdCents: -l.usdCents, eurCents: -l.eurCents })));

    await s.flush();
    const third = (await s.statements())[2];
    expect(third).toMatchObject({ kind: "statement", status: "pending", number: "GS-2027-0003", recipient: { name: "Neu" }, taxStatus: "small_business" });
    expect((await s.itemsOf(third._id)).map((l) => l.paymentId)).toEqual([sale, gone, gone]);
  });

  test("stornieren, neu, stornieren, neu: Summe der gültigen Zeilen = geschuldete Provision", async () => {
    const s = await setup();
    await s.addSale();
    await s.addSale(JAN_SALE + 1, { price: 204 });
    await s.addRenewal(JAN_SALE + 2);
    const owed = 1142 + 2285 + 1142;
    await s.issue();
    for (let i = 0; i < 2; i++) {
      const open = (await s.statements()).find((x) => x.status === "pending")!;
      await s.cancel(open._id);
      expect(await validSum(s)).toBe(0);
      await s.flush();
      expect(await validSum(s)).toBe(owed);
      // Ein weiterer Lauf findet nichts mehr
      expect((await s.issue()).issued).toEqual([]);
      expect(await validSum(s)).toBe(owed);
    }
    const all = await s.statements();
    expect(all.map((x) => x.number)).toEqual([1, 2, 3, 4, 5].map((n) => `GS-2027-000${n}`));
    expect(all.filter((x) => x.status === "pending")).toHaveLength(1);
    // Original, Storno und neues Dokument heben sich über alles auf
    expect(all.reduce((sum, x) => sum + x.netEurCents, 0)).toBe(owed);
  });

  test("Korrektur auf der stornierten oder auf einer späteren Abrechnung wird richtig neu verrechnet", async () => {
    for (const which of ["first", "second"] as const) {
      const s = await setup();
      const refunded = await s.addSale();
      const first = await s.issued();
      await s.refund(refunded);
      await s.addSale(FEB_SALE, { price: 204 });
      const second = await s.issued(RUN_APR);
      expect(await validSum(s)).toBe(2285);
      for (let i = 0; i < 2; i++) {
        const target = i === 0 ? (which === "first" ? first : second) : (await s.statements()).findLast((x) => x.status === "pending")!._id;
        await s.cancel(target);
        await s.flush();
        expect(await validSum(s), which).toBe(2285);
      }
    }
  });
});

describe("Neu ausstellen unter geänderten Bedingungen", () => {
  test("anderer Kurs: Storno mit altem, neue Abrechnung mit neuem Kurs, Provision in USD gleich", async () => {
    const s = await setup();
    await s.addSale();
    await s.issue();
    const eur = [1142, 1428, 714];
    for (const [i, rate] of [1, 2].entries()) {
      fetchMock.mockImplementation(async () => new Response(ecbXml.replace("1.25", String(rate))));
      const storno = await s.cancel((await s.statements()).find((x) => x.status === "pending")!._id);
      expect(await s.get(storno)).toMatchObject({ usdCents: -1428, netEurCents: -eur[i], fxRate: [1.25, 1][i] });
      expect(await s.itemsOf(storno)).toMatchObject([{ eurCents: -eur[i], fxRate: [1.25, 1][i] }]);
      await s.flush();
      expect(await validSum(s)).toBe(eur[i + 1]);
      expect((await s.statements()).find((x) => x.status === "pending")).toMatchObject({ usdCents: 1428, netEurCents: eur[i + 1], fxRate: rate });
    }
    expect((await s.issue()).issued).toEqual([]);
  });

  test("deaktivierter Affiliate: frühere Provision wird wieder ausgestellt, spätere Zahlungen nicht", async () => {
    const s = await setup();
    const sale = await s.addSale();
    const id = await s.issued();
    await s.patchRow(s.profileId, { isActive: false });
    await s.addSale(JAN_SALE + 1, { commissionable: false });
    await s.cancel(id);
    await s.flush();
    expect(await validSum(s)).toBe(1142);
    const latest = (await s.statements()).find((x) => x.status === "pending")!;
    expect((await s.itemsOf(latest._id)).map((l) => l.paymentId)).toEqual([sale]);
  });
});

describe("Konto beim Bezahlen prüfen", () => {
  test("admin.get liefert das aktuelle Konto nur für ausstehende Abrechnungen", async () => {
    const s = await setup();
    await s.addSale();
    const statementId = await s.issued();
    await s.patchBilling({ iban: NEW_IBAN, updatedAt: 7 });
    const payTo = async (id = statementId) => (await s.as("admin").query(adminApi.get, { statementId: id }))!.payTo;
    expect(await payTo()).toEqual({
      account: { payoutMethod: "iban", accountHolder: "Lena Muster", iban: NEW_IBAN }, masked: { method: "iban", last4: "3201" }, billingUpdatedAt: 7,
    });
    await s.patchBilling({ accountChangedAt: 6 });
    expect(await payTo()).toMatchObject({ accountChangedAt: 6 });
    await s.patchBilling({ iban: "DE00" });
    expect(await payTo()).toBeNull(); // ungültige Daten, nicht bezahlbar
    await s.patchBilling({ iban: IBAN });
    await s.markPaid(statementId);
    expect(await payTo()).toBeNull();
    await s.markUnpaid(statementId);
    const storno = await s.cancel(statementId);
    for (const id of [statementId, storno]) expect(await payTo(id)).toBeNull();
    expect(JSON.stringify(await s.as("owner").query(mineApi.get, { statementId }))).not.toContain("payTo");
  });

  test("Daten seit dem Ansehen geändert: abgelehnt, mit aktuellem Stand möglich; ohne Angabe nur intern", async () => {
    const s = await setup();
    await s.addSale();
    const statementId = await s.issued();
    const pay = (billingUpdatedAt: number) => s.as("admin").mutation(adminApi.markPaid, { statementId, billingUpdatedAt });
    await s.patchBilling({ iban: NEW_IBAN, updatedAt: 2 });
    const text = await refusal(pay(1));
    expect(text).toContain("Konto");
    expect(text).not.toContain("3201");
    expect((await s.get(statementId)).status).toBe("pending");
    await pay(2);
    expect((await s.get(statementId)).paidAccount!.iban).toBe(NEW_IBAN);
    await s.markUnpaid(statementId);
    await expect(pay(undefined as any)).rejects.toThrow();
    expect((await s.get(statementId)).status).toBe("pending");
    await s.t.run((ctx) => settlePayment(ctx, { statementId, method: "manual" })); // z.B. eine Bankanbindung
    expect((await s.get(statementId)).status).toBe("paid");
  });
});

describe("Warnungen vor dem Bezahlen", () => {
  test("hasBlockedLines: nur, wenn das Dokument einen heute gesperrten Sale noch auszahlt", async () => {
    const s = await setup();
    const bad = await s.addSale();
    const refundedToo = await s.addSale(JAN_SALE + 1);
    await s.refund(refundedToo); // Sale und Refund auf derselben Abrechnung: Summe 0
    const first = await s.issued();
    const flags = async (statementId: Id<"affiliate_statement">) => {
      const admin = s.as("admin");
      const lists = [await admin.query(adminApi.listOpen, {}), await admin.query(adminApi.list, { year: 2027, month: 1 }), await admin.query(adminApi.list, { year: 2027, month: 2 })];
      const rows = lists.flatMap((l) => l.documents).filter((d) => d._id === statementId).map((d) => d.hasBlockedLines);
      return new Set([...rows, (await admin.query(adminApi.get, { statementId }))!.hasBlockedLines]);
    };
    expect(await flags(first)).toEqual(new Set([false]));
    await s.block(refundedToo, "x");
    expect(await flags(first)).toEqual(new Set([false]));
    await s.block(bad, "x");
    expect(await flags(first)).toEqual(new Set([true]));

    // Nur vor dem Bezahlen: danach und nach einem Storno gibt es nichts mehr zu warnen
    await s.markPaid(first);
    expect(await flags(first)).toEqual(new Set([false]));
    await s.markUnpaid(first);
    expect(await flags(first)).toEqual(new Set([true]));

    // Die Abrechnung, die den Betrag wieder abzieht, braucht keine Warnung
    await s.addSale(FEB_SALE, { price: 204 });
    expect(await flags(await s.issued(RUN_APR))).toEqual(new Set([false]));
    const storno = await s.cancel(first);
    for (const id of [first, storno]) expect(await flags(id)).toEqual(new Set([false]));
  });

  test("hasRefundedLines: nur, wenn das Dokument einen heute erstatteten Sale noch auszahlt", async () => {
    const s = await setup();
    const sale = await s.addSale();
    const early = await s.addSale(JAN_SALE + 1);
    await s.refund(early); // Sale und Refund auf derselben Abrechnung: Summe 0
    const first = await s.issued();
    const flag = async (statementId = first) => (await s.as("admin").query(adminApi.get, { statementId }))!.hasRefundedLines;
    expect(await flag()).toBe(false);
    await s.refund(sale);
    expect(await flag()).toBe(true);
    // Gesperrt und erstattet: der Hinweis zur Sperre reicht
    await s.block(sale, "x");
    expect(await flag()).toBe(false);
    await s.unblock(sale);
    await s.markPaid(first);
    expect(await flag()).toBe(false);
    // Die Abrechnung, die den Betrag wieder abzieht, braucht keinen Hinweis
    await s.addSale(FEB_SALE, { price: 204 });
    expect(await flag(await s.issued(RUN_APR))).toBe(false);
    expect(JSON.stringify(await s.as("owner").query(mineApi.get, { statementId: first }))).not.toMatch(/refunded/i);
  });

  describe("Lässt sich ein Minus noch verrechnen?", () => {
    /** Januar bezahlt und danach erstattet; der Lauf im April hinterlässt −13,59 EUR. */
    async function owing() {
      const s = await setup();
      const sale = await s.addSale();
      const first = await s.issued();
      await s.markPaid(first);
      await s.refund(sale);
      await s.issue(RUN_APR);
      const read = async (balance = -1359) => {
        const admin = s.as("admin");
        const { openBalances } = await admin.query(adminApi.listOpen, {});
        const { documents } = await admin.query(adminApi.list, { year: 2027, month: 1 });
        expect(openBalances).toMatchObject([{ profileId: s.profileId, openBalanceEurCents: balance }]);
        expect(documents[0].balanceIssuers).toEqual(openBalances[0].balanceIssuers);
        const got = (await admin.query(adminApi.get, { statementId: first }))!;
        expect(got.balanceIssuers).toEqual(openBalances[0].balanceIssuers);
        return { issuers: openBalances[0].balanceIssuers, offsetLater: got.offsetLater };
      };
      const newIssuer = (validFromMs: number) => s.t.run((ctx) => ctx.db.insert("billing_issuer", { ...issuer, name: "Neu LLC", numberPrefix: "NB", validFromMs }));
      return { s, read, newIssuer };
    }

    test("ja: derselbe Aussteller ist zuständig, und der Affiliate verdient noch", async () => {
      const { read } = await owing();
      expect(await read()).toEqual({ issuers: [{ name: null, offset: "full" }], offsetLater: "full" });
    });

    test("nein nach einem Wechsel des Ausstellers, ab dessen erstem Tag; der Name steht dabei", async () => {
      const { s, read, newIssuer } = await owing();
      await newIssuer(at("2027-04-30T22:00Z"));
      expect(await read()).toEqual({ issuers: [{ name: "NorthByte", offset: "full" }], offsetLater: "full" });
      now.mockReturnValue(at("2027-04-30T22:00Z"));
      expect(await read()).toEqual({ issuers: [{ name: "NorthByte", offset: "none" }], offsetLater: "none" });
      // Neue Verkäufe laufen über den neuen Aussteller, das Minus bleibt wirklich stehen
      await s.addSale(at("2027-05-10T10:00Z"), { price: 1020 });
      expect((await s.issue(at("2027-07-01T05:00Z"))).issued).toHaveLength(1);
      expect((await s.t.run((ctx) => ctx.db.get(s.profileId)))!.openBalanceEurCents).toBe(-1359);
    });

    test("nein für Affiliates, die nichts mehr verdienen", async () => {
      const { s, read } = await owing();
      for (const patch of [{ isActive: false }, { isActive: true, commissionType: "flat" }]) {
        await s.patchRow(s.profileId, patch);
        expect(await read()).toEqual({ issuers: [{ name: null, offset: "none" }], offsetLater: "none" });
      }
    });

    // Bis zu zwei Monate lang: Verkäufe aus der alten Zeit sind noch nicht abgerechnet und gleichen das Minus aus
    const APR_10 = at("2027-04-10T10:00Z");
    const MAR_SALE = at("2027-03-10T10:00Z");
    const ends: [string, (o: Awaited<ReturnType<typeof owing>>) => Promise<unknown>, string | null][] = [
      ["nach einem Wechsel des Ausstellers", (o) => o.newIssuer(at("2027-03-31T22:00Z")), "NorthByte"],
      ["nach einer Deaktivierung", (o) => o.s.patchRow(o.s.profileId, { isActive: false }), null],
    ];
    for (const [when, end, name] of ends) {
      test(`${when}: offene Verkäufe decken alles`, async () => {
        const o = await owing();
        await end(o);
        now.mockReturnValue(APR_10);
        expect(await o.read()).toEqual({ issuers: [{ name, offset: "none" }], offsetLater: "none" });
        await o.s.addSale(MAR_SALE, { price: 204 });
        expect(await o.read()).toEqual({ issuers: [{ name, offset: "full" }], offsetLater: "partial" });
        // Der nächste Lauf verrechnet wirklich
        expect((await o.s.issue(at("2027-05-01T05:00Z"))).issued).toHaveLength(1);
        expect(await o.s.t.run((ctx) => ctx.db.get(o.s.profileId))).not.toHaveProperty("openBalanceEurCents");
      });

      test(`${when}: offene Verkäufe decken nur einen Teil; danach steckt der Rest fest`, async () => {
        const o = await owing();
        await end(o);
        await o.s.addSale(MAR_SALE, { price: 51 });
        now.mockReturnValue(APR_10);
        expect(await o.read()).toEqual({ issuers: [{ name, offset: "partial" }], offsetLater: "partial" });
        await o.s.issue(at("2027-05-01T05:00Z"));
        const rest = (await o.s.t.run((ctx) => ctx.db.get(o.s.profileId)))!.openBalanceEurCents!;
        expect(rest).toBeGreaterThan(-1359);
        expect(rest).toBeLessThan(0);
        // Der Verkauf steckt jetzt schon im Minusbetrag und verringert ihn nicht noch einmal
        now.mockReturnValue(at("2027-05-10T10:00Z"));
        expect(await o.read(rest)).toEqual({ issuers: [{ name, offset: "none" }], offsetLater: "none" });
      });

      test(`${when}: erstattete, gesperrte und provisionsfreie Verkäufe zählen nicht`, async () => {
        const o = await owing();
        await end(o);
        await o.s.refund(await o.s.addSale(MAR_SALE));
        await o.s.block(await o.s.addSale(MAR_SALE + 1), "x");
        await o.s.addSale(MAR_SALE + 2, { commissionable: false });
        await o.s.addSale(MAR_SALE + 3, { environment: "SANDBOX" });
        now.mockReturnValue(APR_10);
        expect(await o.read()).toEqual({ issuers: [{ name, offset: "none" }], offsetLater: "none" });
      });
    }

    // Der Text muss zu dem passen, was der nächste Lauf wirklich tut, auch wenn einer ausfällt oder zu spät kommt
    describe("Lauf ausgefallen, fehlgeschlagen oder verspätet", () => {
      const MAY_1 = at("2027-05-01T05:00Z");
      const MAY_10 = at("2027-05-10T10:00Z");
      const JUN_1 = at("2027-06-01T05:00Z");
      const balanceOf = async (s: Setup) => (await s.t.run((ctx) => ctx.db.get(s.profileId)))!.openBalanceEurCents;
      /** Deaktiviert, Minus von 13,59 EUR, dazu ein kleiner Verkauf im März. Er ist am 1. Mai fällig. */
      async function smallSale() {
        const o = await owing();
        await o.s.patchRow(o.s.profileId, { isActive: false });
        await o.s.addSale(MAR_SALE, { price: 51 });
        const offset = async () => (await o.read(await balanceOf(o.s))).issuers.map((i) => i.offset);
        return { ...o, offset };
      }
      /** Was der nächste Lauf mit dem Minus macht, in den Worten von `Offset`. */
      async function nextRun(s: Setup, ms: number) {
        const before = (await balanceOf(s))!;
        await s.issue(ms);
        const after = await balanceOf(s);
        return after === undefined ? "full" : after > before ? "partial" : "none";
      }

      test("normal: vor dem Lauf teilweise, danach steckt der Rest fest", async () => {
        const { s, offset } = await smallSale();
        now.mockReturnValue(MAY_1 - 3_600_000);
        expect(await offset()).toEqual(["partial"]);
        expect(await nextRun(s, MAY_1)).toBe("partial");
        expect(await offset()).toEqual(["none"]);
        expect(await nextRun(s, JUN_1)).toBe("none");
      });

      test("ausgefallen: der Verkauf ist noch offen, bis der nächste Lauf ihn verrechnet", async () => {
        const { s, offset } = await smallSale();
        now.mockReturnValue(MAY_10);
        expect(await offset()).toEqual(["partial"]);
        expect(await nextRun(s, JUN_1)).toBe("partial");
        expect(await offset()).toEqual(["none"]);
      });

      test("verspätet: entscheidend ist der Lauf, nicht der Kalender", async () => {
        const { s, offset } = await smallSale();
        now.mockReturnValue(MAY_10);
        expect(await offset()).toEqual(["partial"]);
        expect(await nextRun(s, MAY_10)).toBe("partial");
        expect(await offset()).toEqual(["none"]);
        expect(await nextRun(s, JUN_1)).toBe("none");
      });

      test("Lauf ohne Änderung am Minus zählt auch: ein später Verkauf ist danach nicht doppelt offen", async () => {
        const { s, offset } = await smallSale();
        await s.issue(MAY_1);
        const rest = await balanceOf(s);
        await s.issue(JUN_1);
        expect(await balanceOf(s)).toBe(rest);
        expect(await s.t.run((ctx) => ctx.db.get(s.profileId))).toHaveProperty("openBalanceEndMs", duePeriod(JUN_1).endMs);
        expect(await offset()).toEqual(["none"]);
      });

      test("nur für einen Affiliate fehlgeschlagen: nicht zum Klären auffordern, der nächste Lauf verrechnet", async () => {
        const { s, offset } = await smallSale();
        await s.addSale(MAR_SALE, { affiliateId: s.otherProfileId });
        // Eine unstimmige Zeile lässt nur diesen Affiliate scheitern
        const broken = await s.t.run(async (ctx) => {
          const { _id, _creationTime, ...item } = (await ctx.db.query("affiliate_statement_item").first())!;
          return await ctx.db.insert("affiliate_statement_item", { ...item, eurCents: 1 });
        });
        now.mockReturnValue(MAY_1);
        expect(await s.t.action(run.monthlyRun, {})).toMatchObject({ issued: 1, failed: 1, failures: [{ profileId: s.profileId }] });
        now.mockReturnValue(MAY_10);
        expect(await offset()).toEqual(["partial"]);
        await s.t.run((ctx) => ctx.db.delete(broken));
        expect(await offset()).toEqual(["partial"]);
        expect(await nextRun(s, JUN_1)).toBe("partial");
        expect(await offset()).toEqual(["none"]);
      });

      test("Minusbetrag ohne gespeichertes Ende: offene Verkäufe gelten vorsichtshalber als offen", async () => {
        const { s, offset } = await smallSale();
        await s.issue(MAY_1);
        await s.patchRow(s.profileId, { openBalanceEndMs: undefined });
        expect(await offset()).toEqual(["partial"]);
        // Der nächste Lauf trägt es nach, auch wenn der Betrag gleich bleibt
        await s.issue(JUN_1);
        expect(await offset()).toEqual(["none"]);
      });

      // Ohne Abrechnungsdaten steht im Entwurf keine USt., deshalb deckt ein gleich großer Verkauf nur das Netto
      const draftSales: [string, number, Offset, { drafts: number; balance: number }][] = [
        ["größerer", 204, "full", { drafts: 1, balance: -1359 }], ["gleich großer", 102, "partial", { drafts: 0, balance: -1359 - 217 }],
      ];
      test.each(draftSales)("Minus bei einem Aussteller, Entwurf beim anderen: %s Verkauf im Entwurf zählt als offen", async (_, price, offset, after) => {
        const s = await setup();
        const oldSale = await s.addSale();
        const first = await s.issued();
        await s.markPaid(first);
        await s.t.run((ctx) => ctx.db.insert("billing_issuer", { ...issuer, name: "Neu LLC", numberPrefix: "NB", validFromMs: at("2027-02-28T23:00Z") }));
        const newSale = await s.addSale(MAR_SALE);
        const second = await s.issued(MAY_1);
        await s.markPaid(second);
        await s.refund(newSale);
        await s.addSale(FEB_SALE, { price });
        await s.patchBilling({ consentAt: undefined });
        await s.patchRow(s.profileId, { isActive: false });
        expect(await s.issue(JUN_1)).toMatchObject({ issued: [], drafts: 1 });
        expect(await balanceOf(s)).toBe(-1359);

        const detail = async (statementId: Id<"affiliate_statement">) => (await s.as("admin").query(adminApi.get, { statementId }))!;
        const { balanceIssuers, offsetLater } = await detail(first);
        expect(balanceIssuers).toEqual([{ name: "Neu LLC", offset: "none" }]);
        expect(offsetLater).toBe("partial");
        expect((await detail(second)).offsetLater).toBe("none");
        // Der gesperrte Sale wird wirklich mit dem Entwurf verrechnet, das andere Minus bleibt
        await s.block(oldSale, "x");
        expect((await detail(first)).balanceIssuers).toEqual([{ name: "NorthByte", offset }, { name: "Neu LLC", offset: "none" }]);
        expect(await s.issue(at("2027-07-01T05:00Z"))).toMatchObject({ issued: [], drafts: after.drafts });
        expect(await balanceOf(s)).toBe(after.balance);
      });
    });

    test("offsetLater ohne Minus: jeder noch nicht abgerechnete Verkauf zählt, auch ein fälliger", async () => {
      const s = await setup();
      await s.addSale();
      const statementId = await s.issued();
      await s.patchRow(s.profileId, { isActive: false });
      const later = async () => (await s.as("admin").query(adminApi.get, { statementId }))!.offsetLater;
      expect(await later()).toBe("none");
      await s.addSale(JAN_SALE + 1);
      expect(await later()).toBe("partial");
    });

    test("ohne Minus kein Eintrag; der Affiliate sieht nichts davon", async () => {
      const s = await setup();
      await s.addSale();
      const statementId = await s.issued();
      expect((await s.as("admin").query(adminApi.listOpen, {})).documents[0].balanceIssuers).toEqual([]);
      expect(JSON.stringify(await s.as("owner").query(mineApi.get, { statementId }))).not.toMatch(/balanceIssuers|offset/i);
    });
  });

  test("admin.get liefert den Minusbetrag des Affiliates", async () => {
    const s = await setup();
    await s.addSale();
    const statementId = await s.issued();
    await s.patchRow(s.profileId, { openBalanceEurCents: -50 });
    expect(await s.as("admin").query(adminApi.get, { statementId })).toMatchObject({ openBalanceEurCents: -50 });
  });

  test("der Affiliate bekommt den Minusbetrag nirgends", async () => {
    const s = await setup();
    await s.addSale();
    const statementId = await s.issued();
    await s.patchRow(s.profileId, { openBalanceEurCents: -4711, openBalanceEndMs: 4711 });
    const c = s.as("owner");
    const profiles = api.affiliate_profiles.queries;
    const profile = await c.query(profiles.getMyProfile, {});
    expect(profile).toMatchObject({ _id: s.profileId, affiliateCode: "A", commissionAmount: 20 });
    const all = [
      profile, await c.query(profiles.getMyStats, {}), await c.query(profiles.getMyPayments, {}), await c.query(api.affiliate_billing.queries.getMine, {}),
      await c.query(mineApi.list, {}), await c.query(mineApi.get, { statementId }),
    ];
    expect(JSON.stringify(all)).not.toMatch(/openBalance|4711/);
  });
});

describe("Sales sperren", () => {
  test("Freigeben ohne gültige Zeile rechnet neu, auch wenn der Entwurf weg ist", async () => {
    const s = await setup({ billing: false });
    const id = await s.addSale();
    await s.issue();
    await s.block(id, "x");
    await s.flush();
    expect(await s.statements()).toEqual([]);
    await s.unblock(id);
    expect((await s.jobs()).map((j) => j.args[0])).toEqual([{ profileId: s.profileId, reissue: true }]);
    await s.flush();
    expect(await s.statements()).toMatchObject([{ status: "draft", netEurCents: 1142 }]);
  });

  test("Freigeben nach Storno rechnet neu; mit gültiger Zeile wartet es auf den nächsten Lauf", async () => {
    const s = await setup();
    const id = await s.addSale();
    const statementId = await s.issued();
    await s.block(id, "x");
    await s.unblock(id);
    expect(await s.jobs()).toEqual([]);

    await s.block(id, "x");
    await s.cancel(statementId);
    await s.flush();
    expect((await s.statements()).filter((x) => x.status === "pending")).toEqual([]);
    // Zeilen auf Original und Storno-Dokument zählen nicht als gültig
    await s.unblock(id);
    await s.flush();
    expect(await validSum(s)).toBe(1142);
  });

  test("offene Abrechnung: sperren, stornieren, neue ohne den Sale", async () => {
    const s = await setup();
    const bad = await s.addSale();
    const good = await s.addSale(JAN_SALE + 1);
    const id = await s.issued();
    now.mockReturnValue(RUN_MAR + 1);
    await s.block(bad, " Betrug ");
    expect((await s.t.run((ctx) => ctx.db.get(bad)))!.blocked).toEqual({ at: RUN_MAR + 1, by: s.admin, reason: "Betrug" });
    expect(await s.jobs()).toEqual([]); // kein Entwurf, also nichts neu zu rechnen
    await s.cancel(id);
    await s.flush();
    const latest = (await s.statements())[2];
    expect((await s.itemsOf(latest._id)).map((l) => l.paymentId)).toEqual([good]);
  });

  test("bezahlte Abrechnung: nächster Lauf zieht ab; auch bei Verlängerungen; Freigeben bringt es zurück", async () => {
    for (const renewal of [false, true]) {
      const s = await setup();
      const bad = renewal ? await s.addRenewal(JAN_SALE) : await s.addSale();
      await s.markPaid(await s.issued());
      await s.block(bad, "Betrug");
      await s.addSale(FEB_SALE, { price: 204 });
      const second = await s.issued(RUN_APR);
      expect((await s.itemsOf(second)).find((l) => l.paymentId === bad)).toMatchObject({ kind: "blocked", eurCents: -1142 });

      await s.unblock(bad);
      const row = (await s.t.run((ctx) => ctx.db.get(bad)))!;
      expect(row).not.toHaveProperty("blocked");
      expect(row.unblocked).toEqual({ at: RUN_APR, by: s.admin });
      const third = await s.issued(at("2027-05-01T05:00Z"));
      expect(await s.itemsOf(third)).toMatchObject([{ paymentId: bad, kind: "reversal", eurCents: 1142 }]);
    }
  });

  test("ohne Begründung, doppelt oder ohne Sperre: abgelehnt", async () => {
    const s = await setup();
    const id = await s.addSale();
    for (const reason of [undefined, "", "   "]) expect(await refusal(s.block(id, reason))).toContain("Begründung");
    expect(await refusal(s.unblock(id))).toContain("nicht gesperrt");
    await s.block(id, "Betrug");
    expect(await refusal(s.block(id, "Anders"))).toContain("schon gesperrt");
    expect((await s.t.run((ctx) => ctx.db.get(id)))!.blocked!.reason).toBe("Betrug");
    await s.t.run((ctx) => ctx.db.delete(id));
    expect(await refusal(s.block(id, "x"))).toBe("Zahlung nicht gefunden.");
  });

  test("mit Entwurf wird sofort neu gerechnet", async () => {
    const s = await setup({ billing: false });
    const bad = await s.addSale();
    await s.addSale(JAN_SALE + 1);
    await s.issue();
    await s.block(bad, "Betrug");
    expect((await s.jobs()).map((j) => j.args[0])).toEqual([{ profileId: s.profileId }]);
    await s.flush();
    expect(await s.statements()).toMatchObject([{ status: "draft", netEurCents: 1142 }]);
    await s.unblock(bad);
    await s.flush();
    expect(await s.statements()).toMatchObject([{ status: "draft", netEurCents: 2284 }]);
  });

  test("Affiliate sieht die Sperre, nie die Begründung", async () => {
    const s = await setup();
    const id = await s.addSale();
    await s.addSale(JAN_SALE + 1);
    const statementId = await s.issued();
    await s.block(id, "GEHEIM");
    const owner = s.as("owner");
    const doc = await owner.query(mineApi.get, { statementId });
    expect(doc!.items.map((i) => i.isBlocked)).toEqual([true, false]);
    const payments = await owner.query(api.affiliate_profiles.queries.getMyPayments, {});
    expect(payments.find((p) => p.id === id)).toMatchObject({ isBlocked: true });
    expect(payments.find((p) => p.id !== id)).toMatchObject({ isBlocked: false });
    expect(JSON.stringify([doc, payments, await owner.query(mineApi.list, {})])).not.toContain("GEHEIM");
    const full = await s.as("admin").query(adminApi.get, { statementId });
    expect(full!.items[0].blocked).toEqual({ at: RUN_MAR, byName: "Leo", reason: "GEHEIM" });
    expect(full!.items[1].blocked).toBeNull();
  });
});

describe("Postfach des Affiliates", () => {
  test("list: Ausgestelltes und Stornos, neueste zuerst, ohne interne Angaben", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issued();
    now.mockReturnValue(RUN_MAR + 1000);
    const storno = await s.cancel(id);
    now.mockReturnValue(RUN_MAR + 2000);
    await s.flush();
    const list = (await s.as("owner").query(mineApi.list, {}))!;
    expect(list.preparing).toEqual([]);
    expect(list.documents.map((d) => [d.number, d.kind, d.status])).toEqual([
      ["GS-2027-0003", "statement", "pending"], ["GS-2027-0002", "cancellation", "cancelled"], ["GS-2027-0001", "statement", "cancelled"],
    ]);
    expect(list.documents[0]).toMatchObject({ grossEurCents: 1359, hasPdf: false, periodYear: 2027, periodMonth: 1 });
    expect(await s.as("owner").query(mineApi.get, { statementId: storno })).toMatchObject({ cancels: { _id: id, number: "GS-2027-0001" }, cancelledBy: null });
    expect(await s.as("owner").query(mineApi.get, { statementId: id })).toMatchObject({ cancels: null, cancelledBy: { _id: storno, number: "GS-2027-0002" } });
  });

  test("list und get: Nummer des Originals am Storno und umgekehrt, je Paar die richtige", async () => {
    const s = await setup();
    await s.addSale();
    const first = await s.issued();
    const storno1 = await s.cancel(first);
    await s.flush();
    const second = (await s.statements()).find((x) => x.kind === "statement" && x.status === "pending")!._id;
    const storno2 = await s.cancel(second);
    await s.flush();
    const third = (await s.statements()).find((x) => x.kind === "statement" && x.status === "pending")!._id;

    const list = (await s.as("owner").query(mineApi.list, {}))!.documents;
    const numberOf = (id: string) => list.find((d) => d._id === id)!.number;
    const expected = [
      [first, undefined, numberOf(storno1)], [storno1, numberOf(first), undefined],
      [second, undefined, numberOf(storno2)], [storno2, numberOf(second), undefined],
      [third, undefined, undefined],
    ] as const;
    expect(list).toHaveLength(expected.length);
    for (const [id, cancelsNumber, cancelledByNumber] of expected) {
      const inList = list.find((d) => d._id === id)!;
      const single = await s.as("owner").query(mineApi.get, { statementId: id });
      for (const d of [inList, single!]) {
        expect([d.cancelsNumber, d.cancelledByNumber]).toEqual([cancelsNumber, cancelledByNumber]);
      }
    }
  });

  test("Entwurf nur als „in Vorbereitung“", async () => {
    const s = await setup({ billing: false });
    await s.addSale();
    await s.issue();
    const [draft] = await s.statements();
    const owner = s.as("owner");
    expect(await owner.query(mineApi.list, {})).toEqual({ documents: [], preparing: [{ periodYear: 2027, periodMonth: 1, billingMissing: true }] });
    expect(await owner.query(mineApi.get, { statementId: draft._id })).toBeNull();
    expect(await refusal(owner.mutation(mineApi.markOpened, { statementId: draft._id }))).toBe("Abrechnung nicht gefunden.");
    const pdf = await s.t.run((ctx) => ctx.storage.store(new Blob(["pdf"])));
    await s.patchRow(draft._id, { pdfStorageId: pdf });
    for (const who of ["owner", "admin"]) expect(await s.as(who).query(mineApi.getPdfUrl, { statementId: draft._id })).toBeNull();
  });

  test("Entwurf aus anderem Grund: Daten fehlen nicht", async () => {
    const s = await setup({ issuer: false });
    await s.addSale();
    await s.issue();
    expect((await s.as("owner").query(mineApi.list, {}))!.preparing).toEqual([{ periodYear: 2027, periodMonth: 1, billingMissing: false }]);
  });

  test("markOpened setzt einmal; Admin sieht es", async () => {
    const s = await setup();
    await s.addSale();
    const statementId = await s.issued();
    const open = () => s.as("owner").mutation(mineApi.markOpened, { statementId });
    now.mockReturnValue(RUN_MAR + 1);
    await open();
    now.mockReturnValue(RUN_MAR + 2);
    await open();
    const openedAt = RUN_MAR + 1;
    expect((await s.as("owner").query(mineApi.list, {}))!.documents[0].openedAt).toBe(openedAt);
    expect((await s.as("admin").query(adminApi.get, { statementId }))!.openedAt).toBe(openedAt);
    expect((await s.as("admin").query(adminApi.list, { year: 2027, month: 1 })).documents[0].openedAt).toBe(openedAt);
    expect((await s.as("admin").query(adminApi.listOpen, {})).documents[0].openedAt).toBe(openedAt);
  });

  test("Bankverbindung nur gekürzt, keine Speicher-Id, keine Notizen", async () => {
    const s = await setup();
    await s.addSale();
    const statementId = await s.issued();
    const pdf = await s.t.run((ctx) => ctx.storage.store(new Blob(["pdf"])));
    await s.patchRow(statementId, { pdfStorageId: pdf, pdfError: "INTERN" });
    await s.markPaid(statementId, "NOTIZ");
    const owner = s.as("owner");
    const doc = await owner.query(mineApi.get, { statementId });
    expect(doc).toMatchObject({ paidTo: { method: "iban", last4: "3000" }, hasPdf: true, status: "paid", paidAt: RUN_MAR });
    const text = JSON.stringify([doc, await owner.query(mineApi.list, {})]);
    for (const secret of [IBAN, "paidAccount", "pdfStorageId", pdf, "INTERN", "NOTIZ", "statusLog", "issuerId"]) expect(text).not.toContain(secret);

    const admin = s.as("admin");
    const full = await admin.query(adminApi.get, { statementId });
    expect(full).toMatchObject({ hasPdf: true, pdfError: "INTERN", paidReference: "NOTIZ", paidAccount: { iban: IBAN } });
    const adminText = JSON.stringify([full, await admin.query(adminApi.list, { year: 2027, month: 1 })]);
    expect(adminText).not.toContain("pdfStorageId");
    expect(adminText).not.toContain(pdf);
  });

  test("fixed: weder Preis, Steuern, Gebühr noch Proceeds; percentage mit voller Aufschlüsselung", async () => {
    const s = await setup();
    await s.addSale(JAN_SALE, { commissionType: "fixed", commissionAmount: 5, price: 77.77, taxPercentage: 0.16, storeCommissionPercentage: 0.126 });
    await s.addSale(JAN_SALE + 1, { taxPercentage: 0.16, storeCommissionPercentage: 0.126 });
    const statementId = await s.issued();
    const owner = s.as("owner");
    const doc = (await owner.query(mineApi.get, { statementId }))!;
    expect(doc.items[0]).toMatchObject({ appName: "Testapp", rateType: "fixed", rateAmount: 5, usdCents: 500, kind: "sale", isRenewal: false, paidAt: JAN_SALE });
    for (const f of ["price", "taxPercentage", "storeCommissionPercentage", "proceedsUsd"]) {
      expect(doc.items[0]).not.toHaveProperty(f);
      expect(doc.items[1]).toHaveProperty(f);
    }
    expect(JSON.stringify([doc, await owner.query(mineApi.list, {})])).not.toContain("77.77");
    expect((await s.as("admin").query(adminApi.get, { statementId }))!.items[0]).toMatchObject({ price: 77.77 });
  });
});

describe("Admin-Abfragen", () => {
  test("list je Monat, listOpen über alle Monate, mit Minusbeträgen ohne Dokument", async () => {
    const s = await setup();
    await s.addSale();
    const jan = await s.issued();
    await s.markPaid(jan);
    await s.addSale(FEB_SALE);
    const feb = await s.issued(RUN_APR);
    // Tom: nur Minusbetrag; Profil ohne Login: Entwurf
    await s.patchRow(s.otherProfileId, { openBalanceEurCents: -1359 });
    const standalone = await s.t.run((ctx) =>
      ctx.db.insert("affiliate_profiles", { name: "Mia", affiliateCode: "M", commissionType: "percentage", commissionAmount: 20, isActive: true }));
    await s.addSale(JAN_SALE, { affiliateId: standalone });
    await s.issue(RUN_APR, standalone);

    const admin = s.as("admin");
    const january = await admin.query(adminApi.list, { year: 2027, month: 1 });
    expect(january.documents).toHaveLength(1);
    expect(january.documents[0]).toMatchObject({
      _id: jan, profileId: s.profileId, affiliateName: "Lena", number: "GS-2027-0001", status: "paid", netEurCents: 1142, grossEurCents: 1359, hasPdf: false,
    });
    const tom = { profileId: s.otherProfileId, affiliateName: "Tom", openBalanceEurCents: -1359, balanceIssuers: [] };
    expect(january.openBalances).toEqual([tom]);

    const open = await admin.query(adminApi.listOpen, {});
    expect(open.documents.map((d) => [d.affiliateName, d.status, d.draftReason]).sort()).toEqual([
      ["Lena", "pending", undefined], ["Mia", "draft", "billing_incomplete"],
    ]);
    expect(open.documents.find((d) => d.affiliateName === "Lena")!._id).toBe(feb);
    expect(open.openBalances).toEqual([tom]);
    // Schmale Zeilen: weder Adressen noch Konten
    expect(JSON.stringify(open)).not.toContain("Weg 1");

    // Wer ein Dokument in der Liste hat, trägt seinen Minusbetrag in der Zeile
    await s.patchRow(s.profileId, { openBalanceEurCents: -50 });
    const again = await admin.query(adminApi.listOpen, {});
    expect(again.openBalances).toEqual([tom]);
    expect(again.documents.find((d) => d._id === feb)!.openBalanceEurCents).toBe(-50);
  });

  test("Stornos stehen im Monat des Originals, nicht unter den offenen", async () => {
    const s = await setup();
    await s.addSale();
    await s.cancel(await s.issued());
    const admin = s.as("admin");
    expect((await admin.query(adminApi.listOpen, {})).documents).toEqual([]);
    expect((await admin.query(adminApi.list, { year: 2027, month: 1 })).documents.map((d) => d.kind).sort()).toEqual(["cancellation", "statement"]);
  });

  test("list: Nummern von Original und Storno gegenseitig, je Paar die richtige", async () => {
    const s = await setup();
    await s.addSale();
    await s.cancel(await s.issued()); // GS-1, Storno GS-2
    await s.cancel(await s.issued()); // GS-3, Storno GS-4
    await s.issued();                 // GS-5
    const { documents } = await s.as("admin").query(adminApi.list, { year: 2027, month: 1 });
    expect(documents.map((d) => [d.number, d.cancelsNumber, d.cancelledByNumber]).sort()).toEqual([
      ["GS-2027-0001", undefined, "GS-2027-0002"],
      ["GS-2027-0002", "GS-2027-0001", undefined],
      ["GS-2027-0003", undefined, "GS-2027-0004"],
      ["GS-2027-0004", "GS-2027-0003", undefined],
      ["GS-2027-0005", undefined, undefined],
    ]);
  });

  test("isMailReachable: Kontaktadresse oder Login-Adresse, sonst nicht erreichbar; ohne die Adresse selbst", async () => {
    const s = await setup();
    await s.addSale();
    const statementId = await s.issued();
    const admin = s.as("admin");
    const reachable = async () => {
      const lists = [await admin.query(adminApi.list, { year: 2027, month: 1 }), await admin.query(adminApi.listOpen, {})];
      const one = await admin.query(adminApi.get, { statementId });
      expect(JSON.stringify([lists, one])).not.toContain("example.org");
      return [...new Set([...lists.map((l) => l.documents[0].isMailReachable), one!.isMailReachable])];
    };
    expect(await reachable()).toEqual([false]); // Login ohne Adresse
    await s.patchRow(s.owner, { email: "lena@example.org" });
    expect(await reachable()).toEqual([true]);
    await s.patchRow(s.profileId, { userId: undefined, name: "Lena" });
    expect(await reachable()).toEqual([false]);
    await s.patchBilling({ contactEmail: "buero@example.org" });
    expect(await reachable()).toEqual([true]);
  });

  test("get: Verlauf mit Namen, Entwurf mit Grund", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issued();
    await s.markPaid(id);
    expect(await s.as("admin").query(adminApi.get, { statementId: id })).toMatchObject({
      affiliateName: "Lena", profileId: s.profileId, statusLog: [{ status: "paid", at: RUN_MAR, byName: "Leo" }],
      items: [{ appName: "Testapp", price: 102, blocked: null }],
    });
    const d = await setup({ billing: false });
    await d.addSale();
    await d.issue();
    const [draft] = await d.statements();
    expect(await d.as("admin").query(adminApi.get, { statementId: draft._id })).toMatchObject({
      status: "draft", draftReason: "billing_incomplete", linesError: null, liveTotals: null, items: [{ appName: "Testapp", usdCents: 1428 }],
    });
  });
});

describe("Entwurf mit live berechneten Zeilen", () => {
  const getDraft = async (s: Setup) => {
    const draft = (await s.statements()).find((x) => x.status === "draft")!;
    return { draft, view: (await s.as("admin").query(adminApi.get, { statementId: draft._id }))! };
  };

  test("dieselben Zeilen wie nach dem Ausstellen, auch Korrekturen; danach unverändert ausgestellt", async () => {
    const s = await setup();
    const corrected = await s.addSale();
    await s.issue();
    await s.refund(corrected);
    await s.addSale(FEB_SALE, { price: 204, taxPercentage: 0.16, storeCommissionPercentage: 0.126 });
    await s.addSale(FEB_SALE + 1, { commissionType: "fixed", commissionAmount: 5 });
    await s.addRenewal(FEB_SALE + 2);
    await s.refund(await s.addSale(FEB_SALE + 3)); // Sale und Refund auf derselben Abrechnung
    await s.patchBilling({ name: "漢字" }); // Steuerregel klar, nur nicht druckbar
    await s.issue(RUN_APR);
    const before = await s.statements();
    const { view } = await getDraft(s);
    expect(view).toMatchObject({ draftReason: "unprintable_characters", linesError: null, liveTotals: null });
    expect(view.items).toHaveLength(6);
    expect(view.items[0]).toMatchObject({ paymentId: corrected, kind: "refund", eurCents: -1142, paidAt: JAN_SALE });
    expect(new Set(view.items.map((i) => i.key)).size).toBe(6);
    expect(await s.statements()).toEqual(before);

    await s.patchBilling({ name: "Lena Muster" });
    const statementId = await s.issued(RUN_APR);
    const after = (await s.as("admin").query(adminApi.get, { statementId }))!;
    const strip = (items: typeof after.items) => items.map(({ key: _key, ...rest }) => rest);
    expect(strip(after.items)).toEqual(strip(view.items));
    expect(after).toMatchObject({ linesError: null, liveTotals: null });
  });

  test("gespeicherter Kurs und Zeitraum gelten; Sale lässt sich von dort sperren", async () => {
    const s = await setup({ billing: false });
    const bad = await s.addSale();
    const good = await s.addSale(JAN_SALE + 1);
    await s.addSale(FEB_SALE); // nach dem Zeitraum des Entwurfs
    await s.issue();
    now.mockReturnValue(RUN_APR);
    const { draft, view } = await getDraft(s);
    expect(view.items.map((i) => [i.paymentId, i.eurCents])).toEqual([[bad, 1142], [good, 1142]]);
    await s.patchRow(draft._id, { fxRate: 1 });
    expect((await getDraft(s)).view.items.map((i) => i.eurCents)).toEqual([1428, 1428]);

    await s.block(view.items[0].paymentId, "Betrug");
    now.mockReturnValue(RUN_MAR);
    await s.flush();
    expect((await getDraft(s)).view).toMatchObject({ netEurCents: 1142, liveTotals: null, items: [{ paymentId: good }] });
  });

  test("weichen die Zeilen vom gespeicherten Betrag ab, kommen die heutigen Summen mit", async () => {
    const s = await setup({ billing: false });
    await s.addSale();
    const refunded = await s.addSale(JAN_SALE + 1);
    await s.issue();
    await s.refund(refunded);
    const { view } = await getDraft(s);
    expect(view.netEurCents).toBe(2284);
    expect(view.items).toHaveLength(3);
    expect(view.liveTotals).toEqual({ usdCents: 1428, netEurCents: 1142, vat: [{ rate: 0, netCents: 1142, vatCents: 0 }], grossEurCents: 1142 });
  });

  test("Berechnung schlägt fehl: Entwurf mit lesbarem Grund statt Fehler", async () => {
    const s = await setup();
    await s.addSale();
    const first = await s.issued();
    await s.addSale(FEB_SALE);
    await s.patchBilling({ consentAt: undefined });
    await s.issue(RUN_APR);
    const [{ _id, _creationTime, ...row }] = await s.itemsOf(first);
    await s.t.run((ctx) => ctx.db.insert("affiliate_statement_item", { ...row, usdCents: 500, eurCents: 400 }));
    const { view } = await getDraft(s);
    expect(view).toMatchObject({ status: "draft", netEurCents: 1142, items: [], liveTotals: null });
    expect(view.linesError).toContain("kein Vielfaches");
    // Der Entwurf eines Affiliates ohne Profil zeigt ebenfalls nur den Grund
    await s.t.run((ctx) => ctx.db.delete(s.profileId));
    expect((await getDraft(s)).view.linesError).toBe("Affiliate-Profil nicht gefunden.");
  });

  test("paymentId nur für Admins", async () => {
    const s = await setup();
    const id = await s.addSale();
    const statementId = await s.issued();
    expect((await s.as("admin").query(adminApi.get, { statementId }))!.items[0].paymentId).toBe(id);
    const text = JSON.stringify([await s.as("owner").query(mineApi.get, { statementId }), await s.as("owner").query(mineApi.list, {})]);
    expect(text).not.toContain("paymentId");
    expect(text).not.toContain(id);
  });
});

describe("Gesperrte Zahlungen in der Statistik", () => {
  // Je zwei Erstzahlungen und Verlängerungen zu 102 USD Preis, 71,40 Proceeds, 14,28 Provision
  async function statsSetup() {
    const s = await setup();
    const sale = await s.addSale();
    await s.addSale(JAN_SALE + 1);
    const renewal = await s.addRenewal(JAN_SALE + 2);
    await s.addRenewal(JAN_SALE + 3);
    const read = async () => ({
      mine: (await s.as("owner").query(api.affiliate_profiles.queries.getMyStats, {}))!,
      all: (await s.as("admin").query(api.affiliate_profiles.queries.getAllWithStats, {}))!.find((r) => r.profileId === s.profileId)!.stats,
    });
    const blockBoth = async () => { for (const id of [sale, renewal]) await s.block(id, "Betrug"); };
    const refundBoth = async () => {
      await s.refund(sale);
      await s.patchRow(renewal, { refundedAt: 5 });
    };
    return { s, sale, renewal, read, blockBoth, refundBoth };
  }

  test("Admin: Umsatz und Proceeds bleiben, Provision fällt weg, Netto steigt", async () => {
    const { s, sale, renewal, read, blockBoth } = await statsSetup();
    const before = await read();
    await blockBoth();
    const { all } = await read();
    expect(all.revenue).toBeCloseTo(408);
    expect(all.proceeds).toBeCloseTo(285.6);
    expect(all.earned).toBeCloseTo(28.56);
    expect(all.net).toBeCloseTo(285.6 - 28.56);
    const rest = ({ earned: _e, net: _n, ...x }: typeof all) => x;
    expect(rest(all)).toEqual(rest(before.all));
    for (const id of [sale, renewal]) await s.unblock(id);
    expect(await read()).toEqual(before);
  });

  test("Affiliate: gesperrte zählen nicht, bleiben über isBlocked erkennbar", async () => {
    const { s, sale, renewal, read, blockBoth } = await statsSetup();
    await blockBoth();
    const { mine } = await read();
    expect(mine.earned).toBeCloseTo(28.56);
    expect(mine.renewals).toBe(1);
    for (const f of ["revenue", "proceeds", "net"]) expect(mine).not.toHaveProperty(f);
    for (const p of await s.as("owner").query(api.affiliate_profiles.queries.getMyPayments, {})) {
      const isBlocked = p.id === sale || p.id === renewal;
      expect(p.isBlocked).toBe(isBlocked);
      expect(p.commission).toBeCloseTo(isBlocked ? 0 : 14.28);
    }
  });

  test("gesperrt und erstattet zählt überall als erstattet", async () => {
    const both = await statsSetup();
    await both.blockBoth();
    await both.refundBoth();
    const refunded = await statsSetup();
    await refunded.refundBoth();
    const result = await both.read();
    expect(result).toEqual(await refunded.read());
    expect(result.all.revenue).toBeCloseTo(204);
  });

  test("nur gesperrte Verlängerungen und Erstzahlungen: beim Affiliate keine Historie, beim Admin schon", async () => {
    const { s, read, blockBoth } = await statsSetup();
    await s.t.run(async (ctx) => {
      // die beiden ungesperrten Zahlungen entfernen
      const refs = await ctx.db.query("affiliate_referral").collect();
      await ctx.db.delete(refs.find((r) => r.convertedAt === JAN_SALE + 1)!._id);
      const renewals = await ctx.db.query("affiliate_renewal").collect();
      await ctx.db.delete(renewals.find((r) => r.createdAt === JAN_SALE + 3)!._id);
    });
    await s.patchRow(s.profileId, { commissionType: "flat", commissionAmount: 100 });
    expect((await read()).mine).toMatchObject({ hasRenewals: true, earned: expect.closeTo(28.56) });
    await blockBoth();
    const { mine, all } = await read();
    expect(mine).toMatchObject({ hasRenewals: false, renewals: 0, earned: null });
    expect(all).toMatchObject({ hasRenewals: true, renewals: 1, earned: 0 });
  });

  test("computeStats: ohne gesperrte auch in Umsatz und Proceeds", async () => {
    const { computeStats } = await import("../convex/affiliate_profiles/stats");
    const { s, blockBoth } = await statsSetup();
    await blockBoth();
    const stats = await s.t.run(async (ctx) => computeStats(
      (await ctx.db.get(s.profileId))!, await ctx.db.query("affiliate_referral").collect(), await ctx.db.query("affiliate_renewal").collect(), [],
      { excludeBlocked: true },
    ));
    expect(stats.revenue).toBeCloseTo(204);
    expect(stats.proceeds).toBeCloseTo(142.8);
  });
});

describe("listBlocked", () => {
  test("Referrals und Verlängerungen, neueste Sperre zuerst, mit allen Angaben", async () => {
    const s = await setup();
    const list = () => s.as("admin").query(adminApi.listBlocked, {});
    const sale = await s.addSale();
    const renewal = await s.addRenewal(FEB_SALE);
    const toms = await s.addSale(JAN_SALE + 1, { affiliateId: s.otherProfileId, commissionType: "fixed", commissionAmount: 5 });
    expect(await list()).toEqual([]);
    for (const [i, id] of [sale, renewal, toms].entries()) {
      now.mockReturnValue(RUN_MAR + i);
      await s.block(id, `Grund ${i}`);
    }
    const base = { appName: "Testapp", price: 102, isRefunded: false, blockedByName: "Leo" };
    const lena = { profileId: s.profileId, affiliateName: "Lena", commissionUsdCents: 1428 };
    expect(await list()).toEqual([
      { ...base, paymentId: toms, profileId: s.otherProfileId, affiliateName: "Tom", commissionUsdCents: 500, paidAt: JAN_SALE + 1, isRenewal: false, reason: "Grund 2", blockedAt: RUN_MAR + 2 },
      { ...base, ...lena, paymentId: renewal, paidAt: FEB_SALE, isRenewal: true, reason: "Grund 1", blockedAt: RUN_MAR + 1 },
      { ...base, ...lena, paymentId: sale, paidAt: JAN_SALE, isRenewal: false, reason: "Grund 0", blockedAt: RUN_MAR },
    ]);
    await s.unblock(renewal);
    expect((await list()).map((x) => x.paymentId)).toEqual([toms, sale]);
  });

  test("Sale aus einem Entwurf lässt sich darüber wieder freigeben", async () => {
    const s = await setup({ billing: false });
    const id = await s.addSale();
    await s.issue();
    await s.block(id, "Betrug");
    await s.flush();
    expect(await s.statements()).toEqual([]);
    const [entry] = await s.as("admin").query(adminApi.listBlocked, {});
    await s.unblock(entry.paymentId);
    await s.issue();
    expect(await s.statements()).toMatchObject([{ status: "draft", netEurCents: 1142 }]);
  });

  test("Provision nach Freigabe wie auf der Abrechnung: 0 bei Erstattung, Sandbox, ohne Zahlung oder Provision", async () => {
    const s = await setup();
    const ids = [
      await s.addSale(JAN_SALE, { hasConverted: false, refundedAt: 5 }),
      await s.addSale(JAN_SALE, { environment: "SANDBOX" }),
      await s.addSale(JAN_SALE, { commissionable: false }),
      await s.addSale(1, { hasConverted: undefined, convertedAt: undefined, price: undefined, status: "on_trial" }),
    ];
    for (const id of ids) await s.block(id, "x");
    const rows = await s.as("admin").query(adminApi.listBlocked, {});
    expect(rows.map((r) => r.commissionUsdCents)).toEqual([0, 0, 0, 0]);
    expect(rows.find((r) => r.paymentId === ids[0])!.isRefunded).toBe(true);
    expect(rows.find((r) => r.paymentId === ids[3])).toMatchObject({ paidAt: null, price: null });
  });
});

describe("Lauf, Erinnern, PDF", () => {
  test("rerun: nur einer gleichzeitig, auch nicht neben einem wartenden Versuch", async () => {
    const s = await setup();
    await s.addSale();
    const rerun = () => s.as("admin").mutation(adminApi.rerun, {});
    await rerun();
    expect(await s.jobs()).toHaveLength(1);
    expect(await refusal(rerun())).toContain("Lauf");
    await s.flush();
    expect(await s.statements()).toMatchObject([{ status: "pending" }]);

    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    await s.t.action(run.monthlyRun, {});
    expect(await refusal(rerun())).toContain("Lauf");
    expect(await s.jobs()).toHaveLength(1);
  });

  test("rerun: abgelehnt, solange der Lauf arbeitet; danach wieder möglich", async () => {
    const s = await setup();
    const rerun = () => s.as("admin").mutation(adminApi.rerun, {});
    let release!: () => void;
    fetchMock.mockImplementation(() => new Promise((resolve) => { release = () => resolve(new Response(ecbXml)); }));
    await rerun();
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(await refusal(rerun())).toContain("Lauf");
    release();
    await s.t.finishInProgressScheduledFunctions();
    await rerun();
    expect(await s.jobs()).toHaveLength(1);
  });

  test("remind nur bei fehlenden Daten", async () => {
    const s = await setup();
    await s.patchRow(s.owner, { email: "lena@example.org" }); // sonst nicht erreichbar
    const remind = (profileId = s.profileId) => s.as("admin").mutation(adminApi.remind, { profileId });
    expect(await refusal(remind())).toContain("vollständig");
    await s.patchBilling({ consentAt: undefined });
    await remind();
    await s.t.run((ctx) => ctx.db.delete(s.otherProfileId));
    expect(await refusal(remind(s.otherProfileId))).toBe("Affiliate-Profil nicht gefunden.");
  });

  test("retryPdf nur ohne fertiges PDF, auch für Stornos", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issued();
    const retry = (statementId: Id<"affiliate_statement">) => s.as("admin").mutation(adminApi.retryPdf, { statementId });
    const storno = await s.cancel(id);
    for (const x of [id, storno]) expect(await refusal(retry(x))).toContain("schon"); // das geplante PDF wartet noch
    await s.patchRow(storno, { pdfError: "kaputt" });
    now.mockReturnValue(RUN_MAR + 3 * 3_600_000); // der alte Versuch zählt nicht mehr
    await retry(storno);
    expect((await s.get(storno)).pdfError).toBeUndefined();
    const pdf = await s.t.run((ctx) => ctx.storage.store(new Blob(["pdf"])));
    await s.patchRow(id, { pdfStorageId: pdf });
    const before = await s.get(id);
    await retry(id);
    expect(await s.get(id)).toEqual(before);
  });
});

describe("Aussteller speichern", () => {
  test("berechnet alle Entwürfe neu, je Affiliate einmal; ohne Entwurf nichts", async () => {
    const s = await setup({ issuer: false });
    await s.addSale();
    await s.issue();
    // Tom hat einen Entwurf aus anderem Grund, z.B. weil dem Land des Ausstellers die Steuerregel fehlte
    await s.t.run((ctx) =>
      ctx.db.insert("affiliate_statement", {
        affiliateId: s.otherProfileId, kind: "statement", status: "draft", draftReason: "issuer_rule_missing", periodYear: 2027, periodMonth: 1,
        usdCents: 1, netEurCents: 1, vat: [], grossEurCents: 1, fxRate: 1, fxDate: "2027-02-26", createdAt: 1,
      }));
    await s.as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, issuer);
    expect((await s.jobs()).map((j) => j.args[0])).toEqual([{ profileId: s.profileId }, { profileId: s.otherProfileId }]);
    await s.flush();
    expect((await s.statements()).find((x) => x.affiliateId === s.profileId)).toMatchObject({ status: "pending", number: "GS-2027-0001" });
    await s.as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, { ...issuer, numberPrefix: "NB", validFromMs: at("2027-06-30T22:00Z") });
    expect(await s.jobs()).toEqual([]);
  });
});

describe("Apps löschen", () => {
  test("verweigert bei Referrals oder Verlängerungen, nichts wird gelöscht", async () => {
    const s = await setup();
    const remove = () => s.as("admin").mutation(api.apps.mutations.remove, { appId: s.appId });
    const renewal = await s.addRenewal(JAN_SALE);
    const { referralId } = (await s.t.run((ctx) => ctx.db.get(renewal)))!;
    expect(await refusal(remove())).toContain("Affiliate");
    await s.t.run((ctx) => ctx.db.delete(referralId));
    expect(await refusal(remove())).toContain("Affiliate"); // nur noch die Verlängerung
    expect(await s.t.run((ctx) => ctx.db.get(s.appId))).not.toBeNull();
    await s.t.run((ctx) => ctx.db.delete(renewal));
    await remove();
    expect(await s.t.run((ctx) => ctx.db.get(s.appId))).toBeNull();
  });
});
