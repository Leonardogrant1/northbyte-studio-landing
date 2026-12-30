"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import type { Id } from "@repo/backend/convex/_generated/dataModel";
import { LoadBoundary, Loading } from "@/components/affiliate/LoadBoundary";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNow } from "@/hooks/useNow";
import { useOffline } from "@/hooks/useOffline";
import {
    collectBalances, describeBalance, describeRun, latestPeriod, periodOf, periodsUntil, runStatus, samePeriod, sortRows, sumPending,
    type OpenBalance, type Overview, type OverviewRow, type Period,
} from "@/lib/admin-payments";
import { formatEurCents, formatPeriod } from "@/lib/statements";
import { BlockedSales } from "./BlockSale";
import { ConfirmDialog } from "./Dialog";
import { Issuers, NoIssuer } from "./Issuers";
import { PayFromList } from "./PayDialog";
import { rowId, StatementRow } from "./StatementRow";
import { StatementPage } from "./StatementView";
import { CARD, SECONDARY, Section, Warning } from "./ui";

/** Übersicht, oder mit ?doc=<Id> ein einzelnes Dokument. */
export function PaymentsPage() {
    const user = useCurrentUser();
    const offline = useOffline();
    const doc = useSearchParams().get("doc");
    const now = useNow();
    // Ohne eigene Wahl immer der neueste Monat, auch wenn die Seite über den Monatswechsel offen bleibt
    const [chosen, setPeriod] = useState<Period | null>(null);
    const period = chosen ?? latestPeriod(now);

    // RoleGuard leitet andere Rollen um; bis die Rolle bekannt ist, darf hier nichts geladen werden
    if (user?.type !== "admin") return <Loading offline={offline} />;
    return (
        <>
            {offline && (
                <p role="status" className="mb-6 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                    Keine Verbindung. Die Zahlen können veraltet sein, Änderungen gehen wieder, sobald du online bist.
                </p>
            )}
            {doc
                ? <StatementPage key={doc} statementId={doc as Id<"affiliate_statement">} offline={offline} />
                : <OverviewPage period={period} onPeriod={setPeriod} now={now} offline={offline} />}
        </>
    );
}

function OverviewPage({ period, onPeriod, now, offline }: { period: Period; onPeriod: (p: Period) => void; now: number; offline: boolean }) {
    const [rerunning, setRerunning] = useState(false);
    // Hier statt in der Zeile: Die verschwindet, wenn jemand anderes schneller bezahlt, das Fenster muss es dann noch sagen
    const [paying, setPaying] = useState<Id<"affiliate_statement"> | null>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const lastPaying = useRef<string | null>(null);

    // Nach dem Bezahlen gibt es den geklickten Knopf nicht mehr, der Fokus geht dann an die Zeile oder nach oben
    useEffect(() => {
        const last = lastPaying.current;
        lastPaying.current = paying;
        if (paying || !last || (document.activeElement && document.activeElement !== document.body)) return;
        (document.getElementById(rowId(last)) ?? heading.current)?.focus();
    }, [paying]);

    return (
        <div className="max-w-5xl space-y-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 basis-60">
                    <h1 ref={heading} tabIndex={-1} className="mb-1 text-2xl font-bold tracking-[-0.02em] focus:outline-none sm:text-3xl">Payments</h1>
                    <p className="text-secondary">{describeRun(now)}</p>
                </div>
                <button type="button" onClick={() => setRerunning(true)} disabled={offline} className={SECONDARY}>
                    <RefreshCw size={16} aria-hidden /> Lauf erneut starten
                </button>
            </div>
            <LoadBoundary message="Der letzte Lauf konnte nicht geladen werden.">
                <RunArea now={now} offline={offline} onRerun={() => setRerunning(true)} />
            </LoadBoundary>
            <LoadBoundary message="Die Aussteller konnten nicht geladen werden.">
                <IssuerArea place="top" offline={offline} />
            </LoadBoundary>
            <LoadBoundary message="Die offenen Abrechnungen konnten nicht geladen werden.">
                <OpenArea period={period} offline={offline} onPay={setPaying} />
            </LoadBoundary>
            <LoadBoundary key={`${period.year}-${period.month}`} message="Die Abrechnungen dieses Monats konnten nicht geladen werden.">
                <MonthArea period={period} onPeriod={onPeriod} now={now} offline={offline} onPay={setPaying} />
            </LoadBoundary>
            <LoadBoundary message="Die Minusbeträge konnten nicht geladen werden.">
                <BalanceArea />
            </LoadBoundary>
            <LoadBoundary message="Die gesperrten Sales konnten nicht geladen werden.">
                <BlockedArea offline={offline} />
            </LoadBoundary>
            <LoadBoundary message="Die Aussteller konnten nicht geladen werden.">
                <IssuerArea place="bottom" offline={offline} />
            </LoadBoundary>
            {paying && <PayFromList key={paying} statementId={paying} offline={offline} onClose={() => setPaying(null)} />}
            {rerunning && <RerunDialog offline={offline} onClose={() => setRerunning(false)} />}
        </div>
    );
}

