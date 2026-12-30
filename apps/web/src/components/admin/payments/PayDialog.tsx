"use client";

import { Component, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import type { Id } from "@repo/backend/convex/_generated/dataModel";
import { LoadError, Loading } from "@/components/affiliate/LoadBoundary";
import {
    accountRows, accountSwitch, closedText, documentName, isPayable, sameAccount, warningsFor, type AdminStatement, type PayTo,
} from "@/lib/admin-payments";
import { formatEurCents } from "@/lib/statements";
import { ConfirmDialog, Dialog } from "./Dialog";
import { CopyRow, INPUT, SECONDARY, Warning } from "./ui";

/**
 * Das Konto, das der Admin zuletzt gesehen und geprüft hat. Ändert der Affiliate es, während die Seite offen ist,
 * gilt weiter das geprüfte, bis der Admin das neue bestätigt. Sonst ginge das neue `billingUpdatedAt` ungeprüft mit.
 */
export function useCheckedAccount(current: PayTo | null) {
    const [checked, setChecked] = useState(current);
    if (current && !checked) setChecked(current);
    return {
        current,
        checked,
        changed: current !== null && checked !== null && current.billingUpdatedAt !== checked.billingUpdatedAt,
        confirm: () => setChecked(current),
    };
}
export type CheckedAccount = ReturnType<typeof useCheckedAccount>;

/** Alles für die Überweisung, je Zeile mit Kopieren. */
export function TransferRows({ statement, payTo }: { statement: AdminStatement; payTo: PayTo }) {
    const amount = (statement.grossEurCents / 100).toFixed(2).replace(".", ",");
    return (
        <dl className="divide-y divide-border border-b border-border">
            {accountRows(payTo.account).map((row) => <CopyRow key={row.label} {...row} />)}
            <CopyRow label="Betrag" text={formatEurCents(statement.grossEurCents)} copy={amount} />
            <CopyRow label="Verwendungszweck" text={documentName(statement)} copy={documentName(statement)} />
        </dl>
    );
}

/** Hinweis nach einer Änderung der Abrechnungsdaten; bis zur Bestätigung ist Bezahlen gesperrt. */
export function AccountChanged({ account }: { account: CheckedAccount }) {
    if (!account.changed || !account.current || !account.checked) return null;
    const same = sameAccount(account.current.account, account.checked.account);
    return (
        <Warning title={same ? "Die Abrechnungsdaten wurden gerade geändert" : "Das Konto wurde gerade geändert"}>
            <p>
                {same
                    ? "Das Konto ist gleich geblieben. Bitte prüf es trotzdem kurz."
                    : "Unten steht jetzt das neue Konto. Hast du schon auf das alte überwiesen, klär das zuerst mit dem Affiliate."}
            </p>
            <button type="button" onClick={account.confirm} className={`${SECONDARY} mt-3`}>Konto geprüft</button>
        </Warning>
    );
}

/** Das Konto ist seit dem Ausstellen ein anderes: Der Admin kann schon auf das alte überwiesen haben. */
export function AccountSwitched({ statement }: { statement: AdminStatement }) {
    const change = accountSwitch(statement);
    if (!change) return null;
    return (
        <Warning title={change.day ? `Das Konto wurde am ${change.day} geändert` : "Das Konto wurde geändert"}>
            <p>Hast du auf das alte Konto überwiesen, klär das zuerst.</p>
            <dl className="mt-2 space-y-0.5">
                {change.old && <div><dt className="inline">Auf dem Dokument:</dt> <dd className="inline font-medium text-primary">{change.old}</dd></div>}
                <div><dt className="inline">Jetzt gültig:</dt> <dd className="inline font-medium text-primary">{change.current}</dd></div>
            </dl>
            {change.old === change.current && <p className="mt-2">Gekürzt sehen beide gleich aus. Vergleich die vollständige Angabe unten mit deiner Überweisung.</p>}
        </Warning>
    );
}

const TITLE = "Als bezahlt markieren";

export function PayDialog({ statement: latest, account, offline, onClose }: {
    statement: AdminStatement; account: CheckedAccount; offline: boolean; onClose: () => void;
}) {
    const markPaid = useMutation(api.affiliate_statements.admin.markPaid);
    const [reference, setReference] = useState("");
    // Stand beim Absenden: Die Abrechnung ist schon bezahlt, kurz bevor das Fenster zugeht
    const [sent, setSent] = useState<AdminStatement | null>(null);
    // Gilt nur für den Stand der Daten, bei dem das Häkchen gesetzt wurde
    const [confirmedFor, setConfirmedFor] = useState<number | null>(null);
    const statement = sent ?? latest;
    const { checked } = account;
    const current = sent ? checked : account.current;
    const switched = accountSwitch(statement) !== null;
    const confirmed = current !== null && confirmedFor === current.billingUpdatedAt;

    const pay = async () => {
        if (!checked) return;
        setSent(statement);
        try {
            await markPaid({ statementId: statement._id, reference: reference.trim() || undefined, billingUpdatedAt: checked.billingUpdatedAt });
        } catch (err) {
            setSent(null);
            throw err;
        }
        toast.success(`${statement.affiliateName}: ${formatEurCents(statement.grossEurCents)} als bezahlt markiert.`);
    };

    if (!isPayable(statement)) {
        const { title, text } = closedText(statement.statusLog);
        return (
            <Dialog title={TITLE} onClose={onClose}>
                <div className="space-y-4">
                    <p><strong>{formatEurCents(statement.grossEurCents)}</strong> an <strong className="[overflow-wrap:anywhere]">{statement.affiliateName}</strong></p>
                    <div role="alert"><Warning title={title}>{text}</Warning></div>
                    <button type="button" onClick={onClose} className={SECONDARY}>Schließen</button>
                </div>
            </Dialog>
        );
    }
    return (
        <ConfirmDialog
            title={TITLE} confirmLabel="Ja, ist überwiesen" busyLabel="Speichert …"
            disabled={!current || (switched ? !confirmed : account.changed)} offline={offline} errorKey={checked?.billingUpdatedAt} onConfirm={pay} onClose={onClose}
        >
            <p>
                Hast du <strong>{formatEurCents(statement.grossEurCents)}</strong> an <strong className="[overflow-wrap:anywhere]">{statement.affiliateName}</strong> überwiesen?{" "}
                {statement.isMailReachable
                    ? "Der Affiliate bekommt danach eine Nachricht."
                    : "Der Affiliate ist nicht per E-Mail erreichbar. Sag ihm am besten selbst Bescheid."}
            </p>
            {warningsFor(statement).map((w) => <Warning key={w.title} title={w.title}>{w.text}</Warning>)}
            {!current && (
                <Warning title="Kein gültiges Konto">Die Abrechnungsdaten sind unvollständig. Ergänze sie zuerst in der Detailansicht.</Warning>
            )}
            {switched ? <AccountSwitched statement={statement} /> : !sent && <AccountChanged account={account} />}
            {current && <TransferRows statement={statement} payTo={current} />}
            {switched && current && (
                <label className="flex cursor-pointer items-start gap-3 py-1">
                    <input
                        type="checkbox" checked={confirmed} aria-required className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
                        onChange={(e) => {
                            setConfirmedFor(e.target.checked ? current.billingUpdatedAt : null);
                            account.confirm();
                        }}
                    />
                    <span className="min-w-0">Ich habe auf das neue Konto überwiesen</span>
                </label>
            )}
            <div>
                <label htmlFor="payment-reference" className="mb-1.5 block text-sm font-medium text-secondary">
                    Referenz <span className="font-normal text-muted">(freiwillig)</span>
                </label>
                <input
                    id="payment-reference" type="text" value={reference} onChange={(e) => setReference(e.target.value)} autoComplete="off"
                    aria-describedby="payment-reference-hint" className={`${INPUT} border-border`}
                />
                <p id="payment-reference-hint" className="mt-1.5 text-sm text-muted">Zum Beispiel die Transaktionsnummer der Bank. Nur Admins sehen sie.</p>
            </div>
        </ConfirmDialog>
    );
}

type FromList = { statementId: Id<"affiliate_statement">; offline: boolean; onClose: () => void };

function LoadPayDialog({ statementId, offline, onClose }: FromList) {
    const statement = useQuery(api.affiliate_statements.admin.get, { statementId });
    if (statement) return <LoadedPayDialog statement={statement} offline={offline} onClose={onClose} />;
    return (
        <Dialog title={TITLE} onClose={onClose}>
            {statement === undefined ? <Loading offline={offline} /> : <p className="text-sm text-secondary">Diese Abrechnung gibt es nicht mehr.</p>}
        </Dialog>
    );
}

function LoadedPayDialog({ statement, ...props }: { statement: AdminStatement; offline: boolean; onClose: () => void }) {
    const account = useCheckedAccount(statement.payTo);
    return <PayDialog statement={statement} account={account} {...props} />;
}

/** Bezahlen direkt aus der Liste: lädt das Konto erst jetzt, in der Liste steht es nie. Fehler beim Laden stehen im Fenster. */
export class PayFromList extends Component<FromList, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        if (!this.state.failed) return <LoadPayDialog {...this.props} />;
        return (
            <Dialog title={TITLE} onClose={this.props.onClose}>
                <LoadError message="Die Abrechnung konnte nicht geladen werden." onRetry={() => this.setState({ failed: false })} />
            </Dialog>
        );
    }
}
