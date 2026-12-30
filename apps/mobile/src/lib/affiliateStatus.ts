// Kopie von apps/web/src/lib/affiliate-status.ts, siehe statements.ts.
// Was die Abfragen für Navigation, Hinweise und leere Seiten bedeuten. Ohne React und ohne Convex-Server-Code.
import type { FunctionReturnType } from "convex/server";
import type { api } from "@backend/api";

/** undefined lädt, null ohne Affiliate-Profil, Error bei einem Fehler. */
type Loaded<T> = T | undefined | null | Error;
export interface AffiliateQueries {
  profile: Loaded<FunctionReturnType<typeof api.affiliate_profiles.queries.getMyProfile>>;
  statements: Loaded<FunctionReturnType<typeof api.affiliate_statements.mine.list>>;
  mine: Loaded<FunctionReturnType<typeof api.affiliate_billing.queries.getMine>>;
}

const valueOf = <T,>(result: Loaded<T>): T | null => (result === undefined || result === null || result instanceof Error ? null : (result as T));

/** Solange etwas fehlt, wird nichts behauptet: kein Zähler, keine Erinnerung, keine Pauschale. */
export function affiliateStatus(queries: AffiliateQueries) {
  const profile = valueOf(queries.profile);
  const statements = valueOf(queries.statements);
  const mine = valueOf(queries.mine);
  // Reine Pauschal-Deals werden nicht hierüber abgerechnet; frühere Provision zeigt sich an Dokumenten oder Daten
  const isBilled =
    profile !== null &&
    (profile.commissionType !== "flat" || (mine !== null && mine.billing !== null) ||
      (statements !== null && statements.documents.length + statements.preparing.length > 0));
  return {
    newDocuments: statements?.documents.filter((d) => d.openedAt === undefined).length ?? 0,
    dataMissing: isBilled && mine !== null && !mine.meta.complete,
    flatOnly: profile !== null && statements !== null && mine !== null && !isBilled,
  };
}
