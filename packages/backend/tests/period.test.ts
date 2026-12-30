import { describe, expect, test } from "vitest";
import { duePeriod, START_MS } from "../convex/affiliate_statements/period";

const at = (s: string) => Date.parse(s);

describe("Abrechnungszeitraum", () => {
  test("Start ist der 1. Januar 2027 in Berlin", () => expect(START_MS).toBe(at("2026-12-31T23:00Z")));
  test("1. März rechnet Januar ab", () =>
    expect(duePeriod(at("2027-03-01T05:00Z"))).toEqual({
      year: 2027,
      month: 1,
      startMs: at("2026-12-31T23:00Z"),
      endMs: at("2027-01-31T23:00Z"),
    }));
  test("Sommerzeit", () => expect(duePeriod(at("2027-05-01T05:00Z")).endMs).toBe(at("2027-03-31T22:00Z")));
  test("Jahreswechsel", () => expect(duePeriod(at("2028-01-01T05:00Z"))).toMatchObject({ year: 2027, month: 11 }));
  test("Berliner Monatsgrenze, nicht UTC", () => {
    // 28. Feb 23:30 UTC ist in Berlin schon der 1. März
    expect(duePeriod(at("2027-02-28T23:30Z"))).toMatchObject({ year: 2027, month: 1 });
    expect(duePeriod(at("2027-02-28T22:30Z"))).toMatchObject({ year: 2026, month: 12 });
  });
});
