import type { ReactNode } from "react";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import { BillingLink } from "@/components/admin/BillingDialog";
import { formatAmount, formatUsd, typeLabel, type AffiliateRow } from "@/lib/affiliates";

interface AffiliateCardProps {
    row: AffiliateRow;
    appNames: string[];
    onEdit: () => void;
    onBilling: () => void;
    onDelete: () => void;
}

/** Ein Affiliate in der mobilen Übersicht: Geld und Trichter sofort, der Rest zum Aufklappen. */
export function AffiliateCard({ row, appNames, onEdit, onBilling, onDelete }: AffiliateCardProps) {
    const { stats } = row;
    const funnel = [
        { label: "Views", value: stats.linkViews },
        { label: "Klicks", value: stats.storeClicks },
        { label: "Referred", value: stats.referredUsers },
        { label: "Converted", value: stats.convertedUsers },
    ];

    return (
        <li className="min-w-0 rounded-2xl border border-border bg-surface">
            <div className="flex items-start gap-3 p-4 pb-0">
                <div className="min-w-0 flex-1">
                    <h3 className="truncate text-lg font-bold">{row.name}</h3>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-secondary">
                        <span className="break-all font-mono text-accent">{row.affiliateCode}</span>
                        <span className="inline-flex items-center gap-1.5">
                            <span aria-hidden className={`h-2 w-2 rounded-full ${row.isActive ? "bg-green-400" : "bg-red-400"}`} />
                            {row.isActive ? "Aktiv" : "Inaktiv"}
                        </span>
                    </p>
                </div>
                <button
                    onClick={onEdit}
                    aria-label={`${row.name} bearbeiten`}
                    className="-mr-1.5 -mt-1.5 rounded-xl p-3 text-secondary transition-colors hover:bg-surface2 hover:text-primary"
                >
                    <Pencil size={18} />
                </button>
            </div>

            <dl className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-4 pt-4">
                <div className="min-w-0">
                    <dt className="text-sm text-secondary">Umsatz</dt>
                    <dd className="text-2xl font-bold tabular-nums tracking-[-0.02em]">{formatUsd(stats.revenue)}</dd>
                </div>
                <div className="text-right">
                    <dt className="text-sm text-secondary">Netto</dt>
                    <dd className={`text-lg font-semibold tabular-nums ${stats.net < 0 ? "text-red-400" : ""}`}>{formatUsd(stats.net)}</dd>
                </div>
            </dl>

            <dl className="mx-4 mt-4 grid grid-cols-4 gap-2 border-t border-border py-3">
                {funnel.map(({ label, value }) => (
                    <div key={label} className="flex min-w-0 flex-col-reverse">
                        <dt className="truncate text-xs text-secondary">{label}</dt>
                        <dd className="font-semibold tabular-nums">{value.toLocaleString("de-DE")}</dd>
                    </div>
                ))}
            </dl>

            <div className="border-t border-border px-4 py-1">
                <BillingLink row={row} onClick={onBilling} className="w-full justify-between" />
            </div>

            <details className="group border-t border-border">
                <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold text-secondary [&::-webkit-details-marker]:hidden">
                    Alle Zahlen
                    <ChevronDown size={18} aria-hidden className="transition-transform group-open:rotate-180" />
                </summary>
                <dl className="space-y-2.5 px-4 pb-4 text-sm">
                    <Detail label="Verdienst">{stats.earned !== null ? formatUsd(stats.earned) : "—"}</Detail>
                    <Detail label="Proceeds">{formatUsd(stats.proceeds)}</Detail>
                    <Detail label="Verlängerungen">{row.commissionOnRenewals || stats.hasRenewals ? stats.renewals : "Ohne Provision"}</Detail>
                    <Detail label="Aktive Trials">{stats.activeTrials ?? 0}</Detail>
                    <Detail label="Click-Through-Rate">{stats.clickThroughRate.toFixed(1)}%</Detail>
                    <Detail label="Conversion-Rate">{stats.conversionRate.toFixed(1)}%</Detail>
                    <Detail label="Trial-Conversion">{(stats.trialConversionRate ?? 0).toFixed(1)}%</Detail>
                    <Detail label="Kündigungen">{stats.cancelRate.toFixed(1)}%</Detail>
                    <Detail label="Rückerstattungen">{stats.refundRate.toFixed(1)}%</Detail>
                    <Detail label={typeLabel(row.commissionType)}>{formatAmount(row.commissionType, row.commissionAmount)}</Detail>
                    <Detail label="Apps">
                        {appNames.length > 0 ? appNames.join(", ") : <span className="text-red-400">Keine</span>}
                    </Detail>
                    {row.email && <Detail label="E-Mail">{row.email}</Detail>}
                </dl>
                {row.isStandalone && (
                    <button onClick={onDelete} className="mx-2 mb-3 flex items-center gap-2 rounded-xl px-2 py-2.5 font-semibold text-sm text-red-400">
                        <Trash2 size={16} /> Affiliate löschen
                    </button>
                )}
            </details>
        </li>
    );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex justify-between gap-6">
            <dt className="shrink-0 text-secondary">{label}</dt>
            <dd className="min-w-0 text-right font-medium tabular-nums [overflow-wrap:anywhere]">{children}</dd>
        </div>
    );
}
