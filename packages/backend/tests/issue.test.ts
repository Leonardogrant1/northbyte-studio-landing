import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import { Doc, Id } from "../convex/_generated/dataModel";
import crons from "../convex/crons";
import { BillingInput } from "../convex/affiliate_billing/validate";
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
const RUN_MAY = at("2027-05-01T05:00Z");
const JAN_SALE = at("2027-01-10T10:00Z");
const FEB_SALE = at("2027-02-10T10:00Z");
const JAN_START = at("2026-12-31T23:00Z");
const FEB_START = at("2027-01-31T23:00Z");
const HOUR = 3_600_000;

const IBAN = "DE89370400440532013000";
const billing: BillingInput = {
  name: "Lena Muster", street: "Weg 1", zip: "10115", city: "Berlin", country: "DE",
  taxStatus: "regular", taxNumber: "12/345/67890", payoutMethod: "iban", accountHolder: "Lena Muster", iban: IBAN,
};
const issuer = {
  name: "NorthByte", street: "Allee 2", zip: "20095", city: "Hamburg", country: "DE",
  taxNumber: "11/222/33333", numberPrefix: "GS", validFromMs: JAN_START,
};
const ecbXml = `<Cube><Cube time='2027-02-26'><Cube currency='USD' rate='1.25'/></Cube></Cube>`;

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

type Referral = Partial<Doc<"affiliate_referral">>;
type Renewal = Partial<Doc<"affiliate_renewal">>;

// Preis 102, 70 % nach Gebühr, 20 % Provision = 14,28 USD; bei Kurs 1,25 sind das 11,42 EUR.
async function setup(opts: { billing?: boolean; issuer?: boolean; limits?: boolean } = {}) {
  const t = convexTest(opts.limits ? { schema, modules, transactionLimits: true } : { schema, modules });
  const ids = await t.run(async (ctx) => {
    const admin = await ctx.db.insert("users", { clerkId: "admin", type: "admin", createdAt: 1, updatedAt: 1 });
    const appId = await ctx.db.insert("apps", { name: "Testapp", tagline: "", slug: "app", description: "", status: "live" });
    return { admin, appId, issuerId: opts.issuer === false ? null : await ctx.db.insert("billing_issuer", issuer) };
  });

  const addProfile = async (code: string, withBilling = true) => {
    const id = await t.run((ctx) =>
      ctx.db.insert("affiliate_profiles", { affiliateCode: code, commissionType: "percentage", commissionAmount: 20, isActive: true }));
    if (withBilling) await setBilling(id, {});
    return id;
  };
  const setBilling = (affiliateId: Id<"affiliate_profiles">, patch: Partial<Doc<"affiliate_billing">>) =>
    t.run(async (ctx) => {
      const row = await ctx.db.query("affiliate_billing").withIndex("by_affiliate", (q) => q.eq("affiliateId", affiliateId)).unique();
      if (row) await ctx.db.patch(row._id, patch);
      else await ctx.db.insert("affiliate_billing", { affiliateId, ...billing, consentAt: 1, updatedAt: 1, ...patch });
    });
  const profileId = await addProfile("A", opts.billing !== false);

  const addSale = (convertedAt: number, patch: Referral = {}) =>
    t.run((ctx) =>
      ctx.db.insert("affiliate_referral", {
        affiliateId: profileId, appId: ids.appId, status: "converted", hasConverted: true, convertedAt, price: 102,
        takehomePercentage: 0.7, commissionType: "percentage", commissionAmount: 20, createdAt: 1, ...patch,
      }));
  const addRenewal = async (createdAt: number, patch: Renewal = {}) => {
    const referralId = await addSale(1, { hasConverted: undefined, convertedAt: undefined });
    return await t.run((ctx) =>
      ctx.db.insert("affiliate_renewal", {
        referralId, affiliateId: profileId, appId: ids.appId, transactionId: `tx-${createdAt}`, commissionable: true, price: 102,
        takehomePercentage: 0.7, commissionType: "percentage", commissionAmount: 20, createdAt, ...patch,
      }));
  };
  const patchRow = (id: Id<any>, patch: object) => t.run((ctx) => ctx.db.patch(id, patch as any));
  const refund = (id: Id<"affiliate_referral">) => patchRow(id, { hasConverted: false, refundedAt: Date.now(), status: "refunded" });
  /** Lauf für den Monat, der zum Zeitpunkt `ms` fällig ist. */
  const issue = (ms = RUN_MAR, fxRate = 1.25, id = profileId) => {
    now.mockReturnValue(ms);
    const { year, month, endMs } = duePeriod(ms);
    return t.mutation(internal.affiliate_statements.issue.issueForProfile, { profileId: id, endMs, year, month, fxRate, fxDate: "2027-02-26" });
  };
  const statements = () => t.run((ctx) => ctx.db.query("affiliate_statement").collect());
  const items = () => t.run((ctx) => ctx.db.query("affiliate_statement_item").collect());
  const counters = () => t.run((ctx) => ctx.db.query("affiliate_statement_counter").collect());
  const profile = async (id = profileId) => (await t.run((ctx) => ctx.db.get(id)))!;
  /** Wartende Aufrufe, ohne PDFs und Benachrichtigungen (siehe statement-notifications.test.ts). */
  const jobs = async () =>
    (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect()))
      .filter((j) => j.state.kind === "pending" && !/(pdf(\.js)?:generate|dispatch(\.js)?:notify|mail(\.js)?:send)$/.test(j.name));
  return { t, ...ids, profileId, addProfile, setBilling, addSale, addRenewal, patchRow, refund, issue, statements, items, counters, profile, jobs };
}

