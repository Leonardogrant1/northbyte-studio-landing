"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@repo/backend/convex/_generated/api";
import { firstUncoveredMonth } from "@/lib/admin-payments";
import { countryName } from "@/lib/billing-form";
import { formatDay } from "@/lib/statements";
import { Dialog } from "./Dialog";
import { IssuerForm, type SavedIssuer } from "./IssuerForm";
import { CARD, SECONDARY, Section, Warning } from "./ui";

export type IssuerList = FunctionReturnType<typeof api.affiliate_billing.queries.listIssuers>;

/** Steht ganz oben, solange es keinen Aussteller gibt. */
export function NoIssuer({ offline }: { offline: boolean }) {
    return (
        <Section title="Zuerst einen Aussteller anlegen">
            <Warning title="Ohne Aussteller wird nichts ausgestellt">
                Der Aussteller ist die Person oder Firma, die auf den Gutschriften steht. Solange er fehlt, bleiben alle Abrechnungen Entwürfe.
            </Warning>
            <div className={`${CARD} max-w-3xl`}>
                <IssuerForm issuer={null} isFirst takenPrefixes={[]} offline={offline} onDone={() => {}} />
            </div>
        </Section>
    );
}

/** Alle Aussteller; ändern geht nur, solange es keine Dokumente gibt. */
export function Issuers({ issuers, offline }: { issuers: IssuerList; offline: boolean }) {
    const [editing, setEditing] = useState<SavedIssuer | "new" | null>(null);
    const [saving, setSaving] = useState(false);
    const uncovered = firstUncoveredMonth(issuers);
    const close = () => setEditing(null);
    return (
        <Section
            title="Aussteller"
            aside={
                <button type="button" onClick={() => setEditing("new")} className={SECONDARY}>
                    <Plus size={16} aria-hidden /> Neuer Aussteller
                </button>
            }
        >
            {uncovered && (
                <Warning title={`Vor ${uncovered} gibt es keinen Aussteller`}>
                    Zahlungen davor bleiben Entwurf. Leg einen Aussteller ab 01.01.2027 an.
                </Warning>
            )}
            <ul className="divide-y divide-border rounded-2xl border border-border bg-surface2/50">
                {issuers.map((issuer) => (
                    <li key={issuer._id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4 sm:px-6">
                        <div className="min-w-0 [overflow-wrap:anywhere]">
                            <h3 className="font-semibold">{issuer.name}</h3>
                            <p className="mt-0.5 text-sm text-secondary">
                                {issuer.street}, {issuer.zip} {issuer.city}, {countryName(issuer.country)}
                            </p>
                            <p className="mt-0.5 text-sm text-secondary">Gültig ab {formatDay(issuer.validFromMs)} · Nummern {issuer.numberPrefix}-…</p>
                        </div>
                        {issuer.isUsed ? (
                            <p className="text-sm text-secondary">Nicht mehr änderbar, es gibt schon Dokumente.</p>
                        ) : (
                            <button type="button" onClick={() => setEditing(issuer)} aria-label={`${issuer.name} bearbeiten`} className={SECONDARY}>Bearbeiten</button>
                        )}
                    </li>
                ))}
            </ul>
            {editing && (
                <Dialog title={editing === "new" ? "Neuer Aussteller" : "Aussteller bearbeiten"} onClose={close} busy={saving} wide>
                    <IssuerForm
                        issuer={editing === "new" ? null : editing} isFirst={false} offline={offline} onDone={close} onCancel={close} onSaving={setSaving}
                        takenPrefixes={issuers.filter((i) => editing === "new" || i._id !== editing._id).map((i) => i.numberPrefix)}
                    />
                </Dialog>
            )}
        </Section>
    );
}
