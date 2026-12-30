// Datenseite von pdf.ts: Angaben für das PDF laden, die fertige Datei verknüpfen, Fehler festhalten.
import { internalMutation, internalQuery, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { Doc, Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { onCancellationPdfReady, onPdfFailed, onStatementPdfReady } from "./events";
import { toCents } from "./issue";
import { statementLanguage, unsupportedCharacters, type StatementPdfData, type StatementPdfLine } from "./render";
import { activeJobs } from "./run";
import { TAX_NOTES } from "./tax";
import { isStatementPdf } from "../storage/queries";

const MAX_ATTEMPTS = 3;
const RETRY_MS = 5 * 60_000;
/** Nachlauf: so alt muss ein Dokument ohne PDF sein, so viele werden gelesen und höchstens gestartet. */
const RESUME_AFTER_MS = 3_600_000;
const RESUME_SCAN = 100;
const RESUME_LIMIT = 20;

/** Ein neuer Versuch hilft nicht. Die Meldung ist lesbar und ohne personenbezogene Daten. */
class PdfDataError extends Error {}

/**
 * Angaben für den Renderer, nur aus den Kopien auf dem Dokument und seinen Zeilen; live sind allein die App-Namen.
 * Ein Storno ist mit umgekehrten Beträgen gespeichert, genau so erwartet es der Renderer.
 * Status und Bezahlung fließen nicht ein: das PDF ist immer das vom Zeitpunkt der Ausstellung.
 */
export function buildPdfData(
  s: Doc<"affiliate_statement">,
  items: Doc<"affiliate_statement_item">[],
  live: { appNames: Map<Id<"apps">, string>; cancelledNumber?: string },
): StatementPdfData {
  const { number, documentType, issuer, recipient, payout, issuedAt } = s;
  if (!number || !documentType || !issuer || !recipient || !payout || issuedAt === undefined) {
    throw new PdfDataError("Wichtige Angaben fehlen auf dem Dokument.");
  }
  if (items.length === 0) throw new PdfDataError("Das Dokument hat keine Zeilen.");
  if (s.kind === "cancellation" && !live.cancelledNumber) throw new PdfDataError("Die Nummer des Originals fehlt.");

  const lines = items.map((item): StatementPdfLine => {
    const appName = live.appNames.get(item.appId);
    if (appName === undefined) throw new PdfDataError("Eine App dieser Abrechnung fehlt.");
    if (unsupportedCharacters(appName).length > 0) throw new PdfDataError("Ein App-Name enthält Zeichen, die sich nicht drucken lassen.");
    if (!TAX_NOTES[item.taxNoteKey]) throw new PdfDataError("Ein Steuerhinweis ist unbekannt.");
    return {
      appName, paidAt: item.paidAt, isRenewal: item.isRenewal, kind: item.kind,
      // Preis und Netto sind in USD gespeichert, immer positiv, auch bei Korrekturen und Stornos
      ...(item.rateType === "percentage"
        ? {
            priceUsdCents: toCents(item.price), proceedsUsdCents: toCents(item.proceedsUsd),
            taxShare: item.taxPercentage, storeFeeShare: item.storeCommissionPercentage,
          }
        : {}),
      rateType: item.rateType, rateAmount: item.rateAmount,
      usdCents: item.usdCents, eurCents: item.eurCents, vatRate: item.vatRate, taxNoteKey: item.taxNoteKey, fxRate: item.fxRate,
    };
  });

  return {
    kind: s.kind, documentType, language: statementLanguage(recipient.country), number,
    cancelledNumber: s.kind === "cancellation" ? live.cancelledNumber : undefined,
    issuedAt, period: { year: s.periodYear, month: s.periodMonth }, issuer, recipient, lines,
    totals: { usdCents: s.usdCents, netEurCents: s.netEurCents, vat: s.vat, grossEurCents: s.grossEurCents },
    fxRate: s.fxRate, fxDate: s.fxDate, payout,
  };
}

/**
 * Angaben für ein Dokument, das noch ein PDF braucht; null bei Entwürfen, fertigem PDF und gelöschtem Dokument.
 * Gibt nie das Dokument selbst heraus: paidAccount enthält nach dem Bezahlen das vollständige Konto.
 */
export const load = internalQuery({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }): Promise<{ data: StatementPdfData } | { problem: string } | null> => {
    const statement = await ctx.db.get(statementId);
    if (!statement || statement.status === "draft" || statement.pdfStorageId) return null;
    const items = await ctx.db
      .query("affiliate_statement_item")
      .withIndex("by_statement", (q) => q.eq("statementId", statementId))
      .collect();
    const appNames = new Map<Id<"apps">, string>();
    for (const appId of new Set(items.map((i) => i.appId))) {
      const app = await ctx.db.get(appId);
      if (app) appNames.set(appId, app.name);
    }
    const original = statement.cancels && (await ctx.db.get(statement.cancels));
    try {
      return { data: buildPdfData(statement, items, { appNames, cancelledNumber: original?.number }) };
    } catch (e) {
      if (e instanceof PdfDataError) return { problem: e.message };
      throw e;
    }
  },
});

