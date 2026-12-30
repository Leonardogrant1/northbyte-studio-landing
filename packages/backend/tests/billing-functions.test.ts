import { afterEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import { Id } from "../convex/_generated/dataModel";
import { isBillingComplete, issuerForPayment } from "../convex/affiliate_billing/queries";
import { BILLING_CHANGED, BillingInput } from "../convex/affiliate_billing/validate";
import { isBerlinMonthStart } from "../convex/affiliate_statements/period";
import schema from "../convex/schema";
import { modules, SECRET, useConvexTestEnv } from "./helpers";

useConvexTestEnv();

type T = ReturnType<typeof convexTest>;

const IBAN = "DE89370400440532013000";
const billing: BillingInput = {
  name: "Lena Muster",
  street: "Weg 1",
  zip: "10115",
  city: "Berlin",
  country: "DE",
  taxStatus: "regular",
  taxNumber: "12/345/67890",
  payoutMethod: "iban",
  accountHolder: "Lena Muster",
  iban: IBAN,
};

const JAN = Date.UTC(2026, 11, 31, 23);
const FEB = Date.UTC(2027, 0, 31, 23);
const MAR = Date.UTC(2027, 1, 28, 23);
const JUL = Date.UTC(2027, 5, 30, 22); // Sommerzeit

const issuer = {
  name: "NorthByte",
  street: "Allee 2",
  zip: "20095",
  city: "Hamburg",
  country: "DE",
  taxNumber: "11/222/33333",
  numberPrefix: "GS",
  validFromMs: JAN,
};

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const user = (clerkId: string, type: "admin" | "affiliate" | "support" | "creator") =>
      ctx.db.insert("users", { clerkId, type, email: `${clerkId}@example.com`, createdAt: 1, updatedAt: 1 });
    const profile = (affiliateCode: string, userId?: Id<"users">) =>
      ctx.db.insert("affiliate_profiles", {
        userId, affiliateCode, commissionType: "percentage", commissionAmount: 20, isActive: true,
      });
    const admin = await user("admin", "admin");
    const userA = await user("a", "affiliate");
    const userB = await user("b", "affiliate");
    await user("support", "support");
    await user("creator", "creator");
    return {
      admin, userA, userB,
      profileA: await profile("A", userA),
      profileB: await profile("B", userB),
      standalone: await profile("S"),
    };
  });
  return { t, ...ids, as: (subject: string) => t.withIdentity({ subject }) };
}

const rows = (t: T) => t.run((ctx) => ctx.db.query("affiliate_billing").collect());

type Status = "draft" | "pending" | "paid" | "cancelled";
const addStatement = (
  t: T,
  affiliateId: Id<"affiliate_profiles">,
  status: Status,
  opts: { issuerId?: Id<"billing_issuer">; year?: number; month?: number } = {},
) =>
  t.run((ctx) =>
    ctx.db.insert("affiliate_statement", {
      affiliateId,
      issuerId: opts.issuerId,
      kind: "statement",
      status,
      periodYear: opts.year ?? 2027,
      periodMonth: opts.month ?? 1,
      usdCents: 100, netEurCents: 90, vat: [{ rate: 0.19, netCents: 90, vatCents: 17 }], grossEurCents: 107,
      fxRate: 1.1, fxDate: "2027-03-01", createdAt: 1,
    }),
  );

async function errorOf(p: Promise<unknown>): Promise<ConvexError<any>> {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(ConvexError);
  return err;
}

const fieldsOf = async (p: Promise<unknown>) => (await errorOf(p)).data.fields.map((f: any) => f.field);

