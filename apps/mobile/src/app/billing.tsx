import { useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, type ScrollView } from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import { BillingDetails } from "@/components/BillingDetails";
import { EmptyBox, LoadError, LoadingArea, NoProfile } from "@/components/Notice";
import { Screen } from "@/components/ui";
import { useAffiliateData } from "@/lib/affiliateData";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

export default function BillingScreen() {
  const { statements, mine, profile, flatOnly, retry } = useAffiliateData();
  const headerHeight = useHeaderHeight();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  // Einmal sichtbar bleibt das Formular, auch wenn der Deal währenddessen auf eine Pauschale umgestellt wird
  const ready = !!mine && !(mine instanceof Error) && statements !== undefined && profile !== undefined && !flatOnly;
  const [shown, setShown] = useState(ready);
  if (ready && !shown) setShown(true);

  const content = () => {
    if (mine === null) return <NoProfile />;
    if (mine instanceof Error) return <LoadError message={t("Deine Abrechnungsdaten konnten nicht geladen werden.", "Your billing details could not be loaded.")} onRetry={retry} />;
    if (mine && shown) {
      const drafts = statements && !(statements instanceof Error) ? statements.preparing.length : 0;
      return <BillingDetails mine={mine} drafts={drafts} scroll={scroll} />;
    }
    if (!flatOnly) return <LoadingArea />;
    return (
      <EmptyBox title={t("Keine Angaben nötig", "No details needed")}>
        {t("Du bekommst eine Pauschale. Dafür brauchen wir hier keine Abrechnungsdaten.", "You receive a flat fee. We do not need any billing details here for it.")}
      </EmptyBox>
    );
  };

  return (
    // iOS schiebt das aktive Feld selbst über die Tastatur, auf Android verkleinert sich der Bildschirm
    <KeyboardAvoidingView
      enabled={Platform.OS === "android"}
      behavior="height"
      keyboardVerticalOffset={headerHeight}
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      <Screen ref={scroll} automaticallyAdjustKeyboardInsets>{content()}</Screen>
    </KeyboardAvoidingView>
  );
}
