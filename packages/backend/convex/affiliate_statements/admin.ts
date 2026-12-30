// Verwaltung der Abrechnungen, nur für Admins: ansehen, bezahlt setzen, stornieren, Sales sperren.
// An einem ausgestellten Dokument ändern sich nur Status und Zahlungsangaben, nie Zeilen, Beträge, Nummer oder Kopien.
import { mutation, MutationCtx, query, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { Doc, Id } from "../_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { getBilling, hasDraft, isBillingComplete, issuerForPayment } from "../affiliate_billing/queries";
import { requireAdmin } from "../lib/auth";
import { onStatementPaid, remindBilling } from "./events";
import { calculateDraft, commissionIfUnblocked, drawNumber, isRefunded, issuerBalances, isSettling, maskedPayout, onStatementIssued, Payment } from "./issue";
import { mailAddress } from "./mailText";
import { pdfsInProgress } from "./pdfData";
import { activeJobs } from "./run";
import { details, itemBase, itemRevenue, loadItems, summary } from "./view";

type Statement = Doc<"affiliate_statement">;
type StatusChange = NonNullable<Statement["statusLog"]>[number];

// ── Abfragen ─────────────────────────────────────────────────────────────

const userName = (user: Doc<"users"> | null) =>
  user ? [user.name, user.lastName].filter(Boolean).join(" ") || user.email || "—" : "—";

async function affiliateName(ctx: Pick<QueryCtx, "db">, profile: Doc<"affiliate_profiles">) {
  return profile.userId ? userName(await ctx.db.get(profile.userId)) : (profile.name ?? "—");
}

/** Hat der Affiliate eine Adresse, an die der Versand schreiben würde? */
async function isMailReachable(ctx: Pick<QueryCtx, "db">, profile: Doc<"affiliate_profiles">): Promise<boolean> {
  const user = profile.userId ? await ctx.db.get(profile.userId) : null;
  return mailAddress((await getBilling(ctx, profile._id))?.contactEmail, user?.email) !== null;
}

/** Alle gesperrten Zahlungen. Ohne Sperre fehlt das Feld und liegt im Index vor allen Zahlen. */
async function blockedPayments(ctx: Pick<QueryCtx, "db">): Promise<Payment[]> {
  return [
    ...(await ctx.db.query("affiliate_referral").withIndex("by_blocked", (q) => q.gte("blocked.at", 0)).collect()),
    ...(await ctx.db.query("affiliate_renewal").withIndex("by_blocked", (q) => q.gte("blocked.at", 0)).collect()),
  ];
}

/** Nicht verschickte E-Mails, die heute noch jemand braucht. Nach einem Storno oder Zurücksetzen ist die alte Nachricht überholt. */
const openMailErrors = (s: Statement) =>
  (s.mailError ?? []).filter((e) =>
    e.what === "cancelled" || (e.what === "issued" ? s.status !== "cancelled" : s.status === "paid" && s.paidAt === e.at));

/** Zahlt das Dokument mit diesen Zeilen gesperrter oder erstatteter Zahlungen noch etwas aus? Abzüge und Sale mit Refund zählen nicht. */
function stillPays(lines: { paymentId: string; usdCents: number }[]): boolean {
  const sums = new Map<string, number>();
  for (const l of lines) sums.set(l.paymentId, (sums.get(l.paymentId) ?? 0) + l.usdCents);
  return [...sums.values()].some((sum) => sum > 0);
}

/** Dokumente, die gesperrte Zahlungen auszahlen. Geht von den wenigen gesperrten aus statt von jeder Listenzeile. */
async function statementsPayingBlocked(ctx: Pick<QueryCtx, "db">, affiliateIds: Set<Id<"affiliate_profiles">>) {
  const lines = new Map<Id<"affiliate_statement">, { paymentId: string; usdCents: number }[]>();
  for (const p of await blockedPayments(ctx)) {
    if (!affiliateIds.has(p.affiliateId)) continue;
    const items = await ctx.db.query("affiliate_statement_item").withIndex("by_payment", (q) => q.eq("paymentId", p._id)).collect();
    for (const item of items) lines.set(item.statementId, [...(lines.get(item.statementId) ?? []), item]);
  }
  return new Set([...lines].filter(([, list]) => stillPays(list)).map(([id]) => id));
}

/** Wird ein Minus mit Provisionen verrechnet: ganz, vielleicht nur zum Teil oder gar nicht mehr? */
export type Offset = "full" | "partial" | "none";

/**
 * `balanceIssuers`: bei welchen Ausstellern der Minusbetrag liegt und ob er dort noch verrechnet wird. `name` nur bei mehreren
 * Ausstellern; leer ohne Minusbetrag, oder wenn er sich beim nächsten Lauf von selbst erledigt.
 * `offsetLater`: dasselbe für einen Abzug, der bei `issuerId` erst noch entsteht.
 * Verrechnet wird mit neuen Verkäufen, solange der Aussteller sie abrechnet und der Affiliate noch verdient, und danach bis zu
 * zwei Monate lang mit denen, die noch auf keiner Abrechnung stehen.
 */
async function offsets(
  ctx: Pick<QueryCtx, "db">, profile: Doc<"affiliate_profiles">, issuers: Doc<"billing_issuer">[], issuerId?: Id<"billing_issuer">,
): Promise<{ balanceIssuers: { name: string | null; offset: Offset }[]; offsetLater: Offset }> {
  const earning = profile.isActive && profile.commissionType !== "flat" ? issuerForPayment(issuers, Date.now())?._id : undefined;
  const earnsLater = issuerId !== undefined && issuerId === earning;
  const hasBalance = profile.openBalanceEurCents !== undefined;
  if (!hasBalance && (issuerId === undefined || earnsLater)) return { balanceIssuers: [], offsetLater: earnsLater ? "full" : "none" };
  try {
    const states = await issuerBalances(ctx, profile);
    const open = states.find((s) => s.issuer._id === issuerId)?.hasOpenSales;
    return {
      balanceIssuers: !hasBalance ? [] : states.filter((s) => s.inMinus).map((s) => ({
        name: issuers.length > 1 ? s.issuer.name : null,
        offset: s.issuer._id === earning || s.isCovered ? "full" : s.hasOpenSales ? "partial" : "none",
      })),
      offsetLater: earnsLater ? "full" : open ? "partial" : "none",
    };
  } catch {
    // Unstimmige Zeilen: Der Lauf scheitert hier auch, verrechnet nach einer Korrektur aber wieder. Also nicht zum Klären auffordern
    return { balanceIssuers: hasBalance ? [{ name: null, offset: "partial" }] : [], offsetLater: earnsLater ? "full" : "partial" };
  }
}

const allIssuers = (ctx: Pick<QueryCtx, "db">) => ctx.db.query("billing_issuer").withIndex("by_valid_from").collect();

/** Schmale Zeilen, neueste zuerst, dazu Minusbeträge von Affiliates, die in der Liste kein Dokument haben. */
async function overview(ctx: Pick<QueryCtx, "db">, statements: Statement[]) {
  const listed = new Set(statements.map((s) => s.affiliateId));
  // Alle Profile auf einmal: die Minusbeträge brauchen sie ohnehin, Namen kommen einmal je Affiliate dazu
  const profiles = (await ctx.db.query("affiliate_profiles").collect()).filter(
    (p) => listed.has(p._id) || p.openBalanceEurCents !== undefined,
  );
  const issuers = await allIssuers(ctx);
  const infos = await Promise.all(
    profiles.map(async (p) => ({
      affiliateName: await affiliateName(ctx, p),
      isMailReachable: await isMailReachable(ctx, p),
      openBalanceEurCents: p.openBalanceEurCents,
      balanceIssuers: (await offsets(ctx, p, issuers)).balanceIssuers,
    })),
  );
  const affiliates = new Map(profiles.map((p, i) => [p._id, infos[i]]));
  // Original und Storno tragen denselben Monat, stehen also in derselben Liste
  const numbers = new Map(statements.map((s) => [s._id, s.number]));
  const cancelledBy = new Map(statements.flatMap((s) => (s.cancels ? [[s.cancels, s.number] as const] : [])));

  const payingBlocked = await statementsPayingBlocked(ctx, listed);

  return {
    documents: statements
      .sort((a, b) => b._creationTime - a._creationTime)
      .map((s) => ({
        ...summary(s),
        profileId: s.affiliateId,
        affiliateName: affiliates.get(s.affiliateId)?.affiliateName ?? "—",
        isMailReachable: affiliates.get(s.affiliateId)?.isMailReachable ?? false,
        cancelsNumber: s.cancels && numbers.get(s.cancels), // am Storno: Nummer des Originals
        cancelledByNumber: cancelledBy.get(s._id),          // am Original: Nummer des Stornos
        draftReason: s.draftReason,
        openBalanceEurCents: affiliates.get(s.affiliateId)?.openBalanceEurCents,
        balanceIssuers: affiliates.get(s.affiliateId)?.balanceIssuers ?? [],
        hasBlockedLines: s.status === "pending" && payingBlocked.has(s._id),
        hasMailError: openMailErrors(s).length > 0,
      })),
    openBalances: profiles.flatMap((p) =>
      p.openBalanceEurCents !== undefined && !listed.has(p._id)
        ? [{
          profileId: p._id, affiliateName: affiliates.get(p._id)!.affiliateName,
          openBalanceEurCents: p.openBalanceEurCents, balanceIssuers: affiliates.get(p._id)!.balanceIssuers,
        }]
        : [],
    ),
  };
}

// Alles zu einem Abrechnungsmonat (month 1-12), auch Entwürfe und Stornos.
export const list = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, { year, month }) => {
    await requireAdmin(ctx);
    const statements = await ctx.db
      .query("affiliate_statement")
      .withIndex("by_period", (q) => q.eq("periodYear", year).eq("periodMonth", month))
      .collect();
    return await overview(ctx, statements);
  },
});

