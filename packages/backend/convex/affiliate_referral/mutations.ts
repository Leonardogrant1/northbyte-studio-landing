import { mutation, MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import { serverArgs, requireServer } from "../lib/auth";

const eventType = v.union(
  v.literal("INITIAL_PURCHASE"),
  v.literal("RESUBSCRIBE"),
  v.literal("RENEWAL"),
  v.literal("CANCELLATION"),
  v.literal("UNCANCELLATION"),
  v.literal("REFUND"),
  v.literal("REFUND_REVERSED"),
  v.literal("EXPIRATION"),
);

// Public — called from external app backends via POST /api/affiliate/track.
// Looks up the app by slug and the affiliate profile by code, then records the referral.
export const track = mutation({
  args: { ...serverArgs,
    appSlug: v.string(),
    affiliateCode: v.string(),
    appUserId: v.optional(v.string()),
    revenueCatUserId: v.optional(v.string()),
    environment: v.union(v.literal("PRODUCTION"), v.literal("SANDBOX")),
  },
  handler: async (ctx, args) => {
        requireServer(args.serverSecret);
    const app = await ctx.db
      .query("apps")
      .filter((q) => q.eq(q.field("slug"), args.appSlug))
      .first();
    if (!app) return { error: "not_found", message: `App with slug "${args.appSlug}" not found.` } as const;

    const profile = await ctx.db
      .query("affiliate_profiles")
      .filter((q) => q.eq(q.field("affiliateCode"), args.affiliateCode))
      .first();
    if (!profile) return { error: "not_found", message: `Affiliate code "${args.affiliateCode}" not found.` } as const;
    if (!profile.isActive) return { error: "inactive", message: `Affiliate code "${args.affiliateCode}" is inactive.` } as const;
    if (!profile.appIds?.includes(app._id)) {
      return { error: "not_allowed", message: `Affiliate code "${args.affiliateCode}" is not valid for app "${args.appSlug}".` } as const;
    }

    const referralId = await ctx.db.insert("affiliate_referral", {
      affiliateId: profile._id,
      appId: app._id,
      appUserId: args.appUserId,
      revenueCatUserId: args.revenueCatUserId,
      status: "pending",
      environment: args.environment,
      createdAt: Date.now(),
    });

    return { referralId };
  },
});

// Public — called from external app backends via POST /api/affiliate/referral/update.
// Finds the referral by revenueCatUserId + appSlug and updates status/payment data.
// Idempotent: repeated calls for the same event are no-ops.
export const handleUpdate = mutation({
  args: { ...serverArgs,
    appSlug: v.string(),
    revenueCatUserId: v.string(),
    event: eventType,
    productId: v.optional(v.string()),
    subscriptionId: v.optional(v.string()),
    price: v.optional(v.number()),
    currency: v.optional(v.string()),
    priceUsd: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
        requireServer(args.serverSecret);
    const app = await ctx.db
      .query("apps")
      .filter((q) => q.eq(q.field("slug"), args.appSlug))
      .first();
    if (!app) throw new Error(`App with slug "${args.appSlug}" not found.`);

    const referral = await ctx.db
      .query("affiliate_referral")
      .withIndex("by_rc_user", (q) => q.eq("revenueCatUserId", args.revenueCatUserId))
      .filter((q) => q.eq(q.field("appId"), app._id))
      .first();

    // Unknown referral — not tracked via affiliate link, ignore silently
    if (!referral) return null;

    const now = Date.now();

    if (args.event === "INITIAL_PURCHASE" || args.event === "RESUBSCRIBE") {
      if (referral.convertedAt !== undefined) return null; // idempotent
      await ctx.db.patch(referral._id, {
        status: "converted",
        convertedAt: now,
        productId: args.productId,
        subscriptionId: args.subscriptionId,
        price: args.price,
        currency: args.currency,
        priceUsd: args.priceUsd,
      });
    } else if (args.event === "CANCELLATION") {
      if (referral.cancelledAt !== undefined) return null; // idempotent
      await ctx.db.patch(referral._id, { status: "cancelled", cancelledAt: now });
    } else if (args.event === "UNCANCELLATION") {
      if (referral.uncancelledAt !== undefined) return null; // idempotent
      await ctx.db.patch(referral._id, { status: "converted", uncancelledAt: now });
    } else if (args.event === "REFUND") {
      if (referral.refundedAt !== undefined) return null; // idempotent
      await ctx.db.patch(referral._id, {
        status: "refunded",
        hasConverted: false, // payment reversed — affiliate not owed commission
        refundedAt: now,
      });
    }

    return referral._id;
  },
});

async function notifyPayment(
  ctx: MutationCtx,
  type: "affiliate_payment" | "affiliate_refund",
  payment: Id<"affiliate_referral"> | Id<"affiliate_renewal">,
  isRenewal: boolean,
) {
  await ctx.scheduler.runAfter(0, internal.notifications.dispatch.notify, { event: { type, payment, isRenewal } });
}

// Aktueller Provisionssatz, wird an der Zahlung festgehalten. War der Affiliate deaktiviert,
// bringt die Zahlung keine Provision; eine spätere Reaktivierung ändert daran nichts.
async function currentCommission(ctx: MutationCtx, referral: Doc<"affiliate_referral">) {
  const profile = await ctx.db.get(referral.affiliateId);
  if (!profile) return {};
  return {
    commissionType: profile.commissionType,
    commissionAmount: profile.commissionAmount,
    commissionable: profile.isActive,
  };
}

// Speichert eine Verlängerung. Idempotent über die Transaktions-ID (RevenueCat kann doppelt zustellen).
async function recordRenewal(
  ctx: MutationCtx,
  referral: Doc<"affiliate_referral">,
  event: {
    transactionId?: string;
    price?: number;
    productId?: string;
    takehomePercentage?: number;
    taxPercentage?: number;
    storeCommissionPercentage?: number;
    environment?: "PRODUCTION" | "SANDBOX";
  },
  now: number,
) {
  // Ohne erste Zahlung keine Verlängerung; 0 $ sind z.B. geschenkte Zeiträume
  if (referral.convertedAt === undefined || !event.price || event.price <= 0) return null;

  const { transactionId } = event;
  if (!transactionId) {
    console.warn(`[affiliate] Verlängerung ohne transaction_id ignoriert (Referral ${referral._id})`);
    return null;
  }
  if (transactionId === referral.subscriptionId) return null; // ist die erste Zahlung

  const existing = await ctx.db
    .query("affiliate_renewal")
    .withIndex("by_transaction", (q) => q.eq("transactionId", transactionId))
    .first();
  if (existing) return null;

  const profile = await ctx.db.get(referral.affiliateId);
  if (!profile) return null;

  const renewalId = await ctx.db.insert("affiliate_renewal", {
    referralId: referral._id,
    affiliateId: referral.affiliateId,
    appId: referral.appId,
    transactionId,
    commissionable: profile.isActive && profile.commissionOnRenewals === true && profile.commissionType !== "flat",
    commissionType: profile.commissionType,
    commissionAmount: profile.commissionAmount,
    productId: event.productId,
    price: event.price,
    takehomePercentage: event.takehomePercentage,
    taxPercentage: event.taxPercentage,
    storeCommissionPercentage: event.storeCommissionPercentage,
    environment: event.environment,
    createdAt: now,
  });
  await notifyPayment(ctx, "affiliate_payment", renewalId, true);
  return referral._id;
}

// Erneuter Kauf eines bereits konvertierten Users (Abo abgelaufen, später neu abgeschlossen) zählt
// wie eine Verlängerung. hasConverted setzt nur dieser Webhook: Wurde die Conversion über
// handleUpdate gemeldet, könnte es dieselbe erste Zahlung sein und würde doppelt zählen.
async function recordRepurchase(
  ctx: MutationCtx,
  referral: Doc<"affiliate_referral">,
  event: Parameters<typeof recordRenewal>[2],
  now: number,
) {
  if (referral.hasConverted === undefined) return null;
  return await recordRenewal(ctx, referral, event, now);
}

// Welche Zahlung wurde erstattet? RevenueCat meldet nur Erstattungen des letzten Abo-Zeitraums.
async function findRefundedPayment(
  ctx: MutationCtx,
  referral: Doc<"affiliate_referral">,
  transactionId: string | undefined,
): Promise<Doc<"affiliate_renewal"> | "first_payment" | null> {
  if (transactionId !== undefined && transactionId === referral.subscriptionId) return "first_payment";

  const renewals = await ctx.db
    .query("affiliate_renewal")
    .withIndex("by_referral", (q) => q.eq("referralId", referral._id))
    .collect();

  const exact = renewals.find((r) => r.transactionId === transactionId);
  if (exact) return exact.refundedAt === undefined ? exact : null; // idempotent

  if (transactionId === undefined || referral.subscriptionId === undefined) {
    const latest = renewals.sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!latest) return "first_payment";
    return latest.refundedAt === undefined ? latest : null;
  }

  // Unbekannte Transaktion, z.B. eine Verlängerung aus der Zeit vor dieser Tabelle: nichts abziehen
  console.warn(`[affiliate] Erstattung für unbekannte Transaktion ignoriert (Referral ${referral._id})`);
  return null;
}

