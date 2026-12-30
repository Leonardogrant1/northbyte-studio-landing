// Validierung der Rechnungsdaten von Affiliates.
// Reine Funktionen ohne Convex- und Node-Importe: Web und Mobile nutzen dieselbe Datei.
// Zahlungsdaten (IBAN, PayPal-Adresse, Kontoinhaber) dürfen nie in Meldungen oder Logs landen.

import { isMailAddress } from "./email";

export type TaxStatus = "regular" | "small_business" | "foreign_business" | "private";

export type BillingInput = {
  name: string;
  street: string;
  zip: string;
  city: string;
  country: string; // ISO-2
  taxStatus: TaxStatus;
  taxNumber?: string;
  vatId?: string;
  noVatId?: boolean;
  payoutMethod: "iban" | "paypal";
  accountHolder?: string;
  iban?: string;
  bic?: string;
  paypalEmail?: string;
  contactEmail?: string;
};

export type BillingError = { field: keyof BillingInput; message: { de: string; en: string } };

/** Ablehnung beim Speichern, wenn die Daten seit dem Öffnen des Formulars neu gespeichert wurden. */
export const BILLING_CHANGED = {
  de: "Die Daten wurden inzwischen geändert. Bitte lade sie neu.",
  en: "The data has been changed in the meantime. Please reload it.",
};

/** Eigenes Land des Ausstellers und Pflichtland für regular/small_business. */
export const GERMANY = "DE";

/** EU-Mitglieder als ISO-2. Griechenland ist GR, obwohl dessen USt-IdNr. mit EL beginnt. */
export const EU_COUNTRIES: readonly string[] = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
];

/** Alle ISO-3166-1-alpha-2-Codes, einzige Quelle für Validierung und Länderauswahl. */
export const ISO_COUNTRIES: readonly string[] = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX",
  "AZ", "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ",
  "BR", "BS", "BT", "BV", "BW", "BY", "BZ", "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK",
  "CL", "CM", "CN", "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ", "DE", "DJ", "DK", "DM",
  "DO", "DZ", "EC", "EE", "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR",
  "GA", "GB", "GD", "GE", "GF", "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS",
  "GT", "GU", "GW", "GY", "HK", "HM", "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN",
  "IO", "IQ", "IR", "IS", "IT", "JE", "JM", "JO", "JP", "KE", "KG", "KH", "KI", "KM", "KN",
  "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV",
  "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MP", "MQ",
  "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ", "NA", "NC", "NE", "NF", "NG", "NI",
  "NL", "NO", "NP", "NR", "NU", "NZ", "OM", "PA", "PE", "PF", "PG", "PH", "PK", "PL", "PM",
  "PN", "PR", "PS", "PT", "PW", "PY", "QA", "RE", "RO", "RS", "RU", "RW", "SA", "SB", "SC",
  "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS", "ST", "SV",
  "SX", "SY", "SZ", "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO", "TR",
  "TT", "TV", "TW", "TZ", "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI",
  "VN", "VU", "WF", "WS", "YE", "YT", "ZA", "ZM", "ZW",
];

export function isEuCountry(country: string): boolean {
  return EU_COUNTRIES.includes(country);
}

// IBAN-Längen je Land (SEPA-Raum plus gängige weitere Länder)
const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20,
  ES: 24, FI: 18, FR: 27, GB: 22, GI: 23, GR: 27, HR: 21, HU: 28, IE: 22, IS: 26,
  IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28,
  PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27, VA: 22, TR: 26, AE: 23, SA: 24,
};

