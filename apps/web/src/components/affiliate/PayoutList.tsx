"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, FileText } from "lucide-react";
import { useLanguage } from "@/hooks/useLanguage";
import { describeStatement, emptyInboxText, formatEurCents, formatPeriod, type PreparingStatement, type StatementSummary } from "@/lib/statements";
import { EmptyBox } from "./EmptyBox";

interface PayoutListProps {
    documents: StatementSummary[]; // neueste zuerst
    preparing: PreparingStatement[];
    /** Aufschlüsselung wurde aufgeklappt. */
    onOpen: (statement: StatementSummary) => void;
    onOpenPdf: (statement: StatementSummary) => void;
    /** Dokument, dessen PDF gerade geladen wird. */
    loadingPdfId: string | null;
    renderDetails: (statement: StatementSummary) => ReactNode;
}

const TONES = {
    pending: ["bg-amber-400", "text-amber-300"],
    paid: ["bg-green-400", "text-green-300"],
    cancelled: ["bg-secondary", "text-secondary"],
} as const;

/** Postfach mit Gutschriften und Stornierungen. Reine Anzeige. */
export function PayoutList({ documents, preparing, ...rowProps }: PayoutListProps) {
    const { language, t } = useLanguage();
    if (documents.length === 0 && preparing.length === 0) {
        return (
            <EmptyBox title={t("Noch keine Dokumente", "No documents yet")}>{emptyInboxText(Date.now(), language)}</EmptyBox>
        );
    }
    return (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-surface2/50">
            {preparing.map((p, i) => (
                <li key={`preparing-${i}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-4 sm:px-6">
                    <span className="font-semibold">{formatPeriod(p.periodYear, p.periodMonth, language)}</span>
                    <span className="text-sm text-secondary">{t("in Vorbereitung", "In preparation")}</span>
                </li>
            ))}
            {documents.map((statement) => (
                <PayoutRow key={statement._id} statement={statement} {...rowProps} />
            ))}
        </ul>
    );
}

function PayoutRow({ statement, onOpen, onOpenPdf, loadingPdfId, renderDetails }:
    { statement: StatementSummary } & Pick<PayoutListProps, "onOpen" | "onOpenPdf" | "loadingPdfId" | "renderDetails">) {
    const { language, t } = useLanguage();
    const [open, setOpen] = useState(false);
    const id = useId();
    const { title, subtitle, status } = describeStatement(statement, language);
    const isNew = statement.openedAt === undefined;
    const isLoading = loadingPdfId === statement._id;

    const toggle = () => {
        if (!open) onOpen(statement);
        setOpen(!open);
    };

    return (
        <li>
            <div className="p-4 sm:px-6">
                <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                        <h3 id={`${id}-title`} className="flex flex-wrap items-center gap-x-2.5 font-semibold [overflow-wrap:anywhere]">
                            {title}
                            {isNew && (
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                                    <span aria-hidden className="h-2 w-2 rounded-full bg-accent" />
                                    {t("Neu", "New")}
                                </span>
                            )}
                        </h3>
                        <p className="mt-0.5 text-sm text-secondary">{subtitle}</p>
                    </div>
                    <p className={`shrink-0 text-lg font-bold tabular-nums ${status?.tone === "cancelled" ? "text-secondary line-through" : ""}`}>
                        {formatEurCents(statement.grossEurCents, language)}
                    </p>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    {status ? (
                        <span className={`inline-flex items-center gap-2 text-sm font-medium ${TONES[status.tone][1]}`}>
                            <span aria-hidden className={`h-2 w-2 rounded-full ${TONES[status.tone][0]}`} />
                            {status.label}
                        </span>
                    ) : <span className="hidden sm:block" />}
                    <div className="-ml-3 flex flex-wrap items-center gap-2 sm:ml-0">
                        <button
                            type="button"
                            onClick={toggle}
                            aria-expanded={open}
                            aria-controls={`${id}-details`}
                            aria-describedby={`${id}-title`}
                            className="flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-secondary transition-colors hover:bg-surface2 hover:text-primary"
                        >
                            {t("Aufschlüsselung", "Breakdown")}
                            <ChevronDown size={16} aria-hidden className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
                        </button>
                        {statement.hasPdf ? (
                            <button
                                type="button"
                                onClick={() => loadingPdfId === null && onOpenPdf(statement)}
                                aria-disabled={loadingPdfId !== null}
                                aria-describedby={`${id}-title`}
                                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-accent/10 px-4 text-sm font-medium text-accent transition-colors hover:bg-accent/20 aria-disabled:opacity-50"
                            >
                                <FileText size={16} aria-hidden />
                                {isLoading ? t("Lädt …", "Loading …") : t("PDF öffnen", "Open PDF")}
                            </button>
                        ) : (
                            <span className="px-3 text-sm text-secondary">{t("PDF wird noch erstellt", "PDF is being created")}</span>
                        )}
                    </div>
                </div>
            </div>
            <div id={`${id}-details`} role="region" aria-labelledby={`${id}-title`} hidden={!open} className="border-t border-border bg-background/30 p-4 sm:p-6">
                {open && renderDetails(statement)}
            </div>
        </li>
    );
}
