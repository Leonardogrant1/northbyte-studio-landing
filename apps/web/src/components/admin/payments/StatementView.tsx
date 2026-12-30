"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useConvex, useMutation, useQuery } from "convex/react";
import { ArrowLeft, FileText, Lock, LockOpen } from "lucide-react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import type { Id } from "@repo/backend/convex/_generated/dataModel";
import { LoadBoundary, Loading } from "@/components/affiliate/LoadBoundary";
import { StatementBreakdown } from "@/components/affiliate/StatementBreakdown";
import { useAction } from "@/hooks/useAction";
import {
    accountRows, blockableKeys, describeDraft, describeRow, documentName, mailErrorTexts, maskedText, openedText, paidSaleText, warningsFor, type AdminItem, type AdminStatement,
} from "@/lib/admin-payments";
import { openInNewTab } from "@/lib/open-in-new-tab";
import { formatDay, formatEurCents, type StatementDetails, type StatementItem } from "@/lib/statements";
import { BillingSection } from "./BillingSection";
import { BlockDialog, UnblockDialog } from "./BlockSale";
import { ConfirmDialog } from "./Dialog";
import { AccountChanged, AccountSwitched, PayDialog, TransferRows, useCheckedAccount } from "./PayDialog";
import { RemindButton, statementHref } from "./StatementRow";
import { ActionError, CARD, CopyRow, DANGER, PRIMARY, SECONDARY, Section, Status, Warning } from "./ui";

/** Lädt ein Dokument und zeigt es mit allem, was der Admin damit tun kann. */
export function StatementPage({ statementId, offline }: { statementId: Id<"affiliate_statement">; offline: boolean }) {
    return (
        <div className="max-w-5xl space-y-6 sm:space-y-8">
            <Link href="/admin/payments" className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-medium text-secondary transition-colors hover:text-primary">
                <ArrowLeft size={16} aria-hidden /> Alle Abrechnungen
            </Link>
            <LoadBoundary message="Die Abrechnung konnte nicht geladen werden.">
                <LoadStatement statementId={statementId} offline={offline} />
            </LoadBoundary>
        </div>
    );
}

function LoadStatement({ statementId, offline }: { statementId: Id<"affiliate_statement">; offline: boolean }) {
    const statement = useQuery(api.affiliate_statements.admin.get, { statementId });
    if (statement === undefined) return <Loading offline={offline} />;
    if (statement === null) {
        return (
            <div className={CARD}>
                <p className="font-medium">Dieses Dokument gibt es nicht mehr.</p>
                <p className="mt-1 text-sm text-secondary">War es ein Entwurf, wurde daraus eine Abrechnung, oder es ist nichts mehr offen.</p>
            </div>
        );
    }
    return <StatementView statement={statement} offline={offline} />;
}

type OpenDialog = { kind: "pay" | "unpay" | "cancel" } | { kind: "block" | "unblock"; item: AdminItem } | null;

