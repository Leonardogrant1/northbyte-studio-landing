"use client";

import { useState, useMemo } from "react";
import { Copy, Check, DollarSign, Users, TrendingUp, Eye, MousePointerClick, Repeat, Timer } from "lucide-react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@repo/backend/convex/_generated/api";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { DateRangePicker } from "@/components/admin/DateRangePicker";
import { EnvironmentSwitch } from "@/components/admin/EnvironmentSwitch";
import { useAffiliateEnvironment } from "@/hooks/useAffiliateEnvironment";
import { formatUsd } from "@/lib/affiliates";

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
                    <p className="text-secondary">Dein Affiliate-Dashboard</p>
                </div>
                {showStats && (
                    <div className="flex flex-wrap items-center gap-3">
                        {canSwitch && <EnvironmentSwitch value={environment} onChange={setEnvironment} />}
                        <DateRangePicker from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
                    </div>
                )}
            </div>

            {/* Promo Code + Commission */}
            <section className="bg-surface2/50 border border-border rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-6">
                <div className="flex-1">
                    <p className="text-sm text-secondary font-medium mb-3">Dein Promo-Code</p>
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
                                {copied ? "Kopiert!" : "Kopieren"}
                            </button>
                        </div>
                    ) : (
                        <p className="text-secondary text-sm">Kein Affiliate-Code zugewiesen.</p>
                    )}
                </div>

                {profile && (
                    <div className="sm:border-l sm:border-border sm:pl-6">
                        <p className="text-sm text-secondary font-medium mb-3">
                            {profile.commissionType === "flat" ? "Dein Deal" : "Deine Provision"}
                        </p>
                        <p className="text-2xl font-bold text-primary">
                            {profile.commissionType === "percentage"
                                ? `${profile.commissionAmount}%`
                                : `$${profile.commissionAmount}`}
                        </p>
                        <p className="text-xs text-secondary/70 mt-1">
                            {profile.commissionType === "percentage"
                                ? profile.commissionOnRenewals ? "Auf jede Zahlung, auch Verlängerungen" : "Auf die erste Zahlung"
                                : profile.commissionType === "fixed"
                                ? profile.commissionOnRenewals ? "Pro Zahlung, auch Verlängerungen" : "Pro Conversion"
                                : "Pauschale"}
                        </p>
                    </div>
                )}
            </section>

            {/* Stats Grid */}
            {showStats && (
                <section className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-3 gap-4">
                    <StatCard
                        label="Verdient"
                        value={stats && stats.earned !== null ? formatUsd(stats.earned) : "—"}
                        icon={DollarSign}
                        color="bg-green-500/10 text-green-400"
                        sub="Gesamte Provisionen"
                    />
                    <StatCard
                        label="Link-Views"
                        value={stats ? stats.linkViews.toString() : "—"}
                        icon={Eye}
                        color="bg-sky-500/10 text-sky-400"
                        sub="Aufrufe deines Links"
                    />
                    <StatCard
                        label="Store-Klicks"
                        value={stats ? stats.storeClicks.toString() : "—"}
                        icon={MousePointerClick}
                        color="bg-teal-500/10 text-teal-400"
                        sub="Weiter zum App Store"
                    />
                    <StatCard
                        label="Click-Through-Rate"
                        value={stats ? `${stats.clickThroughRate.toFixed(1)}%` : "—"}
                        icon={TrendingUp}
                        color="bg-cyan-500/10 text-cyan-400"
                        sub="Views → Store-Klicks"
                    />
                    <StatCard
                        label="Gebrachte User"
                        value={stats ? stats.referredUsers.toString() : "—"}
                        icon={Users}
                        color="bg-blue-500/10 text-blue-400"
                        sub="Über deinen Code"
                    />
                    <StatCard
                        label="Aktive Trials"
                        value={stats ? stats.activeTrials.toString() : "—"}
                        icon={Timer}
                        color="bg-amber-500/10 text-amber-400"
                        sub="Testphase läuft"
                    />
                    <StatCard
                        label="Konvertierte User"
                        value={stats ? stats.convertedUsers.toString() : "—"}
                        icon={TrendingUp}
                        color="bg-purple-500/10 text-purple-400"
                        sub="Zahlende Kunden"
                    />
                    {(profile?.commissionOnRenewals || stats?.hasRenewals) && (
                        <StatCard
                            label="Verlängerungen"
                            value={stats ? stats.renewals.toString() : "—"}
                            icon={Repeat}
                            color="bg-emerald-500/10 text-emerald-400"
                            sub="Mit Provision im Zeitraum"
                        />
                    )}
                </section>
            )}
        </div>
    );
}
