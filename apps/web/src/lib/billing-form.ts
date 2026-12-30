// Logik des Formulars für Abrechnungsdaten, ohne React und ohne Convex-Server-Code.
// Geprüft wird mit derselben validateBilling wie im Backend.
import {
    BILLING_CHANGED, GERMANY, ISO_COUNTRIES, isEuCountry, validateBilling, type BillingInput, type TaxStatus,
} from "@repo/backend/convex/affiliate_billing/validate";
import { convexErrorText } from "./convex/error-text";
import { translate, type Language } from "./i18n";

type BillingFields = Required<Omit<BillingInput, "taxStatus">> & { taxStatus: TaxStatus | "" };
export type BillingField = keyof BillingFields;
/**
 * Alles, was im Formular steht, auch gerade verborgene Eingaben. Gesendet wird nur `toBillingInput`.
 * `chosenCountry` ist das zuletzt selbst gewählte Land, während `country` auch vom Steuerstatus kommen kann.
 */
export type BillingValues = BillingFields & { chosenCountry: string };
export type BillingErrors = {
    /** Meldung für das ganze Formular. */
    message: string | null;
    fields: Partial<Record<BillingField | "consent", string>>;
    /** Erstes fehlerhaftes Feld, nur direkt nach dem Absenden gesetzt. */
    focus?: BillingField | "consent";
};

export const NO_ERRORS: BillingErrors = { message: null, fields: {} };

/** Beschreibt nur, wen die Auswahl meint, und berät nicht. Neutral formuliert, weil Admins das Formular mitnutzen. */
export function taxStatusOptions(language: Language = "de"): { value: TaxStatus; label: string; description: string }[] {
    const t = translate(language);
    return [
        {
            value: "regular",
            label: t("Unternehmen mit Umsatzsteuer", "Business charging VAT (Umsatzsteuer)"),
            description: t("Selbstständig oder Firma in Deutschland, die Umsatzsteuer berechnet.", "Self-employed or a company in Germany that charges VAT."),
        },
        {
            value: "small_business",
            label: t("Kleinunternehmer", "Small business (Kleinunternehmer, § 19 UStG)"),
            description: t("Selbstständig oder Firma in Deutschland, die nach § 19 UStG keine Umsatzsteuer berechnet.", "Self-employed or a company in Germany that is exempt from charging VAT."),
        },
        {
            value: "foreign_business",
            label: t("Unternehmen im Ausland", "Business outside Germany"),
            description: t("Selbstständig oder Firma mit Sitz außerhalb von Deutschland.", "Self-employed or a company based outside Germany."),
        },
        {
            value: "private",
            label: t("Privatperson", "Private individual"),
            description: t("Kein Unternehmen und keine angemeldete Selbstständigkeit.", "No business and not registered as self-employed."),
        },
    ];
}

export const taxStatusLabel = (status: TaxStatus, language: Language = "de") =>
    taxStatusOptions(language).find((o) => o.value === status)?.label ?? status;

/** Gespeicherte Daten oder ein leeres Formular; die IBAN in Vierergruppen. */
export function toBillingValues(billing: BillingInput | null): BillingValues {
    return {
        name: billing?.name ?? "",
        street: billing?.street ?? "",
        zip: billing?.zip ?? "",
        city: billing?.city ?? "",
        country: billing?.country ?? "",
        chosenCountry: billing?.country ?? "",
        taxStatus: billing?.taxStatus ?? "",
        taxNumber: billing?.taxNumber ?? "",
        vatId: billing?.vatId ?? "",
        noVatId: billing?.noVatId ?? false,
        payoutMethod: billing?.payoutMethod ?? "iban",
        accountHolder: billing?.accountHolder ?? "",
        iban: (billing?.iban ?? "").replace(/(.{4})(?=.)/g, "$1 "),
        bic: billing?.bic ?? "",
        paypalEmail: billing?.paypalEmail ?? "",
        contactEmail: billing?.contactEmail ?? "",
    };
}

