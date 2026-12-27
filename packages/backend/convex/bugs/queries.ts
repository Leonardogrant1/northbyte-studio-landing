import { query, internalQuery } from "../_generated/server";
import { v } from "convex/values";
import { requireAdmin } from "../lib/auth";

// Get all bugs for an app, sorted by upvotes (descending)
export const getByApp = query({
    args: { appId: v.id("apps") },
    handler: async (ctx, args) => {
        const bugs = await ctx.db
            .query("bugs")
            .withIndex("by_app", (q) => q.eq("appId", args.appId))
            .collect();
        
        // Sort by upvotes descending
        return bugs.sort((a, b) => b.upvotes - a.upvotes);
    },
});

// Get a single bug by ID
export const getById = query({
    args: { bugId: v.id("bugs") },
    handler: async (ctx, args) => {
        return await ctx.db.get(args.bugId);
    },
});

// Get bugs by status for an app
export const getByStatus = query({
    args: {
        appId: v.id("apps"),
        status: v.string()
    },
    handler: async (ctx, args) => {
        return await ctx.db
            .query("bugs")
            .withIndex("by_app", (q) => q.eq("appId", args.appId))
            .filter((q) => q.eq(q.field("status"), args.status))
            .collect();
    },
});

// Get top bugs by upvotes for an app
export const getTopByUpvotes = query({
    args: {
        appId: v.id("apps"),
        limit: v.optional(v.number())
    },
    handler: async (ctx, args) => {
        const bugs = await ctx.db
            .query("bugs")
            .withIndex("by_app", (q) => q.eq("appId", args.appId))
            .collect();

        return bugs
            .sort((a, b) => b.upvotes - a.upvotes)
            .slice(0, args.limit ?? 10);
    },
});

// Get subscribers for a bug
export const getSubscribers = internalQuery({
    args: { bugId: v.id("bugs") },
    handler: async (ctx, args) => {
        return await ctx.db
            .query("bugSubscribers")
            .withIndex("by_bug", (q) => q.eq("bugId", args.bugId))
            .collect();
    },
});

// Check if an email is subscribed to a bug
export const isSubscribed = query({
    args: {
        bugId: v.id("bugs"),
        email: v.string(),
    },
    handler: async (ctx, args) => {
        const subscription = await ctx.db
            .query("bugSubscribers")
            .withIndex("by_email_bug", (q) =>
                q.eq("email", args.email).eq("bugId", args.bugId)
            )
            .first();
        
        return subscription !== null;
    },
});

// Admin-only — alle Einträge über alle Apps, neueste zuerst (Studio-App)
export const getAllForAdmin = query({
    args: {},
    handler: async (ctx) => {
        await requireAdmin(ctx);
        const items = await ctx.db.query("bugs").order("desc").collect();
        const names = new Map((await ctx.db.query("apps").collect()).map((app) => [app._id, app.name]));
        return items.map((item) => ({ ...item, appName: names.get(item.appId) ?? "Unbekannte App" }));
    },
});
