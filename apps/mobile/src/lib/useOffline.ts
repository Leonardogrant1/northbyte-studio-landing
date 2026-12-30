import { useEffect, useState } from "react";
import { useConvexConnectionState } from "convex/react";

const DELAY_MS = 3000;

/** Seit ein paar Sekunden keine Verbindung. Kurze Lücken, etwa nach der Rückkehr in die App, zählen nicht. */
export function useOffline() {
  const { isWebSocketConnected } = useConvexConnectionState();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOffline(!isWebSocketConnected), isWebSocketConnected ? 0 : DELAY_MS);
    return () => clearTimeout(timer);
  }, [isWebSocketConnected]);
  return offline && !isWebSocketConnected;
}
