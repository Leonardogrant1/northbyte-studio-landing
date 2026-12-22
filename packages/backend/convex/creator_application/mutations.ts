import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { serverArgs, requireServer, requireAdmin } from "../lib/auth";

export const create = mutation({
    args: { ...serverArgs,
        app_id: v.id("apps"),
        name: v.string(),
        email: v.string(),
        phone: v.string(),
        country: v.string(),
        social_accounts: v.optional(v.union(v.array(v.string()), v.null())),
        video_link: v.optional(v.union(v.string(), v.null())),
        description: v.optional(v.union(v.string(), v.null())),
    },
    handler: async (ctx, args) => {
        requireServer(args.serverSecret);
        return await ctx.db.insert("creator_application", {
            app_id: args.app_id,
            name: args.name,
            email: args.email,
            phone: args.phone,
            country: args.country,
            social_accounts: args.social_accounts ?? undefined,
            video_link: args.video_link ?? undefined,
            description: args.description ?? undefined,
            status: "pending",
        });
    },
});

export const deleteRejected = mutation({
    args: { appId: v.id("apps") },
    handler: async (ctx, args) => {
        await requireAdmin(ctx);
        const rejected = await ctx.db
            .query("creator_application")
            .filter((q) =>
                q.and(
                    q.eq(q.field("app_id"), args.appId),
                    q.eq(q.field("status"), "rejected"),
                )
            )
            .collect();
        await Promise.all(rejected.map((r) => ctx.db.delete(r._id)));
        return rejected.length;
    },
});
