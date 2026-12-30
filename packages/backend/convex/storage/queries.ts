import { query, QueryCtx } from "../_generated/server";
import { v } from "convex/values";
import { requireUser } from "../lib/auth";
import { Id } from "../_generated/dataModel";

/** Gehört die Datei zu einer Abrechnung? Deren PDF gibt es nur über affiliate_statements/*. */
export async function isStatementPdf(ctx: Pick<QueryCtx, "db">, storageId: Id<"_storage">): Promise<boolean> {
    const statement = await ctx.db
        .query("affiliate_statement")
        .withIndex("by_pdf", (q) => q.eq("pdfStorageId", storageId))
        .first();
    return statement !== null;
}

/**
 * Get a URL for a stored file.
 * Returns null if the file doesn't exist or belongs to an affiliate statement.
 */
export const getUrl = query({
    args: {
        storageId: v.id("_storage"),
    },
    handler: async (ctx, args) => {
        await requireUser(ctx);
        if (await isStatementPdf(ctx, args.storageId)) return null;
        return await ctx.storage.getUrl(args.storageId);
    },
});
