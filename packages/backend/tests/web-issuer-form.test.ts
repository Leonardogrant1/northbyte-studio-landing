import { describe, expect, test } from "vitest";
import { ConvexError } from "convex/values";
import { isBerlinMonthStart, START_MS } from "../convex/affiliate_statements/period";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import {
  checkIssuer, issuerErrors, issuerHints, numberExample, startOptions, toIssuerInput, toIssuerValues, type IssuerValues,
} from "../../../apps/web/src/lib/issuer-form";

const NOW = Date.parse("2026-12-30T10:00Z");
const stored = {
  name: "NorthByte", street: "Allee 2", zip: "20095", city: "Hamburg", country: "DE", taxNumber: "11/222/33333", numberPrefix: "GS", validFromMs: START_MS,
};
const values = (o: Partial<IssuerValues> = {}): IssuerValues => ({ ...toIssuerValues(stored, { isFirst: false, now: NOW }), ...o });

describe("Vorschläge", () => {
  test("erster Aussteller: ab 01.01.2027 mit GS", () => {
    expect(toIssuerValues(null, { isFirst: true, now: NOW })).toMatchObject({ country: "DE", numberPrefix: "GS", validFromMs: START_MS });
  });
  test("weiterer: ab nächstem Monat, Präfix offen", () => {
    expect(toIssuerValues(null, { isFirst: false, now: Date.parse("2027-06-10T10:00Z") })).toMatchObject({ numberPrefix: "", validFromMs: Date.parse("2027-06-30T22:00Z") });
    expect(toIssuerValues(null, { isFirst: false, now: NOW }).validFromMs).toBe(Date.parse("2027-01-31T23:00Z"));
  });
  test("Auswahl: nur Berliner Monatsanfänge ab Januar 2027, gespeicherter Wert immer dabei", () => {
    const options = startOptions(NOW, START_MS);
    expect(options[0]).toEqual({ ms: START_MS, label: "01.01.2027" });
    expect(options.every((o) => isBerlinMonthStart(o.ms))).toBe(true);
    const old = Date.parse("2026-10-31T23:00Z");
    expect(startOptions(NOW, old)[0].ms).toBe(old);
    expect(new Set(options.map((o) => o.ms)).size).toBe(options.length);
  });
});

describe("Hinweise", () => {
  test("Beispielnummer: eigenes Präfix, sonst ein freies; aktuelles Jahr, nie vor 2027", () => {
    expect(numberExample(" nb ", [], NOW)).toBe("NB-2027-0001");
    expect(numberExample("", [], NOW)).toBe("GS-2027-0001");
    expect(numberExample("", ["GS"], Date.parse("2029-06-01T10:00Z"))).toMatch(/^[A-Z]{2,5}-2029-0001$/);
    for (const typed of ["", "gs", "G1"]) expect(numberExample(typed, ["GS"], NOW)).not.toMatch(/^G[S1]-/);
  });
  test("später Beginn nur beim ersten; Bundesstaat und Steuerregel nach Land", () => {
    expect(issuerHints(values(), { isFirst: true })).toEqual({});
    const feb = Date.parse("2027-01-31T23:00Z");
    expect(issuerHints(values({ validFromMs: feb }), { isFirst: true }).start).toContain("vor dem 01.02.2027 bleiben Entwürfe");
    expect(issuerHints(values({ validFromMs: feb }), { isFirst: false })).toEqual({});
    const us = issuerHints(values({ country: "US" }), { isFirst: false });
    expect(us.city).toContain("Bundesstaat");
    expect(us.tax).toContain("Steuerregel");
    expect(Object.keys(issuerHints(values({ country: "AT" }), { isFirst: false }))).toEqual(["tax"]);
  });
});

describe("Prüfung", () => {
  test("gültig; leere freiwillige Felder werden nicht gesendet", () => {
    expect(checkIssuer(values())).toBeNull();
    expect(toIssuerInput(values({ vatId: " ", numberPrefix: " gs " }))).toEqual(stored);
  });
  test("Fehler an den Feldern, erstes in Formularreihenfolge bekommt den Fokus", () => {
    const e = checkIssuer(values({ name: " ", taxNumber: "", vatId: "", numberPrefix: "G1" }))!;
    expect(Object.keys(e.fields).sort()).toEqual(["name", "numberPrefix", "taxNumber"]);
    expect(e.focus).toBe("name");
    expect(checkIssuer(values({ taxNumber: "", country: "US" }))).toBeNull();
    expect(checkIssuer(values({ vatId: "12" }))!.fields).toHaveProperty("vatId");
  });
  test("Meldungen des Servers am Feld; unbekannte Fehler lesbar", () => {
    const fields = [{ field: "numberPrefix", message: { de: "Schon vergeben.", en: "x" } }, { field: "fremd", message: { de: "y" } }, null];
    expect(issuerErrors(new ConvexError({ message: "Text.", fields }))).toEqual({ message: "Text.", fields: { numberPrefix: "Schon vergeben." }, focus: "numberPrefix" });
    expect(issuerErrors(new ConvexError("Nur Text."))).toEqual({ message: "Nur Text.", fields: {}, focus: undefined });
    expect(issuerErrors(new Error("Request ID")).message).toContain("nicht geklappt");
  });
});
