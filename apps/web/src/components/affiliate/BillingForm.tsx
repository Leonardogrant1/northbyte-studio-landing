"use client";

import { useEffect, useId, useMemo, useRef, type HTMLInputTypeAttribute, type ReactNode } from "react";
import { Check, CircleAlert } from "lucide-react";
import {
    countryOptions, taxStatusOptions, visibleFields, type BillingErrors, type BillingField, type BillingValues,
} from "@/lib/billing-form";
import { translate, type Language } from "@/lib/i18n";
import { formatDay } from "@/lib/statements";

export const CONSENT_TEXT = {
    de: "Ich bin einverstanden, dass NorthByte Studio die Abrechnungen über meine Provisionen als Gutschrift ausstellt.",
    en: "I agree that NorthByte Studio issues self-billing credit notes (Gutschriften) for my commissions on my behalf.",
};

/** Zustimmung zum Gutschriftverfahren: selbst erteilen, als Admin mit Notiz eintragen, oder schon vorhanden. */
export type BillingConsent =
    | { kind: "checkbox"; checked: boolean; onChange: (checked: boolean) => void }
    | { kind: "note"; value: string; onChange: (value: string) => void }
    | { kind: "given"; at: number; note?: string };

interface BillingFormProps {
    values: BillingValues;
    onChange: <K extends BillingField>(field: K, value: BillingValues[K]) => void;
    errors: BillingErrors;
    saving: boolean;
    onSubmit: () => void;
    consent: BillingConsent;
    onCancel?: () => void;
    /** Jemand anderes hat inzwischen gespeichert (useBillingForm). Speichern ist gesperrt, bis neu geladen wurde. */
    conflict?: { message: string; onReload: () => void } | null;
    offline?: boolean;
    /** Für Admins aus, sonst schlägt der Browser deren eigene Adresse vor. */
    autofill?: boolean;
    language?: Language;
}

type TextField = Exclude<BillingField, "taxStatus" | "country" | "noVatId" | "payoutMethod">;

const INPUT =
    "w-full scroll-mt-32 rounded-xl border bg-surface2 px-4 py-3 text-primary transition-all focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent group-aria-busy:opacity-50";
const border = (error?: string) => (error ? "border-red-400" : "border-border");