function StatementView({ statement: s, offline }: { statement: AdminStatement; offline: boolean }) {
    const [dialog, setDialog] = useState<OpenDialog>(null);
    const account = useCheckedAccount(s.payTo);
    const heading = useRef<HTMLHeadingElement>(null);
    const isStatement = s.kind === "statement";
    const { subtitle, status, payable } = describeRow({ ...s, cancelsNumber: s.cancels?.number, cancelledByNumber: s.cancelledBy?.number });
    const close = () => setDialog(null);

    // Beim Öffnen und nach einem Statuswechsel, weil der geklickte Knopf dann weg ist. Erst, wenn kein Fenster mehr offen ist
    const focusedFor = useRef<string | null>(null);
    useEffect(() => {
        if (dialog || focusedFor.current === s.status) return;
        const opening = focusedFor.current === null;
        focusedFor.current = s.status;
        // Nach einer Aktion weiter unten auch hinscrollen, oben steht der neue Status
        heading.current?.focus({ preventScroll: opening });
    }, [dialog, s.status]);

    return (
        <>
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                    <h1 ref={heading} tabIndex={-1} className="scroll-mt-32 text-2xl font-bold tracking-[-0.02em] [overflow-wrap:anywhere] focus:outline-none sm:text-3xl">{s.affiliateName}</h1>
                    <p className="mb-2 mt-1 text-secondary [overflow-wrap:anywhere]">{subtitle}</p>
                    <Status {...status} />
                </div>
                <p className={`text-3xl font-bold tabular-nums tracking-[-0.02em] ${isStatement && s.status === "cancelled" ? "text-secondary line-through" : ""}`}>
                    {formatEurCents((s.liveTotals ?? s).grossEurCents)}
                </p>
            </div>

            {s.cancels && (
                <p className={CARD}>
                    Dieses Dokument storniert <DocumentLink {...s.cancels} />. Es gibt daran nichts zu bezahlen.
                </p>
            )}
            {isStatement && s.cancelledBy && (
                <p className={CARD}>
                    Diese Abrechnung ist ungültig, storniert durch <DocumentLink {...s.cancelledBy} />. Gibt es eine neue, steht sie in der Übersicht.
                </p>
            )}
            {s.status === "draft" && <Draft statement={s} offline={offline} />}

            {payable && (
                <Section title="Überweisen">
                    {warningsFor(s).map((w) => <Warning key={w.title} title={w.title}>{w.text}</Warning>)}
                    {account.changed ? <AccountChanged account={account} /> : <AccountSwitched statement={s} />}
                    {s.payTo ? (
                        <div className={`${CARD} max-w-2xl`}>
                            <TransferRows statement={s} payTo={s.payTo} />
                            <button type="button" onClick={() => setDialog({ kind: "pay" })} disabled={offline || account.changed} className={`${PRIMARY} mt-4`}>
                                Als bezahlt markieren
                            </button>
                        </div>
                    ) : (
                        <Warning title="Kein gültiges Konto">Die Abrechnungsdaten sind unvollständig. Ergänze sie unten, danach steht hier das Konto.</Warning>
                    )}
                </Section>
            )}

            {isStatement && s.status === "paid" && (
                <Section title="Bezahlt">
                    <div className={`${CARD} max-w-2xl`}>
                        <dl className="divide-y divide-border border-b border-border">
                            {s.paidAccount && accountRows(s.paidAccount).map((row) => <CopyRow key={row.label} {...row} />)}
                            {s.paidReference && <CopyRow label="Referenz" text={s.paidReference} copy={s.paidReference} />}
                        </dl>
                        <button type="button" onClick={() => setDialog({ kind: "unpay" })} disabled={offline} className={`${SECONDARY} mt-4`}>
                            Doch nicht bezahlt
                        </button>
                    </div>
                </Section>
            )}

            {s.status !== "draft" && (
                <Section title="Dokument">
                    <DocumentInfo statement={s} offline={offline} />
                </Section>
            )}

            <Section title="Aufschlüsselung">
                <Breakdown statement={s} offline={offline} onAction={(kind, item) => setDialog({ kind, item })} />
            </Section>

            {/* Formular mit eigenem Laden und eigenen Fehlern */}
            <Section title="Abrechnungsdaten">
                <LoadBoundary message="Die Abrechnungsdaten konnten nicht geladen werden.">
                    <BillingSection profileId={s.profileId} offline={offline} />
                </LoadBoundary>
            </Section>

            {s.statusLog.length > 0 && (
                <Section title="Verlauf">
                    <History log={s.statusLog} />
                </Section>
            )}

            {isStatement && (s.status === "pending" || s.status === "paid") && (
                <Section title="Stornieren">
                    <div className={`${CARD} space-y-4`}>
                        {s.status === "paid" ? (
                            <p className="text-sm text-secondary">
                                Eine bezahlte Abrechnung lässt sich nicht stornieren. Wurde das Geld nicht überwiesen, wähl zuerst oben „Doch nicht bezahlt“.
                                Einzelne Sales kannst du trotzdem sperren. Der Betrag ist schon ausgezahlt. {paidSaleText(s.offsetLater)}
                            </p>
                        ) : (
                            <>
                                <p className="text-sm text-secondary">
                                    Die Abrechnung wird ungültig, und was noch offen ist, wird neu berechnet. Nur nötig, wenn etwas falsch ist. Korrigier das vorher, sonst kommt dasselbe Dokument noch einmal.
                                </p>
                                <button type="button" onClick={() => setDialog({ kind: "cancel" })} disabled={offline} className={DANGER}>Abrechnung stornieren</button>
                            </>
                        )}
                    </div>
                </Section>
            )}

            {dialog?.kind === "pay" && <PayDialog statement={s} account={account} offline={offline} onClose={close} />}
            {dialog?.kind === "unpay" && <UnpayDialog statement={s} offline={offline} onClose={close} />}
            {dialog?.kind === "cancel" && <CancelDialog statement={s} offline={offline} onClose={close} />}
            {dialog?.kind === "block" && <BlockDialog item={dialog.item} statement={s} offline={offline} onClose={close} />}
            {dialog?.kind === "unblock" && dialog.item.blocked && (
                <UnblockDialog
                    sale={{
                        paymentId: dialog.item.paymentId, appName: dialog.item.appName, paidAt: dialog.item.paidAt,
                        reason: dialog.item.blocked.reason, blockedAt: dialog.item.blocked.at, blockedByName: dialog.item.blocked.byName ?? "—",
                    }}
                    offline={offline}
                    onClose={close}
                />
            )}
        </>
    );
}

