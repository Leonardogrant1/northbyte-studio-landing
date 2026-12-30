"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import { paidSaleText, type AdminItem, type AdminStatement, type BlockedSale } from "@/lib/admin-payments";
import { formatDay, formatUsdCents } from "@/lib/statements";
import { ConfirmDialog } from "./Dialog";
import { CARD, INPUT, SECONDARY, Section } from "./ui";

const effect = (status: AdminStatement["status"], offsetLater: AdminStatement["offsetLater"]) => ({
    draft: "Der Entwurf wird sofort ohne diesen Sale neu berechnet. Ist es der einzige, verschwindet der Entwurf.",
    pending: "Diese Abrechnung ändert sich nicht. Soll der Sale nicht ausgezahlt werden, storniere sie danach: Die neue kommt ohne ihn.",
    paid: `Der Betrag ist schon ausgezahlt. ${paidSaleText(offsetLater)}`,
    cancelled: "",
}[status]);

/** Sale sperren; ohne Begründung geht es nicht. */
export function BlockDialog({ item, statement, offline, onClose }: { item: AdminItem; statement: AdminStatement; offline: boolean; onClose: () => void }) {
    const setBlocked = useMutation(api.affiliate_statements.admin.setBlocked);
    const [reason, setReason] = useState("");
    const block = async () => {
        await setBlocked({ paymentId: item.paymentId, blocked: true, reason: reason.trim() });
        toast.success("Sale gesperrt.");
    };
    return (
        <ConfirmDialog
            title="Sale sperren" confirmLabel="Sperren" busyLabel="Sperrt …" danger disabled={!reason.trim()} offline={offline}
            onConfirm={block} onClose={onClose}
        >
            <p className="[overflow-wrap:anywhere]">
                {item.appName}, {formatDay(item.paidAt)}: Für diesen Sale gibt es dann keine Provision. {effect(statement.status, statement.offsetLater)}
            </p>
            <div>
                <label htmlFor="block-reason" className="mb-1.5 block text-sm font-medium text-secondary">Begründung</label>
                <textarea
                    id="block-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} aria-required aria-describedby="block-reason-hint"
                    className={`${INPUT} border-border`}
                />
                <p id="block-reason-hint" className="mt-1.5 text-sm text-secondary">Der Affiliate sieht, dass der Sale gesperrt ist, aber nicht warum.</p>
            </div>
        </ConfirmDialog>
    );
}

type Unblockable = Pick<BlockedSale, "paymentId" | "appName" | "reason" | "blockedAt" | "blockedByName"> & { paidAt: number | null };

export function UnblockDialog({ sale, offline, onClose }: { sale: Unblockable; offline: boolean; onClose: () => void }) {
    const setBlocked = useMutation(api.affiliate_statements.admin.setBlocked);
    const unblock = async () => {
        await setBlocked({ paymentId: sale.paymentId, blocked: false });
        toast.success("Sale freigegeben.");
    };
    return (
        <ConfirmDialog title="Sale freigeben" confirmLabel="Freigeben" busyLabel="Gibt frei …" offline={offline} onConfirm={unblock} onClose={onClose}>
            <p className="[overflow-wrap:anywhere]">
                {sale.appName}{sale.paidAt !== null && `, ${formatDay(sale.paidAt)}`}. Gesperrt am {formatDay(sale.blockedAt)} von {sale.blockedByName}: „{sale.reason}“
            </p>
            <p>
                Der Sale bringt danach wieder Provision. Steht er auf keiner gültigen Abrechnung, wird sofort neu gerechnet. Ist er schon fällig und fehlt sonst nichts, entsteht eine Abrechnung.
            </p>
        </ConfirmDialog>
    );
}

/** Alle gesperrten Sales, auch wenn sie auf keinem Dokument mehr stehen. */
export function BlockedSales({ sales, offline }: { sales: BlockedSale[]; offline: boolean }) {
    const [selected, setSelected] = useState<BlockedSale | null>(null);
    return (
        <Section title="Gesperrte Sales">
            {sales.length === 0 ? (
                <p className={`${CARD} text-sm text-secondary`}>Keine. Sperren kannst du einen Sale in der Detailansicht einer Abrechnung.</p>
            ) : (
                <ul className="divide-y divide-border rounded-2xl border border-border bg-surface2/50">
                    {sales.map((sale) => (
                        <li key={sale.paymentId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4 sm:px-6">
                            <div className="min-w-0 flex-1 basis-60 text-sm [overflow-wrap:anywhere]">
                                <h3 className="text-base font-semibold">{sale.affiliateName}</h3>
                                <p className="mt-0.5 text-secondary">
                                    {sale.appName} · {sale.isRenewal ? "Verlängerung" : "Verkauf"}
                                    {sale.paidAt === null ? " · noch keine Zahlung" : ` vom ${formatDay(sale.paidAt)}`}
                                    {sale.isRefunded ? " · erstattet" : ` · ${formatUsdCents(sale.commissionUsdCents)} Provision`}
                                </p>
                                <p className="mt-1">„{sale.reason}“</p>
                                <p className="mt-0.5 text-secondary">Gesperrt am {formatDay(sale.blockedAt)} von {sale.blockedByName}</p>
                            </div>
                            <button type="button" onClick={() => setSelected(sale)} aria-label={`Sale von ${sale.affiliateName} freigeben`} className={SECONDARY}>Freigeben</button>
                        </li>
                    ))}
                </ul>
            )}
            {selected && <UnblockDialog sale={selected} offline={offline} onClose={() => setSelected(null)} />}
        </Section>
    );
}
