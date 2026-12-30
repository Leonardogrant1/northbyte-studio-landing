// Postfach des eingeloggten Affiliates: seine ausgestellten Abrechnungen und Stornos.
import { mutation, query, QueryCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { getBilling, isBillingComplete } from "../affiliate_billing/queries";
import { getCaller } from "../lib/auth";
import { details, itemBase, itemRevenue, loadItems, summary } from "./view";

type Ctx = Pick<QueryCtx, "db" | "auth">;

async function ownProfile(ctx: Ctx): Promise<Doc<"affiliate_profiles"> | null> {
  const user = await getCaller(ctx);
  if (!user) return null;
  return await ctx.db
    .query("affiliate_profiles")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .first();
}

/** Ausgestelltes Dokument des eingeloggten Affiliates; null bei fremden, fehlenden und Entwürfen. */
async function ownIssued(ctx: Ctx, statementId: Id<"affiliate_statement">) {
  const profile = await ownProfile(ctx);
  const statement = profile && (await ctx.db.get(statementId));
  return statement && statement.affiliateId === profile._id && statement.status !== "draft" ? statement : null;
}

// Neueste zuerst. Entwürfe erscheinen nur als „in Vorbereitung“, ohne Betrag und internen Grund.
// null ohne Login oder Affiliate-Profil.
export const list = query({
  args: {},
  handler: async (ctx) => {
    const profile = await ownProfile(ctx);
    if (!profile) return null;
    const statements = await ctx.db
      .query("affiliate_statement")
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
      .order("desc")
      .collect();
    const drafts = statements.filter((s) => s.status === "draft");
    const numbers = new Map(statements.map((s) => [s._id, s.number]));
    const cancelledBy = new Map(statements.flatMap((s) => (s.cancels ? [[s.cancels, s.number] as const] : [])));
    const billingMissing = drafts.length > 0 && !isBillingComplete(await getBilling(ctx, profile._id));
    return {
      preparing: drafts.map(({ periodYear, periodMonth }) => ({ periodYear, periodMonth, billingMissing })),
      documents: statements.filter((s) => s.status !== "draft").map((s) => ({
        ...summary(s),
        cancelsNumber: s.cancels && numbers.get(s.cancels), // am Storno: Nummer des Originals
        cancelledByNumber: cancelledBy.get(s._id),          // am Original: Nummer des Stornos
      })),
    };
  },
});

// Einzelnes Dokument mit allen Zeilen. Bei fester Provision ohne Umsatz, Steuern, Gebühr und Proceeds.
export const get = query({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }) => {
    const statement = await ownIssued(ctx, statementId);
    if (!statement) return null;
    const items = await loadItems(ctx, statement);
    const document = await details(ctx, statement);
    return {
      ...document,
      cancelsNumber: document.cancels?.number,
      cancelledByNumber: document.cancelledBy?.number,
      items: items.map(({ item, appName, blocked }) => ({
        ...itemBase(item, appName),
        ...(item.rateType === "percentage" ? itemRevenue(item) : {}),
        isBlocked: blocked !== null, // die Begründung ist nur für Admins
      })),
    };
  },
});

// Link zum PDF, für den Eigentümer und Admins; sonst, bei Entwürfen und ohne PDF null.
export const getPdfUrl = query({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }) => {
    const caller = await getCaller(ctx);
    const statement = caller?.type === "admin" ? await ctx.db.get(statementId) : await ownIssued(ctx, statementId);
    if (!statement?.pdfStorageId || statement.status === "draft") return null;
    return await ctx.storage.getUrl(statement.pdfStorageId);
  },
});

// Merkt sich das erste Öffnen durch den Affiliate; öffnet ein Admin das Dokument, zählt das nicht.
export const markOpened = mutation({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }) => {
    const statement = await ownIssued(ctx, statementId);
    if (!statement) throw new ConvexError("Abrechnung nicht gefunden.");
    if (statement.openedAt === undefined) await ctx.db.patch(statementId, { openedAt: Date.now() });
  },
});