// Ausstehende Abrechnungen und Entwürfe aus allen Monaten.
export const listOpen = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const byStatus = (status: "pending" | "draft") =>
      ctx.db.query("affiliate_statement").withIndex("by_status", (q) => q.eq("status", status)).collect();
    return await overview(ctx, [...(await byStatus("pending")), ...(await byStatus("draft"))]);
  },
});

type Totals = Pick<Statement, "usdCents" | "netEurCents" | "vat" | "grossEurCents">;
/** Vergleichswert; Convex sortiert die Feldnamen gespeicherter Objekte um, deshalb nur die Zahlen. */
const totalsKey = (t: Totals) =>
  JSON.stringify([t.usdCents, t.netEurCents, t.grossEurCents, t.vat.map((x) => [x.rate, x.netCents, x.vatCents])]);

/** Heutige Zeilen eines Entwurfs; die Summen nur, wenn sie von den gespeicherten abweichen. */
async function liveDraft(ctx: Pick<QueryCtx, "db">, draft: Statement) {
  try {
    const { rows, sums, payments } = await calculateDraft(ctx, draft);
    const changed = totalsKey(sums) !== totalsKey(draft);
    return { rows, payments, liveTotals: changed ? sums : null, linesError: null };
  } catch (e) {
    // Nur eigene Meldungen übernehmen: fremde könnten Abrechnungsdaten enthalten
    const linesError = e instanceof ConvexError && typeof e.data === "string" ? e.data : "Die Zeilen konnten nicht berechnet werden.";
    return { rows: [], payments: [], liveTotals: null, linesError };
  }
}

