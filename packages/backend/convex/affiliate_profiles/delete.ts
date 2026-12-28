import { MutationCtx } from "../_generated/server";
import { Id } from "../_generated/dataModel";

// Löscht ein Affiliate-Profil mitsamt Referrals, Verlängerungen und Leads —
// verwaiste Zeilen wären unsichtbar, weil die Admin-Übersicht über Profile iteriert.
export async function deleteAffiliateProfile(ctx: MutationCtx, profileId: Id<"affiliate_profiles">) {
  for (const table of ["affiliate_referral", "affiliate_renewal", "affiliate_lead"] as const) {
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
