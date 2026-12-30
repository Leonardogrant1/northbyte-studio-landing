import type { ReactNode } from "react";
import { useLanguage } from "@/hooks/useLanguage";
import {
    appLabel, formatDay, formatEurCents, formatFx, formatPercent, formatUsdCents, itemFigures, itemLabel, vatLines, type StatementDetails, type StatementItem,
} from "@/lib/statements";

// Eine Tabelle für alle Breiten: ab xl Spalten, darunter je Zeile ein Block mit Beschriftungen
const CELL = "p-0 xl:table-cell xl:px-2 xl:py-2.5 xl:align-top xl:first:pl-0 xl:last:pr-0";
const HEAD = "px-2 py-2 font-medium first:pl-0 last:pr-0";

interface StatementBreakdownProps {
    statement: StatementDetails;
    /** Ersetzt den an den Affiliate gerichteten Satz zur Provision, für die Ansicht der Admins. */
    commissionNote?: string;
    /** Knopf je Zeile, z.B. zum Sperren. */
    renderAction?: (item: StatementItem) => ReactNode;
}

/** Jede Zeile einer Abrechnung und die Summen. Reine Anzeige. */
export function StatementBreakdown({ statement, commissionNote, renderAction }: StatementBreakdownProps) {
    const { language, t } = useLanguage();
    // Bei fester Provision liefert das Backend keinen Umsatz
    const showRevenue = statement.items.some((item) => item.rateType === "percentage");
    const hasOldRate = statement.items.some((item) => item.fxRate !== statement.fxRate);

    return (
        <div className="space-y-5">
            {showRevenue && (
                <p className="max-w-2xl text-sm text-secondary">
                    {t("Umsatz minus Steuern und Store-Gebühr ergibt das Netto.", "Revenue minus taxes and the store fee gives the net amount.")}{" "}
                    {commissionNote ?? t("Davon bekommst du deinen Satz als Provision.", "Your commission is your rate applied to it.")}{" "}
                    {t("Steuern und Store-Gebühr sind geschätzt.", "Taxes and the store fee are estimated.")}
                </p>
            )}

            <table role="table" className="block w-full text-sm tabular-nums xl:table">
                <thead role="rowgroup" className="hidden text-left text-secondary xl:table-header-group">
                    <tr role="row">
                        <th role="columnheader" scope="col" className={HEAD}>{t("Datum", "Date")}</th>
                        <th role="columnheader" scope="col" className={HEAD}>App</th>
                        <th role="columnheader" scope="col" className={HEAD}>{t("Art", "Type")}</th>
                        {showRevenue && [t("Umsatz", "Revenue"), t("Steuern", "Taxes"), t("Store-Gebühr", "Store fee"), t("Netto", "Net"), t("Satz", "Rate")].map((label) => (
                            <th key={label} role="columnheader" scope="col" className={`${HEAD} text-right`}>{label}</th>
                        ))}
                        <th role="columnheader" scope="col" className={`${HEAD} text-right`}>{t("Provision", "Commission")}</th>
                    </tr>
                </thead>
                <tbody role="rowgroup" className="block divide-y divide-border border-y border-border xl:table-row-group">
                    {statement.items.map((item) => (
                        <ItemRow key={item.key} item={item} docKind={statement.kind} showRevenue={showRevenue} action={renderAction?.(item)} />
                    ))}
                </tbody>
            </table>

            <dl className="ml-auto max-w-sm space-y-2 text-sm tabular-nums">
                <Total label={t("Provision netto", "Commission, net")}>{formatEurCents(statement.netEurCents, language)}</Total>
                {vatLines(statement.vat, language).map(({ label, vatCents }) => (
                    <Total key={label} label={label}>{formatEurCents(vatCents, language)}</Total>
                ))}
                <Total label={t("Gesamtbetrag", "Total amount")} strong>{formatEurCents(statement.grossEurCents, language)}</Total>
            </dl>

            <div className="space-y-1 text-sm text-secondary">
                <p>
                    {t("Umgerechnet mit", "Converted at")} {formatFx(statement.fxRate, statement.fxDate, language)}.
                    {hasOldRate && t(" Zeilen zu früheren Abrechnungen nutzen den Kurs von damals.", " Lines from earlier statements use the exchange rate of the original statement.")}
                </p>
                {statement.kind === "statement" && statement.status !== "cancelled" && <Payout statement={statement} />}
            </div>
        </div>
    );
}

