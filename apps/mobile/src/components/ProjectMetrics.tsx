import type { ReactNode } from "react";
import { View } from "react-native";
import { AppIcon } from "./AppIcon";
import { OpenItems } from "./OpenItems";
import { Button, Card, Screen, Stat, Txt } from "./ui";
import { formatPercent, formatUsd } from "@/lib/format";
import { colors } from "@/lib/theme";
import { useWebApi, type ProjectAnalytics } from "@/lib/webApi";
import { t } from "@/lib/i18n";

/** Übersicht, wenn oben eine einzelne App gewählt ist. */
export function ProjectMetrics({
  app,
  query,
  picker,
}: {
  app: { id: string; name: string; logoUrl?: string | null };
  query: string;
  picker: ReactNode;
}) {
  const { data, error, refreshing, refresh } = useWebApi<ProjectAnalytics>(`/api/analytics/apps/${app.id}?${query}`);
  const usd = (metric?: { value: number }) => (metric ? formatUsd(metric.value) : "–");
  const percent = (metric?: { value: number }) => (metric ? formatPercent(metric.value) : "–");

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <AppIcon name={app.name} logoUrl={app.logoUrl} />
        <Txt variant="title" numberOfLines={1} style={{ flex: 1 }}>{app.name}</Txt>
      </View>
      {picker}
      {error === "not_configured" ? (
        <Card style={{ padding: 16 }}>
          <Txt>{t("Für diese App ist RevenueCat noch nicht eingerichtet. Das geht im Admin-Panel unter Apps.", "RevenueCat isn't set up for this app yet. You can do that in the admin panel under Apps.")}</Txt>
        </Card>
      ) : error ? (
        <Card style={{ padding: 16, gap: 12 }}>
          <Txt>{t("Die Zahlen konnten nicht geladen werden.", "The numbers couldn't be loaded.")}</Txt>
          <Button kind="secondary" title={t("Nochmal versuchen", "Try again")} onPress={refresh} />
        </Card>
      ) : (
        <>
          <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
            <Txt variant="label">{t("Umsatz", "Revenue")}</Txt>
            <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>{usd(data?.revenue)}</Txt>
          </Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            <Stat label={t("Wert pro Kunde (LTV)", "Value per customer (LTV)")} value={usd(data?.ltv)} />
            <Stat label={t("Umsatz pro Install", "Revenue per install")} value={usd(data?.rpi)} />
            <Stat label={t("Download zu Test", "Download to trial")} value={percent(data?.downloadToTrial)} />
            <Stat label={t("Test zu Kauf", "Trial to paid")} value={percent(data?.trialToPaid)} />
          </View>
        </>
      )}
      <View style={{ gap: 12 }}>
        <Txt variant="heading">{t("Offen", "Open")}</Txt>
        <OpenItems />
      </View>
    </Screen>
  );
}
