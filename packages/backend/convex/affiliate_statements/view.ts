// Gemeinsame Ausgabe von Abrechnungen für Admin (admin.ts) und Affiliate (mine.ts).
// Hier steht nur, was beide sehen dürfen: kein vollständiges Konto, keine Speicher-Id, keine internen Gründe.
import { QueryCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { UNKNOWN_APP } from "./calc";
import { isRefunded, type Payment } from "./issue";

type Ctx = Pick<QueryCtx, "db">;
/** Zeile ohne Dokumentbezug: gespeichert oder für einen Entwurf berechnet. */
type Row = Omit<Doc<"affiliate_statement_item">, "_id" | "_creationTime" | "statementId" | "affiliateId">;

/** Eine Zeile in Listen. */
export const summary = (s: Doc<"affiliate_statement">) => ({
  _id: s._id,
  kind: s.kind,
  status: s.status,
  number: s.number,
  documentType: s.documentType,
  periodYear: s.periodYear,
  periodMonth: s.periodMonth,
  netEurCents: s.netEurCents,
  grossEurCents: s.grossEurCents,
  issuedAt: s.issuedAt,
  paidAt: s.paidAt,
  cancelledAt: s.cancelledAt,
  hasPdf: s.pdfStorageId !== undefined,
  openedAt: s.openedAt,
});

/** Kopf und Summen eines Dokuments, dazu der Verweis zwischen Original und Storno. */
export async function details(ctx: Ctx, s: Doc<"affiliate_statement">) {
  const siblings = await ctx.db
    .query("affiliate_statement")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", s.affiliateId))
    .collect();
  const link = (other: Doc<"affiliate_statement"> | undefined) => (other ? { _id: other._id, number: other.number } : null);
  return {
    ...summary(s),
    issuer: s.issuer,
    recipient: s.recipient,
    taxStatus: s.taxStatus,
    payout: s.payout,
    paidTo: s.paidTo,
    usdCents: s.usdCents,
    vat: s.vat,
    fxRate: s.fxRate,
    fxDate: s.fxDate,
    cancels: link(siblings.find((x) => x._id === s.cancels)),
    cancelledBy: link(siblings.find((x) => x.cancels === s._id)),
  };
}

const storedItems = (ctx: Ctx, statementId: Id<"affiliate_statement">) =>
  ctx.db.query("affiliate_statement_item").withIndex("by_statement", (q) => q.eq("statementId", statementId)).collect();

/**
 * Zeilen mit Schlüssel, App-Name, heutiger Sperre und Erstattung der Zahlung. Der Aufrufer entscheidet, was davon hinausgeht.
 * `draft`: berechnete Zeilen eines Entwurfs, der selbst keine gespeicherten hat, und die dafür schon geladenen Zahlungen.
 */
export async function loadItems(ctx: Ctx, s: Doc<"affiliate_statement">, draft?: { rows: Row[]; payments: Payment[] }) {
  // Eine Zahlung kann mehrere Zeilen haben, deshalb zählt im Entwurf die Position
  const items: (Row & { key: string })[] = draft
    ? draft.rows.map((row, i) => ({ ...row, key: `${s._id}:${i}` }))
    : (await storedItems(ctx, s._id)).map((row) => ({ ...row, key: row._id }));
  if (items.length === 0) return [];

  // In einem Rutsch statt je Zeile: Convex erlaubt höchstens 4.096 einzelne Lesezugriffe je Aufruf
  const blocked = new Map<string, NonNullable<Doc<"affiliate_referral">["blocked"]>>();
  const payments: Payment[] = draft?.payments ?? [
    ...(await ctx.db.query("affiliate_referral").withIndex("by_affiliate", (q) => q.eq("affiliateId", s.affiliateId)).collect()),
    ...(await ctx.db.query("affiliate_renewal").withIndex("by_affiliate", (q) => q.eq("affiliateId", s.affiliateId)).collect()),
  ];
  for (const p of payments) if (p.blocked) blocked.set(p._id, p.blocked);
  const refunded = new Set<string>(payments.filter(isRefunded).map((p) => p._id));
  const appNames = new Map<Id<"apps">, string>();
  for (const appId of new Set(items.map((i) => i.appId))) {
    appNames.set(appId, (await ctx.db.get(appId))?.name ?? UNKNOWN_APP);
  }
  return items.map((item) => ({ item, appName: appNames.get(item.appId)!, blocked: blocked.get(item.paymentId) ?? null, refunded: refunded.has(item.paymentId) }));
}

/** Angaben je Zeile ohne Umsatz. */
export const itemBase = (item: Row & { key: string }, appName: string) => ({
  key: item.key, // eindeutig innerhalb des Dokuments
  kind: item.kind,
  appName,
  paidAt: item.paidAt,
  isRenewal: item.isRenewal,
  rateType: item.rateType,
  rateAmount: item.rateAmount,
  usdCents: item.usdCents,
  eurCents: item.eurCents,
  fxRate: item.fxRate,
  vatRate: item.vatRate,
  taxNoteKey: item.taxNoteKey,
});

/** Umsatz und Abzüge; für den Affiliate nur bei prozentualer Provision. */
export const itemRevenue = (item: Row) => ({
  price: item.price,
  taxPercentage: item.taxPercentage,
  storeCommissionPercentage: item.storeCommissionPercentage,
  proceedsUsd: item.proceedsUsd,
});
