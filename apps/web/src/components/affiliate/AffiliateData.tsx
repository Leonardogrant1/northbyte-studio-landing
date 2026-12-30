"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueries } from "convex/react";
import { api } from "@repo/backend/convex/_generated/api";
import { affiliateStatus, type AffiliateQueries } from "@/lib/affiliate-status";

const QUERIES = {
    profile: { query: api.affiliate_profiles.queries.getMyProfile, args: {} },
    statements: { query: api.affiliate_statements.mine.list, args: {} },
    mine: { query: api.affiliate_billing.queries.getMine, args: {} },
};
type Name = keyof typeof QUERIES;
const NAMES = Object.keys(QUERIES) as Name[];

interface AffiliateData extends AffiliateQueries, ReturnType<typeof affiliateStatus> {
    /** Lädt alles neu, was fehlgeschlagen ist. */
    retry: () => void;
}

const AffiliateDataContext = createContext<AffiliateData | null>(null);

export function useAffiliateData(): AffiliateData {
    const data = useContext(AffiliateDataContext);
    if (!data) throw new Error("AffiliateDataProvider fehlt.");
    return data;
}

/**
 * Dokumente und Abrechnungsdaten, einmal geladen für Navigation und Seiten. useQueries liefert Fehler als Wert, deshalb
 * fällt nur der betroffene Teil aus. Mit `enabled` false (alle anderen Rollen und Seiten) wird nichts geladen.
 */
export function AffiliateDataProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
    // Convex fragt nach einem Fehler erst neu, wenn das Abo einmal weg war
    const [paused, setPaused] = useState<Name[]>([]);
    const queries = useMemo(
        () => Object.fromEntries(NAMES.filter((name) => enabled && !paused.includes(name)).map((name) => [name, QUERIES[name]])),
        [enabled, paused],
    );
    const results = useQueries(queries) as Partial<AffiliateQueries>;
    useEffect(() => {
        if (paused.length > 0) setPaused([]);
    }, [paused]);
    const loaded: AffiliateQueries = { profile: results.profile, statements: results.statements, mine: results.mine };
    const retry = () => setPaused(NAMES.filter((name) => loaded[name] instanceof Error));

    return <AffiliateDataContext value={{ ...loaded, ...affiliateStatus(loaded), retry }}>{children}</AffiliateDataContext>;
}