const DocumentLink = ({ _id, number }: { _id: string; number?: string }) => (
    <Link href={statementHref(_id)} className="font-medium text-accent underline underline-offset-4">{number ?? "das andere Dokument"}</Link>
);

function Draft({ statement: s, offline }: { statement: AdminStatement; offline: boolean }) {
    const { why, next } = describeDraft(s.draftReason);
    return (
        <Section title="Noch nicht ausgestellt">
            <div className={`${CARD} space-y-3`}>
                <p>{why}</p>
                <p className="text-secondary">{next}</p>
                {s.draftReason === "billing_incomplete" && <RemindButton row={s} offline={offline} />}
                {s.draftReason === "no_issuer" && (
                    <Link href="/admin/payments" className={PRIMARY}>Zu den Ausstellern</Link>
                )}
                {!s.isMailReachable && <p className="text-sm text-amber-200">Nicht per E-Mail erreichbar: Es gibt weder ein Login mit E-Mail noch eine Kontakt-E-Mail.</p>}
            </div>
        </Section>
    );
}

const PDF_ERRORS = {
    blocked: "Dein Browser hat den neuen Tab blockiert. Erlaub Pop-ups für diese Seite und versuch es noch einmal.",
    missing: "Das PDF ist noch nicht fertig. Bitte versuch es später noch einmal.",
    failed: "Das PDF konnte nicht geladen werden. Bitte versuch es noch einmal.",
};

function DocumentInfo({ statement: s, offline }: { statement: AdminStatement; offline: boolean }) {
    const convex = useConvex();
    const retryPdf = useMutation(api.affiliate_statements.admin.retryPdf);
    const retry = useAction();
    const [opening, setOpening] = useState(false);
    const [pdfError, setPdfError] = useState<string | null>(null);

    const openPdf = async () => {
        if (opening) return;
        setOpening(true);
        setPdfError(null);
        const result = await openInNewTab(() => convex.query(api.affiliate_statements.mine.getPdfUrl, { statementId: s._id }));
        setOpening(false);
        if (result in PDF_ERRORS) setPdfError(PDF_ERRORS[result as keyof typeof PDF_ERRORS]);
    };
    const onRetry = async () => {
        if (await retry.run(() => retryPdf({ statementId: s._id }))) toast.success("Das PDF wird neu erzeugt.");
    };

    return (
        <div className="space-y-3">
            {!s.hasPdf && (
                <Warning title="PDF fehlt">
                    <p>
                        {s.pdfError ?? "Direkt nach dem Ausstellen ist das normal. Dauert es länger als ein paar Minuten, erzeug es neu."}{" "}
                        {s.kind === "statement" && s.status === "cancelled"
                            ? "Zu dieser stornierten Abrechnung bekommt der Affiliate keine Nachricht mehr, nur zum Storno-Dokument."
                            : s.isMailReachable
                              ? "Der Affiliate wird erst benachrichtigt, wenn das PDF da ist."
                              : "Der Affiliate ist nicht per E-Mail erreichbar. Schick ihm das PDF selbst, sobald es da ist."}
                    </p>
                    <div className="mt-3 space-y-3">
                        <button type="button" onClick={onRetry} disabled={retry.busy || offline} className={SECONDARY}>
                            {retry.busy ? "Startet …" : "Erneut erzeugen"}
                        </button>
                        <ActionError>{retry.error}</ActionError>
                    </div>
                </Warning>
            )}
            {s.mailError.length > 0 && <MailFailed statement={s} offline={offline} />}
            <div className={`${CARD} space-y-4`}>
                <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                    <Info label="Nummer">{documentName(s)}</Info>
                    <Info label="Ausgestellt am">{s.issuedAt === undefined ? "—" : formatDay(s.issuedAt)}</Info>
                    <Info label="Aussteller">{s.issuer?.name ?? "—"}</Info>
                    <Info label="Empfänger auf dem Dokument">{s.recipient?.name ?? "—"}</Info>
                    <Info label="Affiliate">{openedText(s)}</Info>
                    <Info label="E-Mail">
                        {s.isMailReachable ? "Erreichbar" : (
                            <>
                                <span className="text-amber-200">Nicht per E-Mail erreichbar</span>
                                <span className="mt-0.5 block text-sm font-normal text-secondary">Trag unten eine Kontakt-E-Mail ein oder schick das PDF selbst.</span>
                            </>
                        )}
                    </Info>
                </dl>
                {s.hasPdf && (
                    <button type="button" onClick={openPdf} disabled={opening || offline} className={SECONDARY}>
                        <FileText size={16} aria-hidden /> {opening ? "Lädt …" : "PDF öffnen"}
                    </button>
                )}
                <ActionError>{pdfError}</ActionError>
            </div>
        </div>
    );
}