/** Letzter Lauf, und ob einer fehlt oder Fehler hatte. Vor dem ersten steht hier nichts. */
function RunArea({ now, offline, onRerun }: { now: number; offline: boolean; onRerun: () => void }) {
    const run = useQuery(api.affiliate_statements.admin.lastRun, {});
    if (!run) return null;
    const { text, missing, failed } = runStatus(run.last, now);
    if (!text && !missing) return null;
    const again = run.isActive ? (
        <p>Ein neuer Versuch läuft gerade oder ist geplant. Fehlt nur der Wechselkurs, versuchen wir es jede Stunde.</p>
    ) : (
        <button type="button" onClick={onRerun} disabled={offline} className={`${SECONDARY} mt-3`}>Lauf erneut starten</button>
    );
    return (
        <div className={`${text ? "!mt-2" : "!mt-5"} space-y-4`}>
            {text && <p className="text-sm text-secondary">{text}</p>}
            {missing ? (
                <Warning title={`Der Lauf für ${missing} ist nicht fertig geworden`}>
                    <p>Es können Abrechnungen fehlen. Ein neuer Lauf stellt nur aus, was noch offen ist.</p>
                    {again}
                </Warning>
            ) : failed > 0 && (
                <Warning title={failed === 1 ? "Ein Affiliate konnte nicht abgerechnet werden" : `${failed} Affiliates konnten nicht abgerechnet werden`}>
                    <p>Starte den Lauf erneut. Klappt es wieder nicht, steht der Grund in den Convex-Logs.</p>
                    {again}
                </Warning>
            )}
        </div>
    );
}

/** Ohne Aussteller steht das Formular oben, sonst die Liste unten. Beide Stellen teilen sich ein Abo. */
function IssuerArea({ place, offline }: { place: "top" | "bottom"; offline: boolean }) {
    const issuers = useQuery(api.affiliate_billing.queries.listIssuers, {});
    if (!issuers) return null;
    if (issuers.length === 0) return place === "top" ? <NoIssuer offline={offline} /> : null;
    return place === "bottom" ? <Issuers issuers={issuers} offline={offline} /> : null;
}

type OnPay = (id: OverviewRow["_id"]) => void;

function OpenArea({ period, offline, onPay }: { period: Period; offline: boolean; onPay: OnPay }) {
    const open = useQuery(api.affiliate_statements.admin.listOpen, {});
    return open === undefined ? <Loading offline={offline} /> : <OpenSummary open={open} period={period} offline={offline} onPay={onPay} />;
}

