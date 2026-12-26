"use client";

import { Suspense, useState } from "react";
import { useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { TicketStatus } from "@/components/admin/TicketStatus";
import { api } from "@repo/backend/convex/_generated/api";
import { Id } from "@repo/backend/convex/_generated/dataModel";
import { useCurrentUser } from "@/hooks/useCurrentUser";

type FilterTab = "all" | "waiting_support" | "waiting_user" | "closed";

const TABS: { key: FilterTab; label: string }[] = [
    { key: "all",             label: "Alle" },
    { key: "waiting_support", label: "Warten auf uns" },
    { key: "waiting_user",    label: "Warten auf User" },
    { key: "closed",          label: "Geschlossen" },
];

function matchesTab(ticket: { status: string; waitingOn?: string }, tab: FilterTab) {
    if (tab === "waiting_support") return ticket.status === "open" && ticket.waitingOn === "support";
    if (tab === "waiting_user") return ticket.status === "open" && ticket.waitingOn === "user";
    if (tab === "closed") return ticket.status === "closed";
    return true;
}

function SupportContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const selectedAppId = searchParams.get("app") as Id<"apps"> | null;

    const currentUser = useCurrentUser();
    const isAllowed = currentUser?.type === "admin" || currentUser?.type === "support";
    const tickets = useQuery(api.tickets.queries.getForSupportUser, isAllowed ? {} : "skip");
    const apps = useQuery(api.apps.queries.getAccessibleApps, isAllowed ? {} : "skip");

    const [activeTab, setActiveTab] = useState<FilterTab>("all");

    // Open ticket count per app, derived from already-fetched tickets
    const openCountByApp = (tickets ?? []).reduce<Record<string, number>>((acc, t) => {
        if (t.status === "open") acc[t.appId] = (acc[t.appId] ?? 0) + 1;
        return acc;
    }, {});

    const forApp = (tickets ?? []).filter((t) => !selectedAppId || t.appId === selectedAppId);
    const filtered = forApp.filter((t) => matchesTab(t, activeTab));

    const formatDate = (ts: number) =>
        new Date(ts).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

    return (
        <div className="max-w-4xl space-y-6">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] mb-1">Support</h1>
                <p className="text-secondary">Ticket-Anfragen verwalten.</p>
            </div>

            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="-mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
                    {TABS.map((tab) => (
                        <button
                            key={tab.key}
                            onClick={() => setActiveTab(tab.key)}
                            aria-pressed={activeTab === tab.key}
                            className={`shrink-0 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                                activeTab === tab.key ? "bg-surface2 text-primary" : "text-secondary hover:text-primary"
                            }`}
                        >
                            {tab.label}
                            {tickets && (
                                <span className="ml-1.5 font-normal text-secondary">
                                    {forApp.filter((t) => matchesTab(t, tab.key)).length}
                                </span>
                            )}
                        </button>
                    ))}
                </div>
                {apps && apps.length > 1 && (
                    <select
                        aria-label="Nach App filtern"
                        value={selectedAppId ?? ""}
                        onChange={(e) =>
                            router.push(e.target.value ? `/admin/support?app=${e.target.value}` : "/admin/support")
                        }
                        className="rounded-xl border border-border bg-surface px-3 py-2 text-sm text-primary focus:border-accent focus:outline-none"
                    >
                        <option value="">Alle Apps</option>
                        {apps.map((app) => (
                            <option key={app._id} value={app._id}>
                                {app.name}
                                {openCountByApp[app._id] ? ` (${openCountByApp[app._id]} offen)` : ""}
                            </option>
                        ))}
                    </select>
                )}
            </div>

            {tickets === undefined ? (
                <div className="flex items-center gap-2 text-secondary text-sm">
                    <Loader2 size={14} className="animate-spin" /> Wird geladen…
                </div>
            ) : filtered.length === 0 ? (
                <p className="py-10 text-center text-sm text-secondary">Keine Tickets vorhanden.</p>
            ) : (
                <ul className="divide-y divide-border border-y border-border">
                    {filtered.map((ticket) => (
                        <li key={ticket._id}>
                            <Link
                                href={`/admin/support/${ticket._id}`}
                                className="flex flex-col gap-2 py-4 transition-colors hover:bg-surface2/30 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-3"
                            >
                                <span className="min-w-0">
                                    <span
                                        className={`block font-semibold [overflow-wrap:anywhere] sm:truncate ${
                                            ticket.status === "closed" ? "text-secondary" : "text-primary"
                                        }`}
                                    >
                                        {ticket.title}
                                    </span>
                                    <span className="mt-0.5 block text-sm text-secondary">
                                        #{ticket.ticketNumber} · {ticket.appName} · {formatDate(ticket.createdAt)}
                                    </span>
                                </span>
                                <TicketStatus status={ticket.status} waitingOn={ticket.waitingOn} />
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export default function SupportPage() {
    return (
        <Suspense fallback={<div className="text-secondary text-sm">Wird geladen…</div>}>
            <SupportContent />
        </Suspense>
    );
}
