import { describe, expect, test } from "vitest";
import { resolveTax, TAX_NOTES } from "../convex/affiliate_statements/tax";

describe("Steuerregeln, Aussteller DE", () => {
  test("regular: Gutschrift mit 19 %", () => {
    expect(resolveTax("DE", { taxStatus: "regular", country: "DE" })).toMatchObject({
      ok: true,
      documentType: "credit_note",
      vatRate: 0.19,
    });
  });
  test("small_business: 0 %, Hinweis § 19 UStG", () => {
    const r = resolveTax("DE", { taxStatus: "small_business", country: "DE" });
    expect(r).toMatchObject({ ok: true, documentType: "credit_note", vatRate: 0 });
    if (r.ok) expect(TAX_NOTES[r.noteKey].de).toContain("§ 19 UStG");
  });
  test("foreign_business AT mit USt-IdNr.: Reverse Charge", () => {
    const r = resolveTax("DE", { taxStatus: "foreign_business", country: "AT", vatId: "ATU12345678" });
    expect(r).toMatchObject({ ok: true, documentType: "credit_note", vatRate: 0 });
    if (r.ok) expect(TAX_NOTES[r.noteKey].de).toContain("Steuerschuldnerschaft des Leistungsempfängers");
  });
  test("foreign_business AT ohne USt-IdNr.", () => {
    expect(resolveTax("DE", { taxStatus: "foreign_business", country: "AT" })).toEqual({
      ok: false,
      reason: "eu_without_vat_id",
    });
  });
  test("foreign_business CH: eigener Hinweis", () => {
    const r = resolveTax("DE", { taxStatus: "foreign_business", country: "CH" });
    expect(r).toMatchObject({ ok: true, documentType: "credit_note", vatRate: 0 });
    const eu = resolveTax("DE", { taxStatus: "foreign_business", country: "AT", vatId: "ATU1" });
    if (r.ok && eu.ok) expect(r.noteKey).not.toBe(eu.noteKey);
  });
  test("private: Provisionsabrechnung ohne USt.", () => {
    expect(resolveTax("DE", { taxStatus: "private", country: "DE" })).toMatchObject({
      ok: true,
      documentType: "commission_statement",
      vatRate: 0,
    });
  });
  test("alle Hinweise haben de und en", () => {
    for (const n of Object.values(TAX_NOTES)) {
      expect(n.de.length).toBeGreaterThan(0);
      expect(n.en.length).toBeGreaterThan(0);
    }
  });
});

describe("resolveTax ohne vorherige Validierung", () => {
  const fb = (country: string, vatId?: string) => resolveTax("DE", { taxStatus: "foreign_business", country, vatId });
  test("Land wird normalisiert", () => {
    expect(fb(" at ", "ATU12345678")).toMatchObject({ ok: true, noteKey: "reverse_charge_eu" });
  });
  test("unbekanntes Land", () => {
    expect(fb("ZZ")).toEqual({ ok: false, reason: "invalid_country" });
    expect(fb("EL", "EL123456789")).toEqual({ ok: false, reason: "invalid_country" });
    expect(resolveTax("DE", { taxStatus: "private", country: "" })).toEqual({ ok: false, reason: "invalid_country" });
  });
  test("regular und small_business außerhalb DE", () => {
    expect(resolveTax("DE", { taxStatus: "regular", country: "AT" })).toEqual({ ok: false, reason: "invalid_country" });
    expect(resolveTax("DE", { taxStatus: "small_business", country: "CH" })).toEqual({ ok: false, reason: "invalid_country" });
    expect(resolveTax("DE", { taxStatus: "regular", country: "de" })).toMatchObject({ ok: true, vatRate: 0.19 });
  });
  test("foreign_business in DE", () => expect(fb("DE", "DE123456789")).toEqual({ ok: false, reason: "invalid_country" }));
  test("Reverse Charge braucht USt-IdNr. mit gültigem Format", () => {
    expect(fb("AT", "123")).toEqual({ ok: false, reason: "eu_without_vat_id" });
    expect(fb("AT", "  ")).toEqual({ ok: false, reason: "eu_without_vat_id" });
    expect(fb("AT", "atu 1234 5678")).toMatchObject({ ok: true });
  });
});

describe("Aussteller ohne Regel", () => {
  test.each(["regular", "small_business", "foreign_business", "private"] as const)("US + %s", (taxStatus) => {
    expect(resolveTax("US", { taxStatus, country: "DE", vatId: "DE123456789" })).toEqual({
      ok: false,
      reason: "issuer_rule_missing",
    });
  });
});