describe("Abrechnungsdaten: Zugriff", () => {
  test("jeder Affiliate sieht nur seine Daten", async () => {
    const { as } = await setup();
    await as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing, consent: true });
    await as("b").mutation(api.affiliate_billing.mutations.saveMine, { billing: { ...billing, name: "Tom" }, consent: true });
    expect((await as("a").query(api.affiliate_billing.queries.getMine))?.billing?.name).toBe("Lena Muster");
    expect((await as("b").query(api.affiliate_billing.queries.getMine))?.billing?.name).toBe("Tom");
  });

  test("getMine ohne Daten, ohne Profil und ohne Login", async () => {
    const { t, as } = await setup();
    expect(await as("a").query(api.affiliate_billing.queries.getMine)).toEqual({ billing: null, meta: { complete: false } });
    for (const who of ["support", "creator", "admin", "unbekannt"]) {
      expect(await as(who).query(api.affiliate_billing.queries.getMine)).toBeNull();
    }
    expect(await t.query(api.affiliate_billing.queries.getMine)).toBeNull();
  });

  test("saveMine ohne Profil oder Login wirft", async () => {
    const { t, as } = await setup();
    await expect(t.mutation(api.affiliate_billing.mutations.saveMine, { billing, consent: true })).rejects.toThrow("Unauthenticated");
    expect((await errorOf(as("support").mutation(api.affiliate_billing.mutations.saveMine, { billing, consent: true }))).data).toEqual({
      message: "Affiliate-Profil nicht gefunden.",
      messages: { de: "Affiliate-Profil nicht gefunden.", en: "Affiliate profile not found." },
      fields: [],
    });
    expect(await rows(t)).toEqual([]);
  });

  test("Admin-Funktionen werfen für alle anderen", async () => {
    const { t, as, profileA } = await setup();
    for (const who of ["a", "support", "creator"]) {
      const c = as(who);
      await expect(c.query(api.affiliate_billing.queries.getForProfile, { profileId: profileA })).rejects.toThrow("Unauthorized");
      await expect(c.query(api.affiliate_billing.queries.listIssuers)).rejects.toThrow("Unauthorized");
      await expect(c.mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: profileA, billing })).rejects.toThrow("Unauthorized");
      await expect(c.mutation(api.affiliate_billing.mutations.saveIssuer, issuer)).rejects.toThrow("Unauthorized");
    }
    expect(await rows(t)).toEqual([]);
  });

  test("generische Funktionen geben Abrechnungstabellen nicht heraus und ändern sie nicht", async () => {
    const { t, as, profileA } = await setup();
    await as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing, consent: true });
    const billingId = (await rows(t))[0]._id;
    const statementId = await addStatement(t, profileA, "pending");
    const auth = { serverSecret: SECRET };
    for (const table of ["affiliate_billing", "billing_issuer", "affiliate_statement", "affiliate_statement_item", "affiliate_statement_counter", "affiliate_statement_run"]) {
      await expect(t.query(api.generic.queries.getAll, { ...auth, table })).rejects.toThrow("nicht erlaubt");
      await expect(t.query(api.generic.queries.findByField, { ...auth, table, field: "name", value: "x" })).rejects.toThrow("nicht erlaubt");
      await expect(t.query(api.generic.queries.findByFilters, { ...auth, table, conditions: [] })).rejects.toThrow("nicht erlaubt");
    }
    const runId = await t.run((ctx) => ctx.db.insert("affiliate_statement_run", { periodYear: 2027, periodMonth: 1, finishedAt: 1, issued: 0, drafts: 0, failed: 0 }));
    for (const id of [billingId, statementId, runId]) {
      await expect(as("admin").query(api.generic.queries.getById, { id })).rejects.toThrow("nicht erlaubt");
      await expect(as("admin").mutation(api.generic.mutations.updateById, { id, patch: {} })).rejects.toThrow("nicht erlaubt");
    }
    // Andere Tabellen gehen weiter
    expect((await t.query(api.generic.queries.getById, { ...auth, id: profileA }))?._id).toBe(profileA);
    expect(await t.query(api.generic.queries.getAll, { ...auth, table: "affiliate_profiles" })).toHaveLength(3);
  });
});

