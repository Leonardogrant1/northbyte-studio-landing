import type { BillingInput } from "@repo/backend/convex/affiliate_billing/validate";
import { useLanguage } from "@/hooks/useLanguage";
import { countryName, maskedPayout, maskEmail, taxStatusLabel } from "@/lib/billing-form";

/** Kurzfassung vollständiger Abrechnungsdaten, Konto und E-Mail gekürzt. */
export function BillingSummary({ billing, onEdit }: { billing: BillingInput; onEdit: () => void }) {
    const { language, t } = useLanguage();
    const rows = [
        ["Name", billing.name],
        [t("Ort", "City"), `${billing.city}, ${countryName(billing.country, language)}`],
        [t("Steuerstatus", "Tax status"), taxStatusLabel(billing.taxStatus, language)],
        [t("Auszahlung", "Payout"), maskedPayout(billing, language)],
        ...(billing.contactEmail ? [[t("E-Mail für Abrechnungen", "Email for statements"), maskEmail(billing.contactEmail)]] : []),
    ];
    return (
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <dl className="grid min-w-0 flex-1 gap-x-8 gap-y-4 sm:grid-cols-2">
                {rows.map(([label, value]) => (
                    <div key={label} className="min-w-0">
                        <dt className="text-sm text-secondary">{label}</dt>
                        <dd className="font-medium [overflow-wrap:anywhere]">{value}</dd>
                    </div>
                ))}
            </dl>
            <button
                type="button"
                onClick={onEdit}
                className="min-h-11 self-start rounded-xl bg-accent/10 px-4 text-sm font-medium text-accent transition-colors hover:bg-accent/20"
            >
                {t("Bearbeiten", "Edit")}
            </button>
        </div>
    );
}
