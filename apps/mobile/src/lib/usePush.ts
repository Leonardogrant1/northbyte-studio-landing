import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { useMutation } from "convex/react";
import { api } from "@backend/api";
import { getPushToken, type PushResult } from "./push";
import { language } from "./i18n";

/** Meldet dieses Gerät für Pushes an, beim Start und wenn man aus den Systemeinstellungen zurückkommt. */
export function usePushRegistration() {
  const register = useMutation(api.notifications.mutations.registerToken);
  const [problem, setProblem] = useState<Extract<PushResult, { problem: string }>["problem"] | null>(null);

  const sync = useCallback(async () => {
    try {
      const result = await getPushToken();
      if ("problem" in result) return setProblem(result.problem);
      await register({ token: result.token, platform: Platform.OS === "ios" ? "ios" : "android", language });
      setProblem(null);
    } catch (error) {
      console.warn("[push] Anmeldung fehlgeschlagen:", error);
      setProblem("unavailable");
    }
  }, [register]);

  useEffect(() => {
    void sync();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void sync();
    });
    return () => subscription.remove();
  }, [sync]);

  return problem;
}