// Ein Dokument mit allen Zeilen, Zahlungsangaben und Verlauf; null, wenn es nicht (mehr) existiert.
// Entwürfe haben keine gespeicherten Zeilen, sie werden hier berechnet.
export const get = query({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }) => {
    await requireAdmin(ctx);
    const statement = await ctx.db.get(statementId);
    if (!statement) return null;
    const profile = await ctx.db.get(statement.affiliateId);
    const live = statement.status === "draft" ? await liveDraft(ctx, statement) : null;
    const items = await loadItems(ctx, statement, live ?? undefined);
    const issuers = await allIssuers(ctx);
    const log = statement.statusLog ?? [];
    const billing = statement.kind === "statement" && statement.status === "pending" ? await getBilling(ctx, statement.affiliateId) : null;

    const people = new Map<Id<"users">, string>();
    for (const id of [...log.map((l) => l.by), ...items.map((i) => i.blocked?.by)]) {
      if (id && !people.has(id)) people.set(id, userName(await ctx.db.get(id)));
    }
    const nameOf = (id: Id<"users"> | undefined) => (id ? people.get(id)! : null);

    return {
      ...(await details(ctx, statement)),
      profileId: statement.affiliateId,
      affiliateName: profile ? await affiliateName(ctx, profile) : "—",
      isMailReachable: profile !== null && (await isMailReachable(ctx, profile)),
      draftReason: statement.draftReason,
      pdfError: statement.pdfError,
      mailError: openMailErrors(statement).map(({ what, code, failedAt }) => ({ what, code, failedAt })),
      paidMethod: statement.paidMethod,
      paidReference: statement.paidReference,
      paidAccount: statement.paidAccount,
      // Heutiges Konto zum Überweisen; `masked` ist mit `payout` vergleichbar, billingUpdatedAt geht unverändert an markPaid zurück
      payTo: billing && isBillingComplete(billing)
        ? {
          account: accountOf(billing), masked: maskedPayout(billing),
          billingUpdatedAt: billing.updatedAt, accountChangedAt: billing.accountChangedAt,
        }
        : null,
      openBalanceEurCents: profile?.openBalanceEurCents,
      // offsetLater: Wird ein Abzug zu diesem Dokument später noch verrechnet?
      ...(profile ? await offsets(ctx, profile, issuers, statement.issuerId) : { balanceIssuers: [], offsetLater: "none" as Offset }),
      hasBlockedLines: statement.status === "pending" && stillPays(items.filter((i) => i.blocked).map((i) => i.item)),
      hasRefundedLines: statement.status === "pending" && stillPays(items.filter((i) => i.refunded && !i.blocked).map((i) => i.item)),
      statusLog: log.map(({ status, at, by, reference, account }) => ({ status, at, byName: nameOf(by), reference, account })),
      liveTotals: live?.liveTotals ?? null,
      linesError: live?.linesError ?? null,
      items: items.map(({ item, appName, blocked }) => ({
        ...itemBase(item, appName),
        ...itemRevenue(item),
        paymentId: item.paymentId,
        blocked: blocked && { at: blocked.at, byName: nameOf(blocked.by), reason: blocked.reason },
      })),
    };
  },
});

