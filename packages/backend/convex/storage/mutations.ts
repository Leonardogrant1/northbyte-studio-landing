import { mutation } from "../_generated/server";
import { ConvexError, v } from "convex/values";
import { requireUser } from "../lib/auth";
import { isStatementPdf } from "./queries";
import { Id } from "../_generated/dataModel";

/**
 * Generate an upload URL for file uploads.
 * The URL expires in 1 hour.
 */
export const generateUploadUrl = mutation({
    args: {},
    handler: async (ctx) => {
        await requireUser(ctx);
        return await ctx.storage.generateUploadUrl();
    },
});

/**
 * Delete a file from storage.
 */
export const deleteFile = mutation({
    args: {
        storageId: v.id("_storage"),
    },
    handler: async (ctx, args) => {
        await requireUser(ctx);
        if (await isStatementPdf(ctx, args.storageId)) {
            throw new ConvexError("Diese Datei gehört zu einer Abrechnung und kann nicht gelöscht werden.");
        }
        await ctx.storage.delete(args.storageId);
        return { success: true };
    },
});
