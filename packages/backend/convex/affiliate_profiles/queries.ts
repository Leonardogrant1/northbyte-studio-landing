import { query } from "../_generated/server";
import { Doc } from "../_generated/dataModel";
import { v } from "convex/values";
import { isBillingComplete } from "../affiliate_billing/queries";
import { commissionForPayment, computeStats } from "./stats";
import { getCaller } from "../lib/auth";

// Returns computed stats for the currently authenticated affiliate,
// filtered by an optional date range (fromMs / toMs = epoch ms on createdAt).
export const getMyStats = query({
  args: {
    fromMs: v.optional(v.number()),
    toMs: v.optional(v.number()),
    environment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
      .first();
    if (!user) return null;

    const profile = await ctx.db
      .query("affiliate_profiles")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (!profile) return null;

    const allReferrals = await ctx.db
      .query("affiliate_referral")
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
      .collect();

    const allRenewals = await ctx.db
      .query("affiliate_renewal")
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
      .collect();

    const allLeads = await ctx.db
      .query("affiliate_lead")
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
      .collect();

    // Business-Zahlen (Umsatz/Proceeds/Netto) und Cancel-/Refund-Rate sind nur für Admins — hier bewusst nicht ausliefern.
    const {
      revenue: _revenue,
      proceeds: _proceeds,
      net: _net,
      cancelRate: _cancelRate,
      refundRate: _refundRate,
      ...affiliateVisible
    } = computeStats(profile, allReferrals, allRenewals, allLeads, { ...args, excludeBlocked: true });
    return affiliateVisible;
  },
});

// Letzte Zahlungen des eingeloggten Affiliates mit seiner Provision, neueste zuerst.
// Bewusst ohne Kaufpreis: Umsatz ist nur für Admins.
export const getMyPayments = query({
  args: { environment: v.optional(v.string()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await getCaller(ctx);
    if (!user) return [];
    const profile = await ctx.db
      .query("affiliate_profiles")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (!profile) return [];

    const referrals = await ctx.db
      .query("affiliate_referral")
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
      .collect();
    const renewals = await ctx.db
      .query("affiliate_renewal")
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
      .collect();

    const payments = [
      ...referrals
        .filter((r) => r.convertedAt !== undefined && r.hasConverted !== undefined && r.commissionable !== false)
        .map((r) => ({ payment: r, paidAt: r.convertedAt!, isRenewal: false })),
      ...renewals
        .filter((r) => r.commissionable)
        .map((r) => ({ payment: r, paidAt: r.createdAt, isRenewal: true })),
    ]
      .filter(({ payment }) => !args.environment || (payment.environment ?? "PRODUCTION") === args.environment)
      .sort((a, b) => b.paidAt - a.paidAt)
      .slice(0, Math.min(args.limit ?? 30, 100));

    return await Promise.all(
      payments.map(async ({ payment, paidAt, isRenewal }) => ({
        id: payment._id as string,
        appName: (await ctx.db.get(payment.appId))?.name ?? "Unbekannte App",
        paidAt,
        isRenewal,
        isRefunded: payment.refundedAt !== undefined,
        isBlocked: payment.blocked !== undefined, // die Begründung ist nur für Admins
        commission: commissionForPayment(profile, payment),
      })),
    );
  },
});

// Returns the affiliate profile for the currently authenticated user.
export const getMyProfile = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!user) return null;

    const profile = await ctx.db
      .query("affiliate_profiles")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (!profile) return null;
    // Der offene Minusbetrag ist nur für Admins
    const { openBalanceEurCents: _openBalanceEurCents, openBalanceEndMs: _openBalanceEndMs, ...visible } = profile;
    return visible;
  },
});

// Admin-only — returns the affiliate profile for a given userId.
export const getByUserId = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const caller = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
      .first();
    if (!caller || caller.type !== "admin") return null;

    return await ctx.db
      .query("affiliate_profiles")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();
  },
});

// Admin-only — all affiliate profiles (linked + standalone) with computed stats.
export const getAllWithStats = query({
  args: {
    fromMs: v.optional(v.number()),
    toMs: v.optional(v.number()),
    environment: v.optional(v.string()),
    appId: v.optional(v.id("apps")),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const caller = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
      .first();
    if (!caller || caller.type !== "admin") return null;

    const profiles = await ctx.db.query("affiliate_profiles").collect();
    // Alle auf einmal statt je Zeile; hinaus geht nur, ob sie vollständig sind
    const billing = new Map((await ctx.db.query("affiliate_billing").collect()).map((b) => [b.affiliateId, b]));
    // Eine reine Pauschale wird nicht hier abgerechnet; frühere Provisionen eines umgestellten Affiliates schon
    const billingState = (profile: Doc<"affiliate_profiles">, payments: (Doc<"affiliate_referral"> | Doc<"affiliate_renewal">)[]) => {
      const row = billing.get(profile._id);
      if (row) return isBillingComplete(row) ? "complete" as const : "incomplete" as const;
      const earned = payments.some((p) => (p.environment ?? "PRODUCTION") === "PRODUCTION" && commissionForPayment(profile, { ...p, blocked: undefined }) > 0);
      return profile.commissionType === "flat" && !earned ? "not_needed" as const : "missing" as const;
    };

    return await Promise.all(
      profiles.map(async (profile) => {
        const user = profile.userId ? await ctx.db.get(profile.userId) : null;
        const referrals = await ctx.db
          .query("affiliate_referral")
          .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
          .collect();

        const renewals = await ctx.db
          .query("affiliate_renewal")
          .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
          .collect();

        const leads = await ctx.db
          .query("affiliate_lead")
          .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
          .collect();

        const displayName = user
          ? [user.name, user.lastName].filter(Boolean).join(" ") || user.email || "—"
          : profile.name ?? "—";

        return {
          profileId: profile._id,
          name: displayName,
          email: user?.email ?? null,
          affiliateCode: profile.affiliateCode,
          commissionType: profile.commissionType,
          commissionAmount: profile.commissionAmount,
          commissionOnRenewals: profile.commissionOnRenewals ?? false,
          isActive: profile.isActive,
          isStandalone: profile.userId === undefined,
          appIds: profile.appIds ?? [],
          billingState: billingState(profile, [...referrals, ...renewals]),
          stats: computeStats(profile, referrals, renewals, leads, { ...args, excludeBlocked: false }),
        };
      }),
    );
  },
});
