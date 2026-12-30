import type { RequestForQueries } from "convex/react";
import { api } from "@backend/api";
import { sumPending, type PaymentsOverview } from "./adminPayments";
import { useSession } from "./session";
import { useRetryableQueries } from "./useRetryableQueries";

const NONE: RequestForQueries = {};
const OPEN: RequestForQueries = { open: { query: api.affiliate_statements.admin.listOpen, args: {} } };

/** Wie viele Abrechnungen noch zu überweisen sind, für das Menü. Nur für Admins; undefined beim Laden und bei Fehlern. */
export function usePendingPayments(): number | undefined {
  const { user } = useSession();
  const open = useRetryableQueries(user.type === "admin" ? OPEN : NONE).results.open as PaymentsOverview | undefined | Error;
  return open === undefined || open instanceof Error ? undefined : sumPending(open.documents).count;
}
