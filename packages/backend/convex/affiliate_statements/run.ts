// Monatlicher Lauf über alle Affiliates und Ausstellen für einen einzelnen.
// Beides ist beliebig oft wiederholbar: issueForProfile verbucht nur, was noch offen ist.
import { ActionCtx, internalAction, internalMutation, internalQuery, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { Id } from "../_generated/dataModel";
import { FunctionReference, getFunctionName } from "convex/server";
import { ConvexError, v } from "convex/values";
import { hasDraft } from "../affiliate_billing/queries";
import { fetchEcbRate } from "./fx";
import { duePeriod, duePeriodFor, isEarly, monthStartMs, START_MS } from "./period";

export type RunResult = {
  issued: number;
  drafts: number;
  failed: number;
  grossEurCents: number;
  /** Gründe ohne personenbezogene Daten; sie stehen auch in den Logs. */
  failures: { profileId: Id<"affiliate_profiles">; reason: string }[];
};

const RETRY_MS = 3_600_000;

export const listProfileIds = internalQuery({
  args: {},
  // Auch deaktivierte und umgestellte Affiliates: frühere Provisionen werden abgerechnet
  handler: async (ctx) => (await ctx.db.query("affiliate_profiles").collect()).map((p) => p._id),
});

/** Affiliates, die gerade nach der einmaligen Ausnahme in period.ts abgerechnet werden; außerhalb des Februars 2027 keine. */
export const listEarlyIds = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("affiliate_profiles").collect()).filter((p) => isEarly(p.affiliateCode, Date.now())).map((p) => p._id),
});

/** Code und ob ein Entwurf wartet; null, wenn das Profil gelöscht ist. */
export const profileState = internalQuery({
  args: { profileId: v.id("affiliate_profiles") },
  handler: async (ctx, { profileId }) => {
    const profile = await ctx.db.get(profileId);
    return profile && { affiliateCode: profile.affiliateCode, hasDraft: await hasDraft(ctx, profileId) };
  },
});

/**
 * Wartende und gerade laufende geplante Aufrufe einer Funktion. Vom Cron gestartete stehen nicht darin.
 * Ein wartender Versuch wurde vor höchstens einer Stunde geplant; doppelt so weit zurück für verspätete.
 */
export async function activeJobs(ctx: Pick<QueryCtx, "db">, target: FunctionReference<"action", "internal">) {
  const name = getFunctionName(target);
  const recent = await ctx.db.system
    .query("_scheduled_functions")
    .withIndex("by_creation_time", (q) => q.gt("_creationTime", Date.now() - 2 * RETRY_MS))
    .collect();
  return recent.filter(
    // Convex speichert den Namen mit Dateiendung ("…/run.js:monthlyRun")
    (job) => (job.state.kind === "pending" || job.state.kind === "inProgress") && job.name.replace(".js:", ":") === name,
  );
}

/** Neuer Versuch in einer Stunde: für einen Affiliate oder, ohne profileId, für den ganzen Lauf. Höchstens einer gleichzeitig. */
export const scheduleRetry = internalMutation({
  args: { profileId: v.optional(v.id("affiliate_profiles")), reissue: v.optional(v.boolean()) },
  handler: async (ctx, { profileId, reissue }) => {
    const target = profileId ? internal.affiliate_statements.run.issueForAffiliate : internal.affiliate_statements.run.monthlyRun;
    const waiting = (await activeJobs(ctx, target)).some((job) => {
      if (job.state.kind !== "pending") return false; // der laufende Versuch plant sich hier gerade neu
      const args = job.args[0] ?? {};
      // Ein Versuch ohne reissue ersetzt keinen mit
      return args.profileId === profileId && (args.reissue === true || !reissue);
    });
    if (waiting) return;
    if (profileId) {
      await ctx.scheduler.runAfter(RETRY_MS, internal.affiliate_statements.run.issueForAffiliate, { profileId, reissue, retry: true });
    } else {
      await ctx.scheduler.runAfter(RETRY_MS, internal.affiliate_statements.run.monthlyRun, { retry: true });
    }
  },
});

/** Kurs für den Lauf. null: nicht abrufbar, ein neuer Versuch ist geplant. */
async function rateOrRetry(ctx: ActionCtx, retry: { profileId?: Id<"affiliate_profiles">; reissue?: boolean }) {
  try {
    return await fetchEcbRate();
  } catch (e) {
    console.error(`[affiliate] EZB-Kurs nicht abrufbar, neuer Versuch in einer Stunde: ${e instanceof Error ? e.message : "unbekannter Fehler"}`);
    await ctx.runMutation(internal.affiliate_statements.run.scheduleRetry, retry);
    return null;
  }
}

