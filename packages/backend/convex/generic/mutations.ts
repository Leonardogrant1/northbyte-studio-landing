import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { optionalServerArgs, requireAdminOrServer } from "../lib/auth";

export const updateById = mutation({
    args: { ...optionalServerArgs, id: v.string(), patch: v.any() },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await ctx.db.patch(args.id as any, args.patch);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return await ctx.db.get(args.id as any);
    },
});
