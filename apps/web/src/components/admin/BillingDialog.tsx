"use client";

import { useState } from "react";
import { LoadBoundary } from "@/components/affiliate/LoadBoundary";
import { useOffline } from "@/hooks/useOffline";
import { BILLING_STATES, type AffiliateRow } from "@/lib/affiliates";
import { BillingSection, type FormState } from "./payments/BillingSection";
import { Dialog } from "./payments/Dialog";

/** Öffnet die Abrechnungsdaten und zeigt daneben, ob sie vollständig sind. */
export function BillingLink({ row, onClick, className = "" }: { row: AffiliateRow; onClick: () => void; className?: string }) {
    const { label, dot, text } = BILLING_STATES[row.billingState];
    return (
        <button
            type="button" onClick={onClick} aria-label={`Abrechnungsdaten von ${row.name}: ${label}`}
            className={`group inline-flex min-h-11 items-center gap-3 text-sm font-medium ${className}`}
        >
            <span className="text-accent underline-offset-4 group-hover:underline">Abrechnungsdaten</span>
            <span className={`inline-flex items-center gap-1.5 ${text}`}>
                <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
                {label}
            </span>
        </button>
    );
}

/** Abrechnungsdaten eines Affiliates, auch ohne Dokumente und ohne Login. */
export function BillingDialog({ row, onClose }: { row: AffiliateRow; onClose: () => void }) {
    const offline = useOffline();
    const [form, setForm] = useState<FormState>({ dirty: false, saving: false });
    const close = () => {
        if (!form.dirty || window.confirm("Deine Eingaben sind noch nicht gespeichert. Trotzdem schließen?")) onClose();
    };
    return (
        <Dialog title={`Abrechnungsdaten: ${row.name}`} onClose={close} busy={form.saving} wide>
            <LoadBoundary message="Die Abrechnungsdaten konnten nicht geladen werden.">
                <BillingSection profileId={row.profileId} offline={offline} onFormState={setForm} />
            </LoadBoundary>
        </Dialog>
    );
}
