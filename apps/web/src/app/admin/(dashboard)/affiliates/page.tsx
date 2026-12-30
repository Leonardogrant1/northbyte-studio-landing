"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useConvexAuth, useQuery, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import { Id } from "@repo/backend/convex/_generated/dataModel";
import { DateRangePicker } from "@/components/admin/DateRangePicker";
import { EnvironmentSwitch } from "@/components/admin/EnvironmentSwitch";
import { useAffiliateEnvironment } from "@/hooks/useAffiliateEnvironment";
import { AffiliateCard } from "@/components/admin/AffiliateCard";
import { BillingDialog, BillingLink } from "@/components/admin/BillingDialog";
import { AffiliateShareChart } from "@/components/admin/AffiliateShareChart";
import { AppChipSelector, AppOption } from "@/components/admin/AppChipSelector";
import { RenewalToggle } from "@/components/admin/RenewalToggle";
import { formatAmount, formatUsd, typeLabel, type AffiliateRow, type CommissionType } from "@/lib/affiliates";

function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const noSubscription = () => () => {};

function isoToStartOfDayMs(iso: string): number {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

function isoToEndOfDayMs(iso: string): number {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

function CreateFlatDialog({ apps, onClose }: { apps: AppOption[] | undefined; onClose: () => void }) {
    const createStandalone = useMutation(api.affiliate_profiles.mutations.createStandalone);
    const [name, setName] = useState("");
    const [code, setCode] = useState("");
    const [amount, setAmount] = useState("");
    const [appIds, setAppIds] = useState<Set<string>>(new Set());
    const [saving, setSaving] = useState(false);

    const toggleApp = (appId: Id<"apps">) =>
        setAppIds((prev) => {
            const next = new Set(prev);
            if (next.has(appId)) next.delete(appId);
            else next.add(appId);
            return next;
        });

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            await createStandalone({
                name: name.trim(),
                affiliateCode: code.trim(),
                commissionAmount: parseFloat(amount || "0"),
                appIds: [...appIds] as Id<"apps">[],
            });
            toast.success("Flat-Affiliate angelegt.");
            onClose();
        } catch (err) {
            toast.error(err instanceof ConvexError ? String(err.data) : "Fehler beim Anlegen.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-surface2 border border-border rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-2xl">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-lg font-semibold">Flat-Affiliate anlegen</h2>
                    <button onClick={onClose} className="text-secondary hover:text-primary transition-colors">
                        <X size={18} />
                    </button>
                </div>
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label className="text-sm font-medium text-secondary">Name</label>
                        <input
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            required
                            placeholder="z.B. Max Mustermann"
                            disabled={saving}
                            className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-sm font-medium text-secondary">Affiliate-Code</label>
                        <input
                            type="text"
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                            required
                            placeholder="z.B. maxpromo"
                            disabled={saving}
                            className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary font-mono focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-sm font-medium text-secondary">Deal-Betrag ($)</label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            required
                            placeholder="500"
                            disabled={saving}
                            className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                        />
                    </div>
                    <AppChipSelector apps={apps} selected={appIds} onToggle={toggleApp} disabled={saving} />
                    <div className="flex gap-3 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="flex-1 py-3 border border-border rounded-xl text-secondary hover:text-primary hover:border-accent/50 transition-all disabled:opacity-50"
                        >
                            Abbrechen
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="flex-1 py-3 bg-accent text-background font-semibold rounded-xl hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {saving ? "Wird angelegt…" : "Anlegen"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

function EditAffiliateDialog({ row, apps, onClose }: { row: AffiliateRow; apps: AppOption[] | undefined; onClose: () => void }) {
    const updateProfile = useMutation(api.affiliate_profiles.mutations.update);
    const [name, setName] = useState(row.name === "—" ? "" : row.name);
    const [code, setCode] = useState(row.affiliateCode);
    const [commissionType, setCommissionType] = useState<CommissionType>(row.commissionType);
    const [amount, setAmount] = useState(row.commissionAmount.toString());
    const [onRenewals, setOnRenewals] = useState(row.commissionOnRenewals);
    const [isActive, setIsActive] = useState(row.isActive);
    const [appIds, setAppIds] = useState<Set<string>>(new Set(row.appIds));
    const [saving, setSaving] = useState(false);

    const toggleApp = (appId: Id<"apps">) =>
        setAppIds((prev) => {
            const next = new Set(prev);
            if (next.has(appId)) next.delete(appId);
            else next.add(appId);
            return next;
        });

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        // Nur beim Wechsel aktiv -> inaktiv nachfragen
        if (row.isActive && !isActive && !window.confirm("Affiliate deaktivieren? Danach bringen auch Verlängerungen bestehender Kunden keine Provision mehr. Bereits verdiente Provisionen bleiben erhalten.")) return;
        setSaving(true);
        try {
            await updateProfile({
                profileId: row.profileId,
                affiliateCode: code.trim(),
                commissionType,
                commissionAmount: parseFloat(amount || "0"),
                commissionOnRenewals: onRenewals,
                isActive,
                name: row.isStandalone ? name.trim() : undefined,
                appIds: [...appIds] as Id<"apps">[],
            });
            toast.success("Affiliate gespeichert.");
            onClose();
        } catch (err) {
            toast.error(err instanceof ConvexError ? String(err.data) : "Fehler beim Speichern.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-surface2 border border-border rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-2xl">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-lg font-semibold">Affiliate bearbeiten</h2>
                    <button onClick={onClose} className="text-secondary hover:text-primary transition-colors">
                        <X size={18} />
                    </button>
                </div>
                <form onSubmit={handleSubmit} className="space-y-4">
                    {row.isStandalone && (
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-secondary">Name</label>
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                required
                                disabled={saving}
                                className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            />
                        </div>
                    )}
                    <div className="space-y-1.5">
                        <label className="text-sm font-medium text-secondary">Affiliate-Code</label>
                        <input
                            type="text"
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                            required
                            disabled={saving}
                            className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary font-mono focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-secondary">Typ</label>
                            <select
                                value={commissionType}
                                onChange={(e) => setCommissionType(e.target.value as CommissionType)}
                                disabled={saving}
                                className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent transition-all disabled:opacity-50"
                            >
                                <option value="percentage">Prozent (%)</option>
                                <option value="fixed">Fix pro Conversion ($)</option>
                                <option value="flat">Pauschale ($)</option>
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-secondary">
                                Betrag {commissionType === "percentage" ? "(%)" : "($)"}
                            </label>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                required
                                disabled={saving}
                                className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            />
                        </div>
                    </div>
                    <AppChipSelector apps={apps} selected={appIds} onToggle={toggleApp} disabled={saving} />
                    {commissionType !== "flat" && (
                        <RenewalToggle checked={onRenewals} onChange={setOnRenewals} disabled={saving} />
                    )}
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setIsActive((v) => !v)}
                            disabled={saving}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50 ${isActive ? "bg-accent" : "bg-border"}`}
                        >
                            <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${isActive ? "translate-x-6" : "translate-x-1"}`} />
                        </button>
                        <span className="text-sm text-secondary">{isActive ? "Aktiv" : "Inaktiv"}</span>
                    </div>
                    <div className="flex gap-3 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="flex-1 py-3 border border-border rounded-xl text-secondary hover:text-primary hover:border-accent/50 transition-all disabled:opacity-50"
                        >
                            Abbrechen
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="flex-1 py-3 bg-accent text-background font-semibold rounded-xl hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {saving ? "Wird gespeichert…" : "Speichern"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default function AffiliatesAdminPage() {
    const { isAuthenticated } = useConvexAuth();

    // „Heute“ kennt nur der Browser: Der Server hat eine andere Zeitzone, sein HTML enthält deshalb keinen Zeitraum
    const isHydrated = useSyncExternalStore(noSubscription, () => true, () => false);
    const today = todayIso();
    const defaultFrom = (() => {
        const d = new Date();
        d.setDate(d.getDate() - 29);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();
    const [from, setFrom] = useState(defaultFrom);
    const [to, setTo] = useState(today);
    const { environment, setEnvironment } = useAffiliateEnvironment(true); // Seite ist nur für Admins
    const [appFilter, setAppFilter] = useState<Id<"apps"> | "all">("all");

    const fromMs = useMemo(() => isoToStartOfDayMs(from), [from]);
    const toMs = useMemo(() => isoToEndOfDayMs(to), [to]);

    const apps = useQuery(api.apps.queries.getAccessibleApps, isAuthenticated ? {} : "skip");

    const rows = useQuery(
        api.affiliate_profiles.queries.getAllWithStats,
        isAuthenticated
            ? { fromMs, toMs, environment, appId: appFilter === "all" ? undefined : appFilter }
            : "skip",
    );

    // Umsatzstärkste zuerst
    const sorted = useMemo(
        () =>
            [...((rows ?? []) as AffiliateRow[])].sort(
                (a, b) => b.stats.revenue - a.stats.revenue || b.stats.referredUsers - a.stats.referredUsers,
            ),
        [rows],
    );
    const sum = (key: "revenue" | "net" | "referredUsers" | "convertedUsers") =>
        sorted.reduce((total, row) => total + row.stats[key], 0);

    const appName = (appId: Id<"apps">) => apps?.find((a) => a._id === appId)?.name ?? "?";

    const removeStandalone = useMutation(api.affiliate_profiles.mutations.removeStandalone);

    const [creating, setCreating] = useState(false);
    const [editing, setEditing] = useState<AffiliateRow | null>(null);
    const [billing, setBilling] = useState<AffiliateRow | null>(null);

    const handleDelete = async (row: AffiliateRow) => {
        if (!window.confirm(`Affiliate "${row.name}" (${row.affiliateCode}) endgültig löschen? Alle Referrals, Verlängerungen und Link-Aufrufe werden mitgelöscht.`)) return;
        try {
            await removeStandalone({ profileId: row.profileId });
            toast.success("Flat-Affiliate gelöscht.");
        } catch (err) {
            toast.error(err instanceof ConvexError ? String(err.data) : "Fehler beim Löschen.");
        }
    };

    return (
        <div className="max-w-[1600px] space-y-6 sm:space-y-8">
            <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] mb-1">Affiliates</h1>
                        <p className="text-secondary">Performance im Überblick</p>
                    </div>
                    <button
                        onClick={() => setCreating(true)}
                        aria-label="Flat-Affiliate anlegen"
                        className="flex shrink-0 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-background transition-opacity hover:opacity-90"
                    >
                        <Plus size={16} />
                        <span className="sm:hidden">Neu</span>
                        <span className="hidden sm:inline">Flat-Affiliate anlegen</span>
                    </button>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                    {isHydrated ? (
                        <DateRangePicker stretch from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
                    ) : (
                        <span aria-hidden className="h-8 w-[172px] rounded-full bg-accent max-sm:h-11 max-sm:w-full max-sm:rounded-xl" />
                    )}
                    <select
                        aria-label="Nach App filtern"
                        value={appFilter}
                        onChange={(e) => setAppFilter(e.target.value as Id<"apps"> | "all")}
                        className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-primary focus:border-accent focus:outline-none sm:flex-none"
                    >
                        <option value="all">Alle Apps</option>
                        {apps?.map((app) => (
                            <option key={app._id} value={app._id}>{app.name}</option>
                        ))}
                    </select>
                    <EnvironmentSwitch value={environment} onChange={setEnvironment} />
                </div>
            </div>

            {rows === undefined ? (
                <div className="flex items-center gap-2 text-secondary text-sm">
                    <Loader2 size={14} className="animate-spin" /> Wird geladen…
                </div>
            ) : rows === null ? (
                <p className="text-secondary text-sm">Kein Zugriff.</p>
            ) : rows.length === 0 ? (
                <p className="text-secondary text-sm">Keine Affiliates vorhanden.</p>
            ) : (
                <div className="flex flex-col gap-6 sm:gap-8">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-5 rounded-2xl bg-[#07468f] p-4 sm:p-6 lg:grid-cols-4">
                    {[
                        { label: "Umsatz", value: formatUsd(sum("revenue")) },
                        { label: "Netto", value: formatUsd(sum("net")) },
                        { label: "Referred", value: sum("referredUsers").toLocaleString("de-DE") },
                        { label: "Converted", value: sum("convertedUsers").toLocaleString("de-DE") },
                    ].map(({ label, value }) => (
                        <div key={label} className="min-w-0">
                            <dt className="text-sm text-white/85">{label}</dt>
                            <dd className="mt-0.5 text-base font-bold tabular-nums tracking-[-0.02em] [overflow-wrap:anywhere] min-[360px]:text-[1.375rem] sm:text-3xl">{value}</dd>
                        </div>
                    ))}
                </dl>

                {/* Auf dem Handy kommt das Diagramm nach den Karten */}
                <div className="order-last lg:order-none">
                    <AffiliateShareChart rows={sorted} />
                </div>

                <ul className="grid gap-3 md:grid-cols-2 lg:hidden">
                    {sorted.map((row) => (
                        <AffiliateCard
                            key={row.profileId}
                            row={row}
                            appNames={row.appIds.map(appName)}
                            onEdit={() => setEditing(row)}
                            onBilling={() => setBilling(row)}
                            onDelete={() => handleDelete(row)}
                        />
                    ))}
                </ul>

                <div className="hidden lg:block border border-border rounded-2xl overflow-x-auto">
                    <table className="w-full text-sm whitespace-nowrap">
                        <thead>
                            <tr className="border-b border-border bg-surface2/30">
                                <th className="sticky left-0 bg-[#041a3e] text-left px-4 py-3 text-secondary font-medium">Name</th>
                                <th className="text-left px-4 py-3 text-secondary font-medium">Code</th>
                                <th className="text-left px-4 py-3 text-secondary font-medium">Apps</th>
                                <th className="text-left px-4 py-3 text-secondary font-medium">Typ</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Betrag</th>
                                <th className="text-left px-4 py-3 text-secondary font-medium">Status</th>
                                <th className="text-left px-4 py-3 text-secondary font-medium">Abrechnung</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Views</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Store-Klicks</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">CTR</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Referred</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Trials</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Converted</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Verläng.</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Conv-Rate</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Trial-Conv</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Cancel</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Refund</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Earned</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Umsatz</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Proceeds</th>
                                <th className="text-right px-4 py-3 text-secondary font-medium">Netto</th>
                                <th className="px-4 py-3" />
                            </tr>
                        </thead>
                        <tbody>
                            {sorted.map((row) => (
                                <tr key={row.profileId} className="border-b border-border last:border-0 hover:bg-surface2/20 transition-colors">
                                    <td className="sticky left-0 bg-background px-4 py-3 text-primary">
                                        {row.name}
                                        {row.email && <span className="block truncate text-xs text-secondary">{row.email}</span>}
                                    </td>
                                    <td className="px-4 py-3 font-mono text-primary">{row.affiliateCode}</td>
                                    <td className="px-4 py-3">
                                        {row.appIds.length === 0 ? (
                                            <span className="text-xs font-medium px-2 py-1 rounded-full bg-red-500/20 text-red-400">Keine</span>
                                        ) : (
                                            <span className="text-xs text-secondary">
                                                {row.appIds.map((id) => appName(id)).join(", ")}
                                            </span>
                                        )}
                                    </td>
                                    <td className="px-4 py-3">
                                        <span className={`text-xs font-medium px-2 py-1 rounded-full ${row.commissionType === "flat"
                                            ? "bg-orange-500/20 text-orange-400"
                                            : "bg-purple-500/20 text-purple-400"
                                            }`}>
                                            {typeLabel(row.commissionType)}
                                        </span>
                                    </td>
                                    <td className="px-4 py-3 text-right text-primary">{formatAmount(row.commissionType, row.commissionAmount)}</td>
                                    <td className="px-4 py-3">
                                        <span className={`text-xs font-medium px-2 py-1 rounded-full ${row.isActive ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"}`}>
                                            {row.isActive ? "Aktiv" : "Inaktiv"}
                                        </span>
                                    </td>
                                    <td className="px-4">
                                        <BillingLink row={row} onClick={() => setBilling(row)} />
                                    </td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.linkViews}</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.storeClicks}</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.clickThroughRate.toFixed(1)}%</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.referredUsers}</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.activeTrials ?? 0}</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.convertedUsers}</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.commissionOnRenewals || row.stats.hasRenewals ? row.stats.renewals : "—"}</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.conversionRate.toFixed(1)}%</td>
                                    <td className="px-4 py-3 text-right text-primary">{(row.stats.trialConversionRate ?? 0).toFixed(1)}%</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.cancelRate.toFixed(1)}%</td>
                                    <td className="px-4 py-3 text-right text-primary">{row.stats.refundRate.toFixed(1)}%</td>
                                    <td className="px-4 py-3 text-right text-primary">
                                        {row.stats.earned !== null ? formatUsd(row.stats.earned) : "—"}
                                    </td>
                                    <td className="px-4 py-3 text-right text-primary">{formatUsd(row.stats.revenue)}</td>
                                    <td className="px-4 py-3 text-right text-primary">{formatUsd(row.stats.proceeds)}</td>
                                    <td className={`px-4 py-3 text-right font-medium ${row.stats.net < 0 ? "text-red-400" : "text-primary"}`}>
                                        {formatUsd(row.stats.net)}
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                        <button
                                            onClick={() => setEditing(row)}
                                            className="text-secondary hover:text-accent transition-colors p-1"
                                            title="Bearbeiten"
                                        >
                                            <Pencil size={16} />
                                        </button>
                                        {row.isStandalone && (
                                            <button
                                                onClick={() => handleDelete(row)}
                                                className="text-secondary hover:text-red-400 transition-colors p-1"
                                                title="Löschen"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                </div>
            )}

            {creating && <CreateFlatDialog apps={apps} onClose={() => setCreating(false)} />}
            {editing && <EditAffiliateDialog row={editing} apps={apps} onClose={() => setEditing(null)} />}
            {billing && <BillingDialog row={billing} onClose={() => setBilling(null)} />}
        </div>
    );
}
