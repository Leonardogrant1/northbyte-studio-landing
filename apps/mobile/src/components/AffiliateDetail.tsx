import { View } from "react-native";
import { useQuery } from "convex/react";
import { api } from "@backend/api";
import { describeDeal } from "./AffiliateHome";
import { EnvironmentSwitch } from "./EnvironmentSwitch";
import { useRange, type Range } from "./RangePicker";
import { Card, Empty, Loading, Row, Screen, Stat, Status, Txt } from "./ui";
import { formatInt, formatPercent, formatUsd } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";
import { t } from "@/lib/i18n";

/** Alle Kennzahlen eines Affiliates, mit demselben Zeitraum wie in der Liste. */
export function AffiliateDetail({ id, initialRange }: { id: string; initialRange?: Range }) {
  const { environment, appId } = useSession();
  const { fromMs, picker } = useRange(initialRange);
  // Dieselbe Abfrage wie die Liste: die Zahlen stimmen überein und liegen beim Öffnen schon im Cache
  const rows = useQuery(api.affiliate_profiles.queries.getAllWithStats, { fromMs, environment, appId: appId ?? undefined });
  const apps = useQuery(api.apps.queries.getAccessibleApps);

  const row = rows?.find((r) => r.profileId === id);
  if (rows !== undefined && !row) {
    return (
      <Screen>
        <Empty>{t("Diesen Affiliate gibt es nicht mehr.", "This affiliate no longer exists.")}</Empty>
      </Screen>
    );
  }

  const stats = row?.stats;
  const totalRevenue = (rows ?? []).reduce((sum, r) => sum + r.stats.revenue, 0);
  const appNames = (apps ?? []).filter((app) => row?.appIds.includes(app._id)).map((app) => app.name);

  return (
    <Screen>
      {row && (
        <View style={{ gap: 6 }}>
          <Txt variant="title">{row.name}</Txt>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            <Txt variant="label" color={colors.accent} selectable>{row.affiliateCode}</Txt>
            <Status
              label={row.isActive ? t("Aktiv", "Active") : t("Inaktiv", "Inactive")}
              color={row.isActive ? colors.green : colors.red}
            />
          </View>
        </View>
      )}
      <EnvironmentSwitch />
      {picker}

      {!row || !stats ? (
        <View style={{ height: 240 }}><Loading /></View>
      ) : (
        <>
          <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
            <Txt variant="label">{t("Umsatz", "Revenue")}</Txt>
            <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>{formatUsd(stats.revenue)}</Txt>
            {totalRevenue > 0 && (
              <Txt variant="small" color={colors.secondary}>
                {formatPercent((stats.revenue / totalRevenue) * 100)} {t("vom gesamten Affiliate-Umsatz", "of all affiliate revenue")}
              </Txt>
            )}
          </Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            <Stat label={t("Netto", "Net")} value={formatUsd(stats.net)} color={stats.net < 0 ? colors.red : undefined} />
            <Stat label={t("Provision", "Commission")} value={stats.earned === null ? "–" : formatUsd(stats.earned)} />
            <Stat label={t("Nach Store-Abzug", "After store fees")} value={formatUsd(stats.proceeds)} />
            <Stat label={t("Verlängerungen", "Renewals")} value={formatInt(stats.renewals)} />
          </View>

          <Section
            title={t("Vom Link zum Kunden", "From link to customer")}
            items={[
              [t("Link-Aufrufe", "Link views"), formatInt(stats.linkViews)],
              [t("Zum Store geklickt", "Clicked to store"), formatInt(stats.storeClicks)],
              [t("Gebrachte Nutzer", "Referred users"), formatInt(stats.referredUsers)],
              [t("Aktive Testphasen", "Active trials"), formatInt(stats.activeTrials)],
              [t("Zahlende Kunden", "Paying customers"), formatInt(stats.convertedUsers)],
            ]}
          />
          <Section
            title={t("Quoten", "Rates")}
            items={[
              [t("Aufruf zu Store-Klick", "View to store click"), formatPercent(stats.clickThroughRate)],
              [t("Nutzer zu Kunde", "User to customer"), formatPercent(stats.conversionRate)],
              [t("Test zu Kauf", "Trial to paid"), formatPercent(stats.trialConversionRate)],
              [t("Kündigungen", "Cancellations"), formatPercent(stats.cancelRate)],
              [t("Rückerstattungen", "Refunds"), formatPercent(stats.refundRate)],
            ]}
          />
          <Section
            title="Deal"
            items={[
              [t("Vergütung", "Payout"), describeDeal(row)],
              ["Apps", apps === undefined ? "–" : appNames.join(", ") || t("Keine", "None")],
              ...(row.email ? [[t("E-Mail", "Email"), row.email] as const] : []),
            ]}
          />
        </>
      )}
    </Screen>
  );
}

function Section({ title, items }: { title: string; items: (readonly [label: string, value: string])[] }) {
  return (
    <View style={{ gap: 12 }}>
      <Txt variant="heading">{title}</Txt>
      <Card>
        {items.map(([label, value], index) => (
          <Row
            key={label}
            last={index === items.length - 1}
            title={label}
            right={
              <Txt style={{ flexShrink: 1, maxWidth: "60%", textAlign: "right", fontFamily: fonts.bold, fontVariant: ["tabular-nums"] }}>
                {value}
              </Txt>
            }
          />
        ))}
      </Card>
    </View>
  );
}
