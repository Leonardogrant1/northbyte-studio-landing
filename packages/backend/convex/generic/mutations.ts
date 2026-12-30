import { mutation, MutationCtx } from "../_generated/server";
import { v } from "convex/values";
import { optionalServerArgs, requireAdminOrServer } from "../lib/auth";
import { assertIdAllowed } from "./queries";

// Nur über ihre eigenen Funktionen änderbar, lesen geht weiter:
// Einladungen entscheiden, wer Admin wird; Profile und Zahlungen, wer wie viel bekommt.
const READ_ONLY_TABLES = ["user_invites", "affiliate_profiles", "affiliate_referral", "affiliate_renewal"] as const;

// Entscheiden, wer sich als wer anmeldet, wessen Bankdaten er sieht und wohin Abrechnungen gehen
const PROTECTED_USER_FIELDS = ["type", "clerkId", "email"] as const;

async function assertWriteAllowed(ctx: MutationCtx, id: string, patch: Record<string, unknown>) {
    assertIdAllowed(ctx, id);
    if (READ_ONLY_TABLES.some((table) => ctx.db.normalizeId(table, id) !== null)) {
        throw new Error("Zugriff auf diese Tabelle ist hier nicht erlaubt");
    }

    const userId = ctx.db.normalizeId("users", id);
    if (!userId) return;
    const user = await ctx.db.get(userId);
    for (const field of PROTECTED_USER_FIELDS) {
        // Unveränderte Werte sind erlaubt, falls ein Aufrufer den ganzen Datensatz zurückschickt
        if (field in patch && patch[field] !== user?.[field]) {
            throw new Error(`Das Feld "${field}" kann hier nicht geändert werden`);
        }
    }
}

export const updateById = mutation({
    args: { ...optionalServerArgs, id: v.string(), patch: v.any() },
    handler: async (ctx, args) => {
        await requireAdminOrServer(ctx, args.serverSecret);
        await assertWriteAllowed(ctx, args.id, args.patch);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await ctx.db.patch(args.id as any, args.patch);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return await ctx.db.get(args.id as any);
    },
});