function MailFailed({ statement: s, offline }: { statement: AdminStatement; offline: boolean }) {
    const resendMail = useMutation(api.affiliate_statements.admin.resendMail);
    const { busy, error, run } = useAction();
    // Gilt nur für diesen Fehler: Scheitert auch der neue Versuch, ist der Knopf wieder da
    const failure = Math.max(...s.mailError.map((e) => e.failedAt));
    const [sentFor, setSentFor] = useState<number | null>(null);
    const onClick = async () => {
        if (await run(() => resendMail({ statementId: s._id }))) setSentFor(failure);
    };
    return (
        <Warning title="E-Mail nicht verschickt">
            {mailErrorTexts(s.mailError).map((text) => <p key={text}>{text}</p>)}
            <div className="mt-3 space-y-3">
                {sentFor === failure ? (
                    <p role="status" className="font-medium text-primary">Wird gesendet. Hat es geklappt, verschwindet dieser Hinweis. Das kann bis zu einer halben Stunde dauern.</p>
                ) : s.isMailReachable ? (
                    <button type="button" onClick={onClick} disabled={busy || offline} className={SECONDARY}>
                        {busy ? "Startet …" : "E-Mail erneut senden"}
                    </button>
                ) : (
                    <p>Trag unten eine Kontakt-E-Mail ein, danach kannst du sie hier erneut senden.</p>
                )}
                <ActionError>{error}</ActionError>
            </div>
        </Warning>
    );
}

const Info = ({ label, children }: { label: string; children: ReactNode }) => (
    <div className="min-w-0">
        <dt className="text-sm text-secondary">{label}</dt>
        <dd className="font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
);

function Breakdown({ statement: s, offline, onAction }: {
    statement: AdminStatement; offline: boolean; onAction: (kind: "block" | "unblock", item: AdminItem) => void;
}) {
    if (s.linesError) return <Warning title="Die Zeilen lassen sich gerade nicht berechnen">{s.linesError}</Warning>;
    if (s.items.length === 0) {
        return <p className={`${CARD} text-sm text-secondary`}>Heute ist nichts mehr offen. Der Entwurf verschwindet beim nächsten Lauf.</p>;
    }

    const items = new Map(s.items.map((item) => [item.key, item]));
    // Auf stornierten Dokumenten hätte Sperren keine sichtbare Wirkung, die Sales stehen auf dem neuen
    const actionKeys = s.kind === "statement" && s.status !== "cancelled" ? blockableKeys(s.items) : new Set<string>();
    const shown: StatementDetails = {
        ...s,
        ...s.liveTotals,
        // Das Konto steht hier vollständig unter „Überweisen“ oder „Bezahlt“
        payout: undefined,
        paidTo: undefined,
        cancelsNumber: s.cancels?.number,
        cancelledByNumber: s.cancelledBy?.number,
        items: s.items.map((item) => ({ ...item, isBlocked: item.blocked !== null })),
    };
    const action = ({ key }: StatementItem) => {
        const item = items.get(key);
        if (!item || !actionKeys.has(key)) return null;
        const [kind, label, Icon] = item.blocked ? (["unblock", "Freigeben", LockOpen] as const) : (["block", "Sperren", Lock] as const);
        return (
            <button
                type="button" onClick={() => onAction(kind, item)} disabled={offline}
                aria-label={`Sale ${item.appName} vom ${formatDay(item.paidAt)} ${label.toLowerCase()}`}
                className="ml-auto flex min-h-11 items-center gap-1.5 text-secondary transition-colors hover:text-accent disabled:opacity-50 xl:ml-0 xl:min-h-6"
            >
                <Icon size={14} aria-hidden /> {label}
            </button>
        );
    };
    return (
        <div className="space-y-3">
            {s.liveTotals && (
                <Warning title="Seit dem letzten Lauf hat sich etwas geändert">
                    Beim letzten Lauf waren es {formatEurCents(s.grossEurCents)}, heute sind es {formatEurCents(s.liveTotals.grossEurCents)}. Unten steht der heutige Stand.
                </Warning>
            )}
            <div className={CARD}>
                <StatementBreakdown statement={shown} commissionNote="Davon geht der vereinbarte Satz als Provision an den Affiliate." renderAction={action} />
            </div>
        </div>
    );
}