describe("Abrechnungsdaten: Speichern", () => {
  test("ungültige IBAN: Feldmeldung, nichts gespeichert, kein Wert in der Meldung", async () => {
    const { t, as } = await setup();
    const bad = "DE00370400440532013000";
    const err = await errorOf(
      as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing: { ...billing, iban: bad }, consent: true }),
    );
    expect(err.data).toEqual({
      message: "Die IBAN ist ungültig.",
      fields: [{ field: "iban", message: { de: "Die IBAN ist ungültig.", en: "The IBAN is invalid." } }],
    });
    expect(JSON.stringify(err.data)).not.toContain(bad);
    expect(await rows(t)).toEqual([]);
  });

  test("ungültige Änderung lässt die alten Daten stehen", async () => {
    const { t, as } = await setup();
    const save = (b: BillingInput) => as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing: b, consent: true });
    await save(billing);
    const before = await rows(t);
    await errorOf(save({ ...billing, name: " ", iban: "x" }));
    expect(await rows(t)).toEqual(before);
  });

  test("normalisiert; nicht mehr passende Felder verschwinden wirklich", async () => {
    const { t, as } = await setup();
    const save = (b: BillingInput) => as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing: b, consent: true });
    await save({ ...billing, name: "  Lena ", iban: "de89 3704 0044 0532 0130 00", bic: "cobadeffxxx" });
    expect((await rows(t))[0]).toMatchObject({ name: "Lena", iban: IBAN, bic: "COBADEFFXXX" });

    await save({ ...billing, bic: "COBADEFFXXX", taxStatus: "private", payoutMethod: "paypal", paypalEmail: "lena@example.com" });
    const all = await rows(t);
    expect(all).toHaveLength(1);
    for (const gone of ["iban", "bic", "accountHolder", "taxNumber"]) expect(all[0]).not.toHaveProperty(gone);
    expect(all[0].paypalEmail).toBe("lena@example.com");
  });

  test("ohne Zustimmung gespeichert, aber unvollständig; spätere Zustimmung macht vollständig", async () => {
    const { t, as, userA } = await setup();
    const save = (consent: boolean) => as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing, consent });
    const get = () => as("a").query(api.affiliate_billing.queries.getMine);
    await save(false);
    expect(await get()).toMatchObject({ meta: { complete: false }, billing: { name: "Lena Muster" } });
    expect((await rows(t))[0]).not.toHaveProperty("consentAt");
    await save(true);
    expect((await get())?.meta.complete).toBe(true);
    expect((await rows(t))[0].consentBy).toBe(userA);
  });

  test("Zustimmung bleibt: weder consent false noch erneutes true ändern sie", async () => {
    const { t, as } = await setup();
    const now = vi.spyOn(Date, "now");
    try {
      const save = (consent: boolean) => as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing, consent });
      now.mockReturnValue(1000);
      await save(true);
      now.mockReturnValue(2000);
      await save(false);
      expect((await rows(t))[0]).toMatchObject({ consentAt: 1000, updatedAt: 2000 });
      now.mockReturnValue(3000);
      await save(true);
      expect((await rows(t))[0]).toMatchObject({ consentAt: 1000, updatedAt: 3000 });
    } finally {
      now.mockRestore();
    }
  });

  test("Zustimmung durch den Admin: Admin und Notiz, nur mit Notiz", async () => {
    const { t, as, admin, profileA } = await setup();
    const save = (consentNote?: string) =>
      as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: profileA, billing, consentNote });
    await save();
    await save("   ");
    expect((await rows(t))[0]).not.toHaveProperty("consentAt");
    expect((await rows(t))[0]).not.toHaveProperty("consentNote");

    await save(" per Mail am 3.1. ");
    expect((await rows(t))[0]).toMatchObject({ consentBy: admin, consentNote: "per Mail am 3.1." });
    const { consentAt } = (await rows(t))[0];
    expect(consentAt).toBeTypeOf("number");

    // Spätere Änderungen, auch durch den Affiliate selbst, lassen die Zustimmung stehen
    await save("andere Notiz");
    await as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing: { ...billing, city: "Köln" }, consent: true });
    expect(await rows(t)).toHaveLength(1);
    expect((await rows(t))[0]).toMatchObject({ city: "Köln", consentAt, consentBy: admin, consentNote: "per Mail am 3.1." });
  });

  test("getMine verschweigt, wer zugestimmt hat; getForProfile zeigt es dem Admin", async () => {
    const { as, admin, standalone, profileA } = await setup();
    for (const profileId of [profileA, standalone]) {
      await as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId, billing, consentNote: "Vertrag" });
      expect(await as("admin").query(api.affiliate_billing.queries.getForProfile, { profileId })).toMatchObject({
        billing: { iban: IBAN },
        meta: { complete: true, consentBy: admin, consentNote: "Vertrag" },
      });
    }
    const mine = await as("a").query(api.affiliate_billing.queries.getMine);
    expect(mine).toMatchObject({ meta: { complete: true }, billing: { iban: IBAN } });
    expect(JSON.stringify(mine)).not.toMatch(/consentBy|consentNote|Vertrag/);
  });

  test("gelesene Formularfelder lassen sich unverändert zurückspeichern", async () => {
    const { t, as, profileA } = await setup();
    const full: BillingInput = { ...billing, vatId: "DE123456789", bic: "COBADEFFXXX", contactEmail: "lena@example.com" };
    await as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing: full, consent: true });
    const [{ updatedAt: _u, ...before }] = await rows(t);

    const mine = await as("a").query(api.affiliate_billing.queries.getMine);
    expect(mine?.billing).toEqual(full);
    await as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing: mine!.billing!, consent: false });

    const forAdmin = await as("admin").query(api.affiliate_billing.queries.getForProfile, { profileId: profileA });
    expect(forAdmin.billing).toEqual(full);
    await as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: profileA, billing: forAdmin.billing! });

    const [{ updatedAt: _v, ...after }] = await rows(t);
    expect(after).toEqual(before);
  });

  test("veralteter Stand wird abgelehnt, auch wenn es beim Öffnen noch keine Daten gab", async () => {
    const { t, as, profileA } = await setup();
    const now = vi.spyOn(Date, "now");
    try {
      const mine = (expectedUpdatedAt?: number | null, patch: Partial<BillingInput> = {}) =>
        as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing: { ...billing, ...patch }, consent: true, expectedUpdatedAt });
      const forA = (expectedUpdatedAt?: number | null, patch: Partial<BillingInput> = {}) =>
        as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: profileA, billing: { ...billing, ...patch }, expectedUpdatedAt });
      const changed = { message: BILLING_CHANGED.de, messages: BILLING_CHANGED, fields: [] };

      now.mockReturnValue(1000);
      expect((await errorOf(mine(5))).data).toEqual(changed);
      expect(await rows(t)).toEqual([]);
      expect(await mine(null)).toBe(1000); // der neue Stand, für das nächste Speichern
      now.mockReturnValue(2000);
      expect(await forA(1000, { city: "Köln" })).toBe(2000);

      const before = await rows(t);
      now.mockReturnValue(3000);
      for (const save of [mine, forA]) for (const old of [null, 1000]) {
        expect((await errorOf(save(old, { city: "Bonn" }))).data).toEqual(changed);
        // Vor den Feldern: Die Meldung ist hier wichtiger als ein Tippfehler
        expect((await errorOf(save(old, { iban: "x" }))).data).toEqual(changed);
      }
      expect(await rows(t)).toEqual(before);

      // Ohne Angabe wie bisher
      expect(await mine(undefined, { city: "Bonn" })).toBe(3000);
      expect((await rows(t))[0].city).toBe("Bonn");
    } finally {
      now.mockRestore();
    }
  });

  test("isBillingComplete", () => {
    expect(isBillingComplete(null)).toBe(false);
    expect(isBillingComplete(billing)).toBe(false);
    expect(isBillingComplete({ ...billing, consentAt: 1 })).toBe(true);
    expect(isBillingComplete({ ...billing, iban: undefined, consentAt: 1 })).toBe(false);
  });
});

