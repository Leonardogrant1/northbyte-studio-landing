"use client";

import { RecentContents } from "@/components/admin/RecentContents";

export default function ContentsPage() {
    return (
        <div className="flex-1 overflow-auto">
            <div className="mb-8">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] mb-2">Contents</h1>
                <p className="text-secondary">Zuletzt erstellte Inhalte & Status</p>
            </div>
            <RecentContents showAll />
        </div>
    );
}
