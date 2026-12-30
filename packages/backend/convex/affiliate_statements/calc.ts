// Saldo-Regel: Zeile = heute geschuldete Provision - bereits verbuchte Provision. Reine Funktionen, alle Beträge in Cent.
import { START_MS } from "./period";

/** Name einer gelöschten App in den Ansichten. Die Web-App übersetzt genau diesen Text für englische Affiliates. */
export const UNKNOWN_APP = "Unbekannte App";

export type PaymentFact = {
  key: string; isRenewal: boolean; appId: string; paidAt: number;
  price: number; taxPercentage?: number; storeCommissionPercentage?: number;
  proceedsUsd: number; rateType: "percentage" | "fixed"; rateAmount: number;
  commissionUsdCents: number; refunded: boolean; blocked: boolean;
};
// vatRate ist ein Bruch: 0.19 = 19 %.
export type SettledItem = {
  paymentKey: string; usdCents: number; eurCents: number; fxRate: number; vatRate: number; taxNoteKey: string; issuedAt: number;
};
export type LineKind = "sale" | "refund" | "reversal" | "blocked";
// vatRate ist ein Bruch: 0.19 = 19 %.
export type Line = {
  paymentKey: string; kind: LineKind; usdCents: number; eurCents: number; fxRate: number; vatRate: number; taxNoteKey: string;
};

/** Kaufmännisch auf ganze Cent, symmetrisch um 0 (-0.5 -> -1), damit Plus und Minus sich aufheben. */
function roundCents(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

/**
 * EZB-Kurs ist USD je EUR: EUR = USD / Kurs. Kurse haben höchstens 4 Nachkommastellen, daher
 * wird in ganzen Zehntausendsteln gerechnet; so wird ein exakter halber Cent nicht durch
 * Gleitkomma-Fehler abgerundet.
 */
function toEur(usdCents: number, fxRate: number): number {
  const scaled = Math.round(fxRate * 10000);
  const abs = Math.round((Math.abs(usdCents) * 10000) / scaled);
  return usdCents < 0 ? -abs : abs;
}

export function computeLines(
  payments: PaymentFact[],
  settled: SettledItem[],
  opts: { endMs: number; fxRate: number; vatRate: number; taxNoteKey: string },
): Line[] {
  if (!Number.isFinite(opts.fxRate) || opts.fxRate <= 0) throw new Error(`Ungültiger Kurs: ${opts.fxRate}`);
  const byKey = new Map<string, SettledItem[]>();
  for (const s of settled) {
    const list = byKey.get(s.paymentKey);
    if (list) list.push(s);
    else byKey.set(s.paymentKey, [s]);
  }

  const lines: Line[] = [];
  for (const p of payments) {
    const items = byKey.get(p.key);

    if (!items || items.length === 0) {
      // Noch nie verbucht: nur Zahlungen im Zeitraum, nicht gesperrte.
      if (p.paidAt < START_MS || p.paidAt >= opts.endMs || p.blocked) continue;
      const base = { paymentKey: p.key, fxRate: opts.fxRate, vatRate: opts.vatRate, taxNoteKey: opts.taxNoteKey };
      const eur = toEur(p.commissionUsdCents, opts.fxRate);
      lines.push({ ...base, kind: "sale", usdCents: p.commissionUsdCents, eurCents: eur });
      if (p.refunded) lines.push({ ...base, kind: "refund", usdCents: -p.commissionUsdCents, eurCents: -eur });
      continue;
    }

    // Schon verbucht: Original = frühester Eintrag. Kurs, Satz und Hinweis bleiben von dort, damit sich alles genau aufhebt.
    const first = items.reduce((a, b) => (b.issuedAt < a.issuedAt ? b : a));
    const origUsd = Math.abs(first.usdCents);
    const origEur = Math.abs(first.eurCents);
    const owed = p.refunded || p.blocked ? 0 : 1;
    const diffUsd = owed * origUsd - items.reduce((s, i) => s + i.usdCents, 0);
    const diffEur = owed * origEur - items.reduce((s, i) => s + i.eurCents, 0);
    if (diffUsd === 0 && diffEur === 0) continue;

    // Nie eine Zeile über dem Original: die Differenz ist ein ganzes Vielfaches davon,
    // und jedes Vielfache wird als eigene Zeile ausgegeben. Sonst läse eine spätere Berechnung
    // eine Summenzeile als Original und zahlte doppelt.
    const n = origEur !== 0 ? diffEur / origEur : origUsd !== 0 ? diffUsd / origUsd : NaN;
    if (!Number.isInteger(n) || n === 0 || n * origUsd !== diffUsd || n * origEur !== diffEur) {
      throw new Error(`Differenz ${diffUsd}/${diffEur} ist kein Vielfaches des Originals ${origUsd}/${origEur} (${p.key})`);
    }
    const negative = n < 0;
    const kind: LineKind = negative ? (p.blocked ? "blocked" : p.refunded ? "refund" : "reversal") : "reversal";
    const sign = negative ? -1 : 1;
    for (let i = 0; i < Math.abs(n); i++) {
      lines.push({
        paymentKey: p.key, kind, usdCents: sign * origUsd, eurCents: sign * origEur,
        fxRate: first.fxRate, vatRate: first.vatRate, taxNoteKey: first.taxNoteKey,
      });
    }
  }
  return lines;
}

/** Summen. vatRate als Bruch (0.19 = 19 %). USt. wird einmal je Satz auf die Netto-Summe gerundet. */
export function totals(lines: Line[]): {
  usdCents: number; netEurCents: number; vat: { rate: number; netCents: number; vatCents: number }[]; grossEurCents: number;
} {
  const byRate = new Map<number, number>();
  let usdCents = 0;
  let netEurCents = 0;
  for (const l of lines) {
    usdCents += l.usdCents;
    netEurCents += l.eurCents;
    byRate.set(l.vatRate, (byRate.get(l.vatRate) ?? 0) + l.eurCents);
  }
  const vat = [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rate, netCents]) => ({ rate, netCents, vatCents: roundCents(netCents * rate) }));
  const grossEurCents = netEurCents + vat.reduce((s, v) => s + v.vatCents, 0);
  return { usdCents, netEurCents, vat, grossEurCents };
}