const run = internal.affiliate_statements.run;

describe("issueForProfile: ausstellen", () => {
  test("Sale im Januar: ausgestellt mit Nummer, Kopien und Zeile", async () => {
    const s = await setup();
    const saleId = await s.addSale(JAN_SALE);
    const result = await s.issue();
    const [st, ...rest] = await s.statements();
    expect(rest).toEqual([]);
    expect(result).toEqual({ issued: [st._id], drafts: 0, grossEurCents: 1359 });
    expect(st).toMatchObject({
      status: "pending", kind: "statement", number: "GS-2027-0001", documentType: "credit_note", issuerId: s.issuerId,
      periodYear: 2027, periodMonth: 1, issuedAt: RUN_MAR, fxRate: 1.25, fxDate: "2027-02-26",
      usdCents: 1428, netEurCents: 1142, vat: [{ rate: 0.19, netCents: 1142, vatCents: 217 }], grossEurCents: 1359,
      taxStatus: "regular", payout: { method: "iban", last4: "3000" },
    });
    expect(st.issuer).toEqual({ name: "NorthByte", street: "Allee 2", zip: "20095", city: "Hamburg", country: "DE", taxNumber: "11/222/33333" });
    expect(st.recipient).toEqual({ name: "Lena Muster", street: "Weg 1", zip: "10115", city: "Berlin", country: "DE", taxNumber: "12/345/67890" });
    expect(JSON.stringify(st)).not.toContain(IBAN);
    expect(await s.items()).toMatchObject([{
      statementId: st._id, affiliateId: s.profileId, paymentId: saleId, paymentKey: saleId, kind: "sale", usdCents: 1428, eurCents: 1142,
      fxRate: 1.25, vatRate: 0.19, taxNoteKey: "regular", appId: s.appId, paidAt: JAN_SALE, isRenewal: false, price: 102,
      rateType: "percentage", rateAmount: 20,
    }]);
  });

  test("PayPal-Adresse nur maskiert", async () => {
    const s = await setup();
    await s.setBilling(s.profileId, { payoutMethod: "paypal", iban: undefined, accountHolder: undefined, paypalEmail: "lena@example.org" });
    await s.addSale(JAN_SALE);
    await s.issue();
    const [st] = await s.statements();
    expect(st.payout).toEqual({ method: "paypal", maskedEmail: "l•••@example.org" });
    expect(JSON.stringify(st)).not.toContain("lena@");
  });

  test("doppelter Aufruf, nacheinander und parallel: eine Abrechnung, Zähler 1", async () => {
    for (const parallel of [false, true]) {
      const s = await setup();
      await s.addSale(JAN_SALE);
      if (parallel) await Promise.all([s.issue(), s.issue()]);
      else {
        await s.issue();
        await s.issue();
      }
      expect(await s.statements()).toHaveLength(1);
      expect(await s.items()).toHaveLength(1);
      expect(await s.counters()).toMatchObject([{ prefix: "GS", year: 2027, value: 1 }]);
    }
  });

  test("Verlängerung zählt nach Zahlungsdatum, nur mit commissionable", async () => {
    const s = await setup();
    const id = await s.addRenewal(JAN_SALE);
    await s.addRenewal(JAN_SALE + 1, { commissionable: false });
    await s.addRenewal(FEB_SALE);
    await s.issue();
    expect(await s.items()).toMatchObject([{ paymentId: id, isRenewal: true, paidAt: JAN_SALE }]);
  });

  test("Sandbox, flat, fehlendes hasConverted, ohne Provision, zu früh, zu spät: nichts", async () => {
    const s = await setup();
    await s.addSale(JAN_SALE, { environment: "SANDBOX" });
    await s.addRenewal(JAN_SALE, { environment: "SANDBOX" });
    await s.addSale(JAN_SALE, { commissionType: "flat" });
    await s.addSale(JAN_SALE, { hasConverted: undefined });
    await s.addSale(JAN_SALE, { commissionable: false });
    await s.addSale(JAN_SALE, { price: 0 });
    await s.addSale(JAN_SALE, { price: 0.01 }); // rundet auf 0 Cent
    await s.addSale(JAN_START - 1);
    await s.addSale(FEB_START);
    expect(await s.issue()).toEqual({ issued: [], drafts: 0, grossEurCents: 0 });
    expect(await s.statements()).toEqual([]);
    expect(await s.counters()).toEqual([]);
  });

  test("Refund in der Haltefrist: Sale und Refund auf der Abrechnung; allein kein Dokument und kein Saldo", async () => {
    const s = await setup();
    await s.refund(await s.addSale(JAN_SALE));
    expect((await s.issue()).issued).toEqual([]);
    expect(await s.profile()).not.toHaveProperty("openBalanceEurCents");
    await s.addSale(JAN_SALE);
    await s.issue();
    expect((await s.items()).map((i) => i.eurCents).sort((a, b) => a - b)).toEqual([-1142, 1142, 1142]);
    expect((await s.statements())[0].netEurCents).toBe(1142);
  });

  test("Adresse und Aussteller später geändert: Kopien bleiben", async () => {
    const s = await setup();
    await s.addSale(JAN_SALE);
    await s.issue();
    const before = await s.statements();
    await s.setBilling(s.profileId, { street: "Neu 5", name: "Neu" });
    await s.patchRow(s.issuerId!, { name: "Andere" });
    await s.issue(RUN_APR);
    expect(await s.statements()).toEqual(before);
  });

  test("Nummer nach Ausstellungsjahr, nicht nach Abrechnungsmonat", async () => {
    const s = await setup();
    await s.addSale(at("2027-11-10T10:00Z"));
    await s.issue(at("2028-01-01T05:00Z"));
    expect((await s.statements())[0]).toMatchObject({ number: "GS-2028-0001", periodYear: 2027, periodMonth: 11 });
  });
});

