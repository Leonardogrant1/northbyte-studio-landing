import { Doc, Id } from "../_generated/dataModel";

export interface StatsFilter {
  fromMs?: number;
  toMs?: number;
  environment?: string;
  appId?: Id<"apps">;
  /**
   * Gesperrte Zahlungen ganz auslassen. Sicht des Affiliates: Zahlen wie auf seinen Abrechnungen.
   * Ohne: Sicht des Admins, das Geld ist eingegangen und zählt als Umsatz, nur die Provision ist 0.
   */
  excludeBlocked?: boolean;
}

export interface AffiliateStats {
  earned: number | null; // null bei "flat" ohne frühere Provisionen
  revenue: number;       // voller Umsatz (Summe price) über erste Zahlungen und provisionsberechtigte Verlängerungen — nur Admin-Sicht
  proceeds: number;      // Umsatz nach Mehrwertsteuer und Store-Gebühr (proceedsForPayment) — nur Admin-Sicht
  net: number;           // Proceeds minus Affiliate-Cut (bei "flat" zusätzlich minus Deal-Betrag, kann negativ sein) — nur Admin-Sicht
  linkViews: number;     // Landing-Page-Views über /c/[code] (Summe viewCount aller Leads)
  storeClicks: number;   // Sessions, die danach Richtung App/Play Store gegangen sind
  clickThroughRate: number; // Views → Store-Klicks in %
  referredUsers: number;
  activeTrials: number;  // Referrals aktuell in der Testphase (status "on_trial")
  convertedUsers: number;
  renewals: number;      // provisionsberechtigte, nicht erstattete Verlängerungen im Zeitraum
  hasRenewals: boolean;  // jemals Verlängerungen mit Provision, unabhängig vom Zeitraum
  conversionRate: number;
  trialConversionRate: number; // konvertierte Trials ÷ gestartete Trials — wie viele Tester werden Zahler
  cancelRate: number;    // Kündigungen von Zahlern ÷ Zahler — Trial-Abbrüche zählen nicht
  refundRate: number;
}

type Payment = Doc<"affiliate_referral"> | Doc<"affiliate_renewal">;

/** Was von einer Zahlung nach Mehrwertsteuer und Store-Gebühr ankommt, in USD (Schätzung von RevenueCat). */
export function proceedsForPayment(payment: Payment): number {
  const price = payment.price ?? 0;
  const { taxPercentage, storeCommissionPercentage } = payment;
  if (taxPercentage !== undefined && storeCommissionPercentage !== undefined) {
    return price * (1 - taxPercentage - storeCommissionPercentage);
  }
  // Ältere Zahlungen: nur die Store-Gebühr ist bekannt
  return price * (payment.takehomePercentage ?? 1);
}

/** Provision für eine Zahlung in USD — mit dem Satz, der bei ihr festgehalten wurde. */
export function commissionForPayment(profile: Doc<"affiliate_profiles">, payment: Payment): number {
  if (!payment.price) return 0;
  // Zahlung fiel in die Zeit der Deaktivierung; fehlendes Feld (ältere Zahlungen) heißt provisionspflichtig
  if (payment.commissionable === false) return 0;
  if (payment.blocked) return 0;
  const amount = payment.commissionAmount ?? profile.commissionAmount;
  switch (payment.commissionType ?? profile.commissionType) {
    case "percentage":
      return (proceedsForPayment(payment) * amount) / 100;
    case "fixed":
      return amount;
    case "flat":
      return 0;
  }
}