test("Übersicht: reine Pauschale ohne Provision braucht keine Abrechnungsdaten", async () => {
  const { t, as, standalone } = await setup();
  const state = async () => (await as("admin").query(api.affiliate_profiles.queries.getAllWithStats, { fromMs: 1, toMs: 2 }))!.find((r) => r.profileId === standalone)!.billingState;
  expect(await state()).toBe("missing");
  await t.run((ctx) => ctx.db.patch(standalone, { commissionType: "flat" }));
  expect(await state()).toBe("not_needed");
  // Frühere Provision wird noch abgerechnet, auch außerhalb des gewählten Zeitraums; Testkäufe zählen nicht
  await t.run(async (ctx) => {
    const appId = await ctx.db.insert("apps", { name: "App", tagline: "", slug: "app", description: "", status: "live" });
    const sale = { affiliateId: standalone, appId, status: "converted" as const, hasConverted: true, convertedAt: JAN, price: 10, createdAt: 5 };
    await ctx.db.insert("affiliate_referral", { ...sale, commissionType: "flat", commissionAmount: 500 });
    await ctx.db.insert("affiliate_referral", { ...sale, commissionType: "percentage", commissionAmount: 20, environment: "SANDBOX" });
  });
  expect(await state()).toBe("not_needed");
  const paid = await t.run(async (ctx) => {
    const { _id, _creationTime, ...sale } = (await ctx.db.query("affiliate_referral").first())!;
    return await ctx.db.insert("affiliate_referral", { ...sale, commissionType: "percentage", commissionAmount: 20 });
  });
  expect(await state()).toBe("missing");
  await t.run((ctx) => ctx.db.delete(paid));
  // Eingetragene Daten zählen immer
  await as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: standalone, billing });
  expect(await state()).toBe("incomplete");
});

