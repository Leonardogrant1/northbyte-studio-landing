// Stellt für einen Affiliate aus, was offen ist: je Aussteller eine Abrechnung oder ein Entwurf.
// Alles in einer Mutation, damit Zeilen, Nummer, Kopien und Status nie auseinanderlaufen und
// gleichzeitige Läufe weder Zeilen noch Nummern doppelt vergeben.
import { internalMutation, MutationCtx, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { Doc, Id } from "../_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { getBilling, isBillingComplete, issuerForPayment } from "../affiliate_billing/queries";
import { commissionForPayment, proceedsForPayment } from "../affiliate_profiles/stats";
import { computeLines, Line, PaymentFact, SettledItem, totals } from "./calc";
import { remindBilling } from "./events";
import { berlinMonth, billedFromMs, monthStartMs, START_MS } from "./period";
import { maskEmail, unsupportedCharacters } from "./render";
import { resolveTax, TaxResult } from "./tax";

/** Alle Gründe, aus denen eine Abrechnung Entwurf bleibt (affiliate_statement.draftReason). */
export type DraftReason =
  | "no_issuer"
  | "billing_incomplete"
  | "app_missing"
  | "unprintable_characters"
  | Extract<TaxResult, { ok: false }>["reason"];

export type Payment = Doc<"affiliate_referral"> | Doc<"affiliate_renewal">;
type Fact = PaymentFact & { paymentId: Payment["_id"]; appId: Id<"apps"> };
/** Zahlungen eines Ausstellers; Saldo und Minusbetrag laufen je Aussteller getrennt. */
type Group = { issuer: Doc<"billing_issuer"> | null; facts: Fact[]; settled: SettledItem[] };

type SettledRow = Doc<"affiliate_statement_item"> & { issuedAt: number; issuerId: Id<"billing_issuer"> };

export const isRefunded = (p: Payment) => p.refundedAt !== undefined || ("hasConverted" in p && p.hasConverted === false);

/** Auf ganze Cent; erst auf 6 Stellen, damit 712.4999999999 als halber Cent zählt. */
export const toCents = (usd: number) => Math.round(Number((usd * 100).toFixed(6)));

/** Noch nie verbuchte Zahlung. null, wenn sie keine Provision bringt. */
function newFact(profile: Doc<"affiliate_profiles">, p: Payment): Fact | null {
  if ((p.environment ?? "PRODUCTION") !== "PRODUCTION") return null;
  const isRenewal = "referralId" in p;
  let paidAt: number;
  if ("referralId" in p) {
    if (!p.commissionable) return null;
    paidAt = p.createdAt;
  } else {
    // convertedAt ohne hasConverted (alter Weg über handleUpdate) zählt nicht
    if (p.hasConverted === undefined || p.convertedAt === undefined) return null;
    paidAt = p.convertedAt;
  }
  if (paidAt < billedFromMs(profile.affiliateCode)) return null;
  const rateType = p.commissionType ?? profile.commissionType;
  const commissionUsdCents = toCents(commissionForPayment(profile, p));
  if (rateType === "flat" || commissionUsdCents <= 0) return null;
  return {
    key: p._id, paymentId: p._id, isRenewal, appId: p.appId, paidAt,
    price: p.price ?? 0, taxPercentage: p.taxPercentage, storeCommissionPercentage: p.storeCommissionPercentage,
    proceedsUsd: proceedsForPayment(p), rateType, rateAmount: p.commissionAmount ?? profile.commissionAmount,
    commissionUsdCents, refunded: isRefunded(p), blocked: p.blocked !== undefined,
  };
}

/** Provision einer gesperrten Zahlung nach einer Freigabe, nach denselben Regeln wie auf der Abrechnung. */
export function commissionIfUnblocked(profile: Doc<"affiliate_profiles">, p: Payment): number {
  const fact = newFact(profile, { ...p, blocked: undefined } as Payment);
  return fact && !fact.refunded ? fact.commissionUsdCents : 0;
}

/** Schon verbuchte Zahlung: Angaben wie auf der ersten Abrechnung, nur Refund und Sperre von heute. */
function settledFact(first: SettledRow, p: Payment): Fact {
  return {
    key: first.paymentKey, paymentId: first.paymentId, isRenewal: first.isRenewal, appId: first.appId, paidAt: first.paidAt,
    price: first.price, taxPercentage: first.taxPercentage, storeCommissionPercentage: first.storeCommissionPercentage,
    proceedsUsd: first.proceedsUsd, rateType: first.rateType, rateAmount: first.rateAmount,
    commissionUsdCents: Math.abs(first.usdCents), refunded: isRefunded(p), blocked: p.blocked !== undefined,
  };
}

/** Zählen die Zeilen als verbucht? Nur auf ausgestellten, nicht stornierten Abrechnungen. */
export const isSettling = (s: Doc<"affiliate_statement">) => s.kind === "statement" && (s.status === "pending" || s.status === "paid");

/** Verbuchte Zeilen je Zahlung. */
async function loadSettled(ctx: Pick<QueryCtx, "db">, statements: Doc<"affiliate_statement">[], profileId: Id<"affiliate_profiles">) {
  const valid = new Map(
    statements.filter(isSettling).map((s) => [s._id, s]),
  );
  const byPayment = new Map<string, SettledRow[]>();
  const items = await ctx.db
    .query("affiliate_statement_item")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", profileId))
    .collect();
  for (const item of items) {
    const statement = valid.get(item.statementId);
    if (!statement) continue;
    if (statement.issuerId === undefined || statement.issuedAt === undefined) {
      throw new ConvexError(`Abrechnung ${statement._id} hat keinen Aussteller oder kein Ausstellungsdatum`);
    }
    const row = { ...item, issuedAt: statement.issuedAt, issuerId: statement.issuerId };
    byPayment.set(item.paymentKey, [...(byPayment.get(item.paymentKey) ?? []), row]);
  }
  return byPayment;
}

/** Verteilt alle Zahlungen auf ihre Aussteller. Liefert auch die geladenen Zahlungen, damit niemand sie zweimal liest. */
async function loadGroups(
  ctx: Pick<QueryCtx, "db">,
  profile: Doc<"affiliate_profiles">,
  statements: Doc<"affiliate_statement">[],
): Promise<{ groups: Group[]; payments: Payment[] }> {
  const issuers = await ctx.db.query("billing_issuer").withIndex("by_valid_from").collect();
  const settled = await loadSettled(ctx, statements, profile._id);
  const groups = new Map<Id<"billing_issuer"> | null, Group>();
  const groupOf = (issuer: Doc<"billing_issuer"> | null) => {
    const key = issuer?._id ?? null;
    const group = groups.get(key) ?? { issuer, facts: [], settled: [] };
    groups.set(key, group);
    return group;
  };

  // Alle auf einmal laden: Convex erlaubt höchstens 4.096 einzelne Lesezugriffe je Mutation
  const payments: Payment[] = [
    ...(await ctx.db.query("affiliate_referral").withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id)).collect()),
    ...(await ctx.db.query("affiliate_renewal").withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id)).collect()),
  ];
  const paymentById = new Map<string, Payment>(payments.map((p) => [p._id, p]));

  // Verbuchte zuerst und ohne jeden Filter, sonst ginge ihre Korrektur verloren
  for (const rows of settled.values()) {
    const first = rows.reduce((a, b) => (b.issuedAt < a.issuedAt ? b : a));
    const payment = paymentById.get(first.paymentId) ?? (await ctx.db.get(first.paymentId));
    const issuer = issuers.find((i) => i._id === first.issuerId);
    if (!payment) throw new ConvexError(`Verbuchte Zahlung ${first.paymentId} fehlt`);
    if (!issuer) throw new ConvexError(`Aussteller ${first.issuerId} einer Abrechnung fehlt`);
    const group = groupOf(issuer);
    group.facts.push(settledFact(first, payment));
    group.settled.push(...rows);
  }

  for (const payment of payments) {
    if (settled.has(payment._id)) continue;
    const fact = newFact(profile, payment);
    if (fact) groupOf(issuerForPayment(issuers, fact.paidAt)).facts.push(fact);
  }

  for (const group of groups.values()) group.facts.sort((a, b) => a.paidAt - b.paidAt);
  return { groups: [...groups.values()].sort((a, b) => (a.issuer?.validFromMs ?? 0) - (b.issuer?.validFromMs ?? 0)), payments };
}

