import { describe, expect, test } from "vitest";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { modules, SECRET, useConvexTestEnv } from "./helpers";

useConvexTestEnv();

async function seed(t: ReturnType<typeof convexTest>, opts: { converted?: boolean } = {}) {
  return await t.run(async (ctx) => {
    const appId = await ctx.db.insert("apps", {
      name: "Test",
      tagline: "t",
      slug: "test",
      description: "d",
      status: "live",
      revenueCatAppStoreId: "rc_app",
    });
    const affiliateId = await ctx.db.insert("affiliate_profiles", {
      affiliateCode: "ABC",
      commissionType: "percentage",
      commissionAmount: 20,
      commissionOnRenewals: true,
      isActive: true,
      appIds: [appId],
    });
    const referralId = await ctx.db.insert("affiliate_referral", {
      affiliateId,
      appId,
      revenueCatUserId: "rc_user",
      status: opts.converted ? "converted" : "on_trial",
      ...(opts.converted
        ? { convertedAt: 1, hasConverted: true, subscriptionId: "tx0", price: 10, commissionable: true }
        : {}),
      createdAt: Date.now(),
    });
    return { affiliateId, referralId };
  });
}

const base = { serverSecret: SECRET, rcAppId: "rc_app", appUserId: "rc_user", environment: "PRODUCTION" as const };
const handle = api.affiliate_referral.mutations.handleRevenueCatEvent;

const renewal = (t: ReturnType<typeof convexTest>, transactionId: string) =>
  t.mutation(handle, { ...base, event: "RENEWAL", transactionId, price: 10, taxPercentage: 0, storeCommissionPercentage: 0 });

const setActive = (t: ReturnType<typeof convexTest>, id: any, isActive: boolean) =>
  t.run((ctx) => ctx.db.patch(id, { isActive }));

const renewals = (t: ReturnType<typeof convexTest>) =>
  t.run(async (ctx) => (await ctx.db.query("affiliate_renewal").collect()).sort((a, b) => a._creationTime - b._creationTime));

describe("Deaktivierung beendet die Provision", () => {
  test("aktiv: Verlängerung ist provisionspflichtig", async () => {
    const t = convexTest(schema, modules);
    await seed(t, { converted: true });
    await renewal(t, "tx1");
    expect((await renewals(t)).map((r) => r.commissionable)).toEqual([true]);
  });

  test("inaktiv: Verlängerung bringt keine Provision", async () => {
    const t = convexTest(schema, modules);
    const { affiliateId } = await seed(t, { converted: true });
    await setActive(t, affiliateId, false);
    await renewal(t, "tx1");
    expect((await renewals(t)).map((r) => r.commissionable)).toEqual([false]);
  });

  test("inaktiv: Erstzahlung nach Trial hat Provision 0, bleibt aber gezählt", async () => {
    const t = convexTest(schema, modules);
    const { affiliateId, referralId } = await seed(t);
    await setActive(t, affiliateId, false);
    await t.mutation(handle, {
      ...base,
      event: "RENEWAL",
      isTrialConversion: true,
      transactionId: "tx0",
      price: 10,
      taxPercentage: 0,
      storeCommissionPercentage: 0,
    });
    const r = await t.run((ctx) => ctx.db.get(referralId));
    expect(r?.commissionable).toBe(false);
    expect(r?.hasConverted).toBe(true);

    const stats = await t.run(async (ctx) => {
      const { computeStats } = await import("../convex/affiliate_profiles/stats");
      const profile = (await ctx.db.get(affiliateId))!;
      return computeStats(profile, [r!], [], [], {});
    });
    expect(stats.earned).toBe(0);
    expect(stats.revenue).toBe(10);
    expect(stats.convertedUsers).toBe(1);
  });

  test("aktiv: Erstzahlung nach Trial ist provisionspflichtig", async () => {
    const t = convexTest(schema, modules);
    const { referralId } = await seed(t);
    await t.mutation(handle, { ...base, event: "RENEWAL", isTrialConversion: true, transactionId: "tx0", price: 10 });
    expect((await t.run((ctx) => ctx.db.get(referralId)))?.commissionable).toBe(true);
  });

  test("Reaktivierung ändert alte Zahlungen nicht, die nächste Verlängerung zählt wieder", async () => {
    const t = convexTest(schema, modules);
    const { affiliateId } = await seed(t, { converted: true });
    await setActive(t, affiliateId, false);
    await renewal(t, "tx1");
    await setActive(t, affiliateId, true);
    await renewal(t, "tx2");
    const rows = await renewals(t);
    expect(rows.map((r) => [r.transactionId, r.commissionable])).toEqual([
      ["tx1", false],
      ["tx2", true],
    ]);
  });

  test("Zahlung ohne commissionable gilt als provisionspflichtig, mit false ist die Provision 0", async () => {
    const { commissionForPayment } = await import("../convex/affiliate_profiles/stats");
    const profile = { commissionType: "percentage", commissionAmount: 20 } as never;
    const pay = (extra: object) => ({ price: 10, takehomePercentage: 1, ...extra }) as never;
    expect(commissionForPayment(profile, pay({}))).toBeCloseTo(2);
    expect(commissionForPayment(profile, pay({ commissionable: true }))).toBeCloseTo(2);
    expect(commissionForPayment(profile, pay({ commissionable: false }))).toBe(0);
  });
});