describe("Kontowechsel", () => {
  const NEW_IBAN = "AT611904300234573201";
  afterEach(() => void vi.restoreAllMocks());

  test("accountChangedAt nur, wenn sich ein vorhandenes Konto wirklich ändert; im Formular und beim Affiliate steht es nicht", async () => {
    const { t, as, profileA } = await setup();
    const now = vi.spyOn(Date, "now");
    const save = async (at: number, patch: Partial<BillingInput>, who: "a" | "admin" = "a") => {
      now.mockReturnValue(at);
      if (who === "a") await as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing: { ...billing, ...patch }, consent: true });
      else await as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: profileA, billing: { ...billing, ...patch } });
      return (await rows(t))[0].accountChangedAt;
    };
    const paypal = (paypalEmail: string) => ({ payoutMethod: "paypal" as const, accountHolder: undefined, iban: undefined, paypalEmail });
    expect(await save(1000, {})).toBeUndefined();
    expect(await save(2000, { name: "Lena Neu", iban: "de89 3704 0044 0532 0130 00" })).toBeUndefined();
    expect(await save(3000, { iban: NEW_IBAN })).toBe(3000);
    expect(await save(4000, { iban: NEW_IBAN, city: "Hamburg" })).toBe(3000);
    expect(await save(5000, paypal("lena@example.org"), "admin")).toBe(5000);
    expect(await save(6000, paypal("Lena@Example.org"), "admin")).toBe(5000);
    expect(await save(7000, paypal("lisa@example.org"), "admin")).toBe(7000);

    const mine = await as("a").query(api.affiliate_billing.queries.getMine);
    expect(JSON.stringify(mine)).not.toContain("accountChangedAt");
    const forAdmin = await as("admin").query(api.affiliate_billing.queries.getForProfile, { profileId: profileA });
    expect(forAdmin.billing).not.toHaveProperty("accountChangedAt");
    // Das Gelesene lässt sich unverändert wieder speichern
    await as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: profileA, billing: forAdmin.billing! });
  });
});

describe("Übersicht der Affiliates", () => {
  test("je Affiliate, ob die Abrechnungsdaten vollständig sind, auch ohne Login; keine Daten selbst", async () => {
    const { t, as, profileA, profileB, standalone } = await setup();
    await as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing, consent: true });
    await as("b").mutation(api.affiliate_billing.mutations.saveMine, { billing, consent: false });
    const states = async () => {
      const list = (await as("admin").query(api.affiliate_profiles.queries.getAllWithStats, {}))!;
      expect(JSON.stringify(list)).not.toMatch(/iban|DE8937/i);
      return Object.fromEntries(list.map((r) => [r.profileId, r.billingState]));
    };
    expect(await states()).toEqual({ [profileA]: "complete", [profileB]: "incomplete", [standalone]: "missing" });
    await as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: standalone, billing, consentNote: "Per E-Mail" });
    expect((await states())[standalone]).toBe("complete");
    await t.run(async (ctx) => { for (const r of await ctx.db.query("affiliate_billing").collect()) await ctx.db.delete(r._id); });
    expect(new Set(Object.values(await states()))).toEqual(new Set(["missing"]));
  });
});