// Alle gesperrten Zahlungen, neueste Sperre zuerst: von hier aus lassen sie sich auch freigeben,
// wenn sie auf keinem Dokument (mehr) stehen.
export const listBlocked = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const payments = (await blockedPayments(ctx)).sort((a, b) => b.blocked!.at - a.blocked!.at);

    const profiles = new Map<string, { doc: Doc<"affiliate_profiles">; name: string }>();
    const appNames = new Map<string, string>();
    const admins = new Map<string, string>();
    const rows = [];
    for (const p of payments) {
      const { at, by, reason } = p.blocked!;
      if (!profiles.has(p.affiliateId)) {
        const doc = await ctx.db.get(p.affiliateId);
        if (!doc) continue; // Zahlungen werden mit ihrem Profil gelöscht
        profiles.set(p.affiliateId, { doc, name: await affiliateName(ctx, doc) });
      }
      if (!appNames.has(p.appId)) appNames.set(p.appId, (await ctx.db.get(p.appId))?.name ?? "Unbekannte App");
      if (!admins.has(by)) admins.set(by, userName(await ctx.db.get(by)));
      const profile = profiles.get(p.affiliateId)!;
      rows.push({
        paymentId: p._id,
        profileId: p.affiliateId,
        affiliateName: profile.name,
        appName: appNames.get(p.appId)!,
        paidAt: ("referralId" in p ? p.createdAt : p.convertedAt) ?? null, // null: noch keine Zahlung, z.B. in der Testphase
        isRenewal: "referralId" in p,
        price: p.price ?? null,
        commissionUsdCents: commissionIfUnblocked(profile.doc, p),
        isRefunded: isRefunded(p),
        reason,
        blockedAt: at,
        blockedByName: admins.get(by)!,
      });
    }
    return rows;
  },
});

// ── Statuswechsel ────────────────────────────────────────────────────────

async function requireIssued(ctx: MutationCtx, statementId: Id<"affiliate_statement">): Promise<Statement> {
  const statement = await ctx.db.get(statementId);
  if (!statement) throw new ConvexError("Abrechnung nicht gefunden.");
  if (statement.status === "draft") throw new ConvexError("Das ist noch ein Entwurf. Erst eine ausgestellte Abrechnung lässt sich bearbeiten.");
  return statement;
}

/** Ausgestellte Abrechnung im erwarteten Status; Storno-Dokumente sind endgültig. */
async function requireStatus(ctx: MutationCtx, statementId: Id<"affiliate_statement">, expected: "pending" | "paid", message: string) {
  const statement = await requireIssued(ctx, statementId);
  if (statement.kind === "cancellation") throw new ConvexError("Ein Storno-Dokument kann nicht geändert werden.");
  if (statement.status !== expected) throw new ConvexError(message);
  return statement;
}

