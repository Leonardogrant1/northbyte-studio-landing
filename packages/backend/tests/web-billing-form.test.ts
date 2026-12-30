import { describe, expect, test } from "vitest";
import { ConvexError } from "convex/values";
import { BILLING_CHANGED, normalizeBilling, validateBilling, type BillingInput } from "../convex/affiliate_billing/validate";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import {
  changedSince, changeValue, checkBilling, clearErrors, countryOptions, isChangedError, maskEmail, maskedPayout, serverErrors, toBillingInput, toBillingValues,
  visibleFields, type BillingValues,
} from "../../../apps/web/src/lib/billing-form";

const stored: BillingInput = {
  name: "Lena Muster", street: "Musterstr. 1", zip: "10115", city: "Berlin", country: "DE", taxStatus: "regular",
  taxNumber: "12/345/67890", payoutMethod: "iban", accountHolder: "Lena Muster", iban: "DE89370400440532013000",
};
const values = (o: Partial<BillingValues> = {}): BillingValues => ({
  ...toBillingValues({ ...stored, country: o.country ?? stored.country }), ...o,
});

describe("sichtbare Felder", () => {
  const tax = (o: Partial<BillingValues>) =>
    visibleFields(values(o)).filter((f) => ["taxNumber", "vatId", "noVatId"].includes(f));

  test("Steuerfelder je Status und Land", () => {
    expect(tax({ taxStatus: "" })).toEqual([]);
    expect(tax({ taxStatus: "regular" })).toEqual(["taxNumber", "vatId"]);
    expect(tax({ taxStatus: "small_business" })).toEqual(["taxNumber", "vatId"]);
    expect(tax({ taxStatus: "private" })).toEqual([]);
    expect(tax({ taxStatus: "foreign_business", country: "AT" })).toEqual(["vatId", "noVatId", "taxNumber"]);
    expect(tax({ taxStatus: "foreign_business", country: "AT", noVatId: true })).toEqual(["noVatId", "taxNumber"]);
    expect(tax({ taxStatus: "foreign_business", country: "US" })).toEqual(["vatId", "taxNumber"]);
    expect(tax({ taxStatus: "foreign_business", country: "" })).toEqual([]);
  });

  test("Konto je Zahlungsweg", () => {
    expect(visibleFields(values())).toEqual(expect.arrayContaining(["accountHolder", "iban", "bic"]));
    expect(visibleFields(values())).not.toContain("paypalEmail");
    expect(visibleFields(values({ payoutMethod: "paypal" }))).not.toContain("iban");
  });
});

describe("toBillingInput", () => {
  test("gespeicherte Daten kommen unverändert zurück", () => {
    expect(normalizeBilling(toBillingInput(toBillingValues(stored)))).toEqual(normalizeBilling(stored));
  });

  test("Bearbeiten löscht keine Nummern, die das Backend annimmt", () => {
    const numbers = { ...stored, taxStatus: "foreign_business" as const, taxNumber: "TIN 1", vatId: "GB123456789" };
    for (const saved of [{ ...numbers, country: "GB" }, { ...numbers, country: "AT", vatId: "ATU12345678" }, { ...numbers, country: "AT", vatId: undefined, noVatId: true }]) {
      expect(normalizeBilling(toBillingInput(toBillingValues(saved)))).toEqual(normalizeBilling(saved));
    }
  });

  test("verborgene Eingaben werden nie gesendet, Pflichtfelder immer", () => {
    const all = { taxNumber: "1", vatId: "ATU12345678", noVatId: true, bic: "COBADEFFXXX", paypalEmail: "a@example.org" };
    const base = ["city", "country", "name", "payoutMethod", "street", "taxStatus", "zip"];
    const keys = (o: Partial<BillingValues>) => Object.keys(toBillingInput(values({ ...all, ...o }))).sort();
    expect(keys({ taxStatus: "private", payoutMethod: "paypal" })).toEqual([...base, "paypalEmail"].sort());
    expect(keys({ taxStatus: "foreign_business", country: "AT" })).toEqual([...base, "accountHolder", "bic", "iban", "noVatId", "taxNumber"].sort());
    expect(keys({ taxStatus: "foreign_business", country: "US", payoutMethod: "paypal" })).toEqual([...base, "paypalEmail", "taxNumber", "vatId"].sort());
    expect(Object.keys(toBillingInput(toBillingValues(null))).sort()).toEqual(base);
  });
});