/** Sichtbare Felder in der Reihenfolge des Formulars. */
export function visibleFields({ taxStatus, country, noVatId, payoutMethod }: BillingValues): BillingField[] {
    const tax: BillingField[] =
        taxStatus === "regular" || taxStatus === "small_business"
            ? ["taxNumber", "vatId"]
            : taxStatus === "foreign_business" && country
              ? isEuCountry(country) ? [...(noVatId ? [] : ["vatId" as const]), "noVatId", "taxNumber"] : ["vatId", "taxNumber"]
              : [];
    const payout: BillingField[] = payoutMethod === "iban" ? ["accountHolder", "iban", "bic"] : ["paypalEmail"];
    return ["taxStatus", "name", "street", "zip", "city", "country", ...tax, "payoutMethod", ...payout, "contactEmail"];
}

/** Nur sichtbare Felder. Pflichtfelder sind immer dabei, leere freiwillige entfallen. */
export function toBillingInput(values: BillingValues): BillingInput {
    const visible = new Set(visibleFields(values));
    const optional = (field: "taxNumber" | "vatId" | "accountHolder" | "iban" | "bic" | "paypalEmail" | "contactEmail") => {
        const value = values[field].trim();
        return visible.has(field) && value ? { [field]: value } : {};
    };
    return {
        name: values.name.trim(),
        street: values.street.trim(),
        zip: values.zip.trim(),
        city: values.city.trim(),
        country: values.country,
        // Ohne Auswahl meldet validateBilling den Fehler, gesendet wird dann nichts
        taxStatus: values.taxStatus as TaxStatus,
        payoutMethod: values.payoutMethod,
        ...optional("taxNumber"),
        ...optional("vatId"),
        ...(visible.has("noVatId") && values.noVatId ? { noVatId: true } : {}),
        ...optional("accountHolder"),
        ...optional("iban"),
        ...optional("bic"),
        ...optional("paypalEmail"),
        ...optional("contactEmail"),
    };
}

/** Länder, die zum Steuerstatus passen: im Inland nur Deutschland, „Ausland“ alle anderen. */
export function countriesFor(taxStatus: BillingValues["taxStatus"]): readonly string[] {
    if (taxStatus === "regular" || taxStatus === "small_business") return [GERMANY];
    if (taxStatus === "foreign_business") return ISO_COUNTRIES.filter((c) => c !== GERMANY);
    return ISO_COUNTRIES;
}

const COUNTRY_FIRST = ["DE", "AT", "CH"];
const countryNames: Partial<Record<Language, Intl.DisplayNames>> = {};
export const countryName = (code: string, language: Language = "de") =>
    (countryNames[language] ??= new Intl.DisplayNames([language], { type: "region" })).of(code) ?? code;

/** Auswahlliste mit Namen in der Sprache, alphabetisch; auf Deutsch stehen DE, AT und CH zuerst. */
export function countryOptions(taxStatus: BillingValues["taxStatus"], language: Language = "de"): { code: string; name: string }[] {
    const rank = (code: string) => (language === "de" && COUNTRY_FIRST.includes(code) ? COUNTRY_FIRST.indexOf(code) : COUNTRY_FIRST.length);
    return countriesFor(taxStatus)
        .map((code) => ({ code, name: countryName(code, language) }))
        .sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name, language));
}

/** Setzt ein Feld. Beim Wechsel des Steuerstatus gilt wieder das selbst gewählte Land; passt es nicht, wird es angepasst oder geleert. */
export function changeValue<K extends BillingField>(values: BillingValues, field: K, value: BillingValues[K]): BillingValues {
    const next = { ...values, [field]: value };
    if (field === "country") next.chosenCountry = next.country;
    if (field === "taxStatus") {
        const allowed = countriesFor(next.taxStatus);
        next.country = allowed.includes(next.chosenCountry) ? next.chosenCountry : allowed.length === 1 ? allowed[0] : "";
    }
    return next;
}