/** Vollständige Bankverbindung, nur für Admins. */
const accountOf = ({ payoutMethod, accountHolder, iban, bic, paypalEmail }: Doc<"affiliate_billing">) => ({
  payoutMethod, accountHolder, iban, bic, paypalEmail,
});

const withChange = (statement: Statement, change: StatusChange) => [...(statement.statusLog ?? []), change];

/**
 * Setzt eine Abrechnung auf bezahlt und hält das heutige Konto fest. Einziger Weg dorthin:
 * Eine Bankanbindung ruft später dasselbe mit eigener `method` und ohne `by` auf.
 * `billingUpdatedAt`: Stand der Daten, nach denen überwiesen wurde; hat er sich geändert, wird abgelehnt. Für Admins Pflicht.
 */
export async function settlePayment(
  ctx: MutationCtx,
  opts: {
    statementId: Id<"affiliate_statement">;
    method: NonNullable<Statement["paidMethod"]>;
    reference?: string;
    by?: Id<"users">;
    billingUpdatedAt?: number;
  },
) {
  const statement = await requireStatus(ctx, opts.statementId, "pending", "Nur ausstehende Abrechnungen können als bezahlt markiert werden.");
  const billing = await getBilling(ctx, statement.affiliateId);
  if (!billing || !isBillingComplete(billing)) {
    throw new ConvexError("Für diesen Affiliate fehlen gültige Abrechnungsdaten. Bitte zuerst die Daten vervollständigen.");
  }
  if (opts.billingUpdatedAt !== undefined && opts.billingUpdatedAt !== billing.updatedAt) {
    throw new ConvexError("Die Abrechnungsdaten wurden inzwischen geändert. Bitte das Konto noch einmal prüfen.");
  }
  const now = Date.now();
  const reference = opts.reference?.trim() || undefined;
  const paidTo = maskedPayout(billing);
  await ctx.db.patch(statement._id, {
    status: "paid",
    paidAt: now,
    paidMethod: opts.method,
    paidReference: reference,
    paidAccount: accountOf(billing),
    paidTo,
    statusLog: withChange(statement, { status: "paid", at: now, by: opts.by, reference, account: paidTo }),
  });
  await onStatementPaid(ctx, statement, now);
}

export const markPaid = mutation({
  args: {
    statementId: v.id("affiliate_statement"),
    reference: v.optional(v.string()),
    billingUpdatedAt: v.number(), // aus admin.get → payTo
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    await settlePayment(ctx, { ...args, method: "manual", by: admin._id });
  },
});

// Nach einem Fehlklick zurück auf „Ausstehend“; Person, Referenz und gekürztes Konto bleiben im Verlauf.
export const markUnpaid = mutation({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }) => {
    const admin = await requireAdmin(ctx);
    const statement = await requireStatus(ctx, statementId, "paid", "Diese Abrechnung ist nicht als bezahlt markiert.");
    await ctx.db.patch(statementId, {
      status: "pending",
      paidAt: undefined, paidMethod: undefined, paidReference: undefined, paidAccount: undefined, paidTo: undefined,
      statusLog: withChange(statement, { status: "pending", at: Date.now(), by: admin._id }),
    });
  },
});

/** Gegenbetrag ohne -0. */
const negate = (cents: number) => 0 - cents;