/** Nächste Nummer, z.B. GS-2027-0001. Nur in der Mutation aufrufen, die das Dokument schreibt. */
export async function drawNumber(ctx: MutationCtx, prefix: string, issuedAt: number): Promise<string> {
  const { year } = berlinMonth(issuedAt);
  const counter = await ctx.db
    .query("affiliate_statement_counter")
    .withIndex("by_prefix_year", (q) => q.eq("prefix", prefix).eq("year", year))
    .unique();
  const value = (counter?.value ?? 0) + 1;
  if (counter) await ctx.db.patch(counter._id, { value });
  else await ctx.db.insert("affiliate_statement_counter", { prefix, year, value });
  return `${prefix}-${year}-${String(value).padStart(4, "0")}`;
}

const party = (p: Doc<"billing_issuer"> | Doc<"affiliate_billing">) => ({
  name: p.name, street: p.street, zip: p.zip, city: p.city, country: p.country, taxNumber: p.taxNumber, vatId: p.vatId,
});

/** Nur gekürzt: das vollständige Konto wird erst beim Bezahlen festgehalten. */
export const maskedPayout = (b: Pick<Doc<"affiliate_billing">, "payoutMethod" | "iban" | "paypalEmail">) =>
  b.payoutMethod === "iban"
    ? { method: "iban" as const, last4: (b.iban ?? "").slice(-4) }
    : { method: "paypal" as const, maskedEmail: maskEmail(b.paypalEmail ?? "") };

