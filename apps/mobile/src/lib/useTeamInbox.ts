import { useQuery } from "convex/react";
import { api } from "@backend/api";
import type { Id } from "@backend/dataModel";
import { BUG_STATUSES, FEATURE_STATUSES } from "./statuses";
import { useSession } from "./session";

/** Was auf Antwort oder Entscheidung wartet — für Übersicht und Menü, `appId` null = alle Apps. Leer für Rollen ohne Zugriff. */
export function useTeamInbox(appId: Id<"apps"> | null) {
  const { user } = useSession();
  const isAdmin = user.type === "admin";
  const tickets = useQuery(api.tickets.queries.getForSupportUser, isAdmin || user.type === "support" ? {} : "skip");
  const bugs = useQuery(api.bugs.queries.getAllForAdmin, isAdmin ? {} : "skip");
  const features = useQuery(api.features.queries.getAllForAdmin, isAdmin ? {} : "skip");
  const inApp = (item: { appId: Id<"apps"> }) => appId === null || item.appId === appId;
  return {
    tickets: tickets?.filter((t) => inApp(t) && t.status === "open" && t.waitingOn === "support"),
    bugs: bugs?.filter((b) => inApp(b) && b.status === BUG_STATUSES[0].id),
    features: features?.filter((f) => inApp(f) && f.status === FEATURE_STATUSES[0].id),
  };
}
