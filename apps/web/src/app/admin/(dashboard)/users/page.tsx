"use client";

import { useState } from "react";
import { usePaginatedQuery, useQuery, useMutation, useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { Trash2, UserPlus, Loader2, Pencil, X, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import { Id } from "@repo/backend/convex/_generated/dataModel";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { convexErrorText } from "@/lib/convex/error-text";
import { UserAttachmentsModal } from "@/components/admin/UserAttachmentsModal";
import { AppChipSelector } from "@/components/admin/AppChipSelector";
import { RenewalToggle } from "@/components/admin/RenewalToggle";

type CommissionType = "percentage" | "fixed" | "flat";
type InviteCommissionType = "percentage" | "fixed";

interface AffiliateEditModalProps {
    userId: Id<"users">;
    onClose: () => void;
}

function AffiliateEditModal({ userId, onClose }: AffiliateEditModalProps) {
    const profile = useQuery(api.affiliate_profiles.queries.getByUserId, { userId });
    const updateProfile = useMutation(api.affiliate_profiles.mutations.update);
    const apps = useQuery(api.apps.queries.getAccessibleApps);

    const [code, setCode] = useState<string | null>(null);
    const [commissionType, setCommissionType] = useState<CommissionType | null>(null);
    const [commissionAmount, setCommissionAmount] = useState<string | null>(null);
    const [onRenewals, setOnRenewals] = useState(false);
    const [isActive, setIsActive] = useState<boolean | null>(null);
    const [appIds, setAppIds] = useState<Set<string> | null>(null);
    const [saving, setSaving] = useState(false);

    // Init state from loaded profile (once)
    if (profile && code === null) {
        setCode(profile.affiliateCode);
        setCommissionType(profile.commissionType);
        setCommissionAmount(profile.commissionAmount.toString());
        setOnRenewals(profile.commissionOnRenewals ?? false);
        setIsActive(profile.isActive);
        setAppIds(new Set(profile.appIds ?? []));
    }

    const toggleApp = (appId: Id<"apps">) =>
        setAppIds((prev) => {
            const next = new Set(prev ?? []);
            if (next.has(appId)) next.delete(appId);
            else next.add(appId);
            return next;
        });

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!profile || code === null || commissionType === null || commissionAmount === null || isActive === null) return;
        // Nur beim Wechsel aktiv -> inaktiv nachfragen
        if (profile.isActive && !isActive && !window.confirm("Affiliate deaktivieren? Danach bringen auch Verlängerungen bestehender Kunden keine Provision mehr. Bereits verdiente Provisionen bleiben erhalten.")) return;
        setSaving(true);
        try {
            await updateProfile({
                profileId: profile._id,
                affiliateCode: code.trim(),
                commissionType,
                commissionAmount: parseFloat(commissionAmount),
                commissionOnRenewals: onRenewals,
                isActive,
                appIds: [...(appIds ?? [])] as Id<"apps">[],
            });
            toast.success("Affiliate-Profil gespeichert.");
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

                {!profile ? (
                    <div className="flex items-center gap-2 text-secondary text-sm py-4">
                        <Loader2 size={14} className="animate-spin" /> Wird geladen…
                    </div>
                ) : (
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-secondary">Affiliate-Code</label>
                            <input
                                type="text"
                                value={code ?? ""}
                                onChange={(e) => setCode(e.target.value)}
                                required
                                disabled={saving}
                                className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary font-mono focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <label className="text-sm font-medium text-secondary">Provisionstyp</label>
                                <select
                                    value={commissionType ?? "percentage"}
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
                                    value={commissionAmount ?? ""}
                                    onChange={(e) => setCommissionAmount(e.target.value)}
                                    required
                                    disabled={saving}
                                    className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                                />
                            </div>
                        </div>

                        <AppChipSelector apps={apps} selected={appIds ?? new Set()} onToggle={toggleApp} disabled={saving} />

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
                            <span className="text-sm text-secondary">
                                {isActive ? "Aktiv" : "Inaktiv"}
                            </span>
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
                )}
            </div>
        </div>
    );
}

interface SupportUserRowProps {
    userId: Id<"users">;
    email: string;
    onManage: () => void;
}

function SupportUserRow({ userId, email, onManage }: SupportUserRowProps) {
    const assignedApps = useQuery(api.user_app_assignments.queries.getAppsForUser, { userId });

    return (
        <tr className="border-b border-border last:border-0 hover:bg-surface2/20 transition-colors">
            <td data-main className="px-4 py-3 text-primary">{email}</td>
            <td className="px-4 py-3">
                {assignedApps === undefined ? (
                    <Loader2 size={12} className="animate-spin text-secondary" />
                ) : assignedApps.length === 0 ? (
                    <span className="text-secondary text-xs">Keine Apps</span>
                ) : (
                    <div className="flex flex-wrap gap-1">
                        {assignedApps.map((app: any) => app && (
                            <span
                                key={app._id}
                                className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-500/20 text-green-400"
                            >
                                {app.name}
                            </span>
                        ))}
                    </div>
                )}
            </td>
            <td className="px-4 py-3 text-right">
                <button
                    onClick={onManage}
                    className="text-secondary hover:text-accent transition-colors p-2 sm:p-1"
                    title="Apps verwalten"
                >
                    <Pencil size={16} />
                </button>
            </td>
        </tr>
    );
}

interface CreatorUserRowProps {
    userId: Id<"users">;
    email: string;
    aiLabVisible: boolean;
    onManage: () => void;
}

function CreatorUserRow({ userId, email, aiLabVisible, onManage }: CreatorUserRowProps) {
    const assignedApps = useQuery(api.user_app_assignments.queries.getAppsForUser, { userId });

    return (
        <tr className="border-b border-border last:border-0 hover:bg-surface2/20 transition-colors">
            <td data-main className="px-4 py-3 text-primary">{email}</td>
            <td className="px-4 py-3">
                {assignedApps === undefined ? (
                    <Loader2 size={12} className="animate-spin text-secondary" />
                ) : assignedApps.length === 0 ? (
                    <span className="text-secondary text-xs">Keine Apps</span>
                ) : (
                    <div className="flex flex-wrap gap-1">
                        {assignedApps.map((app: any) => app && (
                            <span
                                key={app._id}
                                className="text-xs font-medium px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400"
                            >
                                {app.name}
                            </span>
                        ))}
                    </div>
                )}
            </td>
            <td className="px-4 py-3">
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                    aiLabVisible ? "bg-accent/20 text-accent" : "bg-border/50 text-secondary"
                }`}>
                    {aiLabVisible ? "Sichtbar" : "Ausgeblendet"}
                </span>
            </td>
            <td className="px-4 py-3 text-right">
                <button
                    onClick={onManage}
                    className="text-secondary hover:text-accent transition-colors p-2 sm:p-1"
                    title="Creator verwalten"
                >
                    <Pencil size={16} />
                </button>
            </td>
        </tr>
    );
}

interface UserAppsModalProps {
    userId: Id<"users">;
    showAiLab?: boolean;
    initialAiLabVisible?: boolean;
    onClose: () => void;
}

function UserAppsModal({ userId, showAiLab = false, initialAiLabVisible = false, onClose }: UserAppsModalProps) {
    const allApps = useQuery(api.apps.queries.getAll);
    const assignedApps = useQuery(api.user_app_assignments.queries.getAppsForUser, { userId });
    const assignMutation = useMutation(api.user_app_assignments.mutations.assign);
    const unassignMutation = useMutation(api.user_app_assignments.mutations.unassign);
    const setAiLabVisibleMutation = useMutation(api.users.mutations.setAiLabVisible);

    const [aiLabChecked, setAiLabChecked] = useState(initialAiLabVisible);
    const [saving, setSaving] = useState(false);
    // Local selection state: null means "not yet initialised from server"
    const [selected, setSelected] = useState<Set<string> | null>(null);

    // Initialise once assigned apps are loaded
    if (assignedApps !== undefined && selected === null) {
        setSelected(new Set(assignedApps.map((a: any) => a!._id)));
    }

    const toggle = (appId: string) => {
        setSelected((prev) => {
            if (!prev) return prev;
            const next = new Set(prev);
            if (next.has(appId)) next.delete(appId);
            else next.add(appId);
            return next;
        });
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!allApps || !assignedApps || !selected) return;
        setSaving(true);
        try {
            const previousIds = new Set(assignedApps.map((a: any) => a!._id));
            const toAssign = [...selected].filter((id) => !previousIds.has(id as Id<"apps">));
            const toUnassign = [...previousIds].filter((id: unknown) => !selected.has(id as string));

            await Promise.all([
                ...toAssign.map((appId) => assignMutation({ userId, appId: appId as Id<"apps"> })),
                ...toUnassign.map((appId) => unassignMutation({ userId, appId: appId as Id<"apps"> })),
                ...(showAiLab ? [setAiLabVisibleMutation({ userId, visible: aiLabChecked })] : []),
            ]);
            toast.success("Einstellungen gespeichert.");
            onClose();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Fehler beim Speichern.");
        } finally {
            setSaving(false);
        }
    };

    const isLoading = allApps === undefined || assignedApps === undefined || selected === null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-surface2 border border-border rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-2xl">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-lg font-semibold">{showAiLab ? "Creator verwalten" : "Apps verwalten"}</h2>
                    <button onClick={onClose} className="text-secondary hover:text-primary transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {isLoading ? (
                    <div className="flex items-center gap-2 text-secondary text-sm py-4">
                        <Loader2 size={14} className="animate-spin" /> Wird geladen…
                    </div>
                ) : (
                    <form onSubmit={handleSave} className="space-y-4">
                        {allApps.length === 0 ? (
                            <p className="text-secondary text-sm">Keine Apps vorhanden.</p>
                        ) : (
                            <div className="space-y-2 max-h-64 overflow-y-auto">
                                {allApps.map((app) => (
                                    <label
                                        key={app._id}
                                        className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-surface2/80 cursor-pointer transition-colors"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={selected?.has(app._id) ?? false}
                                            onChange={() => toggle(app._id)}
                                            disabled={saving}
                                            className="accent-accent w-4 h-4"
                                        />
                                        <span className="text-sm text-primary">{app.name}</span>
                                        <span className="text-xs text-secondary font-mono ml-auto">{app.slug}</span>
                                    </label>
                                ))}
                            </div>
                        )}

                        {showAiLab && (
                            <label className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-surface2/80 cursor-pointer transition-colors border-t border-border">
                                <input
                                    type="checkbox"
                                    checked={aiLabChecked}
                                    onChange={() => setAiLabChecked((v) => !v)}
                                    disabled={saving}
                                    className="accent-accent w-4 h-4"
                                />
                                <span className="text-sm text-primary">AI-Lab sichtbar</span>
                            </label>
                        )}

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
                                disabled={saving || (allApps.length === 0 && !showAiLab)}
                                className="flex-1 py-3 bg-accent text-background font-semibold rounded-xl hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {saving ? "Wird gespeichert…" : "Speichern"}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
}

function DeleteUserModal({ user, onClose }: { user: { id: Id<"users">; email: string }; onClose: () => void }) {
    const [input, setInput] = useState("");
    const [deleting, setDeleting] = useState(false);

    const handleConfirm = async (e: React.FormEvent) => {
        e.preventDefault();
        if (input !== user.email) return;
        setDeleting(true);
        try {
            const res = await fetch("/api/users/delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ userId: user.id }),
            });
            if (!res.ok) {
                const data = (await res.json().catch(() => null)) as { error?: string } | null;
                throw new Error(data?.error ?? "Fehler beim Löschen.");
            }
            toast.success(`${user.email} wurde gelöscht.`);
            onClose();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Fehler beim Löschen.");
            setDeleting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-surface2 border border-border rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-2xl">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-lg font-semibold">User löschen</h2>
                    <button onClick={onClose} className="text-secondary hover:text-primary transition-colors" disabled={deleting}>
                        <X size={18} />
                    </button>
                </div>
                <form onSubmit={handleConfirm} className="space-y-4">
                    <p className="text-sm text-secondary">
                        Der Account wird unwiderruflich gelöscht — inkl. Login, Anhängen und bei Affiliates
                        auch Profil samt Referral-Historie. Erstellte Inhalte bleiben erhalten. Gib{" "}
                        <span className="font-semibold text-primary">{user.email}</span> ein, um zu bestätigen.
                    </p>
                    <input
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder={user.email}
                        autoFocus
                        disabled={deleting}
                        className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                    />
                    <button
                        type="submit"
                        disabled={input !== user.email || deleting}
                        className="w-full py-3 bg-red-500 text-white font-semibold rounded-xl hover:opacity-90 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                        {deleting ? <><Loader2 size={15} className="animate-spin" /> Wird gelöscht…</> : "User löschen"}
                    </button>
                </form>
            </div>
        </div>
    );
}

export default function UsersPage() {
    const currentUser = useCurrentUser();
    const isAdmin = currentUser?.type === "admin";

    const { results: users, status, loadMore } = usePaginatedQuery(
        api.users.queries.getAllUsersPaginated,
        isAdmin ? {} : "skip",
        { initialNumItems: 20 }
    );
    const invites = useQuery(api.user_invites.queries.getAll, isAdmin ? {} : "skip");
    const createAndSend = useAction(api.user_invites.actions.createAndSend);
    const removeInvite = useMutation(api.user_invites.mutations.remove);
    const setInviteRenewals = useMutation(api.user_invites.mutations.setCommissionOnRenewals);

    const allApps = useQuery(api.apps.queries.getAll, isAdmin ? {} : "skip");
    const attachmentCounts = useQuery(api.user_attachments.queries.getCountsByUser, isAdmin ? {} : "skip");

    const [inviteEmail, setInviteEmail] = useState("");
    const [inviteRole, setInviteRole] = useState<"admin" | "creator" | "affiliate" | "support">("creator");
    const [inviteAffiliateCode, setInviteAffiliateCode] = useState("");
    const [inviteCommissionType, setInviteCommissionType] = useState<InviteCommissionType>("percentage");
    const [inviteCommissionAmount, setInviteCommissionAmount] = useState("10");
    const [inviteAppIds, setInviteAppIds] = useState<Set<string>>(new Set());
    const [inviteAiLabVisible, setInviteAiLabVisible] = useState(false);
    const [inviteOnRenewals, setInviteOnRenewals] = useState(false);
    const [inviteLanguage, setInviteLanguage] = useState<"de" | "en">("de");
    // Einladungen, deren Verlängerungs-Schalter gerade speichert, und Fehler je Einladung
    const [renewalSaving, setRenewalSaving] = useState<Set<string>>(new Set());
    const [renewalError, setRenewalError] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(false);

    const [editingUserId, setEditingUserId] = useState<Id<"users"> | null>(null);
    const [managingApps, setManagingApps] = useState<{ userId: Id<"users">; showAiLab: boolean; aiLabVisible?: boolean } | null>(null);
    const [attachmentsFor, setAttachmentsFor] = useState<{ id: Id<"users">; email: string } | null>(null);
    const [deletingUser, setDeletingUser] = useState<{ id: Id<"users">; email: string } | null>(null);

    const handleInvite = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        try {
            const result = await createAndSend({
                email: inviteEmail,
                role: inviteRole,
                affiliateCode: inviteRole === "affiliate" ? inviteAffiliateCode : undefined,
                commissionType: inviteRole === "affiliate" ? inviteCommissionType : undefined,
                commissionAmount: inviteRole === "affiliate" ? parseFloat(inviteCommissionAmount) : undefined,
                appIds: inviteAppIds.size > 0 ? ([...inviteAppIds] as Id<"apps">[]) : undefined,
                aiLabVisible: inviteRole === "creator" ? inviteAiLabVisible : undefined,
                commissionOnRenewals: inviteRole === "affiliate" ? inviteOnRenewals : undefined,
                language: inviteLanguage,
            });
            setInviteEmail("");
            setInviteAffiliateCode("");
            setInviteCommissionAmount("10");
            setInviteCommissionType("percentage");
            setInviteAppIds(new Set());
            setInviteAiLabVisible(false);
            setInviteOnRenewals(false);
            setInviteLanguage("de");
            if (result.emailSent) {
                toast.success(`Einladung an ${inviteEmail} gesendet.`);
            } else {
                toast.success(`Einladung für ${inviteEmail} erstellt. (E-Mail konnte nicht gesendet werden.)`);
            }
        } catch (err) {
            toast.error(convexErrorText(err) ?? (err instanceof Error ? err.message : "Fehler beim Einladen."));
        } finally {
            setLoading(false);
        }
    };

    const handleToggleRenewals = async (inviteId: Id<"user_invites">, value: boolean) => {
        setRenewalError((prev) => {
            const { [inviteId]: _weg, ...rest } = prev;
            return rest;
        });
        setRenewalSaving((prev) => new Set(prev).add(inviteId));
        try {
            await setInviteRenewals({ inviteId, commissionOnRenewals: value });
        } catch (err) {
            setRenewalError((prev) => ({
                ...prev,
                [inviteId]: convexErrorText(err) ?? (err instanceof Error ? err.message : "Speichern fehlgeschlagen."),
            }));
        } finally {
            setRenewalSaving((prev) => {
                const next = new Set(prev);
                next.delete(inviteId);
                return next;
            });
        }
    };

    const handleRevoke = async (inviteId: Id<"user_invites">) => {
        try {
            await removeInvite({ inviteId });
            toast.success("Einladung widerrufen.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Fehler beim Widerrufen.");
        }
    };

    const formatDate = (ts: number) =>
        new Date(ts).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

    return (
        <div className="max-w-4xl space-y-10">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] mb-1">User & Roles</h1>
                <p className="text-secondary">Benutzer einladen und Rollen verwalten.</p>
            </div>

            {/* Invite Form */}
            <section className="bg-surface2/50 border border-border rounded-2xl p-4 sm:p-6">
                <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
                    <UserPlus size={20} />
                    Benutzer einladen
                </h2>
                <form onSubmit={handleInvite} className="flex flex-col gap-3">
                    <div className="flex flex-col sm:flex-row gap-3">
                        <input
                            type="email"
                            value={inviteEmail}
                            onChange={(e) => setInviteEmail(e.target.value)}
                            required
                            placeholder="email@beispiel.com"
                            disabled={loading}
                            className="flex-1 bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                        />
                        <select
                            value={inviteRole}
                            onChange={(e) => {
                                setInviteRole(e.target.value as "admin" | "creator" | "affiliate" | "support");
                                setInviteAffiliateCode("");
                                setInviteCommissionAmount("10");
                                setInviteCommissionType("percentage");
                                setInviteAppIds(new Set());
                                setInviteAiLabVisible(false);
                                // Kein verstecktes true in eine Nicht-Affiliate-Einladung mitnehmen
                                setInviteOnRenewals(false);
                            }}
                            disabled={loading}
                            className="bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent transition-all disabled:opacity-50"
                        >
                            <option value="creator">Creator</option>
                            <option value="admin">Admin</option>
                            <option value="affiliate">Affiliate</option>
                            <option value="support">Support</option>
                        </select>
                        <button
                            type="submit"
                            disabled={loading}
                            className="px-6 py-3 bg-accent text-background font-semibold rounded-xl hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {loading ? "Wird eingeladen…" : "Einladen"}
                        </button>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                        <label htmlFor="invite-language" className="text-sm font-medium text-secondary">Sprache der Einladung</label>
                        <select
                            id="invite-language"
                            value={inviteLanguage}
                            onChange={(e) => setInviteLanguage(e.target.value as "de" | "en")}
                            disabled={loading}
                            className="bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent transition-all disabled:opacity-50"
                        >
                            <option value="de">Deutsch</option>
                            <option value="en">English</option>
                        </select>
                    </div>

                    {(inviteRole === "support" || inviteRole === "creator" || inviteRole === "affiliate") && (
                        <div className="space-y-2">
                            <p className="text-sm font-medium text-secondary">
                                {inviteRole === "creator" ? "Vermarktete Apps" : inviteRole === "affiliate" ? "Code gültig in Apps" : "App-Zugriff"}
                            </p>
                            {!allApps ? (
                                <div className="flex items-center gap-2 text-secondary text-xs">
                                    <Loader2 size={12} className="animate-spin" /> Wird geladen…
                                </div>
                            ) : allApps.length === 0 ? (
                                <p className="text-secondary text-xs">Keine Apps vorhanden.</p>
                            ) : (
                                <div className="flex flex-wrap gap-2">
                                    {allApps.map((app) => {
                                        const selected = inviteAppIds.has(app._id);
                                        return (
                                            <button
                                                key={app._id}
                                                type="button"
                                                disabled={loading}
                                                onClick={() =>
                                                    setInviteAppIds((prev) => {
                                                        const next = new Set(prev);
                                                        if (next.has(app._id)) next.delete(app._id);
                                                        else next.add(app._id);
                                                        return next;
                                                    })
                                                }
                                                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all disabled:opacity-50 ${
                                                    selected
                                                        ? "bg-accent/10 border-accent text-accent"
                                                        : "border-border text-secondary hover:border-accent/50 hover:text-primary"
                                                }`}
                                            >
                                                {app.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                            {inviteRole === "creator" && (
                                <label className="flex items-center gap-2 pt-1 cursor-pointer w-fit">
                                    <input
                                        type="checkbox"
                                        checked={inviteAiLabVisible}
                                        onChange={() => setInviteAiLabVisible((v) => !v)}
                                        disabled={loading}
                                        className="accent-accent w-4 h-4"
                                    />
                                    <span className="text-sm text-secondary">AI-Lab sichtbar</span>
                                </label>
                            )}
                        </div>
                    )}

                    {inviteRole === "affiliate" && (
                        <div className="flex flex-col sm:flex-row gap-3">
                            <input
                                type="text"
                                value={inviteAffiliateCode}
                                onChange={(e) => setInviteAffiliateCode(e.target.value)}
                                required
                                placeholder="Affiliate-Code (z.B. johndoe)"
                                disabled={loading}
                                className="flex-1 bg-surface2 border border-border rounded-xl px-4 py-3 text-primary font-mono focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            />
                            <select
                                value={inviteCommissionType}
                                onChange={(e) => setInviteCommissionType(e.target.value as InviteCommissionType)}
                                disabled={loading}
                                className="bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent transition-all disabled:opacity-50"
                            >
                                <option value="percentage">Prozent (%)</option>
                                <option value="fixed">Fest ($)</option>
                            </select>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={inviteCommissionAmount}
                                onChange={(e) => setInviteCommissionAmount(e.target.value)}
                                required
                                placeholder={inviteCommissionType === "percentage" ? "10" : "5.00"}
                                disabled={loading}
                                className="w-28 bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            />
                        </div>
                    )}

                    {inviteRole === "affiliate" && (
                        <RenewalToggle checked={inviteOnRenewals} onChange={setInviteOnRenewals} disabled={loading} />
                    )}
                </form>
            </section>

            {/* Open Invites */}
            <section>
                <h2 className="text-xl font-semibold mb-4">Einladungen</h2>
                {(() => {
                    const openInvites = invites?.filter((i: { usedAt?: number }) => i.usedAt === undefined) ?? [];
                    return !invites || openInvites.length === 0 ? (
                        <p className="text-secondary text-sm">Keine offenen Einladungen vorhanden.</p>
                    ) : (
                        <div className="border border-border rounded-2xl overflow-hidden">
                            <table className="table-stack w-full text-sm">
                                <thead>
                                    <tr className="border-b border-border bg-surface2/30">
                                        <th className="text-left px-4 py-3 text-secondary font-medium">E-Mail</th>
                                        <th className="text-left px-4 py-3 text-secondary font-medium">Rolle</th>
                                        <th className="text-left px-4 py-3 text-secondary font-medium">Eingeladen am</th>
                                        <th className="px-4 py-3" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {openInvites.map((invite: {
                                        _id: Id<"user_invites">;
                                        email: string;
                                        role: "admin" | "creator" | "affiliate" | "support";
                                        affiliateCode?: string;
                                        commissionType?: InviteCommissionType;
                                        commissionAmount?: number;
                                        appIds?: Id<"apps">[];
                                        aiLabVisible?: boolean;
                                        commissionOnRenewals?: boolean;
                                        language?: "de" | "en";
                                        createdAt: number;
                                    }) => (
                                        <tr key={invite._id} className="border-b border-border last:border-0 hover:bg-surface2/20 transition-colors">
                                            <td data-main className="px-4 py-3 text-primary">{invite.email}</td>
                                            <td className="px-4 py-3">
                                                <span className={`text-xs font-medium px-2 py-1 rounded-full ${
                                                    invite.role === "admin"
                                                        ? "bg-accent/20 text-accent"
                                                        : invite.role === "affiliate"
                                                        ? "bg-purple-500/20 text-purple-400"
                                                        : invite.role === "support"
                                                        ? "bg-green-500/20 text-green-400"
                                                        : "bg-blue-500/20 text-blue-400"
                                                }`}>
                                                    {invite.role === "admin" ? "Admin" : invite.role === "affiliate" ? "Affiliate" : invite.role === "support" ? "Support" : "Creator"}
                                                </span>
                                                <span className="ml-2 text-xs text-secondary">
                                                    <span className="sr-only">Sprache der Einladung: </span>
                                                    {invite.language === "en" ? "English" : "Deutsch"}
                                                </span>
                                                {invite.role === "affiliate" && (
                                                    <span className="ml-2 text-xs text-secondary font-mono">{invite.affiliateCode}</span>
                                                )}
                                                {invite.role === "affiliate" && invite.commissionAmount !== undefined && (
                                                    <span className="ml-2 text-xs text-secondary">
                                                        {invite.commissionType === "percentage"
                                                            ? `${invite.commissionAmount}%`
                                                            : `$${invite.commissionAmount}`}
                                                    </span>
                                                )}
                                                {invite.role === "affiliate" && (
                                                    <div className="mt-2">
                                                        <div className="flex items-center gap-2">
                                                            <button
                                                                type="button"
                                                                role="switch"
                                                                aria-checked={invite.commissionOnRenewals === true}
                                                                aria-label={`Provision auf Verlängerungen für ${invite.email}`}
                                                                onClick={() => handleToggleRenewals(invite._id, invite.commissionOnRenewals !== true)}
                                                                disabled={renewalSaving.has(invite._id)}
                                                                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${invite.commissionOnRenewals === true ? "bg-accent" : "bg-border"}`}
                                                            >
                                                                <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${invite.commissionOnRenewals === true ? "translate-x-6" : "translate-x-1"}`} />
                                                            </button>
                                                            <span className="text-xs text-secondary">
                                                                {invite.commissionOnRenewals === true ? "Auch auf Verlängerungen" : "Nur erste Zahlung"}
                                                            </span>
                                                        </div>
                                                        {renewalError[invite._id] && (
                                                            <p role="alert" className="mt-1 text-xs text-red-400 break-words">{renewalError[invite._id]}</p>
                                                        )}
                                                    </div>
                                                )}
                                                {invite.appIds && invite.appIds.length > 0 && (
                                                    <div className="flex flex-wrap gap-1 mt-1">
                                                        {invite.appIds.map((appId) => {
                                                            const app = allApps?.find((a) => a._id === appId);
                                                            return app ? (
                                                                <span key={appId} className="text-xs px-1.5 py-0.5 rounded-md bg-green-500/10 text-green-400">
                                                                    {app.name}
                                                                </span>
                                                            ) : null;
                                                        })}
                                                    </div>
                                                )}
                                                {invite.role === "creator" && invite.aiLabVisible === true && (
                                                    <span className="ml-2 text-xs px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-400">AI-Lab</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-secondary">{formatDate(invite.createdAt)}</td>
                                            <td className="px-4 py-3 text-right">
                                                <button
                                                    onClick={() => handleRevoke(invite._id)}
                                                    className="text-secondary hover:text-red-400 transition-colors p-2 sm:p-1"
                                                    title="Einladung löschen"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    );
                })()}
            </section>

            {/* Active Users */}
            <section>
                <h2 className="text-xl font-semibold mb-4">Aktive Benutzer</h2>
                {status === "LoadingFirstPage" ? (
                    <div className="flex items-center gap-2 text-secondary text-sm">
                        <Loader2 size={14} className="animate-spin" /> Wird geladen…
                    </div>
                ) : users.length === 0 ? (
                    <p className="text-secondary text-sm">Keine Benutzer vorhanden.</p>
                ) : (
                    <div className="space-y-3">
                        <div className="border border-border rounded-2xl overflow-hidden">
                            <table className="table-stack w-full text-sm">
                                <thead>
                                    <tr className="border-b border-border bg-surface2/30">
                                        <th className="text-left px-4 py-3 text-secondary font-medium">E-Mail</th>
                                        <th className="text-left px-4 py-3 text-secondary font-medium">Rolle</th>
                                        <th className="text-left px-4 py-3 text-secondary font-medium">Registriert am</th>
                                        <th className="px-4 py-3" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {users.map((u) => (
                                        <tr key={u._id} className="border-b border-border last:border-0 hover:bg-surface2/20 transition-colors">
                                            <td data-main className="px-4 py-3 text-primary">{u.email ?? "—"}</td>
                                            <td className="px-4 py-3">
                                                <span className={`text-xs font-medium px-2 py-1 rounded-full ${
                                                    u.type === "admin"
                                                        ? "bg-accent/20 text-accent"
                                                        : u.type === "affiliate"
                                                        ? "bg-purple-500/20 text-purple-400"
                                                        : u.type === "support"
                                                        ? "bg-green-500/20 text-green-400"
                                                        : "bg-blue-500/20 text-blue-400"
                                                }`}>
                                                    {u.type === "admin" ? "Admin" : u.type === "affiliate" ? "Affiliate" : u.type === "support" ? "Support" : "Creator"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-secondary">{formatDate(u.createdAt)}</td>
                                            <td className="px-4 py-3 text-right">
                                                <button
                                                    onClick={() => setAttachmentsFor({ id: u._id, email: u.email ?? "—" })}
                                                    className="relative text-secondary hover:text-accent transition-colors p-2 sm:p-1"
                                                    title="Anhänge"
                                                >
                                                    <Paperclip size={16} />
                                                    {(attachmentCounts?.[u._id] ?? 0) > 0 && (
                                                        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-accent text-background text-[10px] font-bold flex items-center justify-center">
                                                            {attachmentCounts?.[u._id]}
                                                        </span>
                                                    )}
                                                </button>
                                                {u.type === "affiliate" && (
                                                    <button
                                                        onClick={() => setEditingUserId(u._id)}
                                                        className="text-secondary hover:text-accent transition-colors p-2 sm:p-1"
                                                        title="Affiliate bearbeiten"
                                                    >
                                                        <Pencil size={16} />
                                                    </button>
                                                )}
                                                {u.type !== "admin" && (
                                                    <button
                                                        onClick={() => setDeletingUser({ id: u._id, email: u.email ?? "—" })}
                                                        className="text-secondary hover:text-red-400 transition-colors p-2 sm:p-1"
                                                        title="User löschen"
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
                        {status === "CanLoadMore" && (
                            <button
                                onClick={() => loadMore(20)}
                                className="w-full py-2.5 text-sm text-secondary border border-border rounded-xl hover:border-accent/50 hover:text-primary transition-all"
                            >
                                Load more
                            </button>
                        )}
                        {status === "LoadingMore" && (
                            <div className="flex items-center justify-center gap-2 text-secondary text-sm py-2">
                                <Loader2 size={14} className="animate-spin" /> Wird geladen…
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* Support Users */}
            <section>
                <h2 className="text-xl font-semibold mb-4">Support Users</h2>
                {(() => {
                    const supportUsers = users.filter((u) => u.type === "support");
                    return supportUsers.length === 0 ? (
                        <p className="text-secondary text-sm">Keine Support-User vorhanden.</p>
                    ) : (
                        <div className="border border-border rounded-2xl overflow-hidden">
                            <table className="table-stack w-full text-sm">
                                <thead>
                                    <tr className="border-b border-border bg-surface2/30">
                                        <th className="text-left px-4 py-3 text-secondary font-medium">E-Mail</th>
                                        <th className="text-left px-4 py-3 text-secondary font-medium">Zugewiesene Apps</th>
                                        <th className="px-4 py-3" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {supportUsers.map((u) => (
                                        <SupportUserRow
                                            key={u._id}
                                            userId={u._id}
                                            email={u.email ?? "—"}
                                            onManage={() => setManagingApps({ userId: u._id, showAiLab: false })}
                                        />
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    );
                })()}
            </section>

            {/* Creators */}
            <section>
                <h2 className="text-xl font-semibold mb-4">Creators</h2>
                {(() => {
                    const creatorUsers = users.filter((u) => u.type === "creator");
                    return creatorUsers.length === 0 ? (
                        <p className="text-secondary text-sm">Keine Creator vorhanden.</p>
                    ) : (
                        <div className="border border-border rounded-2xl overflow-hidden">
                            <table className="table-stack w-full text-sm">
                                <thead>
                                    <tr className="border-b border-border bg-surface2/30">
                                        <th className="text-left px-4 py-3 text-secondary font-medium">E-Mail</th>
                                        <th className="text-left px-4 py-3 text-secondary font-medium">Vermarktete Apps</th>
                                        <th className="text-left px-4 py-3 text-secondary font-medium">AI-Lab</th>
                                        <th className="px-4 py-3" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {creatorUsers.map((u) => (
                                        <CreatorUserRow
                                            key={u._id}
                                            userId={u._id}
                                            email={u.email ?? "—"}
                                            aiLabVisible={u.aiLabVisible === true}
                                            onManage={() => setManagingApps({ userId: u._id, showAiLab: true, aiLabVisible: u.aiLabVisible })}
                                        />
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    );
                })()}
            </section>

            {editingUserId && (
                <AffiliateEditModal
                    userId={editingUserId}
                    onClose={() => setEditingUserId(null)}
                />
            )}
            {managingApps && (
                <UserAppsModal
                    userId={managingApps.userId}
                    showAiLab={managingApps.showAiLab}
                    initialAiLabVisible={managingApps.aiLabVisible === true}
                    onClose={() => setManagingApps(null)}
                />
            )}
            {attachmentsFor && (
                <UserAttachmentsModal
                    userId={attachmentsFor.id}
                    userEmail={attachmentsFor.email}
                    onClose={() => setAttachmentsFor(null)}
                />
            )}
            {deletingUser && (
                <DeleteUserModal
                    user={deletingUser}
                    onClose={() => setDeletingUser(null)}
                />
            )}
        </div>
    );
}