// Gemeinsame Stats-Berechnung für das Affiliate-Dashboard (getMyStats)
// und die Admin-Übersicht (getAllWithStats), damit beide identisch rechnen.
export function computeStats(
  profile: Doc<"affiliate_profiles">,
  allReferrals: Doc<"affiliate_referral">[],
  allRenewals: Doc<"affiliate_renewal">[],
  allLeads: Doc<"affiliate_lead">[],
  filter: StatsFilter,
): AffiliateStats {
  const isVisible = (p: Payment) => !(filter.excludeBlocked && p.blocked);
  const hasRenewals = allRenewals.some((r) => r.commissionable && isVisible(r));

  const referrals = allReferrals.filter((r) => {
    if (filter.fromMs !== undefined && r.createdAt < filter.fromMs) return false;
    if (filter.toMs !== undefined && r.createdAt > filter.toMs) return false;
    if (filter.environment !== undefined && (r.environment ?? "PRODUCTION") !== filter.environment) return false;
    if (filter.appId !== undefined && r.appId !== filter.appId) return false;
    return true;
  });

  // Verlängerungen zählen nach Zahlungsdatum, nicht nach dem Datum, an dem der User geworben wurde.
  const renewals = allRenewals.filter((r) => {
    if (!r.commissionable || r.refundedAt !== undefined) return false;
    if (!isVisible(r)) return false;
    if (filter.fromMs !== undefined && r.createdAt < filter.fromMs) return false;
    if (filter.toMs !== undefined && r.createdAt > filter.toMs) return false;
    if (filter.environment !== undefined && (r.environment ?? "PRODUCTION") !== filter.environment) return false;
    if (filter.appId !== undefined && r.appId !== filter.appId) return false;
    return true;
  });

  // Leads haben kein Environment — nur Datums- und App-Filter greifen.
  const leads = allLeads.filter((l) => {
    if (filter.fromMs !== undefined && l.createdAt < filter.fromMs) return false;
    if (filter.toMs !== undefined && l.createdAt > filter.toMs) return false;
    if (filter.appId !== undefined && l.appId !== filter.appId) return false;
    return true;
  });

  const converted = referrals.filter((r) => r.convertedAt !== undefined);
  // Nur Kündigungen von Zahlern — Trial-Abbrecher haben cancelledAt, aber nie
  // convertedAt, und würden die Rate sonst über 100 % treiben.
  const cancelled = referrals.filter((r) => r.cancelledAt !== undefined && r.convertedAt !== undefined);
  const refunded = referrals.filter((r) => r.refundedAt !== undefined);
  const trialsStarted = referrals.filter((r) => r.trialStartedAt !== undefined);
  const trialsConverted = trialsStarted.filter((r) => r.convertedAt !== undefined);
  // hasConverted=true: first payment received and not refunded; commissionForPayment is 0 if an admin blocked it
  const isPaid = (r: Doc<"affiliate_referral">) => r.hasConverted === true && isVisible(r);
  const paidReferrals = referrals.filter(isPaid);

  const payments = [...paidReferrals, ...renewals];

  // Earnings: commission on proceeds (after VAT and store cut), only for non-refunded payments.
  const typeOf = (p: Payment) => p.commissionType ?? profile.commissionType;

  // Ungefiltert, damit die Anzeige nicht vom gewählten Zeitraum abhängt.
  const hasCommissionHistory =
    allReferrals.some((r) => isPaid(r) && typeOf(r) !== "flat") || hasRenewals;
  const earned =
    profile.commissionType !== "flat" || hasCommissionHistory
      ? payments.reduce((sum, p) => sum + commissionForPayment(profile, p), 0)
      : null;

  // Business-Sicht: voller Umsatz und Proceeds über dieselben Zahlungen wie earned.
  const revenue = payments.reduce((sum, r) => sum + (r.price ?? 0), 0);
  const proceeds = payments.reduce((sum, r) => sum + proceedsForPayment(r), 0);
  const dealAmount = profile.commissionType === "flat" ? profile.commissionAmount : 0;
  const net = proceeds - (earned ?? 0) - dealAmount;

  const referredCount = referrals.length;
  const convertedCount = converted.length;

  const linkViews = leads.reduce((sum, l) => sum + l.viewCount, 0);
  const storeClicks = leads.filter((l) => l.status === "store_clicked").length;

  return {
    earned,
    revenue,
    proceeds,
    net,
    linkViews,
    storeClicks,
    clickThroughRate: linkViews > 0 ? (storeClicks / linkViews) * 100 : 0,
    referredUsers: referredCount,
    activeTrials: referrals.filter((r) => r.status === "on_trial").length,
    convertedUsers: convertedCount,
    renewals: renewals.length,
    hasRenewals,
    conversionRate: referredCount > 0 ? (convertedCount / referredCount) * 100 : 0,
    trialConversionRate: trialsStarted.length > 0 ? (trialsConverted.length / trialsStarted.length) * 100 : 0,
    cancelRate: convertedCount > 0 ? (cancelled.length / convertedCount) * 100 : 0,
    refundRate: convertedCount > 0 ? (refunded.length / convertedCount) * 100 : 0,
  };
}
