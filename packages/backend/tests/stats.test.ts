import { describe, expect, test } from "vitest";
import { commissionForPayment, proceedsForPayment } from "../convex/affiliate_profiles/stats";

// Die Funktionen lesen nur wenige Felder; für die Tests reichen schmale Objekte.
const proceeds = (p: object) => proceedsForPayment(p as Parameters<typeof proceedsForPayment>[0]);
const commission = (profile: object, p: object) =>
  commissionForPayment(
    profile as Parameters<typeof commissionForPayment>[0],
    p as Parameters<typeof commissionForPayment>[1],
  );

const p20 = { commissionType: "percentage", commissionAmount: 20 };
const taxed = { price: 100, takehomePercentage: 0.85, taxPercentage: 0.1597, storeCommissionPercentage: 0.1261 };

describe("Proceeds nach Steuer und Store-Gebühr", () => {
  test("Steuer und Gebühr", () => expect(proceeds(taxed)).toBeCloseTo(71.42));
  test("Provision", () => expect(commission(p20, taxed)).toBeCloseTo(14.284));
  test("alte Zahlung", () => expect(proceeds({ price: 100, takehomePercentage: 0.85 })).toBeCloseTo(85));
  test("nur ein Wert bekannt: alte Formel", () =>
    expect(proceeds({ price: 100, takehomePercentage: 0.85, taxPercentage: 0.16 })).toBeCloseTo(85));
  test("Steuer 0 zählt als bekannt", () =>
    expect(
      proceeds({ price: 100, takehomePercentage: 0.7, taxPercentage: 0, storeCommissionPercentage: 0.15 }),
    ).toBeCloseTo(85));
});