describe("Aussteller", () => {
  test("isBerlinMonthStart kennt Winter- und Sommerzeit", () => {
    for (const ms of [JAN, FEB, MAR, JUL]) expect(isBerlinMonthStart(ms)).toBe(true);
    for (const ms of [Date.UTC(2027, 0, 1), JAN + 1, JAN - 1, Date.UTC(2027, 5, 30, 23), NaN, Infinity]) {
      expect(isBerlinMonthStart(ms)).toBe(false);
    }
  });

  test("issuerForPayment: spätester Beginn, der nicht nach der Zahlung liegt", () => {
    const a = { id: "a", validFromMs: JAN };
    const b = { id: "b", validFromMs: MAR };
    expect(issuerForPayment([b, a], JAN - 1)).toBeNull();
    expect(issuerForPayment([b, a], JAN)).toBe(a);
    expect(issuerForPayment([b, a], MAR - 1)).toBe(a);
    expect(issuerForPayment([b, a], MAR)).toBe(b);
    expect(issuerForPayment([], MAR)).toBeNull();
  });

  test("anlegen, ändern, auflisten; entfernte Felder verschwinden", async () => {
    const { as } = await setup();
    const save = (args: any) => as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, args);
    const later = await save({ ...issuer, numberPrefix: "LLC", validFromMs: FEB, country: " us ", taxNumber: undefined });
    const first = await save({ ...issuer, vatId: "de 123456789" });
    await save({ ...issuer, issuerId: first, name: " Neu ", taxNumber: "", vatId: "DE123456789" });
    const list = await as("admin").query(api.affiliate_billing.queries.listIssuers);
    expect(list.map((i) => i._id)).toEqual([first, later]);
    expect(list[0]).toMatchObject({ name: "Neu", vatId: "DE123456789" });
    expect(list[0]).not.toHaveProperty("taxNumber");
    expect(list[1].country).toBe("US");
  });

  test("Pflichtfelder, Präfix und Monatsanfang", async () => {
    const { as } = await setup();
    const fields = (patch: any) => fieldsOf(as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, { ...issuer, ...patch }));
    for (const f of ["name", "street", "zip", "city", "country"]) expect(await fields({ [f]: " " })).toContain(f);
    expect(await fields({ country: "XX" })).toEqual(["country"]);
    expect(await fields({ taxNumber: undefined })).toEqual(["taxNumber"]);
    expect(await fields({ vatId: "123" })).toEqual(["vatId"]);
    for (const numberPrefix of ["G", "ABCDEF", "gs", "G1", ""]) expect(await fields({ numberPrefix })).toEqual(["numberPrefix"]);
    for (const validFromMs of [JAN + 1, Date.UTC(2027, 0, 1), NaN]) expect(await fields({ validFromMs })).toEqual(["validFromMs"]);
    expect(await as("admin").query(api.affiliate_billing.queries.listIssuers)).toEqual([]);
  });

  test("Präfix und Beginn sind eindeutig, auch beim Ändern", async () => {
    const { as } = await setup();
    const save = (args: any) => as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, args);
    await save(issuer);
    expect(await fieldsOf(save({ ...issuer, validFromMs: FEB }))).toEqual(["numberPrefix"]);
    expect(await fieldsOf(save({ ...issuer, numberPrefix: "NB" }))).toEqual(["validFromMs"]);
    const second = await save({ ...issuer, numberPrefix: "NB", validFromMs: FEB });
    expect(await fieldsOf(save({ ...issuer, issuerId: second }))).toEqual(["numberPrefix", "validFromMs"]);
  });

  test("nach dem Ausstellen gesperrt; Entwürfe sperren nicht", async () => {
    const { t, as, profileA } = await setup();
    const save = (args: any) => as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, args);
    const issuerId = await save(issuer);
    await addStatement(t, profileA, "draft", { issuerId });
    await save({ ...issuer, issuerId, name: "Neu" });
    for (const status of ["pending", "paid", "cancelled"] as const) {
      const id = await addStatement(t, profileA, status, { issuerId });
      expect((await errorOf(save({ ...issuer, issuerId, name: "Zu spät" }))).data).toContain("bereits Abrechnungen");
      await t.run((ctx) => ctx.db.delete(id));
    }
    expect((await as("admin").query(api.affiliate_billing.queries.listIssuers))[0].name).toBe("Neu");
  });

  test("listIssuers sagt je Aussteller, ob er noch änderbar ist", async () => {
    const { t, as, profileA } = await setup();
    const save = (args: any) => as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, args);
    const first = await save(issuer);
    const second = await save({ ...issuer, numberPrefix: "NB", validFromMs: JUL });
    const used = async () => (await as("admin").query(api.affiliate_billing.queries.listIssuers)).map((i) => [i._id, i.isUsed]);
    await addStatement(t, profileA, "draft", { issuerId: first });
    expect(await used()).toEqual([[first, false], [second, false]]);
    await addStatement(t, profileA, "cancelled", { issuerId: first });
    expect(await used()).toEqual([[first, true], [second, false]]);
  });

  test("neuer Aussteller erst nach dem letzten abgerechneten Monat", async () => {
    const { t, as, profileA } = await setup();
    const save = (args: any) => as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, args);
    const issuerId = await save(issuer);
    const planned = await save({ ...issuer, numberPrefix: "PL", validFromMs: JUL });
    await addStatement(t, profileA, "paid", { issuerId, month: 2 });
    await addStatement(t, profileA, "draft", { issuerId, month: 5 });
    const next = { ...issuer, numberPrefix: "NB" };
    expect(await fieldsOf(save({ ...next, validFromMs: FEB }))).toEqual(["validFromMs"]);
    // Verschieben eines unbenutzten Ausstellers darf die Regel nicht umgehen
    expect(await fieldsOf(save({ ...issuer, numberPrefix: "PL", issuerId: planned, validFromMs: FEB }))).toEqual(["validFromMs"]);
    await save({ ...next, validFromMs: MAR });
  });

  test("früherer erster Aussteller geht auch nach späteren Abrechnungen, wenn den Zeitraum bisher keiner abdeckt", async () => {
    const { t, as, profileA } = await setup();
    const save = (args: any) => as("admin").mutation(api.affiliate_billing.mutations.saveIssuer, args);
    const from = async (ms: number) => issuerForPayment(await as("admin").query(api.affiliate_billing.queries.listIssuers), ms)?._id;
    // Aus Versehen erst ab Februar angelegt, Februar ist abgerechnet: der Januar hing für immer als Entwurf fest
    const february = await save({ ...issuer, validFromMs: FEB });
    await addStatement(t, profileA, "paid", { issuerId: february, month: 2 });
    const january = await save({ ...issuer, numberPrefix: "NB", validFromMs: JAN });
    expect(await from(JAN)).toBe(january);
    // Abgerechnete Monate behalten ihren Aussteller
    for (const ms of [FEB, MAR, JUL]) expect(await from(ms)).toBe(february);
    // Mitten hinein geht weiter nicht
    await addStatement(t, profileA, "paid", { issuerId: february, month: 3 });
    expect(await fieldsOf(save({ ...issuer, numberPrefix: "XX", validFromMs: MAR }))).toEqual(["validFromMs"]);
  });
});

