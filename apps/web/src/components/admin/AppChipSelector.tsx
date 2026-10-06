"use client";

import { Loader2 } from "lucide-react";
import { Id } from "@repo/backend/convex/_generated/dataModel";

export interface AppOption {
    _id: Id<"apps">;
    name: string;
}

export function AppChipSelector({
    apps,
    selected,
    onToggle,
    disabled,
}: {
    apps: AppOption[] | undefined;
    selected: Set<string>;
    onToggle: (appId: Id<"apps">) => void;
    disabled: boolean;
}) {
    return (
        <div className="space-y-1.5">
            <label className="text-sm font-medium text-secondary">Code gültig in Apps</label>
            {!apps ? (
                <div className="flex items-center gap-2 text-secondary text-xs">
                    <Loader2 size={12} className="animate-spin" /> Wird geladen…
                </div>
            ) : apps.length === 0 ? (
                <p className="text-secondary text-xs">Keine Apps vorhanden.</p>
            ) : (
                <div className="flex flex-wrap gap-2">
                    {apps.map((app) => {
                        const isSelected = selected.has(app._id);
                        return (
                            <button
                                key={app._id}
                                type="button"
                                disabled={disabled}
                                onClick={() => onToggle(app._id)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all disabled:opacity-50 ${
                                    isSelected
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
            {apps && apps.length > 0 && selected.size === 0 && (
                <p className="text-xs text-yellow-400">
                    Keine App ausgewählt — der Code ist nirgends gültig.
                </p>
            )}
        </div>
    );
}