// Storniert eine ausstehende Abrechnung mit einem eigenen Dokument und berechnet sofort neu.
// Liefert die Id des Storno-Dokuments.
export const cancel = mutation({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }): Promise<Id<"affiliate_statement">> => {
    const admin = await requireAdmin(ctx);
    const original = await requireStatus(ctx, statementId, "pending", "Nur ausstehende Abrechnungen können storniert werden.");
    // Ein benutzter Aussteller lässt sich weder ändern noch löschen, sein Präfix gilt also noch
    const issuer = original.issuerId && (await ctx.db.get(original.issuerId));
    if (!issuer) throw new ConvexError("Der Aussteller dieser Abrechnung fehlt.");

    const now = Date.now();
    // Der Status gibt die Zahlungen frei: verbucht zählen nur ausstehende und bezahlte Abrechnungen
    await ctx.db.patch(statementId, {
      status: "cancelled",
      cancelledAt: now,
      statusLog: withChange(original, { status: "cancelled", at: now, by: admin._id }),
    });

    const { affiliateId, issuerId, periodYear, periodMonth, documentType, recipient, taxStatus, payout, fxRate, fxDate } = original;
    const cancellationId = await ctx.db.insert("affiliate_statement", {
      affiliateId, issuerId, periodYear, periodMonth, documentType, issuer: original.issuer, recipient, taxStatus, payout, fxRate, fxDate,
      kind: "cancellation",
      status: "cancelled",
      cancels: statementId,
      number: await drawNumber(ctx, issuer.numberPrefix, now),
      usdCents: negate(original.usdCents),
      netEurCents: negate(original.netEurCents),
      vat: original.vat.map((x) => ({ rate: x.rate, netCents: negate(x.netCents), vatCents: negate(x.vatCents) })),
      grossEurCents: negate(original.grossEurCents),
      issuedAt: now,
      createdAt: now,
    });
    const items = await ctx.db
      .query("affiliate_statement_item")
      .withIndex("by_statement", (q) => q.eq("statementId", statementId))
      .collect();
    for (const { _id, _creationTime, ...item } of items) {
      await ctx.db.insert("affiliate_statement_item", {
        ...item, statementId: cancellationId, usdCents: negate(item.usdCents), eurCents: negate(item.eurCents),
      });
    }

    await onStatementIssued(ctx, cancellationId);
    await ctx.scheduler.runAfter(0, internal.affiliate_statements.run.issueForAffiliate, { profileId: affiliateId, reissue: true });
    return cancellationId;
  },
});

// ── Sales sperren ────────────────────────────────────────────────────────

// Eine gesperrte Zahlung bringt keine Provision. Ausgestellte Abrechnungen bleiben unverändert:
// Der Admin storniert sie, oder der nächste Lauf verrechnet den Betrag.
// Freigeben rechnet sofort neu, wenn die Zahlung nirgends gültig verbucht ist: Ihr Entwurf kann inzwischen gelöscht sein.
export const setBlocked = mutation({
  args: {
    paymentId: v.union(v.id("affiliate_referral"), v.id("affiliate_renewal")),
    blocked: v.boolean(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const payment = await ctx.db.get(args.paymentId);
    if (!payment) throw new ConvexError("Zahlung nicht gefunden.");
    const change = { at: Date.now(), by: admin._id };

    if (args.blocked) {
      const reason = args.reason?.trim();
      if (!reason) throw new ConvexError("Bitte eine Begründung für die Sperre angeben.");
      if (payment.blocked) throw new ConvexError("Diese Zahlung ist schon gesperrt.");
      await ctx.db.patch(args.paymentId, { blocked: { ...change, reason }, unblocked: undefined });
    } else {
      if (!payment.blocked) throw new ConvexError("Diese Zahlung ist nicht gesperrt.");
      await ctx.db.patch(args.paymentId, { blocked: undefined, unblocked: change });
    }

    if (!args.blocked && !(await isSettled(ctx, args.paymentId))) {
      await ctx.scheduler.runAfter(0, internal.affiliate_statements.run.issueForAffiliate, { profileId: payment.affiliateId, reissue: true });
    } else if (await hasDraft(ctx, payment.affiliateId)) {
      await ctx.scheduler.runAfter(0, internal.affiliate_statements.run.issueForAffiliate, { profileId: payment.affiliateId });
    }
  },
});

/** Steht die Zahlung auf einer ausgestellten, nicht stornierten Abrechnung? */
async function isSettled(ctx: MutationCtx, paymentId: Payment["_id"]): Promise<boolean> {
  const items = await ctx.db.query("affiliate_statement_item").withIndex("by_payment", (q) => q.eq("paymentId", paymentId)).collect();
  for (const statementId of new Set(items.map((i) => i.statementId))) {
    const statement = await ctx.db.get(statementId);
    if (statement && isSettling(statement)) return true;
  }
  return false;
}

// ── Lauf, Erinnern, PDF ──────────────────────────────────────────────────

// Letzter fertiger Lauf für den neuesten Abrechnungsmonat. `isActive`: Ein weiterer läuft oder wartet, z.B. auf den Kurs.
export const lastRun = query({
  args: {},
  handler: async (ctx): Promise<{
    last: { period: { year: number; month: number }; finishedAt: number; issued: number; drafts: number; failed: number } | null;
    isActive: boolean;
  }> => {
    await requireAdmin(ctx);
    const row = await ctx.db.query("affiliate_statement_run").withIndex("by_period").order("desc").first();
    return {
      last: row && {
        period: { year: row.periodYear, month: row.periodMonth }, finishedAt: row.finishedAt, issued: row.issued, drafts: row.drafts, failed: row.failed,
      },
      isActive: (await activeJobs(ctx, internal.affiliate_statements.run.monthlyRun)).length > 0,
    };
  },
});

// „Lauf erneut starten“. Einen vom Cron gestarteten Lauf sieht activeJobs nicht; doppelt ausgestellt wird trotzdem nichts.
export const rerun = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    if ((await activeJobs(ctx, internal.affiliate_statements.run.monthlyRun)).length > 0) {
      throw new ConvexError("Ein Lauf ist schon geplant oder läuft gerade.");
    }
    await ctx.scheduler.runAfter(0, internal.affiliate_statements.run.monthlyRun, {});
  },
});