function ItemRow({ item, docKind, showRevenue, action }: {
    item: StatementItem; docKind: StatementDetails["kind"]; showRevenue: boolean; action?: ReactNode;
}) {
    const { language, t } = useLanguage();
    const f = itemFigures(item, docKind);
    return (
        <tr role="row" className="grid grid-cols-2 gap-x-6 gap-y-1 py-3 xl:table-row">
            <td role="cell" className={`${CELL} order-1 whitespace-nowrap text-secondary xl:text-primary`}>{formatDay(item.paidAt, language)}</td>
            <td role="cell" className={`${CELL} order-3 min-w-0 font-medium [overflow-wrap:anywhere] xl:font-normal`}>{appLabel(item.appName, language)}</td>
            <td role="cell" className={`${CELL} order-4 text-right xl:text-left`}>
                {itemLabel(item, language)}
                {item.isBlocked && item.kind !== "blocked" && (
                    <span className="ml-2 inline-block rounded-md bg-red-500/10 px-1.5 text-xs font-medium leading-5 text-red-300 xl:ml-0 xl:block xl:w-fit">{t("Gesperrt", "Blocked")}</span>
                )}
                {action}
            </td>
            {f && (
                <>
                    <Figure label={t("Umsatz", "Revenue")}>{formatUsdCents(f.revenue, language)}</Figure>
                    {f.tax !== null && f.fee !== null ? (
                        <>
                            <Figure label={t("Steuern", "Taxes")}>{formatUsdCents(f.tax, language)}</Figure>
                            <Figure label={t("Store-Gebühr", "Store fee")}>{formatUsdCents(f.fee, language)}</Figure>
                        </>
                    ) : (
                        <Figure label={t("Abzüge", "Deductions")} colSpan={2}>
                            <span className="hidden text-secondary xl:inline">{t("gesamt", "total")} </span>{formatUsdCents(f.deductions, language)}
                        </Figure>
                    )}
                    <Figure label={t("Netto", "Net")}>{formatUsdCents(f.net, language)}</Figure>
                    <Figure label={t("Satz", "Rate")}>{formatPercent(item.rateAmount, language)}</Figure>
                </>
            )}
            {!f && showRevenue && <td role="cell" colSpan={5} className="hidden xl:table-cell" />}
            <td role="cell" className={`${CELL} order-2 whitespace-nowrap text-right`}>
                <span className="font-semibold">{formatEurCents(item.eurCents, language)}</span>
                <span className="ml-2 text-secondary xl:ml-0 xl:block">{formatUsdCents(item.usdCents, language)}</span>
            </td>
        </tr>
    );
}

/** Betrag mit Beschriftung, die ab xl im Tabellenkopf steht. */
function Figure({ label, colSpan, children }: { label: string; colSpan?: number; children: ReactNode }) {
    return (
        <td role="cell" colSpan={colSpan} className={`${CELL} order-5 flex justify-between gap-2 whitespace-nowrap xl:text-right`}>
            <span className="text-secondary xl:hidden">{label}</span>
            <span>{children}</span>
        </td>
    );
}

function Total({ label, strong, children }: { label: string; strong?: boolean; children: ReactNode }) {
    return (
        <div className={`flex justify-between gap-6 ${strong ? "border-t border-border pt-2 text-base font-bold" : ""}`}>
            <dt className={strong ? "" : "text-secondary"}>{label}</dt>
            <dd>{children}</dd>
        </div>
    );
}

/** Wohin das Geld geht oder ging, immer gekürzt. */
function Payout({ statement }: { statement: StatementDetails }) {
    const { t } = useLanguage();
    const account = statement.paidTo ?? statement.payout;
    if (!account) return null;
    const target = account.method === "iban" ? t(`das Konto mit den Endziffern ${account.last4}`, `the account ending in ${account.last4}`) : `PayPal ${account.maskedEmail}`;
    return <p>{statement.status === "paid" ? t("Ausgezahlt an", "Paid out to") : t("Auszahlung an", "Payout to")} {target}.</p>;
}
