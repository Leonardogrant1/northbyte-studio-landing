import { describe, expect, test } from "vitest";
import {
  EU_COUNTRIES,
  ISO_COUNTRIES,
  isValidIban,
  normalizeBilling,
  validateBilling,
  type BillingInput,
} from "../convex/affiliate_billing/validate";

const base: BillingInput = {
  name: "Lena Muster",
  street: "Musterstr. 1",
  zip: "10115",
  city: "Berlin",
  country: "DE",
  taxStatus: "regular",
  taxNumber: "12/345/67890",
  payoutMethod: "iban",
  accountHolder: "Lena Muster",
  iban: "DE89 3704 0044 0532 0130 00",
};
const fields = (i: BillingInput) => validateBilling(normalizeBilling(i)).map((e) => e.field);

describe("IBAN", () => {
  test("gültig", () => expect(isValidIban("DE89 3704 0044 0532 0130 00")).toBe(true));
  test("falsche Prüfsumme", () => expect(isValidIban("DE89370400440532013001")).toBe(false));
  test("falsche Länge", () => expect(isValidIban("DE8937040044053201300")).toBe(false));
  test("Müll", () => expect(isValidIban("")).toBe(false));
});

describe("EU-Länder", () => {
  test("27 Mitglieder, GR statt EL", () => {
    expect(EU_COUNTRIES).toHaveLength(27);
    expect(EU_COUNTRIES).toContain("GR");
    expect(EU_COUNTRIES).not.toContain("EL");
    expect(EU_COUNTRIES).not.toContain("CH");
  });
});

describe("normalizeBilling", () => {
  test("trimmt, IBAN und USt-IdNr. ohne Leerzeichen und groß", () => {
    const n = normalizeBilling({ ...base, name: "  Lena ", iban: " de89 3704 0044 0532 0130 00 ", vatId: " de 123 456 789 " });
    expect(n.name).toBe("Lena");
    expect(n.iban).toBe("DE89370400440532013000");
    expect(n.vatId).toBe("DE123456789");
  });
  test("lässt Eingabe unverändert", () => {
    const i = { ...base, iban: "de89 3704 0044 0532 0130 00" };
    normalizeBilling(i);
    expect(i.iban).toBe("de89 3704 0044 0532 0130 00");
  });
});

describe("validateBilling", () => {
  test("gültiger Datensatz", () => expect(fields(base)).toEqual([]));
  test("Pflichtfelder", () => {
    const f = fields({ ...base, name: " ", street: "", zip: "", city: "" });
    expect(f).toEqual(expect.arrayContaining(["name", "street", "zip", "city"]));
  });
  test("regular mit Land AT", () => expect(fields({ ...base, country: "AT" })).toContain("country"));
  test("regular ohne Steuernummer und USt-IdNr.", () =>
    expect(fields({ ...base, taxNumber: undefined })).toContain("taxNumber"));
  test("regular mit nur USt-IdNr. ok", () =>
    expect(fields({ ...base, taxNumber: undefined, vatId: "DE123456789" })).toEqual([]));
  test("Unternehmen in Deutschland: USt-IdNr. nur mit DE und neun Ziffern, auch neben einer Steuernummer", () => {
    for (const taxStatus of ["regular", "small_business"] as const) {
      expect(fields({ ...base, taxStatus, vatId: "de 123 456 789" })).toEqual([]);
      for (const vatId of ["ATU12345678", "DE12345678", "123"]) {
        expect(fields({ ...base, taxStatus, vatId })).toEqual(["vatId"]);
        expect(fields({ ...base, taxStatus, vatId, taxNumber: undefined })).toEqual(["vatId"]);
      }
    }
  });
  test("small_business braucht auch Steuernummer", () =>
    expect(fields({ ...base, taxStatus: "small_business", taxNumber: undefined })).toContain("taxNumber"));
  test("foreign_business mit Land DE", () =>
    expect(fields({ ...base, taxStatus: "foreign_business" })).toContain("country"));
  test("foreign_business AT ohne USt-IdNr. und ohne noVatId", () =>
    expect(fields({ ...base, taxStatus: "foreign_business", country: "AT", taxNumber: undefined })).toContain("vatId"));
  test("foreign_business AT mit noVatId", () =>
    expect(fields({ ...base, taxStatus: "foreign_business", country: "AT", taxNumber: undefined, noVatId: true })).toEqual([]));
  test("foreign_business AT mit USt-IdNr.", () =>
    expect(
      fields({ ...base, taxStatus: "foreign_business", country: "AT", taxNumber: undefined, vatId: "ATU12345678" }),
    ).toEqual([]));
  test("foreign_business AT mit kaputter USt-IdNr.", () =>
    expect(
      fields({ ...base, taxStatus: "foreign_business", country: "AT", taxNumber: undefined, vatId: "123" }),
    ).toContain("vatId"));
  test("außerhalb der EU jede plausible Nummer, in der EU bleibt es streng", () => {
    const at = (country: string, vatId: string) => fields({ ...base, taxStatus: "foreign_business", country, taxNumber: undefined, vatId });
    for (const vatId of ["CHE-123.456.789", "CHE-123.456.789 MWST", "123456789", "GB123456789"]) expect(at("CH", vatId)).toEqual([]);
    expect(at("AU", "51 824 753 556")).toEqual([]);
    for (const vatId of ["123", "CHE/123456", "12345678_", "1".repeat(26), "….......", "-----"]) expect(at("CH", vatId)).toEqual(["vatId"]);
    for (const vatId of ["CHE-123.456.789", "51824753556"]) expect(at("AT", vatId)).toEqual(["vatId"]);
  });
  test("foreign_business CH ohne USt-IdNr. ok", () =>
    expect(fields({ ...base, taxStatus: "foreign_business", country: "CH", taxNumber: undefined })).toEqual([]));
  test("private ohne Steuernummer", () =>
    expect(fields({ ...base, taxStatus: "private", taxNumber: undefined })).toEqual([]));
  test("falsche IBAN", () => expect(fields({ ...base, iban: "DE89370400440532013001" })).toContain("iban"));
  test("IBAN ohne Kontoinhaber", () => expect(fields({ ...base, accountHolder: "" })).toContain("accountHolder"));
  test("BIC optional", () => expect(fields({ ...base, bic: undefined })).toEqual([]));
  test("PayPal braucht gültige E-Mail", () => {
    const p = { ...base, payoutMethod: "paypal" as const, iban: undefined, accountHolder: undefined };
    expect(fields({ ...p, paypalEmail: "kaputt" })).toContain("paypalEmail");
    expect(fields({ ...p, paypalEmail: "lena@example.com" })).toEqual([]);
  });
  test("Kontakt-E-Mail optional, aber gültig", () => {
    expect(fields({ ...base, contactEmail: "x" })).toContain("contactEmail");
    expect(fields({ ...base, contactEmail: "a@b.de" })).toEqual([]);
  });
  test("Meldungen zweisprachig und ohne Zahlungsdaten", () => {
    const errs = validateBilling(normalizeBilling({ ...base, iban: "DE89370400440532013001" }));
    for (const e of errs) {
      expect(e.message.de).toBeTruthy();
      expect(e.message.en).toBeTruthy();
      expect(JSON.stringify(e)).not.toContain("DE89370400440532013001");
    }
  });
});

