// Steuertabelle für Gutschriften und Provisionsabrechnungen.
// Reine Funktion; kein Convex-Zugriff. Ohne passende Regel bleibt die Abrechnung Entwurf.
import { GERMANY, ISO_COUNTRIES, isEuCountry, isValidVatIdFormat, type TaxStatus } from "../affiliate_billing/validate";

export type { TaxStatus };

export type TaxResult =
  | { ok: true; documentType: "credit_note" | "commission_statement"; vatRate: number; noteKey: string }
  | { ok: false; reason: "issuer_rule_missing" | "eu_without_vat_id" | "invalid_country" };

// Alle Hinweistexte: vor dem ersten Lauf vom Steuerberater zu bestätigen.
export const TAX_NOTES: Record<string, { de: string; en: string }> = {
  regular: {
    de: "Gutschrift im Gutschriftverfahren gemäß § 14 Abs. 2 Satz 2 UStG. Umsatzsteuer wird gesondert ausgewiesen.",
    en: "Self-billing credit note pursuant to Section 14(2) sentence 2 UStG. VAT is shown separately.",
  },
  small_business: {
    de: "Gutschrift im Gutschriftverfahren. Kein Ausweis von Umsatzsteuer aufgrund der Kleinunternehmerregelung gemäß § 19 UStG.",
    en: "Self-billing credit note. No VAT is shown due to the small business exemption under Section 19 UStG.",
  },
  reverse_charge_eu: {
    de: "Gutschrift im Gutschriftverfahren. Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge).",
    en: "Self-billing credit note. Reverse charge: the recipient of the service is liable for the VAT.",
  },
  third_country: {
    de: "Gutschrift im Gutschriftverfahren. Leistung an einen Unternehmer im Drittland; in Deutschland nicht steuerbar.",
    en: "Self-billing credit note. Service to a business outside the EU; not subject to German VAT.",
  },
  private: {
    // Bewusst neutral, ohne rechtliche Aussage
    de: "Provisionsabrechnung. Es wird keine Umsatzsteuer ausgewiesen.",
    en: "Commission statement. No VAT is shown.",
  },
};

/** Regel für Aussteller DE; andere Aussteller haben noch keine Regel. */
export function resolveTax(
  issuerCountry: string,
  a: { taxStatus: TaxStatus; country: string; vatId?: string },
): TaxResult {
  if (issuerCountry !== GERMANY) return { ok: false, reason: "issuer_rule_missing" };

  // Eigene Normalisierung: das Ergebnis landet auf unveränderlichen Dokumenten
  const country = (a.country ?? "").trim().toUpperCase();
  const vatId = (a.vatId ?? "").replace(/\s+/g, "").toUpperCase();
  if (!ISO_COUNTRIES.includes(country)) return { ok: false, reason: "invalid_country" };

  switch (a.taxStatus) {
    case "regular":
      if (country !== GERMANY) return { ok: false, reason: "invalid_country" };
      return { ok: true, documentType: "credit_note", vatRate: 0.19, noteKey: "regular" };
    case "small_business":
      if (country !== GERMANY) return { ok: false, reason: "invalid_country" };
      return { ok: true, documentType: "credit_note", vatRate: 0, noteKey: "small_business" };
    case "private":
      return { ok: true, documentType: "commission_statement", vatRate: 0, noteKey: "private" };
    case "foreign_business":
      if (country === GERMANY) return { ok: false, reason: "invalid_country" };
      if (isEuCountry(country)) {
        if (!isValidVatIdFormat(vatId)) return { ok: false, reason: "eu_without_vat_id" };
        return { ok: true, documentType: "credit_note", vatRate: 0, noteKey: "reverse_charge_eu" };
      }
      return { ok: true, documentType: "credit_note", vatRate: 0, noteKey: "third_country" };
    default:
      return { ok: false, reason: "issuer_rule_missing" };
  }
}
