import { useRef, useState } from "react";
import { BILLING_CHANGED, type BillingInput } from "../../../../packages/backend/convex/affiliate_billing/validate";
import {
  changedSince, changeValue, checkBilling, clearErrors, isChangedError, NO_ERRORS, serverErrors, toBillingInput, toBillingValues,
  type BillingErrors, type BillingField, type BillingValues,
} from "./billingForm";
import { language } from "./i18n";

interface UseBillingFormOptions {
  /** Gespeicherte Daten; zählen beim ersten Rendern und bei „Neu laden“, sonst überschreiben sie keine Eingaben. */
  initial: BillingInput | null;
  /** Aktueller Stand der gespeicherten Daten (meta.updatedAt), null ohne Daten. Damit fällt auf, wenn inzwischen jemand anderes gespeichert hat. */
  updatedAt: number | null;
  /** Zustimmung ist Pflicht und wurde noch nicht erteilt. */
  needsConsent: boolean;
  /**
   * Wirft bei Fehlern; die Eingaben bleiben dann stehen. `expectedUpdatedAt` gehört an saveMine, dessen Ergebnis (der neue
   * Stand) zurückkommen muss.
   */
  save: (billing: BillingInput, consent: boolean, expectedUpdatedAt: number | null) => Promise<unknown>;
}

/** Zustand für BillingForm: Eingaben, Prüfung, Speichern und Fehler des Servers. Gleich wie apps/web/src/hooks/useBillingForm.ts. */
export function useBillingForm({ initial, updatedAt, needsConsent, save }: UseBillingFormOptions) {
  const [values, setValues] = useState<BillingValues>(() => toBillingValues(initial));
  const [saved, setSaved] = useState(values);
  const [consent, setConsentState] = useState(false);
  const [errors, setErrors] = useState<BillingErrors>(NO_ERRORS);
  const [saving, setSaving] = useState(false);
  // Stand, auf dem die Eingaben beruhen
  const [opened, setOpened] = useState(updatedAt);
  // Der Server hat abgelehnt; der neue Stand kann hier etwas später ankommen
  const [refused, setRefused] = useState(false);
  /** Beginn des laufenden Speicherns und Zahl der gelungenen; als Ref, weil sie auch nach dem Verlassen stimmen müssen. */
  const savingSince = useRef<number | null>(null);
  const saves = useRef(0);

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
    if (savingSince.current !== null || changed) return;
    const found = checkBilling(values, needsConsent && !consent, language);
    setErrors(found ?? NO_ERRORS);
    if (found) return;
    savingSince.current = Date.now();
    setSaving(true);
    try {
      const savedAt = await save(toBillingInput(values), consent, opened);
      saves.current++;
      if (typeof savedAt === "number") setOpened(savedAt);
      setSaved(values);
    } catch (err) {
      if (isChangedError(err)) setRefused(true);
      else setErrors(serverErrors(err, values, language));
    } finally {
      savingSince.current = null;
      setSaving(false);
    }
  };

  /** Gesetzt, sobald jemand anderes gespeichert hat; bis zum Neuladen ist Speichern gesperrt. */
  const conflict = changed ? { message: BILLING_CHANGED[language], onReload: reload } : null;
  /** Es gibt ungespeicherte Eingaben. */
  const dirty = consent || (Object.keys(values) as (keyof BillingValues)[]).some((key) => values[key] !== saved[key]);
  /** Stand genau jetzt, für Antworten auf Rückfragen. */
  const progress = () => ({ savingSince: savingSince.current, saves: saves.current });
  return { values, errors, saving, conflict, dirty, progress, onChange, onSubmit, consent, setConsent };
}