describe("issueForProfile: Entwurf", () => {
  test("Daten fehlen: ein wachsender Entwurf, danach eine Abrechnung", async () => {
    const s = await setup({ billing: false });
    await s.addSale(JAN_SALE);
    await s.addSale(FEB_SALE);
    expect(await s.issue()).toEqual({ issued: [], drafts: 1, grossEurCents: 0 });
    const [first] = await s.statements();
    expect(first).toMatchObject({ status: "draft", draftReason: "billing_incomplete", netEurCents: 1142, periodMonth: 1, issuerId: s.issuerId });
    for (const f of ["number", "issuedAt", "recipient", "issuer", "payout"]) expect(first).not.toHaveProperty(f);

    await s.issue(RUN_APR);
    expect(await s.statements()).toMatchObject([{ status: "draft", netEurCents: 2284, periodMonth: 2 }]);
    expect(await s.items()).toEqual([]);
    expect(await s.counters()).toEqual([]);

    await s.setBilling(s.profileId, {});
    await s.issue(RUN_APR);
    const all = await s.statements();
    expect(all).toMatchObject([{ status: "pending", number: "GS-2027-0001", netEurCents: 2284 }]);
    expect(all[0]).not.toHaveProperty("draftReason");
    expect(await s.items()).toHaveLength(2);
  });

  test("Gründe: kein Aussteller, Zustimmung, Steuerregel, USt-IdNr., Zeichen", async () => {
    const cases: [string, (s: Awaited<ReturnType<typeof setup>>) => Promise<unknown>][] = [
      ["no_issuer", (s) => s.t.run((ctx) => ctx.db.delete(s.issuerId!))],
      ["billing_incomplete", (s) => s.setBilling(s.profileId, { consentAt: undefined })],
      ["issuer_rule_missing", (s) => s.patchRow(s.issuerId!, { country: "US" })],
      ["eu_without_vat_id", (s) => s.setBilling(s.profileId, { country: "AT", taxStatus: "foreign_business", noVatId: true })],
      ["unprintable_characters", (s) => s.setBilling(s.profileId, { name: "漢字" })],
      ["unprintable_characters", (s) => s.setBilling(s.profileId, { city: "北京" })],
      ["unprintable_characters", (s) => s.patchRow(s.issuerId!, { name: "漢字" })],
      ["unprintable_characters", (s) => s.patchRow(s.appId, { name: "漢字" })],
      ["app_missing", (s) => s.t.run((ctx) => ctx.db.delete(s.appId))],
    ];
    for (const [reason, prepare] of cases) {
      const s = await setup();
      await s.addSale(JAN_SALE);
      await prepare(s);
      expect(await s.issue(), reason).toMatchObject({ issued: [], drafts: 1 });
      expect(await s.statements()).toMatchObject([{ status: "draft", draftReason: reason }]);
      expect(await s.items()).toEqual([]);
      expect(await s.counters()).toEqual([]);
    }
  });

  test("Entwurf ohne Aussteller verschwindet, sobald es einen gibt", async () => {
    const s = await setup({ issuer: false });
    await s.addSale(JAN_SALE);
    await s.issue();
    expect((await s.statements())[0]).not.toHaveProperty("issuerId");
    await s.t.run((ctx) => ctx.db.insert("billing_issuer", issuer));
    await s.issue();
    expect(await s.statements()).toMatchObject([{ status: "pending" }]);
  });

  test("nichts mehr offen: Entwurf wird gelöscht", async () => {
    const s = await setup({ billing: false });
    const id = await s.addSale(JAN_SALE);
    await s.issue();
    await s.patchRow(id, { blocked: { at: 1, by: s.admin, reason: "Betrug" } });
    await s.issue();
    expect(await s.statements()).toEqual([]);
  });
});