/** Was verhindert, dass das Dokument vollständig und lesbar gedruckt werden kann? */
async function printProblem(
  ctx: Pick<QueryCtx, "db">, issuer: Doc<"billing_issuer">, billing: Doc<"affiliate_billing">, appIds: Set<Id<"apps">>,
): Promise<DraftReason | null> {
  const payout = maskedPayout(billing);
  const texts = [...Object.values(party(issuer)), ...Object.values(party(billing)), payout.method === "paypal" ? payout.maskedEmail : undefined];
  for (const appId of appIds) {
    const app = await ctx.db.get(appId);
    if (!app) return "app_missing";
    texts.push(app.name);
  }
  return texts.some((text) => text !== undefined && unsupportedCharacters(text).length > 0) ? "unprintable_characters" : null;
}

/** computeLines wirft bei unstimmigen Zeilen; als ConvexError kommt der Grund auch in Prod beim Lauf an. */
function linesOf(group: Group, opts: Parameters<typeof computeLines>[2]): Line[] {
  try {
    return computeLines(group.facts, group.settled, opts);
  } catch (e) {
    throw new ConvexError(e instanceof Error ? e.message : "Berechnung fehlgeschlagen");
  }
}

/** Zeilen, Summen und Steuerregel einer Gruppe, ohne etwas zu schreiben: für das Ausstellen und die Ansicht von Entwürfen. */
function calculate(group: Group, billing: Doc<"affiliate_billing"> | null, opts: { endMs: number; fxRate: number }) {
  const complete = billing !== null && isBillingComplete(billing);
  const tax = group.issuer && complete ? resolveTax(group.issuer.country, billing) : null;
  // Ohne Steuerregel zeigt der Entwurf neue Zahlungen ohne USt.
  const lines = linesOf(group, { ...opts, vatRate: tax?.ok ? tax.vatRate : 0, taxNoteKey: tax?.ok ? tax.noteKey : "" });
  const facts = new Map(group.facts.map((f) => [f.key, f]));
  const rows = lines.map((line) => {
    const { paymentId, appId, paidAt, isRenewal, price, taxPercentage, storeCommissionPercentage, proceedsUsd, rateType, rateAmount } =
      facts.get(line.paymentKey)!;
    return {
      ...line, paymentId, appId, paidAt, isRenewal, price, taxPercentage, storeCommissionPercentage, proceedsUsd, rateType, rateAmount,
    };
  });
  return { tax, rows, sums: totals(lines) };
}