/** Verknüpft die gespeicherte Datei. War ein anderer Versuch schneller, wird sie gleich wieder gelöscht. */
export const attach = internalMutation({
  args: { statementId: v.id("affiliate_statement"), storageId: v.id("_storage") },
  handler: async (ctx, { statementId, storageId }) => {
    const statement = await ctx.db.get(statementId);
    if (statement?.pdfStorageId === storageId) return;
    if (!statement || statement.status === "draft" || statement.pdfStorageId) {
      await ctx.storage.delete(storageId);
      return;
    }
    await ctx.db.patch(statementId, { pdfStorageId: storageId, pdfError: undefined });
    if (statement.kind === "cancellation") await onCancellationPdfReady(ctx, statementId);
    else await onStatementPdfReady(ctx, statementId);
  },
});

/** Räumt nach einem gescheiterten attach auf. War es doch erfolgreich und nur die Antwort ging verloren, bleibt die Datei. */
export const discard = internalMutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    if (await isStatementPdf(ctx, storageId)) return;
    if (await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
  },
});

/** Plant den nächsten Versuch. Bei einem dauerhaften Problem oder nach dem letzten Versuch: pdfError und Meldung an den Admin. */
export const recordFailure = internalMutation({
  args: { statementId: v.id("affiliate_statement"), attempt: v.number(), problem: v.optional(v.string()) },
  handler: async (ctx, { statementId, attempt, problem }) => {
    const statement = await ctx.db.get(statementId);
    // Ein anderer Versuch war erfolgreich oder hat den Fehler schon gemeldet
    if (!statement || statement.pdfStorageId || statement.pdfError) return;
    if (problem === undefined && attempt < MAX_ATTEMPTS) {
      await ctx.scheduler.runAfter(RETRY_MS, internal.affiliate_statements.pdf.generate, { statementId, attempt: attempt + 1 });
      return;
    }
    const pdfError = problem === undefined
      ? `Das PDF konnte auch nach ${MAX_ATTEMPTS} Versuchen nicht erstellt werden.`
      : `Das PDF konnte nicht erstellt werden: ${problem}`;
    await ctx.db.patch(statementId, { pdfError });
    await onPdfFailed(ctx, statementId, pdfError);
  },
});

/** Dokumente, deren PDF gerade entsteht oder auf einen Versuch wartet. */
export async function pdfsInProgress(ctx: Pick<QueryCtx, "db">): Promise<Set<Id<"affiliate_statement">>> {
  const jobs = await activeJobs(ctx, internal.affiliate_statements.pdf.generate);
  return new Set(jobs.map((job) => (job.args[0] as { statementId: Id<"affiliate_statement"> }).statementId));
}

// Täglicher Cron: Convex wiederholt abgebrochene Actions nicht (Zeitlimit, Speicher, Deploy),
// dann gäbe es weder PDF noch pdfError. Was heute nicht drankommt, folgt morgen.
export const resumeMissing = internalMutation({
  args: {},
  handler: async (ctx) => {
    const missing = await ctx.db
      .query("affiliate_statement")
      // Entwürfe haben kein issuedAt und liegen im Index vor allen Zahlen
      .withIndex("by_pdf", (q) =>
        q.eq("pdfStorageId", undefined).eq("pdfError", undefined).gte("issuedAt", 0).lt("issuedAt", Date.now() - RESUME_AFTER_MS))
      .take(RESUME_SCAN);
    if (missing.length === 0) return;
    const inProgress = await pdfsInProgress(ctx);
    for (const { _id } of missing.filter((s) => !inProgress.has(s._id)).slice(0, RESUME_LIMIT)) {
      await ctx.scheduler.runAfter(0, internal.affiliate_statements.pdf.generate, { statementId: _id });
    }
  },
});
