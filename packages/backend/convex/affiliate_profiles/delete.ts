import { MutationCtx, QueryCtx } from "../_generated/server";
import { Id } from "../_generated/dataModel";
import { ConvexError } from "convex/values";

/** Ausgestellte Abrechnungen müssen erhalten bleiben. Alles außer einem Entwurf gilt als ausgestellt. */
export async function assertNoIssuedStatements(ctx: Pick<QueryCtx, "db">, profileId: Id<"affiliate_profiles">) {
  const issued = await ctx.db
    .query("affiliate_statement")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", profileId))
    .filter((q) => q.neq(q.field("status"), "draft"))
    .first();
  if (issued) {
    throw new ConvexError("Für diesen Affiliate gibt es Abrechnungen. Bitte deaktivieren statt löschen.");
  }
}

// Löscht ein Affiliate-Profil mitsamt Referrals, Verlängerungen, Leads, Abrechnungsdaten und
// Entwürfen — verwaiste Zeilen wären unsichtbar, weil die Admin-Übersicht über Profile iteriert.
// Wirft, bevor irgendetwas gelöscht ist, wenn es ausgestellte Abrechnungen gibt.
export async function deleteAffiliateProfile(ctx: MutationCtx, profileId: Id<"affiliate_profiles">) {
  await assertNoIssuedStatements(ctx, profileId);

  for (const table of [
    "affiliate_referral",
    "affiliate_renewal",
    "affiliate_lead",
    "affiliate_billing",
    "affiliate_statement_item",
    "affiliate_statement",
  ] as const) {
    const rows = await ctx.db
      .query(table)
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", profileId))
      .collect();
    for (const row of rows) {
      await ctx.db.delete(row._id);
    }
  }

  await ctx.db.delete(profileId);
}
