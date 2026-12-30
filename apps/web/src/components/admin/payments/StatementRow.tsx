"use client";

import Link from "next/link";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import { useAction } from "@/hooks/useAction";
import { describeBalance, describeRow, openedText, type OverviewRow } from "@/lib/admin-payments";
import { formatEurCents } from "@/lib/statements";
import { ActionError, SECONDARY, Status } from "./ui";

/** Für den Fokus, wenn das Fenster zum Bezahlen zugeht. */
export const rowId = (id: string) => `statement-${id}`;
export const statementHref = (id: string) => `/admin/payments?doc=${id}`;

/** Eine Abrechnung in der Liste, mit der Aktion, die gerade dran ist. */
export function StatementRow({ row, offline, onPay }: { row: OverviewRow; offline: boolean; onPay: (id: OverviewRow["_id"]) => void }) {
    const { subtitle, status, payable } = describeRow(row);
    const issued = row.status !== "draft";
    const notes = [
        ...(issued && !row.hasPdf ? ["PDF fehlt"] : []),
        ...(row.hasMailError ? ["E-Mail nicht verschickt"] : []),
        ...(row.hasBlockedLines ? ["Enthält einen gesperrten Sale"] : []),
        ...(row.openBalanceEurCents !== undefined && (payable || !issued) ? [describeBalance({ openBalanceEurCents: row.openBalanceEurCents, balanceIssuers: row.balanceIssuers }).short] : []),
        ...(!row.isMailReachable ? ["Nicht per E-Mail erreichbar"] : []),
    ];

    return (
        <li className="relative p-4 transition-colors hover:bg-surface2/60 sm:px-6">
            <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                    <h3 className="font-semibold [overflow-wrap:anywhere]">
                        {/* Die ganze Zeile führt zur Detailansicht, Knöpfe liegen darüber */}
                        <Link id={rowId(row._id)} href={statementHref(row._id)} className="after:absolute after:inset-0 hover:text-accent">{row.affiliateName}</Link>
                    </h3>
                    <p className="mt-0.5 flex flex-wrap gap-x-1 text-sm text-secondary [overflow-wrap:anywhere]">
                        {/* Umbruch nur zwischen den Teilen, nicht mitten in der Nummer */}
                        {subtitle.split(" · ").map((part, i, parts) => <span key={part}>{part}{i < parts.length - 1 && " ·"}</span>)}
                    </p>
                </div>
                <p className={`shrink-0 text-lg font-bold tabular-nums ${row.kind === "statement" && row.status === "cancelled" ? "text-secondary line-through" : ""}`}>
                    {formatEurCents(row.grossEurCents)}
                </p>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                <div className="flex min-w-0 flex-1 basis-60 flex-wrap items-center gap-x-4 gap-y-1.5 text-sm sm:basis-0">
                    <Status {...status} />
                    {issued && <span className="text-secondary">{openedText(row)}</span>}
                    {notes.map((note) => (
                        <span key={note} className="rounded-md bg-amber-500/10 px-2 py-0.5 font-medium text-amber-200">{note}</span>
                    ))}
                </div>
                <div className="relative">
                    {payable && (
                        <button type="button" onClick={() => onPay(row._id)} disabled={offline} aria-label={`${row.affiliateName}: als bezahlt markieren`} className={SECONDARY}>
                            Als bezahlt markieren
                        </button>
                    )}
                    {row.status === "draft" && row.draftReason === "billing_incomplete" && <RemindButton className="sm:items-end" row={row} offline={offline} />}
                </div>
            </div>
        </li>
    );
}

export function RemindButton({ row, offline, className = "" }: { row: Pick<OverviewRow, "profileId" | "affiliateName">; offline: boolean; className?: string }) {
    const remind = useMutation(api.affiliate_statements.admin.remind);
    const { busy, error, run } = useAction();
    const onClick = async () => {
        if (await run(() => remind({ profileId: row.profileId }))) toast.success(`${row.affiliateName} wird an die fehlenden Daten erinnert.`);
    };
    return (
        <div className={`flex flex-col items-start gap-2 ${className}`}>
            <button type="button" onClick={onClick} disabled={busy || offline} aria-label={`${row.affiliateName} erinnern`} className={SECONDARY}>
                {busy ? "Sendet …" : "Erinnern"}
            </button>
            <ActionError>{error}</ActionError>
        </div>
    );
}
