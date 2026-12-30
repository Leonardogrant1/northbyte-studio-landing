"use client";

import { useAffiliateData } from "@/components/affiliate/AffiliateData";
import { Documents } from "@/components/affiliate/Documents";
import { EmptyBox, NoProfile } from "@/components/affiliate/EmptyBox";
import { LoadError, Loading } from "@/components/affiliate/LoadBoundary";
import { PaymentNotices } from "@/components/affiliate/PaymentNotices";
import { useLanguage } from "@/hooks/useLanguage";
import { useOffline } from "@/hooks/useOffline";

export default function AffiliateDocumentsPage() {
    const { t } = useLanguage();
    const { statements, mine, profile, dataMissing, flatOnly, retry } = useAffiliateData();
    const offline = useOffline();

    const content = () => {
        if (statements === null) return <NoProfile />;
        if (statements instanceof Error) return <LoadError message={t("Deine Dokumente konnten nicht geladen werden.", "Your documents could not be loaded.")} onRetry={retry} />;
        // Auf alles warten, damit der Hinweis oben die Liste nicht nachträglich verschiebt
        if (statements === undefined || mine === undefined || profile === undefined) return <Loading offline={offline} />;
        if (flatOnly) {
            return (
                <EmptyBox title={t("Keine Dokumente", "No documents")}>
                    {t("Du bekommst eine Pauschale. Dafür gibt es hier keine Abrechnungen.", "You receive a flat fee. There are no statements for it here.")}
                </EmptyBox>
            );
        }
        return (
            <>
                <PaymentNotices dataMissing={dataMissing} />
                <Documents statements={statements} offline={offline} />
            </>
        );
    };

    return (
        <div className="max-w-4xl space-y-8">
            <h1 className="text-2xl font-bold tracking-[-0.02em] sm:text-3xl">{t("Dokumente", "Documents")}</h1>
            {content()}
        </div>
    );
}
