import { internalMutation, mutation, MutationCtx } from "../_generated/server";
import { v } from "convex/values";
import { Doc } from "../_generated/dataModel";

async function requireAdmin(ctx: MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Unauthenticated");

  const caller = await ctx.db
    .query("users")
    .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
    .first();
  if (!caller || caller.type !== "admin") throw new Error("Unauthorized");
  return caller;
}

// Code muss eindeutig sein über alle Profile UND offenen Invites hinweg.
async function assertCodeAvailable(ctx: MutationCtx, code: string, excludeProfileId?: string) {
  const codeInProfiles = await ctx.db
    .query("affiliate_profiles")
    .collect()
    .then((all) => all.some((p) => p.affiliateCode === code && p._id !== excludeProfileId));
  if (codeInProfiles) throw new Error(`Der Affiliate-Code "${code}" ist bereits vergeben.`);

  const openInvitesWithCode = await ctx.db
    .query("user_invites")
    .collect()
    .then((all) => all.some((i) => i.affiliateCode === code && i.usedAt === undefined));
  if (openInvitesWithCode) throw new Error(`Der Affiliate-Code "${code}" ist bereits in einer offenen Einladung vergeben.`);
}

// Schreibt den bisherigen Satz an alle Zahlungen, die noch keinen eigenen haben (vor Einführung
// der Felder gespeichert), damit ein neuer Satz nur für künftige Zahlungen gilt.
async function freezeCommission(ctx: MutationCtx, profile: Doc<"affiliate_profiles">) {
  const commission = { commissionType: profile.commissionType, commissionAmount: profile.commissionAmount };

  const referrals = await ctx.db
    .query("affiliate_referral")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
    .collect();
  for (const referral of referrals) {
    if (referral.convertedAt !== undefined && referral.commissionType === undefined) {
      await ctx.db.patch(referral._id, commission);
    }
  }

  const renewals = await ctx.db
    .query("affiliate_renewal")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
    .collect();
  for (const renewal of renewals) {
    if (renewal.commissionType === undefined) await ctx.db.patch(renewal._id, commission);
  }
}

// Admin-only — update commission settings and affiliate code for a profile.
export const update = mutation({
  args: {
    profileId: v.id("affiliate_profiles"),
    affiliateCode: v.string(),
    commissionType: v.union(v.literal("percentage"), v.literal("fixed"), v.literal("flat")),
    commissionAmount: v.number(),
    commissionOnRenewals: v.optional(v.boolean()),
    isActive: v.boolean(),
    name: v.optional(v.string()),
    appIds: v.optional(v.array(v.id("apps"))),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const profile = await ctx.db.get(args.profileId);
    if (!profile) throw new Error("Affiliate profile not found.");

    const code = args.affiliateCode.trim();
    if (!code) throw new Error("Affiliate-Code darf nicht leer sein.");
    if (code !== profile.affiliateCode) {
      await assertCodeAvailable(ctx, code, args.profileId);
    }

    if (args.name !== undefined && !args.name.trim()) {
      throw new Error("Name darf nicht leer sein.");
    }

    if (args.commissionType !== profile.commissionType || args.commissionAmount !== profile.commissionAmount) {
      await freezeCommission(ctx, profile);
    }

    await ctx.db.patch(args.profileId, {
      affiliateCode: code,
      commissionType: args.commissionType,
      commissionAmount: args.commissionAmount,
      isActive: args.isActive,
      ...(args.commissionOnRenewals !== undefined ? { commissionOnRenewals: args.commissionOnRenewals } : {}),
      ...(args.name !== undefined ? { name: args.name.trim() } : {}),
      ...(args.appIds !== undefined ? { appIds: args.appIds } : {}),
    });
  },
});

// Admin-only — create a standalone flat-deal profile (no user account, no login).
export const createStandalone = mutation({
  args: {
    name: v.string(),
    affiliateCode: v.string(),
    commissionAmount: v.number(),
    appIds: v.optional(v.array(v.id("apps"))),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const name = args.name.trim();
    if (!name) throw new Error("Name darf nicht leer sein.");
    const code = args.affiliateCode.trim();
    if (!code) throw new Error("Affiliate-Code darf nicht leer sein.");
    await assertCodeAvailable(ctx, code);

    return await ctx.db.insert("affiliate_profiles", {
      name,
      affiliateCode: code,
      commissionType: "flat",
      commissionAmount: args.commissionAmount,
      isActive: true,
      appIds: args.appIds,
    });
  },
});

// Einmalige Migration: weist allen Profilen ohne App-Zuordnung die angegebene App zu.
// Ausführen mit: npx convex run affiliate_profiles/mutations:backfillAppIds '{"appSlug":"jemp"}'
export const backfillAppIds = internalMutation({
  args: { appSlug: v.string() },
  handler: async (ctx, args) => {
    const app = await ctx.db
      .query("apps")
      .filter((q) => q.eq(q.field("slug"), args.appSlug))
      .first();
    if (!app) throw new Error(`App with slug "${args.appSlug}" not found.`);

    const profiles = await ctx.db.query("affiliate_profiles").collect();
    const missing = profiles.filter((p) => p.appIds === undefined || p.appIds.length === 0);
    for (const profile of missing) {
      await ctx.db.patch(profile._id, { appIds: [app._id] });
    }
    return { updated: missing.length };
  },
});

// Admin-only — delete a standalone profile. Linked profiles must be deactivated instead.
export const removeStandalone = mutation({
  args: { profileId: v.id("affiliate_profiles") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const profile = await ctx.db.get(args.profileId);
    if (!profile) throw new Error("Affiliate-Profil nicht gefunden.");
    if (profile.userId !== undefined) {
      throw new Error("Profile mit verknüpftem User können nicht gelöscht werden — bitte deaktivieren.");
    }

    const hasReferrals = await ctx.db
      .query("affiliate_referral")
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", args.profileId))
      .first();
    if (hasReferrals) {
      throw new Error("Dieses Profil hat bereits Referrals und kann nicht gelöscht werden — bitte deaktivieren.");
    }

    await ctx.db.delete(args.profileId);
  },
});
