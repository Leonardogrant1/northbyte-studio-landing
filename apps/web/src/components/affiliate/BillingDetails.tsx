"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import { useBillingForm } from "@/hooks/useBillingForm";
import { useLanguage } from "@/hooks/useLanguage";
import { useUnsavedWarning } from "@/hooks/useUnsavedWarning";
import { leaveQuestion, saveNotice } from "@/lib/leave-guard";
import { afterSaveText } from "@/lib/statements";
import { BillingForm } from "./BillingForm";
import { BillingSummary } from "./BillingSummary";

type MyBilling = NonNullable<FunctionReturnType<typeof api.affiliate_billing.queries.getMine>>;

/** Abrechnungsdaten des eingeloggten Affiliates. `drafts`: Abrechnungen, die noch auf vollständige Daten warten. */
export function BillingDetails({ mine, drafts, offline }: { mine: MyBilling; drafts: number; offline: boolean }) {
    const { language, t } = useLanguage();
    const box = useRef<HTMLDivElement>(null);
    // Auch bei der ersten Eingabe gesetzt: Werden die Daten anderswo vollständig, ersetzt die Kurzfassung nie ein begonnenes Formular
    const [editing, setEditing] = useState(false);
    const [nextStep, setNextStep] = useState<string | null>(null);
    const { billing, meta } = mine;

    // Der geklickte Knopf verschwindet jeweils, deshalb wandert der Fokus mit
    const focus = (selector: string) => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(selector)?.focus());
    const edit = () => {
        setEditing(true);
        setNextStep(null);
        focus("input:checked");
    };
    const close = () => {
        setEditing(false);
        focus("button");
    };
    const onSaved = (noVatId: boolean) => {
        if (meta.complete) toast.success(t("Abrechnungsdaten gespeichert.", "Billing details saved."));
        else setNextStep(afterSaveText({ drafts, noVatId }, Date.now(), language));
        close();
    };

    return (
        <div className="space-y-4">
            <div role="status">
                {nextStep && (
                    <div className="flex items-start gap-3 rounded-2xl border border-green-400/30 bg-green-500/10 p-4 sm:px-6">
                        <CircleCheck size={20} aria-hidden className="mt-0.5 shrink-0 text-green-400" />
                        <div className="min-w-0 space-y-1">
                            <p className="font-medium">{t("Danke, deine Abrechnungsdaten sind vollständig.", "Thank you, your billing details are complete.")}</p>
                            <p className="text-sm text-secondary">{nextStep}</p>
                            <Link href="/admin/affiliate/documents" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
                                {t("Zu den Dokumenten", "Go to documents")}
                            </Link>
                        </div>
                    </div>
                )}
            </div>
            <div ref={box} className="rounded-2xl border border-border bg-surface2/50 p-4 sm:p-6">
                {billing && meta.complete && !editing ? (
                    <BillingSummary billing={billing} onEdit={edit} />
                ) : (
                    <Editor mine={mine} offline={offline} onDirty={() => setEditing(true)} onDone={onSaved} onCancel={meta.complete ? close : undefined} />
                )}
            </div>
        </div>
    );
}

function Editor({ mine: { billing, meta }, offline, onDirty, onDone, onCancel }: {
    mine: MyBilling; offline: boolean; onDirty: () => void; onDone: (noVatId: boolean) => void; onCancel?: () => void;
}) {
    const { language, t } = useLanguage();
    const saveMine = useMutation(api.affiliate_billing.mutations.saveMine);
    // Wer die Seite während des Speicherns verlässt, erfährt trotzdem, wie es ausging
    const [notice] = useState(saveNotice);
    useEffect(() => {
        notice.opened();
        return notice.closed;
    }, [notice]);
    const consentAt = "consentAt" in meta ? meta.consentAt : undefined;
    const { consent, setConsent, dirty, ...form } = useBillingForm({
        initial: billing,
        updatedAt: "updatedAt" in meta ? meta.updatedAt : null,
        needsConsent: consentAt === undefined,
        save: async (input, given, expectedUpdatedAt) => {
            notice.saveStarted();
            try {
                const savedAt = await saveMine({ billing: input, consent: given, expectedUpdatedAt });
                if (notice.isOpen()) onDone(input.noVatId === true);
                // Waren die Daten schon vollständig, meldet das onDone selbst; sonst steht der Dank nur auf der Seite
                if (notice.needsToast() && !(notice.isOpen() && meta.complete)) toast.success(t("Abrechnungsdaten gespeichert.", "Billing details saved."));
                return savedAt;
            } catch (err) {
                if (notice.needsToast()) toast.error(t("Deine Abrechnungsdaten konnten nicht gespeichert werden. Bitte gib sie in den Einstellungen noch einmal ein.", "Your billing details could not be saved. Please enter them again in the settings."));
                throw err;
            }
        },
        language,
    });
    useUnsavedWarning(leaveQuestion({ dirty, saving: form.saving, offline }, language), notice);
    return (
        <BillingForm
            {...form}
            onChange={(field, value) => {
                onDirty();
                form.onChange(field, value);
            }}
            language={language}
            offline={offline}
            onCancel={onCancel}
            consent={consentAt === undefined ? { kind: "checkbox", checked: consent, onChange: (checked) => { onDirty(); setConsent(checked); } } : { kind: "given", at: consentAt }}
        />
    );
}