/** Was insgesamt zu überweisen ist, und darunter alles Offene aus anderen Monaten. */
function OpenSummary({ open, period, offline, onPay }: { open: Overview; period: Period; offline: boolean; onPay: OnPay }) {
    const { count, eurCents } = sumPending(open.documents);
    const drafts = open.documents.filter((d) => d.status === "draft").length;
    const others = open.documents.filter((d) => !samePeriod(periodOf(d), period));
    return (
        <>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-5 rounded-2xl bg-[#07468f] p-4 sm:grid-cols-3 sm:p-6">
                <Figure label="Noch zu überweisen" className="col-span-2 sm:col-span-1">{formatEurCents(eurCents)}</Figure>
                <Figure label="Offene Abrechnungen">{count}</Figure>
                <Figure label="Entwürfe">{drafts}</Figure>
            </dl>
            {others.length > 0 && (
                <Section title="Offen aus anderen Monaten">
                    <Rows rows={others} offline={offline} onPay={onPay} />
                </Section>
            )}
        </>
    );
}

const Figure = ({ label, className = "", children }: { label: string; className?: string; children: string | number }) => (
    <div className={`min-w-0 ${className}`}>
        <dt className="text-sm text-white/85">{label}</dt>
        <dd className="mt-0.5 text-[1.375rem] font-bold tabular-nums tracking-[-0.02em] [overflow-wrap:anywhere] sm:text-3xl">{children}</dd>
    </div>
);

const Rows = ({ rows, offline, onPay }: { rows: OverviewRow[]; offline: boolean; onPay: OnPay }) => (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface2/50">
        {sortRows(rows).map((row) => <StatementRow key={row._id} row={row} offline={offline} onPay={onPay} />)}
    </ul>
);

function MonthArea({ period, onPeriod, now, offline, onPay }: {
    period: Period; onPeriod: (p: Period) => void; now: number; offline: boolean; onPay: OnPay;
}) {
    const month = useQuery(api.affiliate_statements.admin.list, period);
    const periods = periodsUntil(latestPeriod(now));
    const value = ({ year, month: m }: Period) => `${year}-${m}`;
    const title = formatPeriod(period.year, period.month);
    const pending = month && sumPending(month.documents);
    return (
        <Section
            title={pending && pending.count > 0 ? `${title} · ${pending.count} offen · ${formatEurCents(pending.eurCents)}` : title}
            aside={
                <select
                    aria-label="Monat wählen"
                    value={value(period)}
                    onChange={(e) => onPeriod(periods.find((p) => value(p) === e.target.value) ?? period)}
                    className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm font-medium text-primary focus:border-accent focus:outline-none"
                >
                    {periods.map((p) => <option key={value(p)} value={value(p)}>{formatPeriod(p.year, p.month)}</option>)}
                </select>
            }
        >
            {month === undefined ? (
                <Loading offline={offline} />
            ) : month.documents.length === 0 ? (
                <div className={`${CARD} py-10 text-center`}>
                    <p className="font-medium">Keine Abrechnungen für {title}</p>
                    <p className="mx-auto mt-1 max-w-md text-sm text-secondary">Ausgestellt wird am 1. eines Monats, immer für den vorletzten Monat.</p>
                </div>
            ) : (
                <Rows rows={month.documents} offline={offline} onPay={onPay} />
            )}
        </Section>
    );
}

function BalanceArea() {
    const open = useQuery(api.affiliate_statements.admin.listOpen, {});
    const balances = open ? collectBalances(open) : [];
    return balances.length > 0 ? <Balances balances={balances} /> : null;
}

const Balances = ({ balances }: { balances: OpenBalance[] }) => (
    <Section title="Minusbeträge">
        <p className="max-w-2xl text-sm text-secondary">
            Diese Affiliates haben mehr bekommen, als ihnen zusteht, zum Beispiel nach einer Erstattung.
        </p>
        <ul className="divide-y divide-border rounded-2xl border border-border bg-surface2/50">
            {balances.map((b) => (
                <li key={b.profileId} className="p-4 sm:px-6">
                    <div className="flex items-baseline justify-between gap-4">
                        <h3 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{b.affiliateName}</h3>
                        <p className="shrink-0 font-bold tabular-nums">{formatEurCents(b.openBalanceEurCents)}</p>
                    </div>
                    <p className={`mt-1 max-w-2xl text-sm [overflow-wrap:anywhere] ${describeBalance(b).todo ? "text-amber-200" : "text-secondary"}`}>
                        {describeBalance(b).text}
                    </p>
                </li>
            ))}
        </ul>
    </Section>
);

function BlockedArea({ offline }: { offline: boolean }) {
    const sales = useQuery(api.affiliate_statements.admin.listBlocked, {});
    return sales === undefined ? <Loading offline={offline} /> : <BlockedSales sales={sales} offline={offline} />;
}

function RerunDialog({ offline, onClose }: { offline: boolean; onClose: () => void }) {
    const rerun = useMutation(api.affiliate_statements.admin.rerun);
    return (
        <ConfirmDialog
            title="Lauf erneut starten" confirmLabel="Lauf starten" busyLabel="Startet …" offline={offline} onClose={onClose}
            onConfirm={async () => {
                await rerun({});
                toast.success("Der Lauf ist gestartet. Neue Abrechnungen erscheinen hier von selbst.");
            }}
        >
            <p>Der Lauf rechnet alle Affiliates noch einmal durch und stellt aus, was bis zum vorletzten Monat noch offen ist.</p>
            <ul className="list-disc space-y-1.5 pl-5 text-secondary">
                <li>Dabei können echte Dokumente entstehen, über die Affiliates informiert werden.</li>
                <li>Schon ausgestellte Abrechnungen ändern sich nicht, und nichts wird doppelt abgerechnet.</li>
            </ul>
        </ConfirmDialog>
    );
}
