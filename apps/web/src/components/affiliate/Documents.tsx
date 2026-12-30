"use client";

import { useRef, useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import type { Id } from "@repo/backend/convex/_generated/dataModel";
import { useLanguage } from "@/hooks/useLanguage";
import { openInNewTab } from "@/lib/open-in-new-tab";
import type { StatementSummary } from "@/lib/statements";
import { LoadBoundary, Loading } from "./LoadBoundary";
import { PayoutList } from "./PayoutList";
import { StatementBreakdown } from "./StatementBreakdown";

/** Postfach des eingeloggten Affiliates. */
export function Documents({ statements, offline }: {
    statements: NonNullable<FunctionReturnType<typeof api.affiliate_statements.mine.list>>;
    offline: boolean;
}) {
    const { language, t } = useLanguage();
    const convex = useConvex();
    const markOpened = useMutation(api.affiliate_statements.mine.markOpened);
    const [loadingPdfId, setLoadingPdfId] = useState<string | null>(null);
    const marked = useRef(new Set<string>());

    const onOpen = ({ _id, openedAt }: StatementSummary) => {
        if (openedAt !== undefined || marked.current.has(_id)) return;
        marked.current.add(_id);
        // Misslingt es, bleibt „Neu“ stehen und das nächste Öffnen versucht es wieder
        markOpened({ statementId: _id }).catch(() => marked.current.delete(_id));
    };

    const onOpenPdf = async (statement: StatementSummary) => {
        if (loadingPdfId !== null) return;
        if (offline) {
            toast.error(t("Keine Verbindung. Das PDF lässt sich gerade nicht laden.", "No connection. The PDF cannot be loaded right now."));
            return;
        }
        setLoadingPdfId(statement._id);
        const result = await openInNewTab(() => convex.query(api.affiliate_statements.mine.getPdfUrl, { statementId: statement._id }), language);
        setLoadingPdfId(null);
        if (result === "opened") onOpen(statement);
        else if (result === "blocked") toast.error(t("Dein Browser hat den neuen Tab blockiert. Erlaube Pop-ups für diese Seite und versuche es noch einmal.", "Your browser blocked the new tab. Allow pop-ups for this page and try again."));
        else if (result === "closed") return;
        else if (result === "missing") toast.error(t("Das PDF ist noch nicht fertig. Bitte versuche es später noch einmal.", "The PDF is not ready yet. Please try again later."));
        else toast.error(t("Das PDF konnte nicht geladen werden. Bitte versuche es noch einmal.", "The PDF could not be loaded. Please try again."));
    };

    return (
        <PayoutList
            {...statements}
            onOpen={onOpen}
            onOpenPdf={onOpenPdf}
            loadingPdfId={loadingPdfId}
            renderDetails={({ _id }) => (
                <LoadBoundary message={t("Die Aufschlüsselung konnte nicht geladen werden.", "The breakdown could not be loaded.")}>
                    <Details statementId={_id} offline={offline} />
                </LoadBoundary>
            )}
        />
    );
}

function Details({ statementId, offline }: { statementId: Id<"affiliate_statement">; offline: boolean }) {
    const { t } = useLanguage();
    const statement = useQuery(api.affiliate_statements.mine.get, { statementId });
    if (statement === undefined) return <Loading offline={offline} />;
    if (statement === null) return <p className="text-sm text-secondary">{t("Dieses Dokument ist nicht mehr verfügbar.", "This document is no longer available.")}</p>;
    return <StatementBreakdown statement={statement} />;
}