/** Heutige Zeilen eines Entwurfs mit seinem gespeicherten Kurs und Zeitraum. Nur lesend; wirft ConvexError mit lesbarem Grund. */
export async function calculateDraft(ctx: Pick<QueryCtx, "db">, draft: Doc<"affiliate_statement">) {
  const profile = await ctx.db.get(draft.affiliateId);
  if (!profile) throw new ConvexError("Affiliate-Profil nicht gefunden.");
  const statements = await ctx.db
    .query("affiliate_statement")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
    .collect();
  const { groups, payments } = await loadGroups(ctx, profile, statements);
  const group = groups.find((g) => g.issuer?._id === draft.issuerId);
  // Ohne Gruppe ist für diesen Aussteller nichts mehr offen, z.B. wenn der einzige Sale gesperrt wurde
  if (!group) return { rows: [], sums: totals([]), payments };
  const { rows, sums } = calculate(group, await getBilling(ctx, profile._id), {
    endMs: monthStartMs(draft.periodYear, draft.periodMonth + 1), fxRate: draft.fxRate,
  });
  return { rows, sums, payments };
}

/**
 * Stand je Aussteller, nur lesend; verrechnet wird immer nur innerhalb eines Ausstellers.
 * `inMinus`: Verbuchtes wurde inzwischen erstattet oder gesperrt. `hasOpenSales`: Es gibt noch nicht verbuchte Verkäufe mit
 * Provision, weder erstattet noch gesperrt. `isCovered`: Sie gleichen das Minus nach heutigem Stand ganz aus.
 * Verkäufe, die schon im gespeicherten Minusbetrag stecken, sind nicht mehr offen: Sie verringern ihn nicht noch einmal.
 */
export async function issuerBalances(ctx: Pick<QueryCtx, "db">, profile: Doc<"affiliate_profiles">) {
  const statements = await ctx.db
    .query("affiliate_statement")
    .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
    .collect();
  const billing = await getBilling(ctx, profile._id);
  const withDraft = new Set(statements.filter((s) => s.status === "draft").map((s) => s.issuerId));
  const { groups } = await loadGroups(ctx, profile, statements);
  return groups.flatMap((group) => {
    const { issuer } = group;
    if (!issuer) return [];
    const settled = new Set(group.settled.map((s) => s.paymentKey));
    const latest = group.settled.reduce<SettledItem | null>((a, b) => (a && a.issuedAt > b.issuedAt ? a : b), null);
    // Kurs für offene Verkäufe ist der letzte verwendete; der künftige steht noch nicht fest. Korrekturen tragen ihren eigenen
    const sumUntil = (endMs: number) => {
      const { netEurCents, grossEurCents } = calculate(group, billing, { endMs, fxRate: latest?.fxRate ?? 1 }).sums;
      return Math.min(netEurCents, grossEurCents);
    };
    const inMinus = sumUntil(0) < 0;
    // Im gespeicherten Minusbetrag stecken nur Aussteller im Minus, und keiner mit Entwurf: Dort blieb ein Plus.
    // Ohne gespeichertes Ende gilt vorsichtshalber alles als offen
    const countedUntil = inMinus && !withDraft.has(issuer._id) ? (profile.openBalanceEndMs ?? START_MS) : START_MS;
    return [{
      issuer,
      inMinus,
      hasOpenSales: group.facts.some((f) => !settled.has(f.key) && !f.refunded && !f.blocked && f.paidAt >= countedUntil),
      isCovered: sumUntil(Infinity) >= 0,
    }];
  });
}

/** Erzeugt das PDF, auch für Storno-Dokumente. „Neue Abrechnung“ wird erst mit fertigem PDF gemeldet, siehe events.ts. */
export async function onStatementIssued(ctx: MutationCtx, statementId: Id<"affiliate_statement">) {
  await ctx.scheduler.runAfter(0, internal.affiliate_statements.pdf.generate, { statementId });
}

/** Nur fehlende Daten kann der Affiliate selbst beheben; die übrigen Gründe sehen die Admins im Lauf-Ergebnis. */
async function onDraftSaved(ctx: MutationCtx, profileId: Id<"affiliate_profiles">, reason: DraftReason) {
  if (reason === "billing_incomplete") await remindBilling(ctx, profileId);
}