describe("Länderliste", () => {
  test("ISO-Codes", () => {
    expect(ISO_COUNTRIES).toContain("DE");
    expect(ISO_COUNTRIES).toContain("GR");
    expect(ISO_COUNTRIES).not.toContain("EL");
    expect(ISO_COUNTRIES).not.toContain("ZZ");
    expect(ISO_COUNTRIES.length).toBe(249);
    for (const c of EU_COUNTRIES) expect(ISO_COUNTRIES).toContain(c);
  });
  test("unbekanntes Land wird abgelehnt", () => {
    expect(fields({ ...base, taxStatus: "private", country: "EL" })).toContain("country");
    expect(fields({ ...base, taxStatus: "private", country: "ZZ" })).toContain("country");
    expect(fields({ ...base, taxStatus: "private", country: "FR" })).toEqual([]);
  });
});

describe("normalizeBilling entfernt unpassende Felder", () => {
  test("PayPal: keine Bankdaten", () => {
    const n = normalizeBilling({ ...base, payoutMethod: "paypal", paypalEmail: "a@b.de", bic: "COBADEFF" });
    expect(n.iban).toBeUndefined();
    expect(n.bic).toBeUndefined();
    expect(n.accountHolder).toBeUndefined();
    expect(n.paypalEmail).toBe("a@b.de");
  });
  test("IBAN: keine PayPal-Adresse", () =>
    expect(normalizeBilling({ ...base, paypalEmail: "a@b.de" }).paypalEmail).toBeUndefined());
  test("private: keine Steuerangaben", () => {
    const n = normalizeBilling({ ...base, taxStatus: "private", vatId: "DE123456789", noVatId: true });
    expect(n.taxNumber).toBeUndefined();
    expect(n.vatId).toBeUndefined();
    expect(n.noVatId).toBeUndefined();
  });
  test("noVatId nur bei EU-foreign_business ohne USt-IdNr.", () => {
    const fbAt = { ...base, taxStatus: "foreign_business" as const, country: "AT", taxNumber: undefined };
    expect(normalizeBilling({ ...fbAt, noVatId: true }).noVatId).toBe(true);
    expect(normalizeBilling({ ...fbAt, noVatId: true, vatId: "ATU12345678" }).noVatId).toBeUndefined();
    expect(normalizeBilling({ ...fbAt, country: "CH", noVatId: true }).noVatId).toBeUndefined();
    expect(normalizeBilling({ ...base, noVatId: true }).noVatId).toBeUndefined();
  });
  test("leere Strings werden undefined", () => {
    const n = normalizeBilling({ ...base, bic: " ", contactEmail: "", vatId: "" });
    expect(n.bic).toBeUndefined();
    expect(n.contactEmail).toBeUndefined();
    expect(n.vatId).toBeUndefined();
  });
});

describe("fehlende Werte", () => {
  test("leeres Objekt wirft nicht", () => {
    const errs = validateBilling({} as BillingInput);
    expect(errs.map((e) => e.field)).toEqual(
      expect.arrayContaining(["name", "street", "zip", "city", "country", "taxStatus", "payoutMethod"]),
    );
  });
  test("IBAN-Weg ohne IBAN", () => {
    const { iban, accountHolder, ...rest } = base;
    expect(fields(rest as BillingInput)).toEqual(expect.arrayContaining(["iban", "accountHolder"]));
  });
});

describe("BIC und IBAN-Schreibweise", () => {
  test("BIC 8 oder 11 Zeichen", () => {
    expect(fields({ ...base, bic: "COBADEFF" })).toEqual([]);
    expect(fields({ ...base, bic: "cobadeffxxx" })).toEqual([]);
    expect(fields({ ...base, bic: "COBADE" })).toContain("bic");
    expect(fields({ ...base, bic: "COBADEFFX" })).toContain("bic");
  });
  test("IBAN mit Bindestrichen", () => {
    expect(isValidIban("DE89-3704-0044-0532-0130-00")).toBe(true);
    expect(normalizeBilling({ ...base, iban: "DE89-3704-0044-0532-0130-00" }).iban).toBe("DE89370400440532013000");
  });
});