/** Nacheinander und jeder für sich: ein Fehler stoppt die anderen nicht. */
async function issueAll(ctx: ActionCtx, profileIds: Id<"affiliate_profiles">[], fx: { rate: number; date: string }, due: ReturnType<typeof duePeriod>): Promise<RunResult> {
  const { year, month, endMs } = due;
  const result: RunResult = { issued: 0, drafts: 0, failed: 0, grossEurCents: 0, failures: [] };
  for (const profileId of profileIds) {
    try {
      const one = await ctx.runMutation(internal.affiliate_statements.issue.issueForProfile, {
        profileId, endMs, year, month, fxRate: fx.rate, fxDate: fx.date,
      });
      result.issued += one.issued.length;
      result.drafts += one.drafts;
      result.grossEurCents += one.grossEurCents;
    } catch (e) {
      // Nur eigene Meldungen übernehmen: fremde könnten Abrechnungsdaten enthalten
      const reason = e instanceof ConvexError && typeof e.data === "string" ? e.data : "Unerwarteter Fehler beim Ausstellen";
      console.error(`[affiliate] Ausstellen für Profil ${profileId} fehlgeschlagen: ${reason}`);
      result.failed++;
      result.failures.push({ profileId, reason });
    }
  }
  return result;
}

/** Meldung an die Admins, siehe events.ts. result null = Kurs fehlt, neuer Versuch in einer Stunde. */
async function onFinished(
  ctx: ActionCtx, scope: "run" | "affiliate", retry: boolean, result: RunResult | null,
  more: { profileId?: Id<"affiliate_profiles">; period?: { year: number; month: number }; isRepeat?: boolean },
) {
  const counts = result && { issued: result.issued, drafts: result.drafts, failed: result.failed, grossEurCents: result.grossEurCents };
  try {
    await ctx.runMutation(internal.affiliate_statements.events.runFinished, { scope, retry, result: counts, ...more });
  } catch (e) {
    // Die Abrechnungen sind da schon gespeichert
    console.error(`[affiliate] Ergebnis nicht gemeldet: ${e instanceof Error ? e.name : "unbekannter Fehler"}`);
  }
}

// Crons am 1. und „Lauf erneut starten“ im Admin. null, wenn der Kurs fehlt und der Lauf verschoben ist, oder vor dem ersten
// Abrechnungsmonat. `isRepeat`: der zweite Cron, er meldet nur Neues oder wenn der erste Lauf nicht fertig wurde.
// `retry` (auch unten): vom System geplanter Versuch nach fehlendem Kurs.
export const monthlyRun = internalAction({
  args: { retry: v.optional(v.boolean()), isRepeat: v.optional(v.boolean()) },
  handler: async (ctx, { retry = false, isRepeat }): Promise<RunResult | null> => {
    const due = duePeriod(Date.now());
    if (due.endMs <= START_MS) return null;
    const fx = await rateOrRetry(ctx, {});
    const result = fx && (await issueAll(ctx, await ctx.runQuery(internal.affiliate_statements.run.listProfileIds, {}), fx, due));
    await onFinished(ctx, "run", retry, result, { period: { year: due.year, month: due.month }, isRepeat });
    return result;
  },
});

// Crons am 1. Februar: die einmalige Ausnahme in period.ts, sonst passiert nichts. Zählt bewusst nicht als Lauf für Januar,
// der folgt am 1. März für alle. Fehlt der Kurs, versucht es jeder Affiliate stündlich für sich.
export const earlyRun = internalAction({
  args: {},
  handler: async (ctx): Promise<RunResult | null> => {
    const profileIds = await ctx.runQuery(internal.affiliate_statements.run.listEarlyIds, {});
    if (profileIds.length === 0) return null;
    const [first, ...others] = profileIds;
    const fx = await rateOrRetry(ctx, { profileId: first, reissue: true });
    if (!fx) for (const profileId of others) await ctx.runMutation(internal.affiliate_statements.run.scheduleRetry, { profileId, reissue: true });
    const due = { year: 2027, month: 1, startMs: START_MS, endMs: monthStartMs(2027, 2) };
    const result = fx && (await issueAll(ctx, profileIds, fx, due));
    await onFinished(ctx, "run", false, result, {});
    return result;
  },
});

// Nach dem Speichern der Abrechnungsdaten: stellt einen vorhandenen Entwurf aus.
// `reissue` (nach einem Storno) rechnet auch ohne Entwurf neu. null, wenn nichts zu tun war oder der Kurs fehlt.
export const issueForAffiliate = internalAction({
  args: { profileId: v.id("affiliate_profiles"), reissue: v.optional(v.boolean()), retry: v.optional(v.boolean()) },
  handler: async (ctx, { profileId, reissue, retry = false }): Promise<RunResult | null> => {
    const profile = await ctx.runQuery(internal.affiliate_statements.run.profileState, { profileId });
    if (!profile || (!reissue && !profile.hasDraft)) return null;
    const fx = await rateOrRetry(ctx, { profileId, reissue });
    const result = fx && (await issueAll(ctx, [profileId], fx, duePeriodFor(profile.affiliateCode, Date.now())));
    await onFinished(ctx, "affiliate", retry, result, { profileId });
    return result;
  },
});
