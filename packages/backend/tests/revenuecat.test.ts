import { describe, expect, test } from "vitest";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { modules, SECRET, useConvexTestEnv } from "./helpers";

useConvexTestEnv();

async function seed(t: ReturnType<typeof convexTest>) {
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
      status: "pending",
      createdAt: Date.now(),
    });
    return { referralId };
  });
}

const base = {
  serverSecret: SECRET,
  rcAppId: "rc_app",
  appUserId: "rc_user",
  environment: "PRODUCTION" as const,
};

describe("handleRevenueCatEvent speichert Steuer und Store-Gebühr", () => {
  test("INITIAL_PURCHASE (NORMAL) am Referral", async () => {
    const t = convexTest(schema, modules);
    const { referralId } = await seed(t);

    await t.mutation(api.affiliate_referral.mutations.handleRevenueCatEvent, {
      ...base,
      event: "INITIAL_PURCHASE",
      periodType: "NORMAL",
      transactionId: "tx1",
      price: 100,
      takehomePercentage: 0.85,
      taxPercentage: 0.1597,
      storeCommissionPercentage: 0.1261,
    });

    const referral = await t.run((ctx) => ctx.db.get(referralId));
    expect(referral?.status).toBe("converted");
    expect(referral?.taxPercentage).toBe(0.1597);
    expect(referral?.storeCommissionPercentage).toBe(0.1261);
  });

  test("RENEWAL an affiliate_renewal", async () => {
    const t = convexTest(schema, modules);
    const { referralId } = await seed(t);

    await t.mutation(api.affiliate_referral.mutations.handleRevenueCatEvent, {
      ...base,
      event: "INITIAL_PURCHASE",
      periodType: "NORMAL",
      transactionId: "tx1",
      price: 100,
    });
    await t.mutation(api.affiliate_referral.mutations.handleRevenueCatEvent, {
      ...base,
      event: "RENEWAL",
      transactionId: "tx2",
      price: 100,
      takehomePercentage: 0.85,
      taxPercentage: 0.1597,
      storeCommissionPercentage: 0.1261,
    });

    const renewals = await t.run((ctx) =>
      ctx.db.query("affiliate_renewal").withIndex("by_referral", (q) => q.eq("referralId", referralId)).collect(),
    );
    expect(renewals).toHaveLength(1);
    expect(renewals[0].taxPercentage).toBe(0.1597);
    expect(renewals[0].storeCommissionPercentage).toBe(0.1261);
  });
});