// Eine Änderung hier kann auch die Meldung an anderen Feldern erledigen
const RELATED: Partial<Record<BillingField, BillingField[]>> = {
    taxStatus: ["country", "taxNumber", "vatId"],
    country: ["vatId"],
    vatId: ["taxNumber"],
    noVatId: ["vatId"],
    payoutMethod: ["accountHolder", "iban", "bic", "paypalEmail"],
};

/** Fehler nach einer Änderung: Meldungen an diesem und abhängigen Feldern entfallen, der Rest bleibt. */
export function clearErrors(errors: BillingErrors, field: BillingField | "consent"): BillingErrors {
    const fields = { ...errors.fields };
    delete fields[field];
    if (field !== "consent") for (const other of RELATED[field] ?? []) delete fields[other];
    return { message: Object.keys(fields).length > 0 ? errors.message : null, fields };
}

function withFocus(message: string, fields: BillingErrors["fields"], values: BillingValues): BillingErrors {
    return { message, fields, focus: [...visibleFields(values), "consent" as const].find((f) => fields[f]) };
}

/** Prüft vor dem Senden; null, wenn alles passt. */
export function checkBilling(values: BillingValues, consentMissing: boolean, language: Language = "de"): BillingErrors | null {
    const t = translate(language);
    const fields: BillingErrors["fields"] = {};
    for (const { field, message } of validateBilling(toBillingInput(values))) fields[field] ??= message[language];
    if (consentMissing) fields.consent = t("Bitte stimme zu, damit wir dir Gutschriften ausstellen können.", "Please agree so that we can issue self-billing credit notes for you.");
    if (Object.keys(fields).length === 0) return null;
    return withFocus(t("Bitte prüfe die markierten Felder.", "Please check the highlighted fields."), fields, values);
}

/** Gibt es einen neueren Stand (updatedAt) als beim Öffnen? null: keine Daten; ohne Angabe wird nicht geprüft. */
export function changedSince(opened: number | null | undefined, current: number | null | undefined): boolean {
    return opened !== undefined && current !== undefined && (current ?? 0) > (opened ?? 0);
}

/** Hat der Server abgelehnt, weil die Daten inzwischen neu gespeichert wurden? */
export const isChangedError = (err: unknown) => convexErrorText(err) === BILLING_CHANGED.de;

/** Meldungen des Servers: sein Text für das Formular, dazu die Fehler an sichtbaren Feldern. Ohne Text in der Sprache ein allgemeiner. */
export function serverErrors(err: unknown, values: BillingValues, language: Language = "de"): BillingErrors {
    const message = convexErrorText(err, language);
    if (message === null) {
        const failed = translate(language)(
            "Speichern hat nicht geklappt. Deine Eingaben sind noch da, bitte versuche es noch einmal.",
            "Could not save. Your input is still here, please try again.",
        );
        return { message: failed, fields: {} };
    }
    const list = (err as { data: { fields?: unknown } }).data.fields;
    const visible = new Set<string>(visibleFields(values));
    const fields: BillingErrors["fields"] = {};
    for (const entry of Array.isArray(list) ? list : []) {
        const text: unknown = entry?.message?.[language];
        if (visible.has(entry?.field) && typeof text === "string") fields[entry.field as BillingField] ??= text;
    }
    return withFocus(message, fields, values);
}

/** lena@example.org -> l•••@example.org */
export function maskEmail(email: string): string {
    const at = email.lastIndexOf("@");
    return at > 0 ? `${[...email][0]}•••${email.slice(at)}` : "•••";
}

/** Auszahlungsweg ohne vollständige Kontodaten. */
export function maskedPayout({ payoutMethod, iban, paypalEmail }: BillingInput, language: Language = "de"): string {
    return payoutMethod === "iban" ? `IBAN ${translate(language)("endet auf", "ending in")} ${(iban ?? "").slice(-4)}` : `PayPal ${maskEmail(paypalEmail ?? "")}`;
}