describe("Land", () => {
  test("folgt dem Steuerstatus", () => {
    expect(changeValue(values({ country: "AT" }), "taxStatus", "small_business").country).toBe("DE");
    expect(changeValue(values(), "taxStatus", "foreign_business").country).toBe("");
    expect(changeValue(values({ country: "AT" }), "taxStatus", "private").country).toBe("AT");
  });
  test("Hin und zurück ändert das gewählte Land nicht", () => {
    const walk = (start: BillingValues, ...statuses: BillingValues["taxStatus"][]) =>
      statuses.reduce((v, status) => changeValue(v, "taxStatus", status), start).country;
    const at = values({ taxStatus: "private", country: "AT" });
    expect(walk(at, "regular")).toBe("DE");
    expect(walk(at, "regular", "private")).toBe("AT");
    expect(walk(at, "small_business", "foreign_business")).toBe("AT");
    expect(walk(values(), "foreign_business", "private")).toBe("DE");
    // Neues Formular: Deutschland kam vom Status, nicht von der Person
    const empty = toBillingValues(null);
    expect(walk(empty, "regular", "private")).toBe("");
    expect(walk(changeValue(walkTo(empty, "private"), "country", "CH"), "regular", "private")).toBe("CH");
  });
  test("Auswahl", () => {
    expect(countryOptions("regular")).toEqual([{ code: "DE", name: "Deutschland" }]);
    expect(countryOptions("private").slice(0, 3).map((c) => c.code)).toEqual(["DE", "AT", "CH"]);
    expect(countryOptions("foreign_business").map((c) => c.code)).not.toContain("DE");
  });
});

const walkTo = (v: BillingValues, status: BillingValues["taxStatus"]) => changeValue(v, "taxStatus", status);

describe("Änderung durch jemand anderen", () => {
  test("nur ein neuerer Stand als beim Öffnen zählt", () => {
    expect(changedSince(null, null)).toBe(false);
    expect(changedSince(null, 5)).toBe(true);
    expect(changedSince(5, 5)).toBe(false);
    expect(changedSince(5, 6)).toBe(true);
    // Nach dem eigenen Speichern kann die Anzeige noch kurz den alten Stand liefern
    expect(changedSince(6, 5)).toBe(false);
    // Aufrufer ohne Angabe prüfen nicht
    expect(changedSince(undefined, 5)).toBe(false);
    expect(changedSince(5, undefined)).toBe(false);
  });
  test("Ablehnung des Servers erkannt", () => {
    expect(isChangedError(new ConvexError({ message: BILLING_CHANGED.de, fields: [] }))).toBe(true);
    expect(isChangedError(new ConvexError("Profil fehlt."))).toBe(false);
    expect(isChangedError(new Error(BILLING_CHANGED.de))).toBe(false);
  });
});

describe("Fehler", () => {
  test("Prüfung vor dem Senden mit erstem Feld in Formularreihenfolge", () => {
    expect(checkBilling(values(), false)).toBeNull();
    const errors = checkBilling(values({ iban: "DE00", city: "" }), true)!;
    expect(Object.keys(errors.fields).sort()).toEqual(["city", "consent", "iban"]);
    expect(errors.focus).toBe("city");
    expect(checkBilling(values(), true)!.focus).toBe("consent");
  });

  test("jeder Fehler der Prüfung hat ein sichtbares Feld", () => {
    const statuses: BillingValues["taxStatus"][] = ["", "regular", "small_business", "foreign_business", "private"];
    for (const taxStatus of statuses) for (const country of ["", "DE", "AT", "US"]) for (const payoutMethod of ["iban", "paypal"] as const) {
      const v = { ...toBillingValues(null), taxStatus, country, payoutMethod };
      const visible = visibleFields(v);
      for (const { field } of validateBilling(toBillingInput(v))) expect(visible).toContain(field);
    }
  });

  test("Meldungen des Servers", () => {
    const fields = [{ field: "iban", message: { de: "IBAN ungültig.", en: "x" } }, { field: "paypalEmail", message: { de: "verborgen", en: "x" } }, null];
    expect(serverErrors(new ConvexError({ message: "Text.", fields }), values())).toEqual({
      message: "Text.", fields: { iban: "IBAN ungültig." }, focus: "iban",
    });
    expect(serverErrors(new ConvexError("Profil fehlt."), values())).toEqual({ message: "Profil fehlt.", fields: {}, focus: undefined });
    expect(serverErrors(new Error("Server Error Request ID"), values()).message).toContain("Speichern hat nicht geklappt");
  });

  test("Ändern räumt nur betroffene Meldungen auf und nimmt den Fokus zurück", () => {
    const errors = { message: "M", fields: { taxNumber: "a", city: "b" }, focus: "taxNumber" as const };
    expect(clearErrors(errors, "vatId")).toEqual({ message: "M", fields: { city: "b" } });
    expect(clearErrors({ message: "M", fields: { city: "b" } }, "city")).toEqual({ message: null, fields: {} });
  });
});

test("Konto und E-Mail gekürzt", () => {
  expect(maskedPayout(stored)).toBe("IBAN endet auf 3000");
  expect(maskedPayout({ ...stored, payoutMethod: "paypal", paypalEmail: "lena@example.org" })).toBe("PayPal l•••@example.org");
  expect(maskEmail("kaputt")).toBe("•••");
});