const LOG_LABELS = { paid: "Als bezahlt markiert", pending: "Zurück auf ausstehend", cancelled: "Storniert" };

const History = ({ log }: { log: AdminStatement["statusLog"] }) => (
    <ol className={`${CARD} space-y-3 text-sm`}>
        {log.map(({ status, at, byName, reference, account }, i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
                <span className="font-medium">{LOG_LABELS[status]}</span>
                <span className="text-secondary">
                    {" "}am {formatDay(at)}{byName && ` von ${byName}`}
                    {account && ` · ${maskedText(account)}`}{reference && ` · Referenz ${reference}`}
                </span>
            </li>
        ))}
    </ol>
);

function UnpayDialog({ statement: s, offline, onClose }: { statement: AdminStatement; offline: boolean; onClose: () => void }) {
    const markUnpaid = useMutation(api.affiliate_statements.admin.markUnpaid);
    return (
        <ConfirmDialog
            title="Doch nicht bezahlt?" confirmLabel="Auf ausstehend setzen" busyLabel="Speichert …" offline={offline} onClose={onClose}
            onConfirm={async () => {
                await markUnpaid({ statementId: s._id });
                toast.success("Die Abrechnung ist wieder ausstehend.");
            }}
        >
            <p>
                {formatEurCents(s.grossEurCents)} an <strong className="[overflow-wrap:anywhere]">{s.affiliateName}</strong> gelten danach wieder als offen.
            </p>
            <p className="text-secondary">
                {s.isMailReachable && "Der Affiliate wurde schon über die Zahlung informiert. "}Hiervon erfährt er nichts. Sag ihm selbst Bescheid, wenn kein Geld kommt.
            </p>
        </ConfirmDialog>
    );
}

function CancelDialog({ statement: s, offline, onClose }: { statement: AdminStatement; offline: boolean; onClose: () => void }) {
    const cancel = useMutation(api.affiliate_statements.admin.cancel);
    return (
        <ConfirmDialog
            title={`${documentName(s)} stornieren`} confirmLabel="Stornieren" busyLabel="Storniert …" danger offline={offline} onClose={onClose}
            onConfirm={async () => {
                await cancel({ statementId: s._id });
                toast.success("Storniert. Was noch offen ist, wird gerade neu berechnet.");
            }}
        >
            <p>{formatEurCents(s.grossEurCents)} an <strong className="[overflow-wrap:anywhere]">{s.affiliateName}</strong></p>
            <Warning title="Ist der Fehler schon behoben?">
                Korrigier zuerst die Abrechnungsdaten oder sperr den falschen Sale. Sonst kommt gleich dasselbe Dokument noch einmal.
            </Warning>
            <p>Danach passiert Folgendes:</p>
            <ul className="list-disc space-y-1.5 pl-5 text-secondary">
                <li>Das Dokument wird ungültig. Dazu entsteht ein Storno-Dokument mit eigener Nummer. Rückgängig machen geht nicht.</li>
                <li>
                    {s.isMailReachable
                        ? "Der Affiliate wird informiert, sobald das PDF des Storno-Dokuments fertig ist."
                        : "Der Affiliate ist nicht per E-Mail erreichbar. Sag ihm am besten selbst Bescheid."}
                </li>
                <li>Was noch offen ist, wird sofort neu berechnet. Entsteht eine neue Abrechnung, kann ein anderer Monat daraufstehen.</li>
            </ul>
            <p className="text-secondary">Hast du schon überwiesen, storniere nicht, sondern markier die Abrechnung als bezahlt.</p>
        </ConfirmDialog>
    );
}
