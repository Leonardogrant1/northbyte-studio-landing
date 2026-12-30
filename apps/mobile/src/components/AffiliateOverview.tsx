import { View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { api } from "@backend/api";
import { AffiliateShare } from "./AffiliateShare";
import { EnvironmentSwitch } from "./EnvironmentSwitch";
import { useRange } from "./RangePicker";
import { Card, Empty, Loading, Row, Screen, Stat, Txt } from "./ui";
import { formatInt, formatUsd } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";
import { t } from "@/lib/i18n";

export function AffiliateOverview() {
  const { environment, appId } = useSession();
  const router = useRouter();
  const { range, fromMs, picker } = useRange();
  const rows = useQuery(api.affiliate_profiles.queries.getAllWithStats, { fromMs, environment, appId: appId ?? undefined });

  const sum = (key: "revenue" | "net" | "convertedUsers" | "renewals") =>
    (rows ?? []).reduce((total, row) => total + row.stats[key], 0);
  const earned = (rows ?? []).reduce((total, row) => total + (row.stats.earned ?? 0), 0);
  const sorted = [...(rows ?? [])].sort((a, b) => b.stats.revenue - a.stats.revenue || a.name.localeCompare(b.name));

  const open = (row: { profileId: string }) =>
    router.push({ pathname: "/affiliate/[id]", params: { id: row.profileId, range } });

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
            <Txt variant="label">{t("Umsatz über Affiliates", "Affiliate revenue")}</Txt>
            <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>{formatUsd(sum("revenue"))}</Txt>
          </Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            <Stat label={t("Provisionen", "Commissions")} value={formatUsd(earned)} />
            <Stat label={t("Netto", "Net")} value={formatUsd(sum("net"))} />
            <Stat label={t("Neue Kunden", "New customers")} value={formatInt(sum("convertedUsers"))} />
            <Stat label={t("Verlängerungen", "Renewals")} value={formatInt(sum("renewals"))} />
          </View>
          {sorted.length === 0 ? (
            <Empty>{t("Noch keine Affiliates.", "No affiliates yet.")}</Empty>
          ) : (
            <>
              <AffiliateShare rows={sorted} onSelect={open} />
              <View style={{ gap: 12 }}>
                <Txt variant="heading">{t("Alle Affiliates", "All affiliates")}</Txt>
                <Card>
                  {sorted.map((row, index) => (
                    <Row
                      key={row.profileId}
                      last={index === sorted.length - 1}
                      title={row.name}
                      onPress={() => open(row)}
                      subtitle={`${row.affiliateCode} · ${row.stats.convertedUsers === 1 ? t("1 Kunde", "1 customer") : `${formatInt(row.stats.convertedUsers)} ${t("Kunden", "customers")}`}${row.isActive ? "" : t(" · Inaktiv", " · Inactive")}`}
                      right={
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <View style={{ alignItems: "flex-end", gap: 3 }}>
                            <Txt style={{ fontFamily: fonts.bold, fontVariant: ["tabular-nums"] }}>{formatUsd(row.stats.revenue)}</Txt>
                            {row.stats.earned !== null && (
                              <Txt variant="small" color={colors.muted}>{formatUsd(row.stats.earned)} {t("Prov.", "comm.")}</Txt>
                            )}
                          </View>
                          <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                        </View>
                      }
                    />
                  ))}
                </Card>
              </View>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
