import { useRef, useState } from "react";
import { BILLING_CHANGED, type BillingInput } from "@repo/backend/convex/affiliate_billing/validate";
import {
    changedSince, changeValue, checkBilling, clearErrors, isChangedError, NO_ERRORS, serverErrors, toBillingInput, toBillingValues,
    type BillingErrors, type BillingField, type BillingValues,
} from "@/lib/billing-form";
import type { Language } from "@/lib/i18n";

interface UseBillingFormOptions {
    /** Gespeicherte Daten; zählen beim ersten Rendern und bei „Neu laden“, sonst überschreiben sie keine Eingaben. */
    initial: BillingInput | null;
    /**
     * Aktueller Stand der gespeicherten Daten (meta.updatedAt), null ohne Daten. Damit fällt auf, wenn jemand anderes
     * inzwischen gespeichert hat. Ohne Angabe wird das nicht geprüft.
     */
    updatedAt?: number | null;
    /** Zustimmung ist Pflicht und wurde noch nicht erteilt. */
    needsConsent: boolean;
    /**
     * Wirft bei Fehlern; die Eingaben bleiben dann stehen. `expectedUpdatedAt` gehört an saveMine oder saveForProfile.
     * Bleibt das Formular danach offen, muss das Ergebnis der Mutation (der neue Stand) zurückkommen.
     */
    save: (billing: BillingInput, consent: boolean, expectedUpdatedAt?: number | null) => Promise<unknown>;
    /** Sprache der Meldungen */
    language?: Language;
}

/** Zustand für BillingForm: Eingaben, Prüfung, Speichern und Fehler des Servers. */
export function useBillingForm({ initial, updatedAt, needsConsent, save, language = "de" }: UseBillingFormOptions) {
    const [values, setValues] = useState<BillingValues>(() => toBillingValues(initial));
    const [saved, setSaved] = useState(values);
    const [consent, setConsentState] = useState(false);
    const [errors, setErrors] = useState<BillingErrors>(NO_ERRORS);
    const [saving, setSaving] = useState(false);
    // Stand, auf dem die Eingaben beruhen
    const [opened, setOpened] = useState(updatedAt);
    // Der Server hat abgelehnt; der neue Stand kann hier etwas später ankommen
    const [refused, setRefused] = useState(false);
    const busy = useRef(false);

    // Beim eigenen Speichern kommt der neue Stand schon vor der Antwort an und ist dann kein Konflikt
    const changed = !saving && (refused || changedSince(opened, updatedAt));

    const onChange = <K extends BillingField>(field: K, value: BillingValues[K]) => {
        setValues((current) => changeValue(current, field, value));
        setErrors((current) => clearErrors(current, field));
    };

    const setConsent = (checked: boolean) => {
        setConsentState(checked);
        setErrors((current) => clearErrors(current, "consent"));
    };

    const reload = () => {
        const current = toBillingValues(initial);
        setValues(current);
        setSaved(current);
        setConsentState(false);
        setOpened(updatedAt);
        setRefused(false);
        // Der Knopf verschwindet, deshalb wandert der Fokus an den Anfang
        setErrors({ ...NO_ERRORS, focus: "taxStatus" });
    };

    const onSubmit = async () => {
        if (busy.current || changed) return;
        const found = checkBilling(values, needsConsent && !consent, language);
        setErrors(found ?? NO_ERRORS);
        if (found) return;
        busy.current = true;
        setSaving(true);
        try {
            const savedAt = await save(toBillingInput(values), consent, opened);
            if (typeof savedAt === "number") setOpened(savedAt);
            setSaved(values);
        } catch (err) {
            if (isChangedError(err)) setRefused(true);
            else setErrors(serverErrors(err, values, language));
        } finally {
            busy.current = false;
            setSaving(false);
        }
    };

    /** Gesetzt, sobald jemand anderes gespeichert hat; bis zum Neuladen ist Speichern gesperrt. */
    const conflict = changed ? { message: BILLING_CHANGED[language], onReload: reload } : null;
    /** Es gibt ungespeicherte Eingaben. */
    const dirty = consent || (Object.keys(values) as (keyof BillingValues)[]).some((key) => values[key] !== saved[key]);
    return { values, errors, saving, conflict, dirty, onChange, onSubmit, consent, setConsent };
}
