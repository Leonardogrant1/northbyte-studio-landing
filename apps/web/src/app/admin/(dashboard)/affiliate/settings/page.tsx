"use client";

import { useState } from "react";
import { useAffiliateData } from "@/components/affiliate/AffiliateData";
import { BillingDetails } from "@/components/affiliate/BillingDetails";
import { EmptyBox, NoProfile } from "@/components/affiliate/EmptyBox";
import { LoadError, Loading } from "@/components/affiliate/LoadBoundary";
import { useLanguage } from "@/hooks/useLanguage";
import { useOffline } from "@/hooks/useOffline";

export default function AffiliateSettingsPage() {
    const { t } = useLanguage();
    const { statements, mine, profile, flatOnly, retry } = useAffiliateData();
    const offline = useOffline();

    // Einmal sichtbar bleibt das Formular, auch wenn der Deal währenddessen auf eine Pauschale umgestellt wird
    const ready = !!mine && !(mine instanceof Error) && statements !== undefined && profile !== undefined && !flatOnly;
    const [shown, setShown] = useState(ready);
    if (ready && !shown) setShown(true);

    const content = () => {
        if (mine === null) return <NoProfile />;
        if (mine instanceof Error) return <LoadError message={t("Deine Abrechnungsdaten konnten nicht geladen werden.", "Your billing details could not be loaded.")} onRetry={retry} />;
        if (mine && shown) {
            const drafts = statements && !(statements instanceof Error) ? statements.preparing.length : 0;
            return <BillingDetails mine={mine} drafts={drafts} offline={offline} />;
        }
        if (!flatOnly) return <Loading offline={offline} />;
        return (
            <EmptyBox title={t("Keine Angaben nötig", "No details needed")}>
                {t("Du bekommst eine Pauschale. Dafür brauchen wir hier keine Abrechnungsdaten.", "You receive a flat fee. We do not need any billing details here for it.")}
            </EmptyBox>
        );
    };

    return (
        <div className="max-w-4xl space-y-8">
            <h1 className="text-2xl font-bold tracking-[-0.02em] sm:text-3xl">{t("Einstellungen", "Settings")}</h1>
            <section aria-labelledby="abrechnungsdaten" className="space-y-4">
                <h2 id="abrechnungsdaten" className="text-xl font-semibold">{t("Abrechnungsdaten", "Billing details")}</h2>
                {content()}
            </section>
        </div>
    );
}
