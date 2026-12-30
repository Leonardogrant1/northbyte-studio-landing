import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Txt } from "./ui";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

/** Laden beim Start. Dauert es zu lange, steht dabei, woran es liegen kann. */
export function Waiting() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 10_000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 20, padding: 24, backgroundColor: colors.background }}>
      <ActivityIndicator color={colors.accent} size="large" />
      {slow && (
        <Txt color={colors.secondary} style={{ textAlign: "center" }} accessibilityLiveRegion="polite">
          {t(
            "Das dauert länger als sonst. Prüf bitte deine Internetverbindung. Geht es danach nicht weiter, starte die App neu.",
            "This is taking longer than usual. Please check your internet connection. If nothing happens after that, restart the app.",
          )}
        </Txt>
      )}
    </View>
  );
}
