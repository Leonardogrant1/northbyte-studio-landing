"use node";
// Erzeugt das PDF eines ausgestellten Dokuments und legt es im Convex-Storage ab. Laden und Speichern: pdfData.ts.
import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { renderStatement } from "./render";

/** Eigene Prüfungen des Renderers enden mit der Nummer des Dokuments; sie sind dauerhaft und ohne persönliche Daten. */
const rendererProblem = (e: unknown, number: string | undefined) =>
  number && e instanceof Error && e.message.endsWith(`(${number})`) ? e.message : undefined;

// Beliebig oft aufrufbar: gibt es schon ein PDF, passiert nichts.
export const generate = internalAction({
  args: { statementId: v.id("affiliate_statement"), attempt: v.optional(v.number()) },
  handler: async (ctx, { statementId, attempt = 1 }): Promise<void> => {
    let problem: string | undefined;
    let number: string | undefined;
    let storageId: Id<"_storage"> | undefined;
    try {
      const loaded = await ctx.runQuery(internal.affiliate_statements.pdfData.load, { statementId });
      if (!loaded) return;
      if ("data" in loaded) {
        number = loaded.data.number;
        const bytes = await renderStatement(loaded.data);
        storageId = await ctx.storage.store(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
        await ctx.runMutation(internal.affiliate_statements.pdfData.attach, { statementId, storageId });
        return;
      }
      problem = loaded.problem;
    } catch (e) {
      problem = rendererProblem(e, number);
      // Fremde Meldungen nicht übernehmen: sie könnten Abrechnungsdaten enthalten
      if (problem === undefined) {
        console.error(`[affiliate] PDF für ${statementId}, Versuch ${attempt}: ${e instanceof Error ? e.name : "unbekannter Fehler"}`);
      }
      if (storageId) {
        try {
          await ctx.runMutation(internal.affiliate_statements.pdfData.discard, { storageId });
        } catch {
          console.error(`[affiliate] PDF für ${statementId}: nicht verknüpfte Datei ${storageId} blieb liegen`);
        }
      }
    }
    if (problem !== undefined) console.error(`[affiliate] PDF für ${statementId} nicht möglich: ${problem}`);
    await ctx.runMutation(internal.affiliate_statements.pdfData.recordFailure, { statementId, attempt, problem });
  },
});