describe("issueForProfile: Korrekturen", () => {
  test("nur Refund offen: Minusbetrag, später verrechnet und gelöscht", async () => {
    const s = await setup();
    const id = await s.addSale(JAN_SALE);
    await s.issue();
    await s.refund(id);
    expect(await s.issue(RUN_APR, 1.1)).toEqual({ issued: [], drafts: 0, grossEurCents: 0 });
    expect((await s.profile()).openBalanceEurCents).toBe(-1359);
    expect(await s.statements()).toHaveLength(1);

    await s.addSale(at("2027-03-10T10:00Z"), { price: 204 });
    await s.issue(RUN_MAY, 1.25);
    expect(await s.profile()).not.toHaveProperty("openBalanceEurCents");
    const [, second] = await s.statements();
    expect(second).toMatchObject({ number: "GS-2027-0002", netEurCents: 2285 - 1142 });
    // Korrektur behält Datum und Angaben der ursprünglichen Zahlung
    expect((await s.items()).filter((i) => i.statementId === second._id && i.kind === "refund")).toMatchObject([{ paidAt: JAN_SALE, price: 102 }]);
  });

  test.each(["pending", "paid"] as const)("%s bleibt bei einer Korrektur unverändert", async (status) => {
    const s = await setup();
    const id = await s.addSale(JAN_SALE);
    await s.issue();
    const [st] = await s.statements();
    await s.patchRow(st._id, { status });
    const before = await s.statements();
    await s.refund(id);
    await s.addSale(FEB_SALE, { price: 204 });
    await s.issue(RUN_APR);
    const after = await s.statements();
    expect(after).toHaveLength(2);
    expect(after[0]).toEqual(before[0]);
  });

  test("stornierte Abrechnung gibt ihre Zahlungen frei", async () => {
    const s = await setup();
    await s.addSale(JAN_SALE);
    await s.issue();
    const [st] = await s.statements();
    await s.patchRow(st._id, { status: "cancelled" });
    await s.issue();
    expect(await s.statements()).toMatchObject([{ status: "cancelled", number: "GS-2027-0001" }, { status: "pending", number: "GS-2027-0002" }]);
  });

  test("verbuchte Zahlung bleibt im Lauf, auch wenn die Filter nicht mehr passen", async () => {
    const changes: Referral[] = [
      { commissionable: false }, { price: 0 }, { commissionType: "flat" }, { environment: "SANDBOX" }, { convertedAt: undefined },
    ];
    for (const change of changes) {
      const s = await setup();
      const id = await s.addSale(JAN_SALE);
      await s.issue();
      await s.patchRow(id, change);
      await s.issue(RUN_APR);
      expect(await s.profile()).not.toHaveProperty("openBalanceEurCents");
      await s.refund(id);
      await s.issue(RUN_APR);
      expect((await s.profile()).openBalanceEurCents, JSON.stringify(change)).toBe(-1359);
    }
  });

  test("Steuerstatus gewechselt: Korrektur behält Satz und Hinweis", async () => {
    const s = await setup();
    const id = await s.addSale(JAN_SALE);
    await s.issue();
    await s.setBilling(s.profileId, { taxStatus: "small_business" });
    await s.refund(id);
    await s.addSale(FEB_SALE, { price: 204 });
    await s.issue(RUN_APR);
    const [, second] = await s.statements();
    const lines = (await s.items()).filter((i) => i.statementId === second._id);
    expect(lines.find((l) => l.kind === "refund")).toMatchObject({ vatRate: 0.19, taxNoteKey: "regular", eurCents: -1142 });
    expect(lines.find((l) => l.kind === "sale")).toMatchObject({ vatRate: 0, taxNoteKey: "small_business" });
  });

  test("Netto positiv, Brutto durch alte USt. nicht: kein Dokument mit Minusbetrag", async () => {
    const s = await setup();
    const id = await s.addSale(JAN_SALE);
    await s.issue();
    await s.setBilling(s.profileId, { taxStatus: "small_business" });
    await s.refund(id);
    await s.addSale(FEB_SALE, { price: 110 }); // 12,32 EUR gegen 11,42 + 2,17
    expect((await s.issue(RUN_APR)).issued).toEqual([]);
    expect((await s.profile()).openBalanceEurCents).toBe(1232 - 1359);
  });

  test("tausende verbuchte Zahlungen: der nächste Lauf bleibt unter den Grenzen von Convex", async () => {
    const s = await setup({ limits: true });
    const COUNT = 4200; // über 4.096 Lesezugriffen je Mutation
    for (let done = 0; done < COUNT; done += 1050) {
      await s.t.run(async (ctx) => {
        for (let i = 0; i < 1050; i++) {
          await ctx.db.insert("affiliate_referral", {
            affiliateId: s.profileId, appId: s.appId, status: "converted", hasConverted: true, convertedAt: JAN_SALE, price: 102,
            takehomePercentage: 0.7, commissionType: "percentage", commissionAmount: 20, createdAt: 1,
          });
        }
      });
    }
    expect((await s.issue()).issued).toHaveLength(1);
    await s.addSale(FEB_SALE);
    expect((await s.issue(RUN_APR)).issued).toHaveLength(1);
    expect((await s.statements()).map((x) => x.netEurCents)).toEqual([COUNT * 1142, 1142]);
  }, 60_000);

  test("mehrere gleiche Korrekturzeilen bleiben einzeln", async () => {
    const s = await setup();
    const id = await s.addSale(JAN_SALE);
    await s.issue();
    const [item] = await s.items();
    // Zwei Rückbuchungen verbucht, Zahlung gilt aber wieder: zwei gleiche Zeilen fehlen
    await s.t.run(async (ctx) => {
      const { _id, _creationTime, ...row } = item;
      for (let i = 0; i < 2; i++) await ctx.db.insert("affiliate_statement_item", { ...row, kind: "refund", usdCents: -1428, eurCents: -1142 });
    });
    await s.issue(RUN_APR);
    const [, second] = await s.statements();
    expect((await s.items()).filter((i) => i.statementId === second._id)).toMatchObject([
      { kind: "reversal", eurCents: 1142, paymentId: id }, { kind: "reversal", eurCents: 1142, paymentId: id },
    ]);
  });

  test("Ausstellerwechsel: zwei Dokumente, Refund bleibt beim alten Aussteller", async () => {
    const s = await setup();
    const newIssuer = await s.t.run((ctx) => ctx.db.insert("billing_issuer", { ...issuer, name: "Neu", numberPrefix: "NB", validFromMs: FEB_START }));
    const jan = await s.addSale(JAN_SALE);
    await s.addSale(FEB_SALE);
    const { issued } = await s.issue(RUN_APR);
    expect(issued).toHaveLength(2);
    expect(await s.statements()).toMatchObject([
      { number: "GS-2027-0001", issuerId: s.issuerId, netEurCents: 1142 }, { number: "NB-2027-0001", issuerId: newIssuer, netEurCents: 1142 },
    ]);

    // Refund beim alten Aussteller und neuer Sale beim neuen werden nicht miteinander verrechnet
    await s.refund(jan);
    await s.addSale(at("2027-03-10T10:00Z"));
    await s.issue(RUN_MAY);
    expect((await s.statements())[2]).toMatchObject({ number: "NB-2027-0002", netEurCents: 1142 });
    expect((await s.profile()).openBalanceEurCents).toBe(-1359);
  });

  test("verbuchte Zahlung bleibt beim Aussteller ihrer Abrechnung, auch wenn ein früherer Beginn dazukommt", async () => {
    const s = await setup();
    const id = await s.addSale(JAN_SALE);
    await s.issue();
    await s.t.run((ctx) => ctx.db.insert("billing_issuer", { ...issuer, numberPrefix: "NB", validFromMs: JAN_START + 1 }));
    await s.refund(id);
    await s.addSale(JAN_SALE + 1); // gehört zum neuen
    await s.issue();
    expect((await s.statements())[1]).toMatchObject({ number: "NB-2027-0001", netEurCents: 1142 });
    expect((await s.profile()).openBalanceEurCents).toBe(-1359);
  });
});

