"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import type { Id } from "@repo/backend/convex/_generated/dataModel";
import { countryOptions } from "@/lib/billing-form";
import {
    checkIssuer, issuerErrors, issuerHints, numberExample, startOptions, toIssuerInput, toIssuerValues, type IssuerErrors, type IssuerField, type IssuerInput, type IssuerValues,
} from "@/lib/issuer-form";
import { ActionError, INPUT, PRIMARY, QUIET, Warning } from "./ui";

export type SavedIssuer = IssuerInput & { _id: Id<"billing_issuer"> };

/** Aussteller anlegen oder ändern, solange es keine Dokumente von ihm gibt. */
export function IssuerForm({ issuer, isFirst, takenPrefixes, offline, onDone, onCancel, onSaving }: {
    issuer: SavedIssuer | null; isFirst: boolean; takenPrefixes: string[]; offline: boolean; onDone: () => void; onCancel?: () => void;
    /** Für das Fenster darum herum: während des Speicherns bleibt es offen. */
    onSaving?: (saving: boolean) => void;
}) {
    const saveIssuer = useMutation(api.affiliate_billing.mutations.saveIssuer);
    const [now] = useState(() => Date.now());
    const [values, setValues] = useState<IssuerValues>(() => toIssuerValues(issuer, { isFirst, now }));
    const [errors, setErrors] = useState<IssuerErrors>({ message: null, fields: {} });
    const [saving, setSaving] = useState(false);
    const busy = useRef(false);
    const form = useRef<HTMLFormElement>(null);
    const id = useId();
    const countries = useMemo(() => countryOptions("private"), []);
    const hints = issuerHints(values, { isFirst });
    const starts = useMemo(() => startOptions(now, values.validFromMs), [now, values.validFromMs]);

    useEffect(() => {
        if (errors.focus) form.current?.querySelector<HTMLElement>(`[name="${errors.focus}"]`)?.focus();
    }, [errors]);

    const change = <K extends IssuerField>(field: K, value: IssuerValues[K]) => {
        setValues((v) => ({ ...v, [field]: value }));
        setErrors((e) => {
            const fields = { ...e.fields };
            delete fields[field];
            // Steuernummer und USt-IdNr. ersetzen einander, das Land entscheidet, ob eine nötig ist
            if (field === "vatId" || field === "country") delete fields.taxNumber;
            return { message: Object.keys(fields).length > 0 ? e.message : null, fields };
        });
    };

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (busy.current || offline) return;
        const found = checkIssuer(values);
        setErrors(found ?? { message: null, fields: {} });
        if (found) return;
        busy.current = true;
        setSaving(true);
        onSaving?.(true);
        try {
            await saveIssuer({ issuerId: issuer?._id, ...toIssuerInput(values) });
            toast.success("Aussteller gespeichert.");
            onDone();
        } catch (err) {
            setErrors(issuerErrors(err));
        } finally {
            busy.current = false;
            setSaving(false);
            onSaving?.(false);
        }
    };

    const field = (name: IssuerField, label: string, opts: { hint?: string; optional?: boolean; className?: string }, control: (props: ControlProps) => ReactNode) => {
        const error = errors.fields[name];
        return (
            <div className={`min-w-0 ${opts.className ?? "sm:col-span-6"}`}>
                <label htmlFor={`${id}-${name}`} className="mb-1.5 block text-sm font-medium text-secondary">
                    {label}{opts.optional && <span className="font-normal text-muted"> (freiwillig)</span>}
                </label>
                {control({
                    id: `${id}-${name}`, name, "aria-required": !opts.optional, "aria-invalid": error ? true : undefined,
                    "aria-describedby": [error && `${id}-${name}-error`, opts.hint && `${id}-${name}-hint`].filter(Boolean).join(" ") || undefined,
                    className: `${INPUT} ${error ? "border-red-400" : "border-border"}`,
                })}
                {error && <p id={`${id}-${name}-error`} className="mt-1.5 text-sm text-red-300">{error}</p>}
                {opts.hint && <p id={`${id}-${name}-hint`} className="mt-1.5 text-sm text-muted">{opts.hint}</p>}
            </div>
        );
    };
    const text = (name: Exclude<IssuerField, "validFromMs" | "country">, label: string, opts: { hint?: string; optional?: boolean; className?: string } = {}) =>
        field(name, label, opts, (props) => (
            <input {...props} type="text" autoComplete="off" value={values[name]} onChange={(e) => change(name, e.target.value)} />
        ));

    return (
        <form ref={form} noValidate onSubmit={submit}>
            <fieldset disabled={saving} className="min-w-0 space-y-5">
                <div className="grid gap-4 sm:grid-cols-6">
                    {text("name", "Name oder Firma")}
                    {text("street", "Straße und Hausnummer")}
                    {text("zip", "Postleitzahl", { className: "sm:col-span-2" })}
                    {text("city", "Ort", { className: "sm:col-span-4", hint: hints.city })}
                    {field("country", "Land", {}, (props) => (
                        <select {...props} value={values.country} onChange={(e) => change("country", e.target.value)}>
                            {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                        </select>
                    ))}
                    {text("taxNumber", "Steuernummer", { className: "sm:col-span-3", optional: values.country !== "DE", hint: values.country === "DE" ? "Steuernummer oder USt-IdNr. reicht." : undefined })}
                    {text("vatId", "USt-IdNr.", { className: "sm:col-span-3", optional: true })}
                    {text("numberPrefix", "Präfix der Nummern", {
                        className: "sm:col-span-3",
                        hint: `2 bis 5 Buchstaben, für jeden Aussteller andere. Die erste Nummer lautet dann zum Beispiel ${numberExample(values.numberPrefix, takenPrefixes, now)}.`,
                    })}
                    {field("validFromMs", "Gültig ab", {
                        className: "sm:col-span-3",
                        hint: "Rechnet alle Zahlungen ab diesem Tag ab, bis ein späterer Aussteller übernimmt. Es zählt der Tag der Zahlung, nicht der des Laufs.",
                    }, (props) => (
                        <select {...props} value={values.validFromMs} onChange={(e) => change("validFromMs", Number(e.target.value))}>
                            {starts.map(({ ms, label }) => <option key={ms} value={ms}>{label}</option>)}
                        </select>
                    ))}
                </div>
                {hints.tax && <Warning title="Noch keine Steuerregel">{hints.tax}</Warning>}
                {hints.start ? <Warning title="Beginnt zu spät">{hints.start}</Warning> : isFirst && (
                    <p className="text-sm text-secondary">
                        Der erste Aussteller sollte ab dem 01.01.2027 gelten. Ab diesem Tag werden Zahlungen abgerechnet.
                    </p>
                )}
                <p className="text-sm text-secondary">
                    Prüf alles genau: Sobald es Dokumente von diesem Aussteller gibt, lässt er sich nicht mehr ändern. Dann geht nur noch ein neuer.
                </p>
                <ActionError>{errors.message}</ActionError>
                {offline && <p role="status" className="text-sm text-amber-300">Keine Verbindung. Speichern geht wieder, sobald du online bist.</p>}
                <div className="flex flex-wrap gap-3">
                    <button type="submit" disabled={saving || offline} className={PRIMARY}>{saving ? "Speichert …" : "Aussteller speichern"}</button>
                    {onCancel && <button type="button" onClick={onCancel} className={QUIET}>Abbrechen</button>}
                </div>
            </fieldset>
        </form>
    );
}

interface ControlProps {
    id: string;
    name: string;
    className: string;
    "aria-required": boolean;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
}
