import { query } from "../_generated/server";
import { v } from "convex/values";
import { optionalServerArgs, requireAdminOrServer } from "../lib/auth";

export const getAll = query({
    args: { ...optionalServerArgs },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        return await ctx.db.query("categories").collect();
    },
});
