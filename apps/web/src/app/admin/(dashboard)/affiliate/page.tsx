"use client";

import { useState, useMemo } from "react";
import { Copy, Check, DollarSign, Users, TrendingUp, Eye, MousePointerClick, Repeat, Timer } from "lucide-react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@repo/backend/convex/_generated/api";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { DateRangePicker } from "@/components/admin/DateRangePicker";
import { EnvironmentSwitch } from "@/components/admin/EnvironmentSwitch";
import { useAffiliateData } from "@/components/affiliate/AffiliateData";
import { NoProfile } from "@/components/affiliate/EmptyBox";
import { PaymentNotices } from "@/components/affiliate/PaymentNotices";
import { useAffiliateEnvironment } from "@/hooks/useAffiliateEnvironment";
import { useLanguage } from "@/hooks/useLanguage";
import { formatCount, formatPercent, formatUsdCents, newDocumentsText } from "@/lib/statements";

function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isoToStartOfDayMs(iso: string): number {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

function isoToEndOfDayMs(iso: string): number {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

function StatCard({
    label,
    value,
    icon: Icon,
    color,
    sub,
}: {
    label: string;
    value: string;
    icon: React.ElementType;
    color: string;
    sub?: string;
}) {
    return (
        <div className="bg-surface2/50 border border-border rounded-2xl p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
                <span className="text-sm text-secondary font-medium">{label}</span>
                <div className={`p-2 rounded-xl ${color}`}>
                    <Icon size={16} />
                </div>
            </div>
            <p className="text-3xl font-bold text-primary">{value}</p>
            {sub && <p className="text-xs text-secondary/70">{sub}</p>}
        </div>
    );
}

export default function AffiliateDashboardPage() {
    const { isAuthenticated } = useConvexAuth();
    const user = useCurrentUser();
    const profile = useQuery(api.affiliate_profiles.queries.getMyProfile, isAuthenticated ? {} : "skip");
    const isFlat = profile?.commissionType === "flat";
    const { language, t } = useLanguage();
    const { statements, mine, dataMissing } = useAffiliateData();
    const usd = (amount: number) => formatUsdCents(Math.round(amount * 100), language);
    const count = (value: number | undefined) => (value === undefined ? "—" : formatCount(value, language));

    const [copied, setCopied] = useState(false);

    const today = todayIso();
    const defaultFrom = (() => {
        const d = new Date();
        d.setDate(d.getDate() - 29);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();
    const [from, setFrom] = useState(defaultFrom);
    const [to, setTo] = useState(today);
    const { environment, setEnvironment, canSwitch } = useAffiliateEnvironment(user?.type === "admin");

    const fromMs = useMemo(() => isoToStartOfDayMs(from), [from]);
    const toMs = useMemo(() => isoToEndOfDayMs(to), [to]);

    const stats = useQuery(api.affiliate_profiles.queries.getMyStats, isAuthenticated ? { fromMs, toMs, environment } : "skip");

    // Reine Pauschal-Deals sehen keine Statistik; wer vorher Provision verdient hat, behält sie.
    const showStats = !isFlat || (stats?.earned ?? null) !== null;

    const affiliateCode = profile?.affiliateCode ?? null;

    if (user === undefined || profile === undefined) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    if (profile === null) {
        return (
            <div className="max-w-4xl space-y-8">
                <h1 className="text-2xl font-bold tracking-[-0.02em] sm:text-3xl">Dashboard</h1>
                <NoProfile />
            </div>
        );
    }

    // Erst wenn beides feststeht, damit die Seite darunter nur einmal rückt
    const noticesReady = statements !== undefined && mine !== undefined;

    const handleCopy = () => {
        if (!affiliateCode) return;
        navigator.clipboard.writeText(affiliateCode);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const greeting = user?.name ? `Hey, ${user.name}` : "Hey";

    return (
        <div className="max-w-4xl space-y-10">
            <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] mb-1">{greeting} 👋</h1>
                    <p className="text-secondary">{t("Dein Affiliate-Dashboard", "Your affiliate dashboard")}</p>
                </div>
                {showStats && (
                    <div className="flex flex-wrap items-center gap-3">
                        {canSwitch && <EnvironmentSwitch value={environment} onChange={setEnvironment} />}
                        <DateRangePicker from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} language={user?.type === "affiliate" ? language : undefined} />
                    </div>
                )}
            </div>

            {noticesReady && (
                <PaymentNotices
                    dataMissing={dataMissing}
                    newDocuments={statements && !(statements instanceof Error) ? newDocumentsText(statements.documents, language) : null}
                />
            )}

            {/* Promo Code + Commission */}
            <section className="bg-surface2/50 border border-border rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-6">
                <div className="flex-1">
                    <p className="text-sm text-secondary font-medium mb-3">{t("Dein Promo-Code", "Your promo code")}</p>
                    {affiliateCode ? (
                        <div className="flex items-center gap-3">
                            <span className="min-w-0 break-all text-xl sm:text-2xl font-mono font-bold text-primary tracking-widest">
                                {affiliateCode}
                            </span>
                            <button
                                onClick={handleCopy}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-accent/10 hover:bg-accent/20 text-accent text-sm font-medium rounded-lg transition-all"
                            >
                                {copied ? <Check size={14} /> : <Copy size={14} />}
                                {copied ? t("Kopiert!", "Copied!") : t("Kopieren", "Copy")}
                            </button>
                        </div>
                    ) : (
                        <p className="text-secondary text-sm">{t("Kein Affiliate-Code zugewiesen.", "No affiliate code assigned.")}</p>
                    )}
                </div>

                {profile && (
                    <div className="sm:border-l sm:border-border sm:pl-6">
                        <p className="text-sm text-secondary font-medium mb-3">
                            {profile.commissionType === "flat" ? t("Dein Deal", "Your deal") : t("Deine Provision", "Your commission")}
                        </p>
                        <p className="text-2xl font-bold text-primary">
                            {profile.commissionType === "percentage"
                                ? formatPercent(profile.commissionAmount, language)
                                : usd(profile.commissionAmount)}
                        </p>
                        <p className="text-xs text-secondary/70 mt-1">
                            {profile.commissionType === "percentage"
                                ? profile.commissionOnRenewals ? t("Auf jede Zahlung, auch Verlängerungen", "On every payment, including renewals") : t("Auf die erste Zahlung", "On the first payment")
                                : profile.commissionType === "fixed"
                                ? profile.commissionOnRenewals ? t("Pro Zahlung, auch Verlängerungen", "Per payment, including renewals") : t("Pro Conversion", "Per conversion")
                                : t("Pauschale", "Flat fee")}
                        </p>
                    </div>
                )}
            </section>

            {/* Stats Grid */}
            {showStats && (
                <section className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-3 gap-4">
                    <StatCard
                        label={t("Verdient", "Earned")}
                        value={stats && stats.earned !== null ? usd(stats.earned) : "—"}
                        icon={DollarSign}
                        color="bg-green-500/10 text-green-400"
                        sub={t("Gesamte Provisionen", "Total commission")}
                    />
                    <StatCard
                        label={t("Link-Views", "Link views")}
                        value={count(stats?.linkViews)}
                        icon={Eye}
                        color="bg-sky-500/10 text-sky-400"
                        sub={t("Aufrufe deines Links", "Views of your link")}
                    />
                    <StatCard
                        label={t("Store-Klicks", "Store clicks")}
                        value={count(stats?.storeClicks)}
                        icon={MousePointerClick}
                        color="bg-teal-500/10 text-teal-400"
                        sub={t("Weiter zum App Store", "Went on to the App Store")}
                    />
                    <StatCard
                        label={t("Click-Through-Rate", "Click-through rate")}
                        value={stats ? formatPercent(Number(stats.clickThroughRate.toFixed(1)), language) : "—"}
                        icon={TrendingUp}
                        color="bg-cyan-500/10 text-cyan-400"
                        sub={t("Views → Store-Klicks", "Views → store clicks")}
                    />
                    <StatCard
                        label={t("Gebrachte User", "Referred users")}
                        value={count(stats?.referredUsers)}
                        icon={Users}
                        color="bg-blue-500/10 text-blue-400"
                        sub={t("Über deinen Code", "Through your code")}
                    />
                    <StatCard
                        label={t("Aktive Trials", "Active trials")}
                        value={count(stats?.activeTrials)}
                        icon={Timer}
                        color="bg-amber-500/10 text-amber-400"
                        sub={t("Testphase läuft", "Trial in progress")}
                    />
                    <StatCard
                        label={t("Konvertierte User", "Converted users")}
                        value={count(stats?.convertedUsers)}
                        icon={TrendingUp}
                        color="bg-purple-500/10 text-purple-400"
                        sub={t("Zahlende Kunden", "Paying customers")}
                    />
                    {(profile?.commissionOnRenewals || stats?.hasRenewals) && (
                        <StatCard
                            label={t("Verlängerungen", "Renewals")}
                            value={count(stats?.renewals)}
                            icon={Repeat}
                            color="bg-emerald-500/10 text-emerald-400"
                            sub={t("Mit Provision im Zeitraum", "With commission in this period")}
                        />
                    )}
                </section>
            )}
        </div>
    );
}
