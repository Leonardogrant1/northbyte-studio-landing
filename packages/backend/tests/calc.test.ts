import { describe, expect, test } from "vitest";
import { START_MS } from "../convex/affiliate_statements/period";
import { computeLines, totals, type PaymentFact, type SettledItem } from "../convex/affiliate_statements/calc";

const at = (s: string) => Date.parse(s);
const endMs = at("2027-01-31T23:00Z");
const opts = { endMs, fxRate: 1.25, vatRate: 0.19, taxNoteKey: "note-a" };

const pay = (o: Partial<PaymentFact> = {}): PaymentFact => ({
  key: "p1", isRenewal: false, appId: "a", paidAt: at("2027-01-10T10:00Z"), price: 10, proceedsUsd: 7,
  rateType: "percentage", rateAmount: 20, commissionUsdCents: 1428, refunded: false, blocked: false, ...o,
});
const item = (o: Partial<SettledItem> = {}): SettledItem => ({
  paymentKey: "p1", usdCents: 1428, eurCents: 1142, fxRate: 1.25, vatRate: 0.19, taxNoteKey: "note-a",
  issuedAt: 1000, ...o,
});

describe("computeLines", () => {
  test("neuer Sale", () =>
    expect(computeLines([pay()], [], opts)).toEqual([
      { paymentKey: "p1", kind: "sale", usdCents: 1428, eurCents: 1142, fxRate: 1.25, vatRate: 0.19, taxNoteKey: "note-a" },
    ]));
  test("nach Monatsende: keine Zeile", () =>
    expect(computeLines([pay({ paidAt: at("2027-01-31T23:30Z") })], [], opts)).toEqual([]));
  test("exakt endMs: keine Zeile", () => expect(computeLines([pay({ paidAt: endMs })], [], opts)).toEqual([]));
  test("vor START_MS: keine Zeile", () =>
    expect(computeLines([pay({ paidAt: START_MS - 1 })], [], opts)).toEqual([]));
  test("exakt START_MS zählt", () => expect(computeLines([pay({ paidAt: START_MS })], [], opts)).toHaveLength(1));
  test("gesperrt vor der Abrechnung", () => expect(computeLines([pay({ blocked: true })], [], opts)).toEqual([]));
  test("Refund vor der Abrechnung: Sale und Refund, Summe 0", () => {
    const lines = computeLines([pay({ refunded: true })], [], opts);
    expect(lines.map((l) => [l.kind, l.usdCents, l.eurCents])).toEqual([
      ["sale", 1428, 1142],
      ["refund", -1428, -1142],
    ]);
  });
  test("Refund vor der Abrechnung außerhalb des Zeitraums: nichts", () =>
    expect(computeLines([pay({ refunded: true, paidAt: endMs + 1 })], [], opts)).toEqual([]));
  test("verbucht, unverändert", () => expect(computeLines([pay()], [item()], opts)).toEqual([]));
  test("verbucht, dann Refund: alter Kurs", () =>
    expect(computeLines([pay({ refunded: true })], [item()], { ...opts, fxRate: 1.1, vatRate: 0.07, taxNoteKey: "n2" })).toEqual([
      { paymentKey: "p1", kind: "refund", usdCents: -1428, eurCents: -1142, fxRate: 1.25, vatRate: 0.19, taxNoteKey: "note-a" },
    ]));
  test("Refund nach endMs bei bereits verbuchter Zahlung gilt trotzdem", () =>
    expect(computeLines([pay({ refunded: true, paidAt: endMs + 5 })], [item()], opts)).toHaveLength(1));
  test("Refund zurückgenommen: Reversal", () =>
    expect(
      computeLines([pay()], [item(), item({ usdCents: -1428, eurCents: -1142, issuedAt: 2000 })], opts),
    ).toEqual([
      { paymentKey: "p1", kind: "reversal", usdCents: 1428, eurCents: 1142, fxRate: 1.25, vatRate: 0.19, taxNoteKey: "note-a" },
    ]));
  test("verbucht, dann gesperrt", () =>
    expect(computeLines([pay({ blocked: true })], [item()], opts).map((l) => [l.kind, l.eurCents])).toEqual([
      ["blocked", -1142],
    ]));
  test("gesperrt und erstattet: blocked", () =>
    expect(computeLines([pay({ blocked: true, refunded: true })], [item()], opts)[0].kind).toBe("blocked"));
  test("Provisionssatz später geändert: nichts", () =>
    expect(computeLines([pay({ commissionUsdCents: 9999 })], [item()], opts)).toEqual([]));
  test("nur Refund noch verbucht, Zahlung erstattet: Reversal", () => {
    const only = item({ usdCents: -1428, eurCents: -1142 });
    expect(computeLines([pay({ refunded: true })], [only], opts).map((l) => [l.kind, l.usdCents, l.eurCents])).toEqual([
      ["reversal", 1428, 1142],
    ]);
  });
  test("frühester Eintrag nach issuedAt, nicht nach Reihenfolge", () => {
    const later = item({ usdCents: -1428, eurCents: -1142, fxRate: 1.5, issuedAt: 5000 });
    const lines = computeLines([pay({ refunded: true })], [later, item()], opts);
    expect(lines).toEqual([]);
  });
  test("EUR wird je Zeile gerundet", () =>
    expect(computeLines([pay({ commissionUsdCents: 1429 })], [], { ...opts, fxRate: 1.3 })[0].eurCents).toBe(1099));
});