describe("Löschschutz", () => {
  const MSG = "Für diesen Affiliate gibt es Abrechnungen. Bitte deaktivieren statt löschen.";

  test.each(["pending", "paid", "cancelled"] as const)("Status %s verhindert das Löschen auf jedem Weg", async (status) => {
    const { t, as, profileA, standalone, userA } = await setup();
    await as("a").mutation(api.affiliate_billing.mutations.saveMine, { billing, consent: true });
    await addStatement(t, profileA, "draft");
    await addStatement(t, profileA, status);
    await addStatement(t, standalone, status);

    expect((await errorOf(as("admin").mutation(api.affiliate_profiles.mutations.removeStandalone, { profileId: standalone }))).data).toBe(MSG);
    // Die Web-Route fragt das vor dem Löschen des Clerk-Accounts ab
    expect((await errorOf(as("admin").query(api.users.queries.getDeletionInfo, { userId: userA }))).data).toBe(MSG);
    expect((await errorOf(as("admin").mutation(api.users.mutations.deleteUser, { userId: userA }))).data).toBe(MSG);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(userA)).not.toBeNull();
      expect(await ctx.db.get(profileA)).not.toBeNull();
      expect(await ctx.db.get(standalone)).not.toBeNull();
      expect(await ctx.db.query("affiliate_billing").collect()).toHaveLength(1);
      expect(await ctx.db.query("affiliate_statement").collect()).toHaveLength(3);
    });
  });

  test("ohne Abrechnungen: Abrechnungsdaten und Entwürfe gehen mit, andere Affiliates bleiben", async () => {
    const { t, as, profileA, profileB, userA } = await setup();
    for (const who of ["a", "b"]) await as(who).mutation(api.affiliate_billing.mutations.saveMine, { billing, consent: true });
    await addStatement(t, profileA, "draft");
    await addStatement(t, profileB, "pending");
    expect(await as("admin").query(api.users.queries.getDeletionInfo, { userId: userA })).toEqual({ clerkId: "a", fileKeys: [] });
    await as("admin").mutation(api.users.mutations.deleteUser, { userId: userA });
    await t.run(async (ctx) => {
      expect(await ctx.db.get(userA)).toBeNull();
      expect(await ctx.db.get(profileA)).toBeNull();
      expect((await ctx.db.query("affiliate_billing").collect()).map((r) => r.affiliateId)).toEqual([profileB]);
      expect((await ctx.db.query("affiliate_statement").collect()).map((r) => r.affiliateId)).toEqual([profileB]);
    });
  });
});
