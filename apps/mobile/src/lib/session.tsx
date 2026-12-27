import { createContext, use, useMemo, useState, type ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@backend/api";
import type { Id } from "@backend/dataModel";

export type CurrentUser = NonNullable<FunctionReturnType<typeof api.users.queries.getCurrentUser>>;
export type Environment = "PRODUCTION" | "SANDBOX";

interface Session {
  user: CurrentUser;
  environment: Environment;
  setEnvironment: (environment: Environment) => void;
  /** Testkäufe sehen nur Admins, in der Entwicklung alle. */
  canSwitchEnvironment: boolean;
  /** Gewählte App für alle Listen, null = alle Apps. */
  appId: Id<"apps"> | null;
  setAppId: (appId: Id<"apps"> | null) => void;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ user, children }: { user: CurrentUser; children: ReactNode }) {
  const canSwitchEnvironment = __DEV__ || user.type === "admin";
  const [selected, setEnvironment] = useState<Environment>(__DEV__ ? "SANDBOX" : "PRODUCTION");
  const [appId, setAppId] = useState<Id<"apps"> | null>(null);
  const environment = canSwitchEnvironment ? selected : "PRODUCTION";
  const value = useMemo(
    () => ({ user, environment, setEnvironment, canSwitchEnvironment, appId, setAppId }),
    [user, environment, canSwitchEnvironment, appId],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession() {
  const session = use(SessionContext);
  if (!session) throw new Error("useSession außerhalb von SessionProvider");
  return session;
}
