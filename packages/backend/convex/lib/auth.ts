import { v } from "convex/values";
import { ActionCtx, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { Doc } from "../_generated/dataModel";

/**
 * Auth-Schicht für alle öffentlich erreichbaren Convex-Funktionen.
 *
 * Convex-Funktionen sind über die (öffentliche) Convex-URL direkt aufrufbar —
 * die Next-Middleware schützt sie NICHT. Jede `query`/`mutation`/`action`
 * muss deshalb hier eine der Prüfungen aufrufen oder bewusst öffentlich sein.
 *
 * - requireUser / requireAdmin: Clerk-Login (+ Rolle) des Dashboards.
 * - requireServer: Server-zu-Server (Next-API-Routen, Webhooks, n8n-helpers).
 *   Der Aufrufer schickt `serverSecret` mit, das gegen die Convex-Env
 *   `INTERNAL_API_SECRET` geprüft wird. Das Secret liegt nur in Server-Envs.
 */

type ReaderCtx = Pick<QueryCtx, "db" | "auth">;

/** Argument-Validator für Server-Funktionen: `args: { ...serverArgs, … }`. */
export const serverArgs = { serverSecret: v.string() };
/** Für Funktionen, die Admin-Login ODER Server-Secret akzeptieren. */
export const optionalServerArgs = { serverSecret: v.optional(v.string()) };

export async function getCaller(ctx: ReaderCtx): Promise<Doc<"users"> | null> {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return await ctx.db
        .query("users")
        .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
        .first();
}

export async function requireUser(ctx: ReaderCtx): Promise<Doc<"users">> {
    const caller = await getCaller(ctx);
    if (!caller) throw new Error("Unauthenticated");
    return caller;
}

export async function requireAdmin(ctx: ReaderCtx): Promise<Doc<"users">> {
    const caller = await requireUser(ctx);
    if (caller.type !== "admin") throw new Error("Unauthorized");
    return caller;
}

export async function isAdmin(ctx: ReaderCtx): Promise<boolean> {
    const caller = await getCaller(ctx);
    return caller?.type === "admin";
}

function timingSafeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

export function isValidServerSecret(secret: string | undefined): boolean {
    const expected = process.env.INTERNAL_API_SECRET;
    if (!expected || expected.length < 32) {
        // Fehlkonfiguration darf nie zu "offen" führen.
        console.error("INTERNAL_API_SECRET fehlt oder ist zu kurz");
        return false;
    }
    return typeof secret === "string" && timingSafeEqual(secret, expected);
}

export function requireServer(secret: string | undefined): void {
    if (!isValidServerSecret(secret)) throw new Error("Unauthorized");
}

/** Admin-Login oder gültiges Server-Secret. */
export async function requireAdminOrServer(ctx: ReaderCtx, secret: string | undefined): Promise<void> {
    if (secret !== undefined) return requireServer(secret);
    await requireAdmin(ctx);
}

/** Beliebiger eingeloggter Dashboard-User ODER gültiges Server-Secret. */
export async function requireUserOrServer(ctx: ReaderCtx, secret: string | undefined): Promise<void> {
    if (secret !== undefined) return requireServer(secret);
    await requireUser(ctx);
}

// ── Actions (kein ctx.db) ────────────────────────────────────────────────

export async function getCallerInAction(ctx: ActionCtx): Promise<Doc<"users"> | null> {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return await ctx.runQuery(internal.users.queries.getByClerkIdInternal, { clerkId: identity.subject });
}

export async function requireUserInAction(ctx: ActionCtx): Promise<Doc<"users">> {
    const caller = await getCallerInAction(ctx);
    if (!caller) throw new Error("Unauthenticated");
    return caller;
}

export async function requireAdminInAction(ctx: ActionCtx): Promise<Doc<"users">> {
    const caller = await requireUserInAction(ctx);
    if (caller.type !== "admin") throw new Error("Unauthorized");
    return caller;
}
