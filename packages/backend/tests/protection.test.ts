import { describe, expect, test } from "vitest";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { modules, SECRET, useConvexTestEnv } from "./helpers";

useConvexTestEnv();

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    await ctx.db.insert("users", { clerkId: "admin", type: "admin", createdAt: 1, updatedAt: 1 });
    const creator = await ctx.db.insert("users", { clerkId: "creator", type: "creator", createdAt: 1, updatedAt: 1 });
    const owner = await ctx.db.insert("users", { clerkId: "owner", type: "affiliate", createdAt: 1, updatedAt: 1 });
    const base = { commissionType: "percentage" as const, commissionAmount: 20, isActive: true };
    const profile = await ctx.db.insert("affiliate_profiles", { ...base, userId: owner, affiliateCode: "A" });
    const standalone = await ctx.db.insert("affiliate_profiles", { ...base, affiliateCode: "S" });
    return { creator, owner, profile, standalone };
  });
  return { t, ...ids };
}

describe("updateById schützt Rolle, Login und E-Mail von Usern", () => {
  test("geschützte Felder: weder Admin noch Server-Secret", async () => {
    const { t, creator } = await setup();
    const cases = [
      { id: creator, patch: { type: "admin" } },
      { id: creator, patch: { name: "x", clerkId: "owner" } },
      { id: creator, patch: { email: "fremd@x.de" } },
    ];
    for (const { id, patch } of cases) {
      const before = await t.run((ctx) => ctx.db.get(id as any));
      await expect(t.mutation(api.generic.mutations.updateById, { serverSecret: SECRET, id, patch })).rejects.toThrow("nicht geändert werden");
      await expect(
        t.withIdentity({ subject: "admin" }).mutation(api.generic.mutations.updateById, { id, patch }),
      ).rejects.toThrow("nicht geändert werden");
      expect(await t.run((ctx) => ctx.db.get(id as any))).toEqual(before);
    }
  });

  test("andere Felder gehen weiter, auch wenn der unveränderte Wert mitgeschickt wird", async () => {
    const { t, creator } = await setup();
    const update = (id: string, patch: any) => t.mutation(api.generic.mutations.updateById, { serverSecret: SECRET, id, patch });
    expect(await update(creator, { name: "Neu", type: "creator", clerkId: "creator" })).toMatchObject({ name: "Neu", type: "creator" });
  });

  test("gleichnamige Felder anderer Tabellen bleiben änderbar", async () => {
    const { t, creator } = await setup();
    const id = await t.run((ctx) =>
      ctx.db.insert("media", { title: "m", type: "image", fileUrl: "f", thumbnailUrl: "t", uploadedBy: creator, createdAt: 1 }),
    );
    expect(await t.mutation(api.generic.mutations.updateById, { serverSecret: SECRET, id, patch: { type: "video" } })).toMatchObject({ type: "video" });
  });
});

test("updateById ändert keine Einladungen: sonst käme man über die Rolle an Admin-Rechte", async () => {
  const { t, creator } = await setup();
  const id = await t.run((ctx) =>
    ctx.db.insert("user_invites", { email: "x@x.de", role: "creator", invitedBy: creator, createdAt: 1 }),
  );
  const before = await t.run((ctx) => ctx.db.get(id));
  for (const patch of [{ role: "admin" }, { email: "y@x.de" }, { aiLabVisible: true }, {}]) {
    await expect(t.mutation(api.generic.mutations.updateById, { serverSecret: SECRET, id, patch })).rejects.toThrow("nicht erlaubt");
    await expect(
      t.withIdentity({ subject: "admin" }).mutation(api.generic.mutations.updateById, { id, patch }),
    ).rejects.toThrow("nicht erlaubt");
  }
  expect(await t.run((ctx) => ctx.db.get(id))).toEqual(before);
});

test("updateById ändert weder Profile noch Zahlungen, Lesen geht weiter", async () => {
  const { t, creator, profile, standalone } = await setup();
  const { referral, renewal } = await t.run(async (ctx) => {
    const appId = await ctx.db.insert("apps", { name: "T", tagline: "t", slug: "t", description: "d", status: "live" });
    const referral = await ctx.db.insert("affiliate_referral", {
      affiliateId: profile, appId, status: "converted", hasConverted: true, convertedAt: 1, price: 10, createdAt: 1,
    });
    const renewal = await ctx.db.insert("affiliate_renewal", {
      referralId: referral, affiliateId: profile, appId, transactionId: "tx", commissionable: true, price: 10, createdAt: 1,
    });
    return { referral, renewal };
  });
  const cases = [
    { id: profile, patch: { commissionAmount: 90 } },
    { id: profile, patch: { userId: creator } },
    { id: standalone, patch: { userId: creator } },
    { id: referral, patch: { price: 1000 } },
    { id: renewal, patch: { commissionable: false } },
    { id: renewal, patch: {} },
  ];
  for (const { id, patch } of cases) {
    const before = await t.run((ctx) => ctx.db.get(id as any));
    await expect(t.mutation(api.generic.mutations.updateById, { serverSecret: SECRET, id, patch })).rejects.toThrow("nicht erlaubt");
    await expect(
      t.withIdentity({ subject: "admin" }).mutation(api.generic.mutations.updateById, { id, patch }),
    ).rejects.toThrow("nicht erlaubt");
    expect(await t.query(api.generic.queries.getById, { serverSecret: SECRET, id })).toEqual(before);
  }
});

describe("Abrechnungs-PDF im Storage", () => {
  test("weder Link noch Löschen; andere Dateien wie bisher", async () => {
    const { t, profile } = await setup();
    const { pdf, other } = await t.run(async (ctx) => {
      const pdf = await ctx.storage.store(new Blob(["pdf"]));
      const other = await ctx.storage.store(new Blob(["logo"]));
      await ctx.db.insert("affiliate_statement", {
        affiliateId: profile, kind: "statement", status: "pending", periodYear: 2027, periodMonth: 1,
        usdCents: 1, netEurCents: 1, vat: [], grossEurCents: 1, fxRate: 1, fxDate: "2027-03-01", createdAt: 1, pdfStorageId: pdf,
      });
      return { pdf, other };
    });
    for (const subject of ["admin", "creator", "owner"]) {
      const c = t.withIdentity({ subject });
      expect(await c.query(api.storage.queries.getUrl, { storageId: pdf })).toBeNull();
      await expect(c.mutation(api.storage.mutations.deleteFile, { storageId: pdf })).rejects.toMatchObject({
        data: "Diese Datei gehört zu einer Abrechnung und kann nicht gelöscht werden.",
      });
    }
    expect(await t.run(async (ctx) => (await ctx.storage.get(pdf)) !== null)).toBe(true);

    const c = t.withIdentity({ subject: "creator" });
    expect(await c.query(api.storage.queries.getUrl, { storageId: other })).toBeTypeOf("string");
    await c.mutation(api.storage.mutations.deleteFile, { storageId: other });
    expect(await c.query(api.storage.queries.getUrl, { storageId: other })).toBeNull();
  });
});
