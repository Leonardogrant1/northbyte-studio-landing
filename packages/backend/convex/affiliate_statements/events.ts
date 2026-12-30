// Was rund um Abrechnungen gemeldet wird, und wie oft. Die Funktionen laufen in der Mutation, die den Zustand ändert,
// und planen nur: Empfänger und Texte der Pushes stehen in notifications/dispatch.ts, die der E-Mails in mail*.ts.
import { internalMutation, MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { Doc, Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { sameAddress } from "../affiliate_billing/email";
import { getBilling } from "../affiliate_billing/queries";
import type { NotificationEvent } from "../notifications/dispatch";
import { mailFields } from "./mailData";
import { mailAddress, MaskedAccount } from "./mailText";
import { berlinDay } from "./period";
import { maskEmail } from "./render";

type StatementEvent = Omit<Extract<NotificationEvent, { type: "affiliate_statement" }>, "type">;

async function push(ctx: MutationCtx, event: StatementEvent) {
  await ctx.scheduler.runAfter(0, internal.notifications.dispatch.notify, { event: { type: "affiliate_statement", ...event } });
}

/** Push und E-Mail an den Affiliate. */
async function tellAffiliate(
  ctx: MutationCtx,
  message: { what: "issued" | "paid" | "cancelled" | "data_missing"; profileId: Id<"affiliate_profiles">; statementId?: Id<"affiliate_statement"> },
  at = Date.now(),
) {
  await push(ctx, message);
  await ctx.scheduler.runAfter(0, internal.affiliate_statements.mail.send, { ...message, at });
}

/** Zählt je Kalendertag (Berlin): true bei den ersten `max` Aufrufen, danach false. */
export async function withinDailyLimit(ctx: MutationCtx, key: string, max: number): Promise<boolean> {
  const now = Date.now();
  const row = await ctx.db.query("notification_throttle").withIndex("by_key", (q) => q.eq("key", key)).first();
  const count = row && berlinDay(row.lastAt) === berlinDay(now) ? (row.count ?? 1) : 0;
  if (count >= max) return false;
  if (row) await ctx.db.patch(row._id, { lastAt: now, count: count + 1 });
  else await ctx.db.insert("notification_throttle", { key, lastAt: now, count: 1 });
  return true;
}

/** true beim ersten Aufruf und dann erst wieder nach einer Stunde. */
async function oncePerHour(ctx: MutationCtx, key: string): Promise<boolean> {
  const now = Date.now();
  const row = await ctx.db.query("notification_throttle").withIndex("by_key", (q) => q.eq("key", key)).first();
  if (row && now - row.lastAt < 3_600_000) return false;
  if (row) await ctx.db.patch(row._id, { lastAt: now });
  else await ctx.db.insert("notification_throttle", { key, lastAt: now });
  return true;
}

const firstToday = (ctx: MutationCtx, key: string) => withinDailyLimit(ctx, key, 1);

/**
 * Das PDF einer Abrechnung ist abgelegt; genau einmal je Dokument.
 * Wurde sie inzwischen storniert, erfährt der Affiliate nur vom Storno.
 */
export async function onStatementPdfReady(ctx: MutationCtx, statementId: Id<"affiliate_statement">) {
  const statement = await ctx.db.get(statementId);
  if (!statement || statement.status === "cancelled") return;
  await tellAffiliate(ctx, { what: "issued", profileId: statement.affiliateId, statementId });
}

/** Das PDF eines Storno-Dokuments ist abgelegt; genau einmal je Dokument. */
export async function onCancellationPdfReady(ctx: MutationCtx, cancellationId: Id<"affiliate_statement">) {
  const cancellation = await ctx.db.get(cancellationId);
  if (cancellation) await tellAffiliate(ctx, { what: "cancelled", profileId: cancellation.affiliateId, statementId: cancellationId });
}

/** Kein PDF nach dem letzten Versuch. Der Grund steht als pdfError am Dokument. */
export async function onPdfFailed(ctx: MutationCtx, statementId: Id<"affiliate_statement">, _reason: string) {
  await push(ctx, { what: "pdf_failed", statementId });
}

/** Als bezahlt markiert; `paidAt` unterscheidet eine erneute Zahlung nach dem Zurücksetzen von der ersten. */
export async function onStatementPaid(ctx: MutationCtx, statement: Doc<"affiliate_statement">, paidAt: number) {
  await tellAffiliate(ctx, { what: "paid", profileId: statement.affiliateId, statementId: statement._id }, paidAt);
}

/** Erinnert an fehlende Abrechnungsdaten, über alle Auslöser zusammen höchstens einmal am Tag. */
export async function remindBilling(ctx: MutationCtx, profileId: Id<"affiliate_profiles">): Promise<"sent" | "already_today" | "unreachable"> {
  const profile = await ctx.db.get(profileId);
  const user = profile?.userId ? await ctx.db.get(profile.userId) : null;
  const hasDevice = user !== null
    && (await ctx.db.query("push_tokens").withIndex("by_user", (q) => q.eq("userId", user._id)).first()) !== null;
  if (!hasDevice && !mailAddress((await getBilling(ctx, profileId))?.contactEmail, user?.email)) return "unreachable";
  if (!(await firstToday(ctx, `affiliate_statement:data_missing:${profileId}`))) return "already_today";
  await tellAffiliate(ctx, { what: "data_missing", profileId });
  return "sent";
}

/**
 * Nach jedem Speichern der Abrechnungsdaten: warnt, wenn sich das Konto (`account`) oder die Kontaktadresse geändert hat.
 * Die Warnung geht immer auch an die Login-Adresse und an die bisherige Kontaktadresse. Wer ein fremdes Login
 * übernommen hat, kann sie so nicht umleiten, auch nicht, indem er zuerst nur die Kontaktadresse ändert.
 * Liefert, was sich geändert hat; null, wenn nichts zu melden war.
 */
export async function onBillingSaved(
  ctx: MutationCtx,
  change: { profileId: Id<"affiliate_profiles">; isFirst: boolean; oldContact?: string; newContact?: string; account?: MaskedAccount },
): Promise<"account" | "contact" | null> {
  const { profileId, isFirst, oldContact, newContact, account } = change;
  const profile = await ctx.db.get(profileId);
  const user = profile?.userId ? await ctx.db.get(profile.userId) : null;
  // Ohne bisherige Kontaktadresse ging die Post an das Login: eine andere leitet sie um. Ohne Login gab es keinen Empfänger.
  const contactChanged = oldContact !== undefined
    ? !sameAddress(oldContact, newContact)
    : newContact !== undefined && user !== null && !sameAddress(newContact, user.email);
  if (!account && !contactChanged) return null;
  if (account) await push(ctx, { what: "bank_changed", profileId });

  const candidates = [
    { to: "login" as const, address: user?.email },
    // Fest im Auftrag, auch wenn sie gleich blieb: vor dem Versand kann sie schon wieder geändert sein
    ...(oldContact !== undefined ? [{ to: { previous: oldContact }, address: oldContact }] : []),
    ...(account ? [{ to: "contact" as const, address: newContact }] : []),
  ];
  const contact = contactChanged ? (newContact ? maskEmail(newContact) : null) : undefined;
  // Jede Adresse einmal, und jeder bekommt eine eigene E-Mail, damit niemand die Adressen der anderen sieht
  const seen = new Set<string>();
  for (const { to, address } of candidates) {
    const key = mailAddress(address, undefined)?.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    await ctx.scheduler.runAfter(0, internal.affiliate_statements.mail.send, {
      what: account ? "bank_changed" : "contact_changed", profileId, at: Date.now(), to, account, contact, isFirst: isFirst || undefined,
    });
  }
  return account ? "account" : "contact";
}

/**
 * Ergebnis einer E-Mail nach dem letzten Versuch. `code` null: verschickt. Sonst steht der Fehler am Dokument, wenn es eines gibt,
 * und die Admins bekommen einen Push, über alle E-Mails zusammen höchstens einen pro Stunde.
 */
export const mailFinished = internalMutation({
  args: {
    what: mailFields.what, profileId: mailFields.profileId, statementId: mailFields.statementId, at: mailFields.at,
    code: v.union(v.null(), v.string()),
  },
  handler: async (ctx, { what, profileId, statementId, at, code }) => {
    const statement = statementId ? await ctx.db.get(statementId) : null;
    if (statement && (what === "issued" || what === "paid" || what === "cancelled")) {
      const old = statement.mailError ?? [];
      const mailError = [...old.filter((e) => e.what !== what), ...(code === null ? [] : [{ what, code, at, failedAt: Date.now() }])];
      if (old.length > 0 || code !== null) await ctx.db.patch(statement._id, { mailError: mailError.length > 0 ? mailError : undefined });
    }
    if (code !== null && (await oncePerHour(ctx, "affiliate_statement:mail_failed"))) await push(ctx, { what: "mail_failed", profileId, statementId });
  },
});

const finishedRun = (ctx: MutationCtx, { year, month }: { year: number; month: number }) =>
  ctx.db.query("affiliate_statement_run").withIndex("by_period", (q) => q.eq("periodYear", year).eq("periodMonth", month)).unique();

/**
 * Hält einen fertigen Lauf fest. Gezählt werden alle gültigen Abrechnungen des Monats: So stimmt die Anzahl auch,
 * wenn ein früherer Lauf mittendrin abgebrochen ist oder dieser nur den Rest ausgestellt hat.
 */
async function recordRun(ctx: MutationCtx, period: { year: number; month: number }, result: { drafts: number; failed: number }) {
  const { year, month } = period;
  const previous = await finishedRun(ctx, period);
  const statements = (
    await ctx.db.query("affiliate_statement").withIndex("by_period", (q) => q.eq("periodYear", year).eq("periodMonth", month)).collect()
  ).filter((s) => s.kind === "statement" && (s.status === "pending" || s.status === "paid"));
  const row = {
    periodYear: year, periodMonth: month, finishedAt: Date.now(), issued: statements.length, drafts: result.drafts, failed: result.failed,
  };
  if (previous) await ctx.db.patch(previous._id, row);
  else await ctx.db.insert("affiliate_statement_run", row);
  return { previous, total: { issued: statements.length, grossEurCents: statements.reduce((sum, s) => sum + s.grossEurCents, 0) } };
}

/**
 * Ergebnis eines Laufs oder einer einzelnen Neuberechnung an die Admins. result null: der Kurs fehlt, stündlich folgt ein Versuch.
 * `retry`: ein solcher Versuch; dass der Kurs fehlt, ist dann schon gemeldet. `isRepeat`: der zweite Cron am selben Tag.
 */
export const runFinished = internalMutation({
  args: {
    scope: v.union(v.literal("run"), v.literal("affiliate")),
    retry: v.boolean(),
    profileId: v.optional(v.id("affiliate_profiles")), // nur bei scope "affiliate"
    period: v.optional(v.object({ year: v.number(), month: v.number() })), // nur bei scope "run"
    isRepeat: v.optional(v.boolean()),
    result: v.union(
      v.null(),
      v.object({ issued: v.number(), drafts: v.number(), failed: v.number(), grossEurCents: v.number() }),
    ),
  },
  handler: async (ctx, { scope, retry, profileId, period, isRepeat = false, result }) => {
    if (result === null) {
      if (retry) return;
      // Speichern mehrere Affiliates bei fehlendem Kurs, reicht eine Meldung am Tag; der Monatslauf meldet immer
      if (scope === "affiliate" && !(await firstToday(ctx, "affiliate_statement:rate_missing"))) return;
      if (scope === "run") {
        const isNews = await firstToday(ctx, "affiliate_statement:run_rate_missing");
        // Der erste Lauf war fertig oder hat dasselbe schon gemeldet
        if (isRepeat && (!isNews || (period && (await finishedRun(ctx, period))))) return;
      }
      await push(ctx, { what: "run_failed" });
      return;
    }
    if (scope === "affiliate") {
      // Je Affiliate einmal am Tag
      if (result.failed > 0 && (await firstToday(ctx, `affiliate_statement:failed:${profileId}`))) await push(ctx, { what: "run_failed", summary: result });
      return;
    }
    const { previous, total } = period ? await recordRun(ctx, period, result) : { previous: null, total: result };
    // Schon gemeldete Entwürfe sind nichts Neues
    if (previous && result.issued === 0 && result.failed === 0 && result.drafts <= previous.drafts) return;
    // Der erste fertige Lauf meldet auch, was ein abgebrochener vor ihm ausgestellt hat
    const summary = previous ? result : { ...result, ...total };
    const isEmpty = summary.issued + summary.drafts === 0;
    // Höchstens ein Push: "run_done" nennt auch die Fehler
    if (isEmpty && summary.failed > 0) await push(ctx, { what: "run_failed", summary });
    else if (!isEmpty || isRepeat) await push(ctx, { what: "run_done", summary });
  },
});