export const issueForProfile = internalMutation({
  args: {
    profileId: v.id("affiliate_profiles"),
    endMs: v.number(),
    year: v.number(),
    month: v.number(),
    fxRate: v.number(),
    fxDate: v.string(),
  },
  handler: async (ctx, { profileId, endMs, year, month, fxRate, fxDate }) => {
    const result = { issued: [] as Id<"affiliate_statement">[], drafts: 0, grossEurCents: 0 };
    const profile = await ctx.db.get(profileId);
    if (!profile) return result; // zwischen Auflisten und Ausstellen gelöscht

    const statements = await ctx.db
      .query("affiliate_statement")
      .withIndex("by_affiliate", (q) => q.eq("affiliateId", profileId))
      .collect();
    const billing = await getBilling(ctx, profileId);
    const now = Date.now();
    // Was hier am Ende übrig bleibt, ist überholt und wird gelöscht. Ausgestellte kommen nie hinein.
    const oldDrafts = new Set(statements.filter((s) => s.status === "draft"));
    let openBalance = 0;

    for (const group of (await loadGroups(ctx, profile, statements)).groups) {
      const { issuer } = group;
      const { tax, rows, sums } = calculate(group, billing, { endMs, fxRate });
      // Korrekturen mit alter USt. können den Zahlbetrag auch bei positivem Netto aufbrauchen
      if (sums.netEurCents <= 0 || (tax?.ok && sums.grossEurCents <= 0)) {
        // Was der Affiliate wirklich schuldet, also einschließlich USt.
        openBalance += Math.min(sums.netEurCents, sums.grossEurCents);
        continue;
      }

      const base = {
        affiliateId: profileId, issuerId: issuer?._id, kind: "statement" as const, periodYear: year, periodMonth: month,
        ...sums, fxRate, fxDate,
      };

      let reason: DraftReason | null = null;
      if (!issuer) reason = "no_issuer";
      else if (!tax) reason = "billing_incomplete";
      else if (!tax.ok) reason = tax.reason;
      else reason = await printProblem(ctx, issuer, billing!, new Set(rows.map((r) => r.appId)));

      if (reason !== null || !issuer || !billing || !tax?.ok) {
        const draftReason = reason ?? "billing_incomplete";
        const draft = { ...base, status: "draft" as const, draftReason };
        const old = [...oldDrafts].find((d) => d.issuerId === issuer?._id);
        if (old) {
          oldDrafts.delete(old);
          await ctx.db.replace(old._id, { ...draft, createdAt: old.createdAt });
        } else {
          await ctx.db.insert("affiliate_statement", { ...draft, createdAt: now });
        }
        result.drafts++;
        await onDraftSaved(ctx, profileId, draftReason);
        continue;
      }

      const statementId = await ctx.db.insert("affiliate_statement", {
        ...base,
        status: "pending",
        number: await drawNumber(ctx, issuer.numberPrefix, now),
        documentType: tax.documentType,
        issuer: party(issuer),
        recipient: party(billing),
        taxStatus: billing.taxStatus,
        payout: maskedPayout(billing),
        issuedAt: now,
        createdAt: now,
      });
      // Gleiche Zeilen bleiben einzeln, siehe computeLines
      for (const row of rows) await ctx.db.insert("affiliate_statement_item", { ...row, statementId, affiliateId: profileId });
      result.issued.push(statementId);
      result.grossEurCents += sums.grossEurCents;
      await onStatementIssued(ctx, statementId);
    }

    for (const draft of oldDrafts) await ctx.db.delete(draft._id);
    const openBalanceEurCents = openBalance < 0 ? openBalance : undefined;
    const openBalanceEndMs = openBalanceEurCents === undefined ? undefined : endMs;
    if (profile.openBalanceEurCents !== openBalanceEurCents || profile.openBalanceEndMs !== openBalanceEndMs) {
      await ctx.db.patch(profileId, { openBalanceEurCents, openBalanceEndMs });
    }
    return result;
  },
});
