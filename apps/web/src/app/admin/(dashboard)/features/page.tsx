"use client";

import { Suspense } from "react";
import { useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@repo/backend/convex/_generated/api";
import { Id } from "@repo/backend/convex/_generated/dataModel";
import { AppFilter } from "@/components/admin/AppFilter";
import { FeatureKanbanBoard } from "@/components/admin/FeatureKanbanBoard";

function FeaturesContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const apps = useQuery(api.apps.queries.getAll);
    // Ohne Auswahl gleich die erste App zeigen
    const appId = (searchParams.get("app") as Id<"apps"> | null) ?? apps?.[0]?._id ?? null;

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] mb-1">Feature Requests</h1>
                <p className="text-secondary">Wünsche der Nutzer je App</p>
            </div>

            <AppFilter apps={apps} selected={appId} onSelect={(id) => router.push(`/admin/features?app=${id}`)} />

            {appId ? (
                <FeatureKanbanBoard appId={appId} />
            ) : (
                <p className="text-sm text-secondary">{apps ? "Noch keine Apps vorhanden." : "Wird geladen…"}</p>
            )}
        </div>
    );
}

export default function FeaturesPage() {
    return (
        <Suspense fallback={<div className="text-secondary">Wird geladen…</div>}>
            <FeaturesContent />
        </Suspense>
    );
}