describe("Korrekturen: nie größer als das Original", () => {
  test("nach zwei Stornos keine Doppelzahlung: zwei Reversals", () => {
    // A (Sale) storniert, B (Refund) noch verbucht, Refund zurückgenommen
    const lines = computeLines([pay()], [item({ usdCents: -1428, eurCents: -1142 })], opts);
    expect(lines.map((l) => [l.kind, l.usdCents, l.eurCents])).toEqual([
      ["reversal", 1428, 1142],
      ["reversal", 1428, 1142],
    ]);
  });
  test("nur diese zwei Reversals verbucht: eine Gegenzeile", () => {
    const settled = [item({ issuedAt: 3000 }), item({ issuedAt: 3000 })];
    expect(computeLines([pay()], settled, opts).map((l) => [l.kind, l.usdCents, l.eurCents])).toEqual([
      ["reversal", -1428, -1142],
    ]);
  });
  test("Gegenzeile ohne Sperre und Refund heißt reversal", () =>
    expect(
      computeLines([pay()], [item(), item({ issuedAt: 2000 })], opts).map((l) => [l.kind, l.eurCents]),
    ).toEqual([["reversal", -1142]]));
  test("Differenz kein Vielfaches des Originals: Fehler", () =>
    expect(() => computeLines([pay()], [item({ eurCents: 1000 }), item({ eurCents: 500, issuedAt: 2 })], opts)).toThrow());
});

describe("Kurs und Rundung", () => {
  test("halber Cent wird aufgerundet", () =>
    expect(computeLines([pay({ commissionUsdCents: 316 })], [], { ...opts, fxRate: 1.0112 })[0].eurCents).toBe(313));
  test("negativ symmetrisch", () =>
    expect(computeLines([pay({ commissionUsdCents: 316, refunded: true })], [], { ...opts, fxRate: 1.0112 })[1].eurCents).toBe(-313));
  for (const fx of [0, -1, NaN, Infinity])
    test(`ungültiger Kurs ${fx}`, () => expect(() => computeLines([pay()], [], { ...opts, fxRate: fx })).toThrow());
});

describe("totals", () => {
  const line = (eur: number, vat: number, usd = 100) => ({
    paymentKey: "x", kind: "sale" as const, usdCents: usd, eurCents: eur, fxRate: 1.25, vatRate: vat, taxNoteKey: "n",
  });
  test("19 Prozent", () =>
    expect(totals([line(1142, 0.19, 1428)])).toEqual({
      usdCents: 1428, netEurCents: 1142, vat: [{ rate: 0.19, netCents: 1142, vatCents: 217 }], grossEurCents: 1359,
    }));
  test("gemischte Sätze getrennt", () => {
    const t = totals([line(1000, 0.19), line(1000, 0.19), line(500, 0)]);
    expect(t.vat).toEqual([
      { rate: 0, netCents: 500, vatCents: 0 },
      { rate: 0.19, netCents: 2000, vatCents: 380 },
    ]);
    expect(t.netEurCents).toBe(2500);
    expect(t.grossEurCents).toBe(2880);
  });
  test("USt. einmal je Satz gerundet", () => {
    // 3 x 0,50 EUR netto: einzeln 0,095 -> 10 Cent, summiert 150 * 0,19 = 28,5 -> 29
    expect(totals([line(50, 0.19), line(50, 0.19), line(50, 0.19)]).vat[0].vatCents).toBe(29);
  });
  test("leer", () =>
    expect(totals([])).toEqual({ usdCents: 0, netEurCents: 0, vat: [], grossEurCents: 0 }));
});