/** Abrechnungsdaten eines Affiliates. Reine Anzeige: Zustand und Speichern kommen vom Aufrufer (useBillingForm). */
export function BillingForm({
    values, onChange: change, errors, saving, onSubmit, consent, onCancel, conflict, offline = false, autofill = true, language = "de",
}: BillingFormProps) {
    const t = translate(language);
    const id = useId();
    const form = useRef<HTMLFormElement>(null);
    const visible = useMemo(() => new Set(visibleFields(values)), [values]);
    const countries = useMemo(() => countryOptions(values.taxStatus, language), [values.taxStatus, language]);

    // `focus` ist nur direkt nach dem Absenden oder Neuladen gesetzt, beim Tippen springt also nichts
    useEffect(() => {
        if (!errors.focus) return;
        const field = `[name="${errors.focus}"]`;
        (form.current?.querySelector<HTMLElement>(`${field}:checked`) ?? form.current?.querySelector<HTMLElement>(field))?.focus();
    }, [errors]);

    // Während des Speicherns gesperrt, aber nicht `disabled`: Sonst verlöre das bediente Element den Fokus
    const onChange: BillingFormProps["onChange"] = (field, value) => {
        if (!saving) change(field, value);
    };
    const blocked = saving || offline || !!conflict;

    const described = (field: BillingField | "consent", hint?: ReactNode) =>
        [errors.fields[field] && `${id}-${field}-error`, hint && `${id}-${field}-hint`].filter(Boolean).join(" ") || undefined;

    const text = (
        field: TextField,
        label: string,
        opts: { type?: HTMLInputTypeAttribute; autoComplete?: string; hint?: string; optional?: boolean; code?: boolean; className?: string } = {},
    ) =>
        visible.has(field) && (
            <Field id={`${id}-${field}`} label={label} optional={opts.optional && t("freiwillig", "optional")} hint={opts.hint} error={errors.fields[field]} className={opts.className}>
                <input
                    id={`${id}-${field}`}
                    name={field}
                    type={opts.type ?? "text"}
                    value={values[field]}
                    onChange={(e) => onChange(field, e.target.value)}
                    autoComplete={(autofill && opts.autoComplete) || "off"}
                    {...(opts.code ? { autoCapitalize: "characters", autoCorrect: "off", spellCheck: false } : {})}
                    aria-required={!opts.optional}
                    aria-invalid={errors.fields[field] ? true : undefined}
                    aria-describedby={described(field, opts.hint)}
                    className={`${INPUT} ${border(errors.fields[field])}`}
                />
            </Field>
        );

    const domestic = values.taxStatus === "regular" || values.taxStatus === "small_business";
    // Im Inland mit deutschem Begriff, weil es genau diese Nummern sein müssen
    const taxNumber = text("taxNumber", t("Steuernummer", domestic ? "Tax number (Steuernummer)" : "Tax number"), { optional: !domestic });

    return (
        <form
            ref={form}
            noValidate
            onSubmit={(e) => {
                e.preventDefault();
                if (!blocked) onSubmit();
            }}
        >
            <div aria-busy={saving} className="group min-w-0 space-y-8">
                <fieldset className="min-w-0 space-y-3" aria-describedby={described("taxStatus")}>
                    <legend className="font-semibold">{t("Steuerstatus", "Tax status")}</legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                        {taxStatusOptions(language).map((option) => (
                            <Choice
                                key={option.value}
                                name="taxStatus"
                                label={option.label}
                                description={option.description}
                                checked={values.taxStatus === option.value}
                                onSelect={() => onChange("taxStatus", option.value)}
                                invalid={!!errors.fields.taxStatus}
                            />
                        ))}
                    </div>
                    <FieldError id={`${id}-taxStatus-error`}>{errors.fields.taxStatus}</FieldError>
                    <p className="text-sm text-secondary">
                        {t("Unsicher? Das Finanzamt oder eine Steuerberatung kann helfen.", "Not sure? Your tax office or a tax adviser can help.")}
                    </p>
                </fieldset>

                <fieldset className="grid min-w-0 gap-4 sm:grid-cols-6">
                    <legend className="mb-3 font-semibold">{t("Name und Adresse", "Name and address")}</legend>
                    {text("name", values.taxStatus === "private" ? t("Vor- und Nachname", "First and last name") : t("Name oder Firma", "Name or company"), { autoComplete: "name", className: "sm:col-span-6" })}
                    {text("street", t("Straße und Hausnummer", "Street and number"), { autoComplete: "address-line1", className: "sm:col-span-6" })}
                    {text("zip", t("Postleitzahl", "Postal code"), { autoComplete: "postal-code", className: "sm:col-span-2" })}
                    {text("city", t("Ort", "City"), { autoComplete: "address-level2", className: "sm:col-span-4" })}
                    <Field
                        id={`${id}-country`}
                        label={t("Land", "Country")}
                        hint={domestic ? t("Bei diesem Steuerstatus ist nur Deutschland möglich.", "Only Germany is possible with this tax status.") : undefined}
                        error={errors.fields.country}
                        className="sm:col-span-6"
                    >
                        <select
                            id={`${id}-country`}
                            name="country"
                            value={values.country}
                            onChange={(e) => onChange("country", e.target.value)}
                            autoComplete={autofill ? "country" : "off"}
                            aria-required
                            aria-invalid={errors.fields.country ? true : undefined}
                            aria-describedby={described("country", domestic)}
                            className={`${INPUT} ${border(errors.fields.country)}`}
                        >
                            {!domestic && <option value="">{t("Bitte wählen", "Please select")}</option>}
                            {countries.map(({ code, name }) => (
                                <option key={code} value={code}>{name}</option>
                            ))}
                        </select>
                    </Field>
                </fieldset>

                {visible.has("taxNumber") && (
                    <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2">
                        <legend className="mb-3 font-semibold">{t("Steuernummern", "Tax numbers")}</legend>
                        {domestic && <p className="text-sm text-secondary sm:col-span-2">{t("Eine der beiden Nummern reicht.", "One of the two numbers is enough.")}</p>}
                        {domestic && taxNumber}
                        {text("vatId", t("USt-IdNr.", domestic ? "VAT ID (USt-IdNr.)" : "VAT ID"), { code: true, optional: !domestic && !visible.has("noVatId") })}
                        {visible.has("noVatId") && (
                            <div className="sm:col-span-2">
                                <Checkbox
                                    name="noVatId" checked={values.noVatId} onChange={(checked) => onChange("noVatId", checked)}
                                    describedBy={values.noVatId ? `${id}-noVatId-hint` : undefined}
                                >
                                    {t("Keine USt-IdNr. vorhanden", "I do not have a VAT ID")}
                                </Checkbox>
                                {values.noVatId && (
                                    <p id={`${id}-noVatId-hint`} className="mt-2 text-sm text-secondary">
                                        {t(
                                            "Ohne USt-IdNr. müssen wir die Abrechnung erst klären. Die Auszahlung kann deshalb länger dauern.",
                                            "Without a VAT ID, we first have to clarify how to bill this. Your payout may take longer.",
                                        )}
                                    </p>
                                )}
                            </div>
                        )}
                        {!domestic && taxNumber}
                    </fieldset>
                )}

                <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2">
                    <legend className="mb-3 font-semibold">{t("Auszahlung", "Payout")}</legend>
                    <Choice name="payoutMethod" label={t("Banküberweisung", "Bank transfer")} checked={values.payoutMethod === "iban"} onSelect={() => onChange("payoutMethod", "iban")} />
                    <Choice name="payoutMethod" label="PayPal" checked={values.payoutMethod === "paypal"} onSelect={() => onChange("payoutMethod", "paypal")} />
                    {text("accountHolder", t("Kontoinhaber", "Account holder"), { autoComplete: "name", className: "sm:col-span-2" })}
                    {text("iban", "IBAN", { code: true })}
                    {text("bic", "BIC", { code: true, optional: true })}
                    {text("paypalEmail", t("PayPal-E-Mail", "PayPal email"), { type: "email", autoComplete: "email", className: "sm:col-span-2" })}
                </fieldset>

                <fieldset className="min-w-0">
                    <legend className="mb-3 font-semibold">{t("Kontakt", "Contact")}</legend>
                    {text("contactEmail", t("E-Mail für Abrechnungen", "Email for statements"), {
                        type: "email", autoComplete: "email", optional: true, 
                        hint: t("Ohne Angabe nutzen wir die E-Mail des Logins.", "If left empty, we use the email address of the login."),
                    })}
                </fieldset>

                {consent.kind === "checkbox" && (
                    <div>
                        <Checkbox
                            name="consent" checked={consent.checked} onChange={(checked) => !saving && consent.onChange(checked)} required
                            invalid={!!errors.fields.consent} describedBy={described("consent")}
                        >
                            {CONSENT_TEXT[language]}
                        </Checkbox>
                        <FieldError id={`${id}-consent-error`}>{errors.fields.consent}</FieldError>
                    </div>
                )}
                {consent.kind === "note" && (
                    <Field
                        id={`${id}-consentNote`} label={t("Notiz zur Zustimmung", "Note on the consent")} optional={t("freiwillig", "optional")}
                        hint={t(
                            "Wann und wie der Affiliate den Gutschriften zugestimmt hat. Ohne Zustimmung wird nichts ausgestellt.",
                            "When and how the affiliate agreed to the self-billing credit notes. Nothing is issued without consent.",
                        )}
                    >
                        <input
                            id={`${id}-consentNote`}
                            name="consentNote"
                            type="text"
                            value={consent.value}
                            onChange={(e) => !saving && consent.onChange(e.target.value)}
                            autoComplete="off"
                            aria-describedby={`${id}-consentNote-hint`}
                            className={`${INPUT} border-border`}
                        />
                    </Field>
                )}
                {consent.kind === "given" && (
                    <p className="flex items-start gap-2 text-sm text-secondary">
                        <Check size={16} aria-hidden className="mt-0.5 shrink-0 text-green-400" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                            {t("Zustimmung zu Gutschriften erteilt am", "Consent to self-billing credit notes given on")} {formatDay(consent.at, language)}{consent.note && ` (${consent.note})`}
                        </span>
                    </p>
                )}

                <div className="space-y-4">
                    <div role="alert">
                        {(conflict || errors.message) && (
                            <div className="flex items-start gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                                <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
                                <div className="min-w-0 [overflow-wrap:anywhere]">
                                    <p>{conflict ? `${conflict.message} ${t("Die Eingaben hier gehen dabei verloren.", "Your input here will be lost.")}` : errors.message}</p>
                                    {conflict && (
                                        <button
                                            type="button"
                                            onClick={conflict.onReload}
                                            className="mt-2 min-h-11 rounded-xl bg-red-400/10 px-4 font-medium transition-colors hover:bg-red-400/20"
                                        >
                                            {t("Neu laden", "Reload")}
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                    {offline && (
                        <p role="status" className="text-sm text-amber-300">
                            {saving
                                ? t("Keine Verbindung. Wir speichern, sobald du wieder online bist. Lass die Seite so lange offen.", "No connection. We will save as soon as you are back online. Keep this page open until then.")
                                : t("Keine Verbindung. Speichern geht wieder, sobald du online bist.", "No connection. You can save again as soon as you are online.")}
                        </p>
                    )}
                    <div className="flex flex-wrap gap-3">
                        <button
                            type="submit"
                            aria-disabled={blocked}
                            className="min-h-11 rounded-xl bg-accent px-5 py-3 font-semibold text-background transition-opacity hover:opacity-90 aria-disabled:opacity-50"
                        >
                            {saving ? t("Speichert …", "Saving …") : t("Speichern", "Save")}
                        </button>
                        {onCancel && (
                            <button
                                type="button"
                                onClick={() => !saving && onCancel()}
                                aria-disabled={saving}
                                className="min-h-11 rounded-xl px-5 py-3 font-semibold text-secondary transition-colors hover:bg-surface2 hover:text-primary aria-disabled:opacity-50"
                            >
                                {t("Abbrechen", "Cancel")}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </form>
    );
}

function FieldError({ id, children }: { id: string; children?: string }) {
    return children ? <p id={id} className="mt-1.5 text-sm text-red-300">{children}</p> : null;
}

function Field({ id, label, optional, hint, error, className, children }: {
    id: string; label: string; /** Zusatz „freiwillig“ */ optional?: string | false; hint?: string; error?: string; className?: string; children: ReactNode;
}) {
    return (
        <div className={`min-w-0 ${className ?? ""}`}>
            <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-secondary">
                {label}{optional && <span className="font-normal text-muted"> ({optional})</span>}
            </label>
            {children}
            <FieldError id={`${id}-error`}>{error}</FieldError>
            {hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-secondary/70">{hint}</p>}
        </div>
    );
}

/** Auswahlknopf als Kachel. */
function Choice({ name, label, description, checked, onSelect, invalid }: {
    name: string; label: string; description?: string; checked: boolean; onSelect: () => void; invalid?: boolean;
}) {
    return (
        <label
            className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors focus-within:ring-1 focus-within:ring-accent ${
                checked ? "border-accent bg-accent/10" : `bg-surface2 hover:border-accent/50 ${invalid ? "border-red-400" : "border-border"}`
            }`}
        >
            <input type="radio" name={name} checked={checked} onChange={onSelect} className="mt-1 h-4 w-4 shrink-0 scroll-mt-32 accent-accent" />
            <span className="min-w-0">
                <span className="block font-medium">{label}</span>
                {description && <span className="mt-0.5 block text-sm text-secondary">{description}</span>}
            </span>
        </label>
    );
}

function Checkbox({ name, checked, onChange, required, invalid, describedBy, children }: {
    name: string; checked: boolean; onChange: (checked: boolean) => void; required?: boolean; invalid?: boolean; describedBy?: string; children: ReactNode;
}) {
    return (
        <label className="flex cursor-pointer items-start gap-3 py-1">
            <input
                type="checkbox"
                name={name}
                checked={checked}
                onChange={(e) => onChange(e.target.checked)}
                aria-required={required}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                className={`mt-0.5 h-5 w-5 shrink-0 scroll-mt-32 accent-accent ${invalid ? "outline outline-2 outline-offset-2 outline-red-400" : ""}`}
            />
            <span className="min-w-0">{children}</span>
        </label>
    );
}
