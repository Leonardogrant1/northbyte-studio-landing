import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { BILLING_CHANGED, ISO_COUNTRIES, type BillingInput } from "../convex/affiliate_billing/validate";
// Die App kann nichts aus der Web-App einbinden und hat deshalb eine Kopie. Dieser Test hält beide gleich.
import * as app from "../../../apps/mobile/src/lib/billingForm";
import { COUNTRY_NAMES } from "../../../apps/mobile/src/lib/countries";
import { CONSENT_TEXT } from "../../../apps/web/src/components/affiliate/BillingForm";
import * as web from "../../../apps/web/src/lib/billing-form";

const LANGUAGES = ["de", "en"] as const;
const STATUSES: web.BillingValues["taxStatus"][] = ["", "regular", "small_business", "foreign_business", "private"];
const full = {
  name: " Lena Muster ", street: "Weg 1", zip: "10115", city: "Berlin", taxNumber: "12/345", vatId: "ATU12345678", accountHolder: "Lena",
  iban: "DE89 3704 0044 0532 0130 00", bic: "COBADEFFXXX", paypalEmail: "lena@example.org", contactEmail: "l@example.org",
};
/** Jede Kombination aus Status, Land, Zahlungsweg und USt-IdNr., leer und ausgefüllt. */
const cases = STATUSES.flatMap((taxStatus) =>
  ["", "DE", "AT", "US"].flatMap((country) =>
    (["iban", "paypal"] as const).flatMap((payoutMethod) =>
      [false, true].flatMap((noVatId) =>
        [{}, full, { ...full, iban: "DE00", paypalEmail: "x", contactEmail: "x", bic: "1" }].map(
          (texts): web.BillingValues => ({ ...web.toBillingValues(null), ...texts, taxStatus, country, chosenCountry: country, payoutMethod, noVatId }),
        )))));
const stored: BillingInput = {
  name: "Lena", street: "Weg 1", zip: "1010", city: "Wien", country: "AT", taxStatus: "foreign_business", noVatId: true, payoutMethod: "iban", accountHolder: "Lena", iban: "AT611904300234573201",
};

describe("Abrechnungsdaten in der App wie im Web", () => {
  test("Felder, gesendete Daten und Prüfung", () => {
    expect(cases).toHaveLength(240);
    for (const values of cases) {
      expect(app.visibleFields(values)).toEqual(web.visibleFields(values));
      expect(app.toBillingInput(values)).toEqual(web.toBillingInput(values));
      for (const language of LANGUAGES) for (const consentMissing of [true, false]) {
        expect(app.checkBilling(values, consentMissing, language)).toEqual(web.checkBilling(values, consentMissing, language));
      }
    }
  });

  test("Werte aus gespeicherten Daten", () => {
    for (const billing of [null, stored, { ...stored, payoutMethod: "paypal" as const, paypalEmail: "a@example.org" }]) {
      expect(app.toBillingValues(billing)).toEqual(web.toBillingValues(billing));
    }
  });

  test("Ändern: Land folgt dem Steuerstatus, Meldungen fallen weg", () => {
    for (const values of cases) for (const status of STATUSES) {
      expect(app.changeValue(values, "taxStatus", status)).toEqual(web.changeValue(values, "taxStatus", status));
    }
    expect(app.changeValue(cases[0], "country", "CH")).toEqual(web.changeValue(cases[0], "country", "CH"));
    const errors = web.checkBilling(cases[0], true)!;
    for (const field of [...web.visibleFields(cases[0]), "vatId", "noVatId", "consent"] as const) {
      expect(app.clearErrors(errors, field)).toEqual(web.clearErrors(errors, field));
    }
  });

  test("Antworten des Servers", () => {
    const field = { field: "iban", message: { de: "Zu oft geändert.", en: "Changed too many times." } };
    const refused = new ConvexError({ message: BILLING_CHANGED.de, messages: BILLING_CHANGED, fields: [] });
    const errors = [
      refused, new ConvexError("Profil fehlt."), new ConvexError({ message: field.message.de, fields: [field, { ...field, field: "paypalEmail" }, null] }),
      new Error("[Request ID: 1] Server Error"), "kaputt", undefined,
    ];
    const values = { ...cases[0], payoutMethod: "iban" as const };
    for (const error of errors) {
      expect(app.isChangedError(error)).toBe(web.isChangedError(error));
      for (const language of LANGUAGES) expect(app.serverErrors(error, values, language)).toEqual(web.serverErrors(error, values, language));
    }
    expect(app.isChangedError(refused)).toBe(true);
    for (const opened of [undefined, null, 5]) for (const current of [undefined, null, 4, 5, 6]) {
      expect(app.changedSince(opened, current)).toBe(web.changedSince(opened, current));
    }
  });

  test("Texte: Steuerstatus, Zustimmung, gekürzte Kontodaten", () => {
    expect(app.CONSENT_TEXT).toEqual(CONSENT_TEXT);
    for (const language of LANGUAGES) {
      expect(app.taxStatusOptions(language)).toEqual(web.taxStatusOptions(language));
      expect(app.maskedPayout(stored, language)).toBe(web.maskedPayout(stored, language));
    }
    for (const mail of ["lena@example.org", "kaputt", "@x.de"]) expect(app.maskEmail(mail)).toBe(web.maskEmail(mail));
  });
});

describe("Länder", () => {
  test("jeder Code hat in beiden Sprachen einen Namen, sonst keiner", () => {
    for (const language of LANGUAGES) {
      expect(Object.keys(COUNTRY_NAMES[language]).sort()).toEqual([...ISO_COUNTRIES].sort());
    }
  });
  test("Auswahl je Steuerstatus, DE, AT und CH nur auf Deutsch zuerst", () => {
    for (const status of STATUSES) for (const language of LANGUAGES) {
      // Namen und Reihenfolge der ganzen Liste. Das Web nimmt sie aus Intl: Schlägt das nach einem Update von Node fehl, countries.ts angleichen
      expect(app.countryOptions(status, language)).toEqual(web.countryOptions(status, language));
    }
  });
  test("Suche nach Name oder Code, ohne Rücksicht auf Akzente und Großschreibung", () => {
    const search = (text: string) => app.searchCountries(app.countryOptions("private", "de"), text).map((c) => c.code);
    expect(search("österr")).toEqual(["AT"]);
    expect(search(" Osterreich ")).toEqual(["AT"]);
    expect(search("elfenbein")).toEqual([]);
    expect(search("us")).toContain("US");
    expect(search("")).toHaveLength(ISO_COUNTRIES.length);
  });
});
