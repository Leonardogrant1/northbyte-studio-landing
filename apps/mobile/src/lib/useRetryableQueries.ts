import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";

/**
 * Wie useQuery für mehrere Abfragen, aber ein Fehler kommt als Wert zurück und reißt den Bildschirm nicht mit, etwa wenn das
 * Backend eine Funktion noch nicht kennt. `requests` muss zwischen den Rendern dasselbe Objekt bleiben.
 */
export function useRetryableQueries(requests: RequestForQueries) {
  // Convex fragt nach einem Fehler erst neu, wenn das Abo einmal weg war
  const [paused, setPaused] = useState<string[]>([]);
  const active = useMemo(
    () => Object.fromEntries(Object.entries(requests).filter(([name]) => !paused.includes(name))),
    [requests, paused],
  );
  const results = useQueries(active);
  useEffect(() => {
    if (paused.length > 0) setPaused([]);
  }, [paused]);
  /** Lädt alles neu, was fehlgeschlagen ist. */
  const retry = () => setPaused(Object.keys(results).filter((name) => results[name] instanceof Error));
  return { results, retry };
}