// Gegenstück zu findRefundedPayment: Welche erstattete Zahlung gilt wieder?
async function findReversedPayment(
  ctx: MutationCtx,
  referral: Doc<"affiliate_referral">,
  transactionId: string | undefined,
): Promise<Doc<"affiliate_renewal"> | "first_payment" | null> {
  const firstRefunded = referral.convertedAt !== undefined && referral.refundedAt !== undefined;
  const refundedRenewals = (
    await ctx.db
      .query("affiliate_renewal")
      .withIndex("by_referral", (q) => q.eq("referralId", referral._id))
      .collect()
  ).filter((r) => r.refundedAt !== undefined);

  // Ohne ID auf einer der beiden Seiten: die zuletzt erstattete Zahlung
  if (transactionId === undefined || (referral.subscriptionId === undefined && refundedRenewals.length === 0)) {
    const latest = refundedRenewals.sort((a, b) => b.refundedAt! - a.refundedAt!)[0];
    if (latest && (!firstRefunded || latest.refundedAt! >= referral.refundedAt!)) return latest;
    return firstRefunded ? "first_payment" : null;
  }

  if (transactionId === referral.subscriptionId) return firstRefunded ? "first_payment" : null;
  const exact = refundedRenewals.find((r) => r.transactionId === transactionId);
  if (exact) return exact;

  console.warn(`[affiliate] Zurückgenommene Erstattung ohne passende Zahlung ignoriert (Referral ${referral._id})`);
  return null;
}

