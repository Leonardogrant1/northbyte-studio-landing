import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { useAuth } from "@clerk/expo";
import type { Id } from "@backend/dataModel";
import Constants from "expo-constants";

/** RevenueCat-Schlüssel liegen nur auf der Website, deshalb kommen die Finanzzahlen von dort. */
export function webUrl() {
  if (process.env.EXPO_PUBLIC_WEB_URL) return process.env.EXPO_PUBLIC_WEB_URL;
  // Entwicklung: `next dev -p 3100` läuft auf demselben Rechner wie Metro
  const host = __DEV__ ? Constants.expoConfig?.hostUri?.split(":")[0] : undefined;
  if (!host) throw new Error("EXPO_PUBLIC_WEB_URL fehlt");
  return `http://${host}:3100`;
}

export interface Overview {
  totalRevenue: number;
  totalProceeds: number;
  apps: { id: Id<"apps">; name: string; revenue: number | null; proceeds: number | null }[];
}

export interface Expenses {
  total: number;
  expenses: { _id: string; description: string; vendorName: string; categoryName: string; amount_usd: number; date: string }[];
}

interface Metric {
  value: number;
  badge?: string | null;
}

export interface ProjectAnalytics {
  revenue: Metric;
  ltv: Metric;
  rpi: Metric;
  downloadToTrial: Metric;
  trialToPaid: Metric;
}

type State<T> = { path: string; data?: T; error?: string };

/** Lädt Daten von der Website mit dem Login der App. */
export function useWebApi<T>(path: string) {
  const { getToken } = useAuth();
  const [state, setState] = useState<State<T>>({ path });
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const load = useEffectEvent(async (signal: AbortSignal): Promise<State<T>> => {
    try {
      const token = await getToken();
      const response = await fetch(`${webUrl()}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal });
      const body = await response.json();
      if (!response.ok) return { path, error: body?.error ?? `HTTP ${response.status}` };
      return { path, data: body as T };
    } catch (error) {
      if (!signal.aborted) console.warn("[web]", path, error);
      return { path, error: "unreachable" };
    }
  });

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setState(next);
      setRefreshing(false);
    });
    return () => controller.abort();
  }, [path, attempt]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setAttempt((n) => n + 1);
  }, []);

  // Nach einem Wechsel des Zeitraums keine alten Zahlen unter der neuen Auswahl zeigen
  const current = state.path === path ? state : { path };
  return { data: current.data, error: current.error, refreshing, refresh };
}
