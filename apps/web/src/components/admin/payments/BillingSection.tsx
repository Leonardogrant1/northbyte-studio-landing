"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import type { Id } from "@repo/backend/convex/_generated/dataModel";
import { BillingForm } from "@/components/affiliate/BillingForm";
import { BillingSummary } from "@/components/affiliate/BillingSummary";
import { Loading } from "@/components/affiliate/LoadBoundary";
import { useBillingForm } from "@/hooks/useBillingForm";
import { CARD, PRIMARY, Warning } from "./ui";

type ProfileBilling = FunctionReturnType<typeof api.affiliate_billing.queries.getForProfile>;

/** Für ein Fenster darum herum: Schließen darf weder Eingaben noch das Speichern abschneiden. */
export type FormState = { dirty: boolean; saving: boolean };

/** Abrechnungsdaten eines Affiliates ansehen und für ihn bearbeiten. */
export function BillingSection({ profileId, offline, onFormState }: {
    profileId: Id<"affiliate_profiles">; offline: boolean; onFormState?: (state: FormState) => void;
}) {
    const data = useQuery(api.affiliate_billing.queries.getForProfile, { profileId });
    const [editing, setEditing] = useState(false);
    if (data === undefined) return <Loading offline={offline} />;
    const { billing, meta } = data;
    const consentAt = "consentAt" in meta ? meta.consentAt : undefined;

    if (editing) {
        return (
            <div className={CARD}>
                <Editor profileId={profileId} data={data} offline={offline} onClose={() => setEditing(false)} onFormState={onFormState} />
            </div>
        );
    }
    return (
        <div className="space-y-3">
            {billing && !meta.complete && (
                <Warning title={consentAt === undefined ? "Zustimmung zu Gutschriften fehlt" : "Angaben unvollständig"}>
                    {consentAt === undefined
                        ? "Mit Login stimmt der Affiliate in seinem Dashboard zu. Hat er dir anderswo zugestimmt, trag das beim Bearbeiten als Notiz ein."
                        : "Mindestens eine Angabe fehlt oder ist ungültig. Beim Speichern siehst du, welche."}
                </Warning>
            )}
            <div className={CARD}>
                {billing ? (
                    <BillingSummary billing={billing} onEdit={() => setEditing(true)} />
                ) : (
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <p className="text-secondary">Noch keine Angaben.</p>
                        <button type="button" onClick={() => setEditing(true)} className={PRIMARY}>Daten eintragen</button>
                    </div>
                )}
            </div>
        </div>
    );
}

function Editor({ profileId, data: { billing, meta }, offline, onClose, onFormState }: {
    profileId: Id<"affiliate_profiles">; data: ProfileBilling; offline: boolean; onClose: () => void; onFormState?: (state: FormState) => void;
}) {
    const saveForProfile = useMutation(api.affiliate_billing.mutations.saveForProfile);
    const [note, setNote] = useState("");
    const saved = "consentAt" in meta ? meta : undefined;
    const { consent: _consent, setConsent: _setConsent, ...form } = useBillingForm({
        initial: billing,
        updatedAt: "updatedAt" in meta ? meta.updatedAt : null,
        needsConsent: false, // Die Pflicht-Checkbox gibt es nur beim Affiliate
        save: async (input, _given, expectedUpdatedAt) => {
            const savedAt = await saveForProfile({ profileId, billing: input, consentNote: note.trim() || undefined, expectedUpdatedAt });
            toast.success("Abrechnungsdaten gespeichert.");
            onClose();
            return savedAt;
        },
    });
    const dirty = form.dirty || note.trim() !== "";
    const { saving } = form;
    useEffect(() => onFormState?.({ dirty, saving }), [onFormState, dirty, saving]);
    useEffect(() => () => onFormState?.({ dirty: false, saving: false }), [onFormState]);

    return (
        <BillingForm
            {...form}
            offline={offline}
            autofill={false}
            onCancel={onClose}
            consent={saved?.consentAt !== undefined ? { kind: "given", at: saved.consentAt, note: saved.consentNote } : { kind: "note", value: note, onChange: setNote }}
        />
    );
}