/** Macht die verbuchten Zeilen unstimmig, damit computeLines wirft. */
async function corrupt(s: Awaited<ReturnType<typeof setup>>, affiliateId: Id<"affiliate_profiles">) {
  await s.addSale(JAN_SALE, { affiliateId });
  await s.issue(RUN_MAR, 1.25, affiliateId);
  await s.t.run(async (ctx) => {
    const item = (await ctx.db.query("affiliate_statement_item").withIndex("by_affiliate", (q) => q.eq("affiliateId", affiliateId)).first())!;
    const { _id, _creationTime, ...row } = item;
    await ctx.db.insert("affiliate_statement_item", { ...row, usdCents: 500, eurCents: 400 });
  });
  await s.addSale(FEB_SALE, { affiliateId });
}

describe("monthlyRun", () => {
  test("Cron am 1. des Monats um 05:00 UTC, zur Sicherheit noch einmal um 11:00", () => {
    expect(JSON.parse((crons as any).export())).toMatchObject({
      "affiliate statements": { schedule: { type: "cron", cron: "0 5 1 * *" }, name: "affiliate_statements/run:monthlyRun" },
      "affiliate statements repeat": { schedule: { type: "cron", cron: "0 11 1 * *" }, name: "affiliate_statements/run:monthlyRun", args: [{ isRepeat: true }] },
    });
  });

  test("stellt für alle aus; ein Fehler stoppt die anderen nicht", async () => {
    const s = await setup();
    await s.addSale(JAN_SALE);
    const bad = await s.addProfile("B");
    await corrupt(s, bad);
    const last = await s.addProfile("C");
    await s.addSale(FEB_SALE, { affiliateId: last });
    const noData = await s.addProfile("D", false);
    await s.addSale(FEB_SALE, { affiliateId: noData });

    now.mockReturnValue(RUN_APR);
    const result = await s.t.action(run.monthlyRun, {});
    expect(result).toMatchObject({ issued: 2, drafts: 1, failed: 1, grossEurCents: 2 * 1359 });
    expect(result!.failures).toHaveLength(1);
    expect(result!.failures[0]).toMatchObject({ profileId: bad, reason: expect.stringContaining("kein Vielfaches") });
    expect((await s.statements()).filter((x) => x.affiliateId === bad)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("heute (Dezember 2026) wird nichts ausgestellt", async () => {
    const s = await setup();
    const today = at("2026-12-30T10:00Z");
    await s.addSale(today);
    await s.addSale(at("2026-10-15T10:00Z"));
    for (const ms of [today, at("2027-02-28T10:00Z")]) {
      now.mockReturnValue(ms);
      expect(await s.t.action(run.monthlyRun, {})).toBeNull();
    }
    // Vor dem ersten Abrechnungsmonat passiert gar nichts: kein Kurs, keine Meldung, kein gespeicherter Lauf
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await s.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).toEqual([]);
    expect(await s.t.run((ctx) => ctx.db.query("affiliate_statement_run").collect())).toEqual([]);
    expect(await s.statements()).toEqual([]);
  });

  test("Kurs nicht abrufbar: ein Versuch in einer Stunde, auch bei mehreren Läufen, danach ausgestellt", async () => {
    const s = await setup();
    await s.addSale(JAN_SALE);
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    expect(await s.t.action(run.monthlyRun, {})).toBeNull();
    expect(await s.t.action(run.monthlyRun, {})).toBeNull();
    expect(await s.jobs()).toMatchObject([{ scheduledTime: RUN_MAR + HOUR }]);
    expect(await s.statements()).toEqual([]);

    // Wieder ein Fehler: die Kette läuft mit genau einem Versuch weiter
    now.mockReturnValue(RUN_MAR + HOUR);
    vi.advanceTimersByTime(HOUR);
    await s.t.finishInProgressScheduledFunctions();
    expect(await s.jobs()).toMatchObject([{ scheduledTime: RUN_MAR + 2 * HOUR }]);

    fetchMock.mockImplementation(async () => new Response(ecbXml));
    now.mockReturnValue(RUN_MAR + 2 * HOUR);
    vi.advanceTimersByTime(HOUR);
    await s.t.finishInProgressScheduledFunctions();
    expect(await s.statements()).toMatchObject([{ status: "pending" }]);
    expect(await s.jobs()).toEqual([]);
  });
});

describe("earlyRun: Januar 2027 schon im Februar, nur für AP10 und BARON47", () => {
  const RUN_FEB = at("2027-02-01T05:00Z");
  async function early(withBilling = true) {
    const s = await setup();
    const ap10 = await s.addProfile("AP10", withBilling);
    const baron = await s.addProfile("BARON47");
    for (const affiliateId of [s.profileId, ap10, baron]) {
      await s.addSale(JAN_SALE, { affiliateId });
      await s.addSale(FEB_SALE, { affiliateId });
    }
    now.mockReturnValue(RUN_FEB);
    const of = async (id: Id<"affiliate_profiles">) => (await s.statements()).filter((x) => x.affiliateId === id);
    return { ...s, ap10, baron, of };
  }

  test("Crons am 1. Februar um 05:00 und 11:00 UTC", () => {
    expect(JSON.parse((crons as any).export())).toMatchObject({
      "affiliate statements early": { schedule: { type: "cron", cron: "0 5 1 2 *" }, name: "affiliate_statements/run:earlyRun" },
      "affiliate statements early repeat": { schedule: { type: "cron", cron: "0 11 1 2 *" }, name: "affiliate_statements/run:earlyRun" },
    });
  });

  test("nur die beiden und nur Januar; zweimal laufen stellt nichts doppelt aus", async () => {
    const s = await early();
    expect(await s.t.action(run.earlyRun, {})).toMatchObject({ issued: 2, drafts: 0, failed: 0, grossEurCents: 2 * 1359 });
    now.mockReturnValue(RUN_FEB + 6 * HOUR);
    expect(await s.t.action(run.earlyRun, {})).toMatchObject({ issued: 0, drafts: 0 });
    for (const id of [s.ap10, s.baron]) expect(await s.of(id)).toMatchObject([{ status: "pending", periodYear: 2027, periodMonth: 1, grossEurCents: 1359 }]);
    expect(await s.of(s.profileId)).toEqual([]);
    // Zählt nicht als Lauf für Januar
    expect(await s.t.run((ctx) => ctx.db.query("affiliate_statement_run").collect())).toEqual([]);
  });

  test("danach wie alle: im März nichts Neues, im April der Februar", async () => {
    const s = await early();
    await s.t.action(run.earlyRun, {});
    now.mockReturnValue(RUN_MAR);
    expect(await s.t.action(run.monthlyRun, {})).toMatchObject({ issued: 1 }); // nur der andere Affiliate
    expect(await s.of(s.ap10)).toHaveLength(1);
    now.mockReturnValue(RUN_APR);
    expect(await s.t.action(run.monthlyRun, {})).toMatchObject({ issued: 3 });
    expect((await s.of(s.ap10)).map((x) => x.periodMonth)).toEqual([1, 2]);
  });

  test("Erstattung nach der frühen Auszahlung wird mit dem Februar verrechnet", async () => {
    const s = await early();
    await s.addSale(FEB_SALE, { affiliateId: s.ap10 });
    await s.t.action(run.earlyRun, {});
    const sale = (await s.t.run((ctx) => ctx.db.query("affiliate_referral").collect())).find((r) => r.affiliateId === s.ap10 && r.convertedAt === JAN_SALE)!;
    now.mockReturnValue(at("2027-02-15T10:00Z"));
    await s.refund(sale._id);
    now.mockReturnValue(RUN_APR);
    await s.t.action(run.monthlyRun, {});
    expect((await s.of(s.ap10)).map((x) => x.usdCents)).toEqual([1428, 2 * 1428 - 1428]);
  });

  test("fehlende Daten: Entwurf, der noch im Februar für Januar ausgestellt wird", async () => {
    const s = await early(false);
    expect(await s.t.action(run.earlyRun, {})).toMatchObject({ issued: 1, drafts: 1 });
    now.mockReturnValue(at("2027-02-10T12:00Z"));
    await s.setBilling(s.ap10, {});
    expect(await s.t.action(run.issueForAffiliate, { profileId: s.ap10 })).toMatchObject({ issued: 1 });
    expect(await s.of(s.ap10)).toMatchObject([{ status: "pending", periodMonth: 1, grossEurCents: 1359 }]);
  });

  test("Kurs nicht abrufbar: beide werden eine Stunde später ausgestellt", async () => {
    const s = await early();
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    expect(await s.t.action(run.earlyRun, {})).toBeNull();
    expect((await s.jobs()).map((j) => j.args[0])).toEqual([s.ap10, s.baron].map((profileId) => ({ profileId, reissue: true, retry: true })));
    fetchMock.mockImplementation(async () => new Response(ecbXml));
    now.mockReturnValue(RUN_FEB + HOUR);
    vi.advanceTimersByTime(HOUR);
    await s.t.finishInProgressScheduledFunctions();
    expect(await s.of(s.ap10)).toMatchObject([{ status: "pending", periodMonth: 1 }]);
    expect(await s.of(s.baron)).toMatchObject([{ status: "pending", periodMonth: 1 }]);
  });

  test("außerhalb des Februars 2027 passiert nichts, auch nicht ein Jahr später", async () => {
    const s = await early();
    for (const ms of [at("2027-01-31T22:59Z"), at("2027-02-28T23:00Z"), at("2028-02-01T05:00Z")]) {
      now.mockReturnValue(ms);
      expect(await s.t.action(run.earlyRun, {})).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await s.statements()).toEqual([]);
  });
});

describe("issueForAffiliate", () => {
  test("ohne Entwurf und ohne reissue passiert nichts", async () => {
    const s = await setup();
    await s.addSale(JAN_SALE);
    expect(await s.t.action(run.issueForAffiliate, { profileId: s.profileId })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await s.statements()).toEqual([]);
    expect(await s.t.action(run.issueForAffiliate, { profileId: s.profileId, reissue: true })).toMatchObject({ issued: 1, failed: 0 });
    expect(await s.statements()).toHaveLength(1);
  });

  test("Fehler der Berechnung zählt als failed und wirft nicht", async () => {
    const s = await setup();
    await corrupt(s, s.profileId);
    now.mockReturnValue(RUN_APR);
    expect(await s.t.action(run.issueForAffiliate, { profileId: s.profileId, reissue: true })).toMatchObject({ issued: 0, failed: 1 });
  });

  test("Kursfehler: höchstens ein Versuch je Affiliate, reissue geht nicht verloren", async () => {
    const s = await setup({ billing: false });
    const other = await s.addProfile("B", false);
    await s.addSale(JAN_SALE);
    await s.addSale(JAN_SALE, { affiliateId: other });
    await s.issue();
    await s.issue(RUN_MAR, 1.25, other);
    fetchMock.mockImplementation(async () => { throw new Error("offline"); });
    const call = (profileId: Id<"affiliate_profiles">, reissue?: boolean) => s.t.action(run.issueForAffiliate, { profileId, reissue });
    await call(s.profileId);
    await call(s.profileId);
    expect(await s.jobs()).toHaveLength(1);
    await call(other);
    expect(await s.jobs()).toHaveLength(2);
    await call(s.profileId, true);
    await call(s.profileId, true);
    await call(s.profileId);
    expect((await s.jobs()).map((j) => j.args[0])).toEqual([
      { profileId: s.profileId, retry: true }, { profileId: other, retry: true }, { profileId: s.profileId, reissue: true, retry: true },
    ]);
  });

  test("Speichern der Daten stellt den Entwurf sofort aus; ohne Entwurf wird nichts geplant", async () => {
    const s = await setup({ billing: false });
    await s.addSale(JAN_SALE);
    const save = () =>
      s.t.withIdentity({ subject: "admin" }).mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: s.profileId, billing, consentNote: "Vertrag" });
    await save();
    expect(await s.jobs()).toEqual([]);

    await s.t.run(async (ctx) => {
      for (const row of await ctx.db.query("affiliate_billing").collect()) await ctx.db.delete(row._id);
    });
    await s.issue();
    expect(await s.statements()).toMatchObject([{ status: "draft" }]);
    await save();
    expect(await s.jobs()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await s.t.finishInProgressScheduledFunctions();
    expect(await s.statements()).toMatchObject([{ status: "pending", number: "GS-2027-0001" }]);
    await save();
    expect(await s.jobs()).toEqual([]);
  });
});