// Called from /api/affiliate/revenue-cat (RevenueCat webhook).
// Resolves app by RC app_id (App Store or Play Store), finds the affiliate referral
// by revenueCatUserId, and updates status. Idempotent.
//
// Commission is earned on the first real payment:
//   - INITIAL_PURCHASE + periodType "NORMAL"  → direct purchase
//   - RESUBSCRIBE                              → user re-subscribed after cancellation/expiry
//   - RENEWAL + isTrialConversion true         → trial converted to paid (first real charge)
// Every later RENEWAL is stored in affiliate_renewal; it earns commission only if the
// affiliate has commissionOnRenewals enabled at that moment.
// REFUND is derived in the API route (RevenueCat sends CANCELLATION with a negative price).
// REFUND_REVERSED (App Store only) restores the commission of the refunded payment.
export const handleRevenueCatEvent = mutation({
  args: { ...serverArgs,
    rcAppId: v.string(),
    appUserId: v.string(),
    event: eventType,
    periodType: v.optional(v.string()),         // "NORMAL" | "TRIAL" | "INTRO"
    isTrialConversion: v.optional(v.boolean()),
    productId: v.optional(v.string()),
    transactionId: v.optional(v.string()),
    price: v.optional(v.number()),              // always USD
    priceInPurchasedCurrency: v.optional(v.number()),
    currency: v.optional(v.string()),
    countryCode: v.optional(v.string()),
    store: v.optional(v.union(
      v.literal("APP_STORE"),
      v.literal("PLAY_STORE"),
      v.literal("AMAZON"),
      v.literal("STRIPE"),
      v.literal("MAC_APP_STORE"),
      v.literal("PROMOTIONAL"),
    )),
    takehomePercentage: v.optional(v.number()), // developer's share after store cut (e.g. 0.85), before taxes
    taxPercentage: v.optional(v.number()),
    storeCommissionPercentage: v.optional(v.number()),
    environment: v.optional(v.union(
      v.literal("PRODUCTION"),
      v.literal("SANDBOX"),
    )),
  },
  handler: async (ctx, args) => {
        requireServer(args.serverSecret);
    // 1. App lookup — try App Store first, then Play Store
    let app = await ctx.db
      .query("apps")
      .withIndex("by_rc_appstore_id", (q) =>
        q.eq("revenueCatAppStoreId", args.rcAppId)
      )
      .first();

    if (!app) {
      app = await ctx.db
        .query("apps")
        .withIndex("by_rc_playstore_id", (q) =>
          q.eq("revenueCatPlayStoreId", args.rcAppId)
        )
        .first();
    }

    if (!app) {
      throw new Error(`No app found for RevenueCat app_id "${args.rcAppId}".`);
    }

    const resolvedApp = app;

    // 2. Referral lookup — only process if this user came via affiliate link
    const referral = await ctx.db
      .query("affiliate_referral")
      .withIndex("by_rc_user", (q) => q.eq("revenueCatUserId", args.appUserId))
      .filter((q) => q.eq(q.field("appId"), resolvedApp._id))
      .first();

    if (!referral) return null;

    const now = Date.now();

    if (args.event === "INITIAL_PURCHASE" && args.periodType === "TRIAL") {
      // Trial-Start: price=0, keine Provision — die entsteht erst bei RENEWAL mit
      // isTrialConversion=true. Hier nur Status + Metadaten festhalten.
      if (referral.trialStartedAt !== undefined || referral.convertedAt !== undefined) return null; // idempotent
      await ctx.db.patch(referral._id, {
        status: "on_trial",
        trialStartedAt: now,
        productId: args.productId,
        subscriptionId: args.transactionId, // RC transaction_id stored as subscriptionId per schema field name
        countryCode: args.countryCode,
        store: args.store,
        takehomePercentage: args.takehomePercentage,
        taxPercentage: args.taxPercentage,
        storeCommissionPercentage: args.storeCommissionPercentage,
        environment: args.environment,
      });
      await ctx.scheduler.runAfter(0, internal.notifications.dispatch.notify, {
        event: { type: "affiliate_trial", referralId: referral._id },
      });
    } else if (args.event === "INITIAL_PURCHASE" || args.event === "RESUBSCRIBE") {
      if (referral.convertedAt !== undefined) return await recordRepurchase(ctx, referral, args, now);
      await ctx.db.patch(referral._id, {
        status: "converted",
        hasConverted: true,
        ...(await currentCommission(ctx, referral)),
        convertedAt: now,
        productId: args.productId,
        subscriptionId: args.transactionId, // RC transaction_id stored as subscriptionId per schema field name
        price: args.price,
        priceInPurchasedCurrency: args.priceInPurchasedCurrency,
        currency: args.currency,
        countryCode: args.countryCode,
        store: args.store,
        takehomePercentage: args.takehomePercentage,
        taxPercentage: args.taxPercentage,
        storeCommissionPercentage: args.storeCommissionPercentage,
        environment: args.environment,
      });
      await notifyPayment(ctx, "affiliate_payment", referral._id, false);
    } else if (args.event === "RENEWAL") {
      if (!args.isTrialConversion) return await recordRenewal(ctx, referral, args, now);
      // First real payment after a trial
      if (referral.convertedAt !== undefined) return await recordRepurchase(ctx, referral, args, now);
      await ctx.db.patch(referral._id, {
        status: "converted",
        hasConverted: true,
        ...(await currentCommission(ctx, referral)),
        convertedAt: now,
        productId: args.productId,
        subscriptionId: args.transactionId, // RC transaction_id stored as subscriptionId per schema field name
        price: args.price,
        priceInPurchasedCurrency: args.priceInPurchasedCurrency,
        currency: args.currency,
        countryCode: args.countryCode,
        store: args.store,
        takehomePercentage: args.takehomePercentage,
        taxPercentage: args.taxPercentage,
        storeCommissionPercentage: args.storeCommissionPercentage,
        environment: args.environment,
      });
      await notifyPayment(ctx, "affiliate_payment", referral._id, false);
    } else if (args.event === "CANCELLATION") {
      if (referral.cancelledAt !== undefined) return null; // idempotent
      await ctx.db.patch(referral._id, { status: "cancelled", cancelledAt: now });
    } else if (args.event === "UNCANCELLATION") {
      if (referral.uncancelledAt !== undefined) return null; // idempotent
      await ctx.db.patch(referral._id, {
        // Ein Trial-User, der seine Kündigung widerruft, hat noch nie gezahlt —
        // zurück auf on_trial statt fälschlich auf converted.
        status: referral.convertedAt !== undefined
          ? "converted"
          : referral.trialStartedAt !== undefined
          ? "on_trial"
          : "pending",
        uncancelledAt: now,
        cancelledAt: undefined, // clear so a future CANCELLATION is not a no-op
      });
    } else if (args.event === "REFUND") {
      const target = await findRefundedPayment(ctx, referral, args.transactionId);
      if (target === null) return null;
      if (target !== "first_payment") {
        await ctx.db.patch(target._id, { refundedAt: now });
        await notifyPayment(ctx, "affiliate_refund", target._id, true);
        return referral._id;
      }
      if (referral.refundedAt !== undefined) return null; // idempotent
      await ctx.db.patch(referral._id, {
        status: "refunded",
        hasConverted: false, // payment reversed — affiliate not owed commission
        refundedAt: now,
      });
      await notifyPayment(ctx, "affiliate_refund", referral._id, false);
    } else if (args.event === "REFUND_REVERSED") {
      const target = await findReversedPayment(ctx, referral, args.transactionId);
      if (target === null) return null;
      if (target !== "first_payment") {
        await ctx.db.patch(target._id, { refundedAt: undefined });
        return referral._id;
      }
      await ctx.db.patch(referral._id, {
        status: referral.cancelledAt !== undefined ? "cancelled" : "converted",
        hasConverted: true,
        refundedAt: undefined,
      });
    } else if (args.event === "EXPIRATION") {
      // Trial lief ohne Zahlung aus (z.B. Billing-Fehler ohne aktive Kündigung) —
      // sonst bliebe der Referral ewig on_trial. Konvertierte Referrals bleiben unberührt.
      if (referral.convertedAt !== undefined || referral.cancelledAt !== undefined) return null;
      await ctx.db.patch(referral._id, { status: "cancelled", cancelledAt: now });
    }

    return referral._id;
  },
});