// Nach einem Fehler neu versuchen, wieder ab Versuch 1, aber nie neben einem wartenden oder laufenden Versuch.
// Gibt es das PDF inzwischen, passiert nichts.
export const retryPdf = mutation({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }) => {
    await requireAdmin(ctx);
    const statement = await requireIssued(ctx, statementId);
    if (statement.pdfStorageId) return;
    if ((await pdfsInProgress(ctx)).has(statementId)) {
      throw new ConvexError("Das PDF wird schon erstellt oder wartet auf den nächsten Versuch. Bitte in ein paar Minuten noch einmal nachsehen.");
    }
    await ctx.db.patch(statementId, { pdfError: undefined });
    await ctx.scheduler.runAfter(0, internal.affiliate_statements.pdf.generate, { statementId });
  },
});

// Schickt nicht verschickte E-Mails zu einem Dokument noch einmal, auf demselben Weg und mit denselben Prüfungen wie beim ersten Mal.
// Der Fehler bleibt stehen, bis es geklappt hat.
export const resendMail = mutation({
  args: { statementId: v.id("affiliate_statement") },
  handler: async (ctx, { statementId }) => {
    await requireAdmin(ctx);
    const statement = await requireIssued(ctx, statementId);
    const failed = openMailErrors(statement);
    if (failed.length === 0) throw new ConvexError("Zu diesem Dokument ist keine E-Mail offen.");
    const profile = await ctx.db.get(statement.affiliateId);
    if (!profile || !(await isMailReachable(ctx, profile))) {
      throw new ConvexError("Dieser Affiliate ist nicht per E-Mail erreichbar. Bitte zuerst eine Kontakt-E-Mail eintragen.");
    }
    const running = await activeJobs(ctx, internal.affiliate_statements.mail.send);
    if (running.some((job) => (job.args[0] as { statementId?: string }).statementId === statementId)) {
      throw new ConvexError("Die E-Mail wird schon gesendet oder wartet auf den nächsten Versuch. Bitte in einer halben Stunde noch einmal nachsehen.");
    }
    for (const { what, at } of failed) {
      await ctx.scheduler.runAfter(0, internal.affiliate_statements.mail.send, { what, profileId: profile._id, statementId, at });
    }
  },
});

// Erinnert den Affiliate per Push und E-Mail an fehlende Abrechnungsdaten. Automatische Erinnerungen zählen beim Tageslimit mit.
export const remind = mutation({
  args: { profileId: v.id("affiliate_profiles") },
  handler: async (ctx, { profileId }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(profileId))) throw new ConvexError("Affiliate-Profil nicht gefunden.");
    if (isBillingComplete(await getBilling(ctx, profileId))) {
      throw new ConvexError("Die Abrechnungsdaten dieses Affiliates sind schon vollständig.");
    }
    const outcome = await remindBilling(ctx, profileId);
    if (outcome === "already_today") {
      throw new ConvexError("Heute wurde dieser Affiliate schon an die fehlenden Daten erinnert. Bitte morgen noch einmal versuchen.");
    }
    if (outcome === "unreachable") {
      throw new ConvexError("Dieser Affiliate ist nicht erreichbar: Es gibt keine E-Mail-Adresse und kein angemeldetes Gerät. Bitte die Abrechnungsdaten selbst eintragen.");
    }
  },
});
