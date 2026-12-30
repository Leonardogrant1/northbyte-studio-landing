import { createContext, use, type ReactNode } from "react";
import type { RequestForQueries } from "convex/react";
import { api } from "@backend/api";
import { affiliateStatus, type AffiliateQueries } from "./affiliateStatus";
import { useSession } from "./session";
import { useRetryableQueries } from "./useRetryableQueries";

const NONE: RequestForQueries = {};
const QUERIES: RequestForQueries = {
  profile: { query: api.affiliate_profiles.queries.getMyProfile, args: {} },
  statements: { query: api.affiliate_statements.mine.list, args: {} },
  mine: { query: api.affiliate_billing.queries.getMine, args: {} },
};

interface AffiliateData extends AffiliateQueries, ReturnType<typeof affiliateStatus> {
  /** Lädt alles neu, was fehlgeschlagen ist. */
  retry: () => void;
}

const AffiliateDataContext = createContext<AffiliateData | null>(null);

/** Dokumente und Abrechnungsdaten, einmal geladen für Menü, Startseite und Bildschirme. Für andere Rollen wird nichts geladen. */
export function AffiliateDataProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const { results, retry } = useRetryableQueries(user.type === "affiliate" ? QUERIES : NONE);
  const queries = { profile: results.profile, statements: results.statements, mine: results.mine } as AffiliateQueries;
  return <AffiliateDataContext value={{ ...queries, ...affiliateStatus(queries), retry }}>{children}</AffiliateDataContext>;
}

export function useAffiliateData() {
  const data = use(AffiliateDataContext);
  if (!data) throw new Error("useAffiliateData außerhalb von AffiliateDataProvider");
  return data;
}
