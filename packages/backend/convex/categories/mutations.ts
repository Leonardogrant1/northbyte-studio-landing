import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { optionalServerArgs, requireAdminOrServer } from "../lib/auth";

export const create = mutation({
    args: { ...optionalServerArgs,
        name: v.string(),
    },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        const existing = await ctx.db
            .query("categories")
            .withIndex("by_name", (q) => q.eq("name", args.name))
            .first();

        if (existing) {
            return existing._id;
        }

        return await ctx.db.insert("categories", {
            name: args.name,
        });
    },
});
