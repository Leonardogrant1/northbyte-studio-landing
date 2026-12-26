"use client";

import { Suspense } from "react";
import { useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@repo/backend/convex/_generated/api";
import { Id } from "@repo/backend/convex/_generated/dataModel";
import { AppFilter } from "@/components/admin/AppFilter";
import { CreatorApplicationBoard } from "@/components/admin/CreatorApplicationBoard";

function CreatorApplicationsContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const selectedAppId = searchParams.get("app") as Id<"apps"> | null;

    const apps = useQuery(api.apps.queries.getAll);

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] mb-2">Creator Applications</h1>
                <p className="text-secondary">Manage and review incoming creator applications</p>
            </div>

            <AppFilter
                apps={apps}
                selected={selectedAppId}
                allLabel="Alle"
                onSelect={(id) => router.push(id ? `/admin/creator-applications?app=${id}` : "/admin/creator-applications")}
            />

            <CreatorApplicationBoard appId={selectedAppId} />
        </div>
    );
}

export default function CreatorApplicationsPage() {
    return (
        <Suspense fallback={<div className="text-secondary">Loading...</div>}>
            <CreatorApplicationsContent />
        </Suspense>
    );
}
