import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { requireUser } from "../lib/auth";
import { kindsForRole, NotificationKind } from "./kinds";

/** Gerät für Pushes anmelden. Meldet sich ein anderer User auf dem Gerät an, wandert es zu ihm. */
export const registerToken = mutation({
  args: { token: v.string(), platform: v.union(v.literal("ios"), v.literal("android")), language: v.optional(v.union(v.literal("de"), v.literal("en"))) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!/^Expo(nent)?PushToken\[[^\]]+\]$/.test(args.token)) throw new Error("Ungültiger Push-Token");

    const existing = await ctx.db
      .query("push_tokens")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    const data = { userId: user._id, platform: args.platform, language: args.language, updatedAt: Date.now() };
    if (existing) await ctx.db.patch(existing._id, data);
    else await ctx.db.insert("push_tokens", { token: args.token, ...data });
  },
});

/** Beim Abmelden: Gerät bekommt keine Pushes mehr. */
export const unregisterToken = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const existing = await ctx.db
      .query("push_tokens")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (existing?.userId === user._id) await ctx.db.delete(existing._id);
  },
});

export const setEnabled = mutation({
  args: { kind: v.string(), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!kindsForRole(user.type).includes(args.kind as NotificationKind)) throw new Error("Unbekannte Benachrichtigung");

    const settings = await ctx.db
      .query("notification_settings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    const disabled = new Set(settings?.disabled ?? []);
    if (args.enabled) disabled.delete(args.kind);
    else disabled.add(args.kind);

    if (settings) await ctx.db.patch(settings._id, { disabled: [...disabled] });
    else await ctx.db.insert("notification_settings", { userId: user._id, disabled: [...disabled] });
  },
});
