import { query, QueryCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { getCaller, requireAdmin } from "../lib/auth";
import { BillingInput, validateBilling } from "./validate";

/** Vollständig heißt: Angaben gültig und Zustimmung zum Gutschriftverfahren erteilt. */
export function isBillingComplete(row: (BillingInput & { consentAt?: number }) | null): boolean {
  return row !== null && row.consentAt !== undefined && validateBilling(row).length === 0;
}

/** Zuständiger Aussteller: spätester Beginn, der nicht nach der Zahlung liegt; sonst null. */
export function issuerForPayment<T extends { validFromMs: number }>(issuers: T[], paidAtMs: number): T | null {
  let best: T | null = null;
  for (const issuer of issuers) {
    if (issuer.validFromMs <= paidAtMs && (best === null || issuer.validFromMs > best.validFromMs)) best = issuer;
  }
  return best;
}

export async function getBilling(ctx: Pick<QueryCtx, "db">, profileId: Id<"affiliate_profiles">) {
  return await ctx.db
    .query("affiliate_billing")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", profileId))
    .unique();
}

/** Gibt es für das Profil eine Abrechnung, die noch nicht ausgestellt werden konnte? */
export async function hasDraft(ctx: Pick<QueryCtx, "db">, profileId: Id<"affiliate_profiles">): Promise<boolean> {
  const draft = await ctx.db
    .query("affiliate_statement")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", profileId))
    .filter((q) => q.eq(q.field("status"), "draft"))
    .first();
  return draft !== null;
}

/** Trennt die Formularfelder (unverändert an saveMine/saveForProfile zurückgebbar) von allem anderen. */
function splitBilling(row: Doc<"affiliate_billing">) {
  const { _id, _creationTime, affiliateId, consentAt, consentBy, consentNote, updatedAt, accountChangedAt: _accountChangedAt, ...billing } = row;
  return {
    billing: billing satisfies BillingInput,
    meta: { _id, _creationTime, affiliateId, consentAt, consentBy, consentNote, updatedAt, complete: isBillingComplete(row) },
  };
}

// Eigene Abrechnungsdaten des eingeloggten Affiliates; null ohne Affiliate-Profil.
export const getMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCaller(ctx);
    if (!user) return null;
    const profile = await ctx.db
      .query("affiliate_profiles")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (!profile) return null;

    const row = await getBilling(ctx, profile._id);
    if (!row) return { billing: null, meta: { complete: false } };
    const { billing, meta } = splitBilling(row);
    // Wer die Zustimmung eingetragen hat, ist nur für Admins
    const { consentBy: _consentBy, consentNote: _consentNote, ...visibleMeta } = meta;
    return { billing, meta: visibleMeta };
  },
});

// Admin-only — Abrechnungsdaten eines Profils inklusive Herkunft der Zustimmung.
export const getForProfile = query({
  args: { profileId: v.id("affiliate_profiles") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(args.profileId))) throw new ConvexError("Affiliate-Profil nicht gefunden.");
    const row = await getBilling(ctx, args.profileId);
    return row ? splitBilling(row) : { billing: null, meta: { complete: false } };
  },
});

/** Gibt es ausgestellte Dokumente dieses Ausstellers? Dann ist er nicht mehr änderbar. */
export async function isIssuerUsed(ctx: Pick<QueryCtx, "db">, issuerId: Id<"billing_issuer">): Promise<boolean> {
  const issued = await ctx.db
    .query("affiliate_statement")
    .withIndex("by_issuer", (q) => q.eq("issuerId", issuerId))
    .filter((q) => q.neq(q.field("status"), "draft"))
    .first();
  return issued !== null;
}

// Admin-only — alle Aussteller, nach Beginn sortiert.
export const listIssuers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const issuers = await ctx.db.query("billing_issuer").withIndex("by_valid_from").collect();
    return await Promise.all(issuers.map(async (issuer) => ({ ...issuer, isUsed: await isIssuerUsed(ctx, issuer._id) })));
  },
});
