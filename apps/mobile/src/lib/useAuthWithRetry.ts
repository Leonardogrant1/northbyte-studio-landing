import { useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/expo";
import { getTokenWithRetry, type TokenOptions, type TokenSource } from "./tokenRetry";

/** Jede Antwort zählt, auch ein Fehlercode: Dann gibt es eine Verbindung. */
async function isOnline() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    await fetch(`${process.env.EXPO_PUBLIC_CONVEX_URL}/version`, { signal: controller.signal, cache: "no-store" });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** useAuth von Clerk für ConvexProviderWithClerk: Eine fehlende Verbindung meldet einen nicht ab (tokenRetry.ts). */
export function useAuthWithRetry() {
  const auth = useAuth();
  // ConvexProviderWithClerk behält das erste getToken, deshalb liest es immer den aktuellen Stand
  const latest = useRef(auth);
  useLayoutEffect(() => {
    latest.current = auth;
  });
  const [getToken] = useState(() => {
    const source: TokenSource = {
      getToken: (options) => latest.current.getToken(options),
      sessionId: () => latest.current.sessionId,
      isOnline,
    };
    return (options: TokenOptions) => getTokenWithRetry(source, options);
  });
  return {
    ...auth,
    getToken,
    // Convex holt ein neues Token, wenn sich orgId ändert. So geschieht das auch bei einem Wechsel des Accounts ohne Abmelden
    orgId: `${auth.sessionId ?? ""}/${auth.orgId ?? ""}`,
  };
}
