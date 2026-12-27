import type { ReactNode } from "react";
import { View } from "react-native";
import { AppIcon } from "./AppIcon";
import { OpenItems } from "./OpenItems";
import { Button, Card, Screen, Stat, Txt } from "./ui";
import { formatPercent, formatUsd } from "@/lib/format";
import { colors } from "@/lib/theme";
import { useWebApi, type ProjectAnalytics } from "@/lib/webApi";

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
          <Txt>Für diese App ist RevenueCat noch nicht eingerichtet. Das geht im Admin-Panel unter Apps.</Txt>
        </Card>
      ) : error ? (
        <Card style={{ padding: 16, gap: 12 }}>
          <Txt>Die Zahlen konnten nicht geladen werden.</Txt>
          <Button kind="secondary" title="Nochmal versuchen" onPress={refresh} />
        </Card>
      ) : (
        <>
          <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
            <Txt variant="label">Umsatz</Txt>
            <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>{usd(data?.revenue)}</Txt>
          </Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            <Stat label="Wert pro Kunde (LTV)" value={usd(data?.ltv)} />
            <Stat label="Umsatz pro Install" value={usd(data?.rpi)} />
            <Stat label="Download zu Test" value={percent(data?.downloadToTrial)} />
            <Stat label="Test zu Kauf" value={percent(data?.trialToPaid)} />
          </View>
        </>
      )}
      <View style={{ gap: 12 }}>
        <Txt variant="heading">Offen</Txt>
        <OpenItems />
      </View>
    </Screen>
  );
}
