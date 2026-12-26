import { Id } from "@repo/backend/convex/_generated/dataModel";

interface AppFilterProps {
    apps: { _id: Id<"apps">; name: string }[] | undefined;
    selected: Id<"apps"> | null;
    onSelect: (appId: Id<"apps"> | null) => void;
    /** Wenn gesetzt, gibt es vorne eine Auswahl für alle Apps */
    allLabel?: string;
}

/** App-Auswahl als eine Zeile; auf dem Handy seitlich scrollbar. */
export function AppFilter({ apps, selected, onSelect, allLabel }: AppFilterProps) {
    if (!apps || apps.length === 0) return null;

    const options: { id: Id<"apps"> | null; name: string }[] = [
        ...(allLabel ? [{ id: null, name: allLabel }] : []),
        ...apps.map((app) => ({ id: app._id, name: app.name })),
    ];

    return (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {options.map(({ id, name }) => (
                <button
                    key={id ?? "all"}
                    onClick={() => onSelect(id)}
                    aria-pressed={selected === id}
                    className={`shrink-0 rounded-xl border px-4 py-2 text-sm font-medium transition-colors ${
                        selected === id
                            ? "border-accent bg-accent/10 text-accent"
                            : "border-border text-secondary hover:border-accent/50 hover:text-primary"
                    }`}
                >
                    {name}
                </button>
            ))}
        </div>
    );
}
