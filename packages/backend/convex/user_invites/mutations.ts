import { mutation } from "../_generated/server";
import { ConvexError, v } from "convex/values";
import { requireAdmin } from "../lib/auth";
import { ROLES } from "./mailText";

// Admin-only — create a new invite.
export const create = mutation({
  args: {
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("creator"), v.literal("affiliate"), v.literal("support")),
    token: v.optional(v.string()),
    affiliateCode: v.optional(v.string()),
    commissionType: v.optional(v.union(v.literal("percentage"), v.literal("fixed"))),
    commissionAmount: v.optional(v.number()),
    appIds: v.optional(v.array(v.id("apps"))),
    aiLabVisible: v.optional(v.boolean()),
    commissionOnRenewals: v.optional(v.boolean()),
    language: v.optional(v.union(v.literal("de"), v.literal("en"))),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthenticated");

    const caller = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
      .first();
    if (!caller || caller.type !== "admin") throw new Error("Unauthorized");

    if (args.role === "affiliate" && !args.affiliateCode) {
      throw new Error("Ein Affiliate-Code ist für Affiliate-Einladungen erforderlich.");
    }

    // Wer schon einen Zugang hat, kann keine Einladung annehmen. E-Mails kommen von Clerk und können Großbuchstaben enthalten.
    const email = args.email.trim().toLowerCase();
    const users = (await ctx.db.query("users").collect()).filter((u) => u.email?.trim().toLowerCase() === email);
    if (args.role === "affiliate") {
      for (const user of users) {
        const profile = await ctx.db
          .query("affiliate_profiles")
          .withIndex("by_user", (q) => q.eq("userId", user._id))
          .first();
        if (profile) throw new ConvexError("Diese Person hat schon ein Affiliate-Profil. Bitte dort bearbeiten.");
      }
    }
    if (users.length > 0) {
      throw new ConvexError(`Diese Person hat schon einen Zugang als ${ROLES[users[0].type]}. Eine neue Einladung kann sie nicht annehmen.`);
    }

    // Check if affiliate code is already taken (in profiles or in open invites)
    if (args.affiliateCode) {
      const codeInProfiles = await ctx.db
        .query("affiliate_profiles")
        .collect()
        .then((all) => all.some((p) => p.affiliateCode === args.affiliateCode));
      if (codeInProfiles) throw new Error(`Der Affiliate-Code "${args.affiliateCode}" ist bereits vergeben.`);

      const openInvitesWithCode = await ctx.db
        .query("user_invites")
        .collect()
        .then((all) => all.some((i) => i.affiliateCode === args.affiliateCode && i.usedAt === undefined));
      if (openInvitesWithCode) throw new Error(`Der Affiliate-Code "${args.affiliateCode}" ist bereits in einer offenen Einladung vergeben.`);
    }

    // Check if an open invite for this email already exists
    const existing = await ctx.db
      .query("user_invites")
      .withIndex("by_email", (q) => q.eq("email", args.email.toLowerCase()))
      .collect();
    const alreadyOpen = existing.some((i) => i.usedAt === undefined);
    if (alreadyOpen) throw new Error("Es gibt bereits eine offene Einladung für diese E-Mail.");

    return await ctx.db.insert("user_invites", {
      email: args.email.toLowerCase(),
      role: args.role,
      invitedBy: caller._id,
      createdAt: Date.now(),
      token: args.token,
      affiliateCode: args.affiliateCode,
      commissionType: args.commissionType,
      commissionAmount: args.commissionAmount,
      appIds: args.appIds,
      aiLabVisible: args.aiLabVisible,
      // Nur bei Affiliate-Einladungen sinnvoll; sonst nie speichern
      commissionOnRenewals: args.role === "affiliate" ? args.commissionOnRenewals : undefined,
      language: args.language,
    });
  },
});

// Admin-only — revoke (delete) an open invite.
export const remove = mutation({
  args: { inviteId: v.id("user_invites") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthenticated");

    const caller = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
      .first();
    if (!caller || caller.type !== "admin") throw new Error("Unauthorized");

    const invite = await ctx.db.get(args.inviteId);
    if (!invite) throw new Error("Einladung nicht gefunden.");

    await ctx.db.delete(args.inviteId);
  },
});

// Admin-only — Provision auf Verlängerungen einer offenen Affiliate-Einladung umstellen.
// Keine neue Einladung und keine neue E-Mail nötig.
export const setCommissionOnRenewals = mutation({
  args: { inviteId: v.id("user_invites"), commissionOnRenewals: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const invite = await ctx.db.get(args.inviteId);
    if (!invite) throw new ConvexError("Einladung nicht gefunden.");
    if (invite.usedAt !== undefined) throw new ConvexError("Die Einladung wurde bereits angenommen.");
    if (invite.role !== "affiliate") throw new ConvexError("Nur Affiliate-Einladungen haben diese Einstellung.");

    await ctx.db.patch(args.inviteId, { commissionOnRenewals: args.commissionOnRenewals });
  },
});
