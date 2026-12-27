import { View } from "react-native";
import { useQuery } from "convex/react";
import { api } from "@backend/api";
import { EnvironmentSwitch } from "./EnvironmentSwitch";
import { useRange } from "./RangePicker";
import { Card, Empty, Loading, Row, Screen, Stat, Txt } from "./ui";
import { formatInt, formatUsd } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";

export function AffiliateOverview() {
  const { environment, appId } = useSession();
  const { fromMs, picker } = useRange();
  const rows = useQuery(api.affiliate_profiles.queries.getAllWithStats, { fromMs, environment, appId: appId ?? undefined });

  const sum = (key: "revenue" | "net" | "convertedUsers" | "renewals") =>
    (rows ?? []).reduce((total, row) => total + row.stats[key], 0);
  const earned = (rows ?? []).reduce((total, row) => total + (row.stats.earned ?? 0), 0);
  const sorted = [...(rows ?? [])].sort((a, b) => b.stats.revenue - a.stats.revenue || a.name.localeCompare(b.name));

  return (
    <Screen>
      <Txt variant="title">Affiliates</Txt>
      <EnvironmentSwitch />
      {picker}

      {rows === undefined ? (
        <View style={{ height: 240 }}><Loading /></View>
      ) : (
        <>
          <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
            <Txt variant="label">Umsatz über Affiliates</Txt>
            <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>{formatUsd(sum("revenue"))}</Txt>
          </Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            <Stat label="Provisionen" value={formatUsd(earned)} />
            <Stat label="Netto" value={formatUsd(sum("net"))} />
            <Stat label="Neue Kunden" value={formatInt(sum("convertedUsers"))} />
            <Stat label="Verlängerungen" value={formatInt(sum("renewals"))} />
          </View>
          {sorted.length === 0 ? (
            <Empty>Noch keine Affiliates.</Empty>
          ) : (
            <Card>
              {sorted.map((row, index) => (
                <Row
                  key={row.profileId}
                  last={index === sorted.length - 1}
                  title={row.name}
                  subtitle={`${row.affiliateCode} · ${row.stats.convertedUsers === 1 ? "1 Kunde" : `${formatInt(row.stats.convertedUsers)} Kunden`}${row.isActive ? "" : " · Inaktiv"}`}
                  right={
                    <View style={{ alignItems: "flex-end", gap: 3 }}>
                      <Txt style={{ fontFamily: fonts.bold, fontVariant: ["tabular-nums"] }}>{formatUsd(row.stats.revenue)}</Txt>
                      {row.stats.earned !== null && (
                        <Txt variant="small" color={colors.muted}>{formatUsd(row.stats.earned)} Prov.</Txt>
                      )}
                    </View>
                  }
                />
              ))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
