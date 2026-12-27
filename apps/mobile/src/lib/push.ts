import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { t } from "./i18n";

const TOKEN_KEY = "push-token";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushResult = { token: string } | { problem: "denied" | "unavailable" };

/** Fragt bei Bedarf nach der Erlaubnis und liefert den Push-Token dieses Geräts. */
export async function getPushToken(): Promise<PushResult> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: t("Benachrichtigungen", "Notifications"),
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  if (!granted && canAskAgain) ({ granted } = await Notifications.requestPermissionsAsync());
  if (!granted) return { problem: "denied" };

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn("[push] Keine EAS-Projekt-ID. Einmal `eas init` in apps/mobile ausführen.");
    return { problem: "unavailable" };
  }
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await SecureStore.setItemAsync(TOKEN_KEY, token);
    return { token };
  } catch (error) {
    console.warn("[push] Kein Token erhalten:", error);
    return { problem: "unavailable" };
  }
}

export const getSavedPushToken = () => SecureStore.getItemAsync(TOKEN_KEY);
export const clearSavedPushToken = () => SecureStore.deleteItemAsync(TOKEN_KEY);
