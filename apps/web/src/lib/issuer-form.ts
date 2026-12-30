// Logik des Formulars für Aussteller. Die verbindliche Prüfung ist saveIssuer im Backend.
import { GERMANY, ISO_COUNTRIES, isValidVatIdFormat } from "@repo/backend/convex/affiliate_billing/validate";
import { berlinMonth, monthStartMs, START_MS } from "@repo/backend/convex/affiliate_statements/period";
import { convexErrorText } from "./convex/error-text";
import { formatDay } from "./statements";

export interface IssuerInput {
    name: string;
    street: string;
    zip: string;
    city: string;
    country: string;
    taxNumber?: string;
    vatId?: string;
    numberPrefix: string;
    validFromMs: number;
}
export type IssuerValues = Required<IssuerInput>;
export type IssuerField = keyof IssuerValues;
export type IssuerErrors = { message: string | null; fields: Partial<Record<IssuerField, string>>; focus?: IssuerField };

/** Reihenfolge im Formular, für den Fokus auf dem ersten Fehler. */
const FIELDS: IssuerField[] = ["name", "street", "zip", "city", "country", "taxNumber", "vatId", "numberPrefix", "validFromMs"];

const monthAfter = (ms: number, months: number) => {
    const { year, month } = berlinMonth(ms);
    return monthStartMs(year, month + months);
};

/** Gespeicherte Werte oder Vorschläge: der erste Aussteller ab dem ersten Abrechnungsmonat, jeder weitere ab dem nächsten Monat. */
export function toIssuerValues(issuer: IssuerInput | null, { isFirst, now }: { isFirst: boolean; now: number }): IssuerValues {
    const { name = "", street = "", zip = "", city = "", country = GERMANY, taxNumber = "", vatId = "" } = issuer ?? {};
    return {
        name, street, zip, city, country, taxNumber, vatId,
        numberPrefix: issuer?.numberPrefix ?? (isFirst ? "GS" : ""),
        validFromMs: issuer?.validFromMs ?? (isFirst ? START_MS : Math.max(monthAfter(now, 1), monthAfter(START_MS, 1))),
    };
}

/** Auswahl für „gültig ab“: ab dem ersten Abrechnungsmonat bis zwei Jahre voraus, dazu der gespeicherte Wert. */
export function startOptions(now: number, current: number): { ms: number; label: string }[] {
    const all = new Set([current]);
    const end = monthAfter(Math.max(now, START_MS), 24);
    for (let i = 0, ms = START_MS; ms <= end; ms = monthAfter(START_MS, ++i)) all.add(ms);
    return [...all].sort((a, b) => a - b).map((ms) => ({ ms, label: formatDay(ms) }));
}

const PREFIXES = ["GS", "NB", "AB", "RE", "GU"];

/** Beispiel für die erste Nummer: mit dem eingegebenen Präfix, sonst mit einem, das noch frei ist. */
export function numberExample(typed: string, taken: readonly string[], now: number): string {
    const prefix = typed.trim().toUpperCase();
    const usable = /^[A-Z]{2,5}$/.test(prefix) && !taken.includes(prefix);
    const shown = usable ? prefix : (PREFIXES.find((p) => !taken.includes(p)) ?? "XYZ");
    return `${shown}-${berlinMonth(Math.max(now, START_MS)).year}-0001`;
}

/** Was zu den Eingaben zu wissen ist, aber das Speichern nicht verhindert. */
export function issuerHints({ country, validFromMs }: Pick<IssuerValues, "country" | "validFromMs">, { isFirst }: { isFirst: boolean }) {
    const hints: { city?: string; tax?: string; start?: string } = {};
    if (country === "US") hints.city = "Mit Bundesstaat, zum Beispiel „Wilmington, DE“.";
    if (country !== GERMANY) {
        hints.tax = "Für Aussteller außerhalb Deutschlands gibt es noch keine Steuerregel. Ihre Abrechnungen bleiben Entwürfe, bis die Regel eingerichtet ist.";
    }
    if (isFirst && validFromMs > START_MS) {
        hints.start = `Zahlungen vor dem ${formatDay(validFromMs)} bleiben Entwürfe. Der erste Aussteller sollte ab dem ${formatDay(START_MS)} gelten.`;
    }
    return hints;
}

export function toIssuerInput(values: IssuerValues): IssuerInput {
    const taxNumber = values.taxNumber.trim();
    const vatId = values.vatId.trim();
    return {
        name: values.name.trim(),
        street: values.street.trim(),
        zip: values.zip.trim(),
        city: values.city.trim(),
        country: values.country,
        ...(taxNumber ? { taxNumber } : {}),
        ...(vatId ? { vatId } : {}),
        numberPrefix: values.numberPrefix.trim().toUpperCase(),
        validFromMs: values.validFromMs,
    };
}

const withFocus = (message: string, fields: IssuerErrors["fields"]): IssuerErrors => ({ message, fields, focus: FIELDS.find((f) => fields[f]) });

/** Prüft vor dem Senden, was ohne die anderen Aussteller prüfbar ist; null, wenn alles passt. */
export function checkIssuer(values: IssuerValues): IssuerErrors | null {
    const input = toIssuerInput(values);
    const fields: IssuerErrors["fields"] = {};
    if (!input.name) fields.name = "Name oder Firma fehlt.";
    if (!input.street) fields.street = "Straße fehlt.";
    if (!input.zip) fields.zip = "Postleitzahl fehlt.";
    if (!input.city) fields.city = "Ort fehlt.";
    if (!ISO_COUNTRIES.includes(input.country)) fields.country = "Land fehlt.";
    if (input.country === GERMANY && !input.taxNumber && !input.vatId) fields.taxNumber = "Steuernummer oder USt-IdNr. fehlt.";
    if (input.vatId && !isValidVatIdFormat(input.vatId)) fields.vatId = "Das Format der USt-IdNr. ist ungültig.";
    if (!/^[A-Z]{2,5}$/.test(input.numberPrefix)) fields.numberPrefix = "Das Präfix muss aus 2 bis 5 Buchstaben bestehen.";
    return Object.keys(fields).length === 0 ? null : withFocus("Bitte prüf die markierten Felder.", fields);
}

/** Meldungen von saveIssuer: sein Text für das Formular, dazu die Fehler an den Feldern. */
export function issuerErrors(err: unknown): IssuerErrors {
    const message = convexErrorText(err);
    if (message === null) return { message: "Speichern hat nicht geklappt. Deine Eingaben sind noch da, bitte versuch es noch einmal.", fields: {} };
    const list = (err as { data: { fields?: unknown } }).data.fields;
    const fields: IssuerErrors["fields"] = {};
    for (const entry of Array.isArray(list) ? list : []) {
        const text: unknown = entry?.message?.de;
        if (FIELDS.includes(entry?.field) && typeof text === "string") fields[entry.field as IssuerField] ??= text;
    }
    return withFocus(message, fields);
}