/** Prüft Länge pro Land und die Mod-97-Prüfsumme. Erwartet beliebige Schreibweise. */
export function isValidIban(raw: string): boolean {
  const iban = (raw ?? "").replace(/[\s-]+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return false;
  if (IBAN_LENGTHS[iban.slice(0, 2)] !== iban.length) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  // Buchstaben zu Zahlen (A=10 ...), Rest stückweise bilden, um große Zahlen zu vermeiden
  let rest = 0;
  for (const ch of rearranged) {
    const digits = ch >= "A" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

// Nur das Format: zwei Buchstaben (EL für Griechenland) plus 2 bis 12 Zeichen
const VAT_ID_FORMAT = /^[A-Z]{2}[A-Z0-9]{2,12}$/;
// Außerhalb der EU sieht die Nummer je Land anders aus, z.B. CHE-123.456.789
const OTHER_VAT_ID_FORMAT = /^(?=.*\d)[A-Z0-9.-]{5,25}$/;
const GERMAN_VAT_ID_FORMAT = /^DE\d{9}$/;
const BIC_FORMAT = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

/** Format der USt-IdNr. (ohne Leerzeichen, groß geschrieben); keine Länderprüfung. */
export function isValidVatIdFormat(vatId: string): boolean {
  return VAT_ID_FORMAT.test(vatId.replace(/\s+/g, "").toUpperCase());
}

function clean(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

function compact(v: string | undefined, extra = /\s+/g): string | undefined {
  const t = v?.replace(extra, "").toUpperCase();
  return t ? t : undefined;
}

/**
 * Trimmt alle Felder; IBAN und USt-IdNr. ohne Leerzeichen (IBAN auch ohne Bindestriche) und groß.
 * Leere optionale Felder entfallen, ebenso Felder, die zum Zahlungsweg oder Steuerstatus nicht passen.
 * Fehlende Pflichtwerte (zur Laufzeit undefined) werden zu leeren Strings und später zu Fehlern.
 */
export function normalizeBilling(input: BillingInput): BillingInput {
  const country = (input.country ?? "").trim().toUpperCase();
  const isIban = input.payoutMethod === "iban";
  const isPaypal = input.payoutMethod === "paypal";
  const isPrivate = input.taxStatus === "private";
  const vatId = isPrivate ? undefined : compact(input.vatId);
  const noVatId =
    input.taxStatus === "foreign_business" && isEuCountry(country) && !vatId && input.noVatId === true
      ? true
      : undefined;
  return {
    name: (input.name ?? "").trim(),
    street: (input.street ?? "").trim(),
    zip: (input.zip ?? "").trim(),
    city: (input.city ?? "").trim(),
    country,
    taxStatus: input.taxStatus,
    taxNumber: isPrivate ? undefined : clean(input.taxNumber),
    vatId,
    noVatId,
    payoutMethod: input.payoutMethod,
    accountHolder: isIban ? clean(input.accountHolder) : undefined,
    iban: isIban ? compact(input.iban, /[\s-]+/g) : undefined,
    bic: isIban ? compact(input.bic) : undefined,
    paypalEmail: isPaypal ? clean(input.paypalEmail) : undefined,
    contactEmail: clean(input.contactEmail),
  };
}

const req = (field: keyof BillingInput, de: string, en: string): BillingError => ({
  field,
  message: { de, en },
});

/** Liefert alle Fehler. Meldungen enthalten bewusst nie die eingegebenen Werte. */
export function validateBilling(raw: BillingInput): BillingError[] {
  const i = normalizeBilling(raw);
  const errors: BillingError[] = [];

  if (!i.name) errors.push(req("name", "Name oder Firma fehlt.", "Name or company is missing."));
  if (!i.street) errors.push(req("street", "Straße fehlt.", "Street is missing."));
  if (!i.zip) errors.push(req("zip", "Postleitzahl fehlt.", "Postal code is missing."));
  if (!i.city) errors.push(req("city", "Ort fehlt.", "City is missing."));
  const countryOk = ISO_COUNTRIES.includes(i.country);
  if (!countryOk) {
    errors.push(req("country", "Land fehlt oder ist unbekannt.", "Country is missing or unknown."));
  }
  if (!["regular", "small_business", "foreign_business", "private"].includes(i.taxStatus as string)) {
    errors.push(req("taxStatus", "Steuerstatus fehlt.", "Tax status is missing."));
  }

  if (i.taxStatus === "regular" || i.taxStatus === "small_business") {
    if (countryOk && i.country !== GERMANY) {
      errors.push(req("country", "Für diesen Steuerstatus ist nur Deutschland möglich.", "This tax status requires Germany."));
    }
    if (!i.taxNumber && !i.vatId) {
      errors.push(req("taxNumber", "Steuernummer oder USt-IdNr. fehlt.", "Tax number or VAT ID is missing."));
    }
  }

  if (i.taxStatus === "foreign_business") {
    if (countryOk && i.country === GERMANY) {
      errors.push(req("country", "Ausländisches Unternehmen: Land darf nicht Deutschland sein.", "Foreign business: country must not be Germany."));
    }
    if (countryOk && isEuCountry(i.country) && !i.vatId && !i.noVatId) {
      errors.push(req("vatId", "USt-IdNr. fehlt (oder „habe keine“ angeben).", "VAT ID is missing (or state that you have none)."));
    }
  }

  if (i.vatId && (i.taxStatus === "regular" || i.taxStatus === "small_business")) {
    // Sonst gälte nach einem Wechsel ins Inland die ausländische Nummer weiter
    if (!GERMAN_VAT_ID_FORMAT.test(i.vatId)) {
      errors.push(req("vatId", "Eine deutsche USt-IdNr. besteht aus DE und neun Ziffern.", "A German VAT ID consists of DE and nine digits."));
    }
  } else if (i.vatId && !(countryOk && !isEuCountry(i.country) ? OTHER_VAT_ID_FORMAT.test(i.vatId) : isValidVatIdFormat(i.vatId))) {
    errors.push(req("vatId", "Das Format der USt-IdNr. ist ungültig.", "The VAT ID format is invalid."));
  }

  if (i.payoutMethod === "iban") {
    if (!i.accountHolder) errors.push(req("accountHolder", "Kontoinhaber fehlt.", "Account holder is missing."));
    if (!i.iban || !isValidIban(i.iban)) {
      errors.push(req("iban", "Die IBAN ist ungültig.", "The IBAN is invalid."));
    }
    if (i.bic && !BIC_FORMAT.test(i.bic)) {
      errors.push(req("bic", "Die BIC ist ungültig.", "The BIC is invalid."));
    }
  } else if (i.payoutMethod === "paypal") {
    if (!i.paypalEmail || !isMailAddress(i.paypalEmail)) {
      errors.push(req("paypalEmail", "Die PayPal-E-Mail ist ungültig.", "The PayPal email is invalid."));
    }
  } else {
    errors.push(req("payoutMethod", "Zahlungsweg fehlt.", "Payout method is missing."));
  }

  if (i.contactEmail && !isMailAddress(i.contactEmail)) {
    errors.push(req("contactEmail", "Die Kontakt-E-Mail ist ungültig.", "The contact email is invalid."));
  }

  return errors;
}
