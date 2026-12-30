import Link from "next/link";
import { useLanguage } from "@/hooks/useLanguage";

/** Hinweise mit Links zu den Seiten. `newDocuments`: Text zu ungeöffneten Dokumenten (newDocumentsText). Ohne Anlass nichts. */
export function PaymentNotices({ dataMissing, newDocuments = null }: { dataMissing: boolean; newDocuments?: string | null }) {
    const { t } = useLanguage();
    if (!dataMissing && !newDocuments) return null;
    return (
        <section aria-label={t("Hinweise", "Notices")} className="space-y-3">
            {dataMissing && (
                <div className={`${NOTICE} border-amber-400/30 bg-amber-500/10`}>
                    <p className="min-w-0 flex-1 basis-40 text-amber-200">{t("Ergänze deine Abrechnungsdaten, damit wir dich auszahlen können.", "Complete your billing details so that we can pay you.")}</p>
                    <Link href="/admin/affiliate/settings" className={`${LINK} bg-accent font-semibold text-background hover:opacity-90`}>
                        {t("Daten ergänzen", "Add details")}
                    </Link>
                </div>
            )}
            {newDocuments && (
                <div className={`${NOTICE} border-accent/30 bg-accent/10`}>
                    <p className="flex min-w-0 flex-1 basis-40 items-baseline gap-2.5">
                        <span aria-hidden className="h-2 w-2 shrink-0 -translate-y-px rounded-full bg-accent" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{newDocuments}</span>
                    </p>
                    <Link href="/admin/affiliate/documents" className={`${LINK} bg-accent/10 font-medium text-accent hover:bg-accent/20`}>
                        {t("Ansehen", "View")}
                    </Link>
                </div>
            )}
        </section>
    );
}

const NOTICE = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border px-4 py-3 sm:px-6";
const LINK = "inline-flex min-h-11 shrink-0 items-center rounded-xl px-4 text-sm transition";
