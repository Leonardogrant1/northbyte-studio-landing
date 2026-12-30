import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useQuery } from "convex/react";
import { api } from "@backend/api";
import { AffiliateNotices } from "./AffiliateNotices";
import { EnvironmentSwitch } from "./EnvironmentSwitch";
import { useRange } from "./RangePicker";
import { Card, Empty, Loading, Row, Screen, Stat, Txt } from "./ui";
import { formatDateTime, formatInt, formatPercent, formatUsd } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";
import { t } from "@/lib/i18n";

export function AffiliateHome() {
  const { user, environment } = useSession();
  const { fromMs, picker } = useRange();
  const profile = useQuery(api.affiliate_profiles.queries.getMyProfile);
  const stats = useQuery(api.affiliate_profiles.queries.getMyStats, { fromMs, environment });
  const payments = useQuery(api.affiliate_profiles.queries.getMyPayments, { environment });

  if (profile === undefined) return <Loading />;
  if (profile === null) {
    return (
      <Screen>
        <Txt variant="title">Hey{user.name ? `, ${user.name}` : ""} 👋</Txt>
        <Empty>{t("Für deinen Account gibt es noch kein Affiliate-Profil.", "Your account doesn't have an affiliate profile yet.")}</Empty>
      </Screen>
    );
  }

  const isFlat = profile.commissionType === "flat";
  // Reine Pauschal-Deals haben keine Provision; wer vorher welche verdient hat, sieht sie weiter
  const showEarnings = !isFlat || (stats?.earned ?? null) !== null;

  return (
    <Screen>
      <Txt variant="title">Hey{user.name ? `, ${user.name}` : ""} 👋</Txt>
      <AffiliateNotices />
      <EnvironmentSwitch />

      {showEarnings && (
        <>
          {picker}
          <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
            <Txt variant="label">{t("Verdient", "Earned")}</Txt>
            <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>
              {stats ? formatUsd(stats.earned ?? 0) : "–"}
            </Txt>
          </Card>
        </>
      )}

      <Card style={{ padding: 20, gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt variant="label">{t("Dein Code", "Your code")}</Txt>
            <Txt variant="heading" selectable>{profile.affiliateCode}</Txt>
          </View>
          <CopyButton text={profile.affiliateCode} />
        </View>
        <Txt variant="small" color={colors.secondary}>{describeDeal(profile)}</Txt>
      </Card>

      {showEarnings && stats && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <Stat label={t("Zahlende Kunden", "Paying customers")} value={formatInt(stats.convertedUsers)} />
          <Stat label={t("Aktive Testphasen", "Active trials")} value={formatInt(stats.activeTrials)} />
          {(profile.commissionOnRenewals || stats.hasRenewals) && (
            <Stat label={t("Verlängerungen", "Renewals")} value={formatInt(stats.renewals)} />
          )}
          <Stat label={t("Gebrachte Nutzer", "Referred users")} value={formatInt(stats.referredUsers)} />
          <Stat label={t("Link-Aufrufe", "Link views")} value={formatInt(stats.linkViews)} />
          <Stat label={t("Zum Store geklickt", "Clicked to store")} value={formatPercent(stats.clickThroughRate)} />
        </View>
      )}

      {showEarnings && payments && (
        <View style={{ gap: 12 }}>
          <Txt variant="heading">{t("Letzte Zahlungen", "Recent payments")}</Txt>
          {payments.length === 0 ? (
            <Empty>{t("Noch keine Zahlungen über deinen Code.", "No payments through your code yet.")}</Empty>
          ) : (
            <Card>
              {payments.map((payment, index) => (
                <Row
                  key={payment.id}
                  last={index === payments.length - 1}
                  title={`${payment.appName} · ${payment.isRenewal ? t("Verlängerung", "Renewal") : t("Neuer Kunde", "New customer")}`}
                  subtitle={`${formatDateTime(payment.paidAt)}${payment.isRefunded ? t(" · Erstattet", " · Refunded") : ""}`}
                  right={payment.isBlocked ? <Txt color={colors.muted}>{t("Gesperrt", "Blocked")}</Txt> : (
                    <Txt
                      style={[
                        { fontFamily: fonts.bold, fontVariant: ["tabular-nums"] },
                        payment.isRefunded && { textDecorationLine: "line-through" },
                      ]}
                      color={payment.isRefunded ? colors.muted : colors.green}
                    >
                      +{formatUsd(payment.commission)}
                    </Txt>
                  )}
                />
              ))}
            </Card>
          )}
        </View>
      )}
    </Screen>
  );
}

export function describeDeal(profile: { commissionType: string; commissionAmount: number; commissionOnRenewals?: boolean }) {
  if (profile.commissionType === "flat") return `${t("Pauschale", "Flat fee")}: ${formatUsd(profile.commissionAmount)}`;
  const amount =
    profile.commissionType === "percentage"
      ? t(`${String(profile.commissionAmount).replace(".", ",")} %`, `${profile.commissionAmount}%`)
      : formatUsd(profile.commissionAmount);
  return `${amount} ${t("auf", "on")} ${profile.commissionOnRenewals ? t("jede Zahlung, auch Verlängerungen", "every payment, including renewals") : t("die erste Zahlung", "the first payment")}`;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("Code kopieren", "Copy code")}
      onPress={async () => {
        await Clipboard.setStringAsync(text);
        setCopied(true);
        void Haptics.selectionAsync();
      }}
      style={({ pressed }) => ({
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: 16,
        borderRadius: 12,
        backgroundColor: colors.surface2,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Txt style={{ fontFamily: fonts.semibold }} color={colors.accent}>{copied ? t("Kopiert", "Copied") : t("Kopieren", "Copy")}</Txt>
    </Pressable>
  );
}
