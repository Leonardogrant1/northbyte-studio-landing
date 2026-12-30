import { useState } from "react";
import { Alert, Linking, Switch, View } from "react-native";
import { useAuth } from "@clerk/expo";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { api } from "@backend/api";
import { Chevron } from "@/components/OpenItems";
import { Button, Card, Row, Screen, Txt } from "@/components/ui";
import { useAffiliateData } from "@/lib/affiliateData";
import { errorMessage } from "@/lib/format";
import { clearSavedPushToken, getSavedPushToken } from "@/lib/push";
import { usePushProblem } from "@/lib/pushProblem";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

const ROLES = { admin: "Admin", affiliate: "Affiliate", support: "Support", creator: "Creator" };

const KIND_LABELS: Record<string, string | undefined> = {
  new_ticket: t("Neue Tickets", "New tickets"),
  ticket_reply: t("Antworten auf Tickets", "Ticket replies"),
  new_bug: t("Neue Bugs", "New bugs"),
  new_feature: t("Neue Feature-Wünsche", "New feature requests"),
  affiliate_payment: t("Neue Zahlungen", "New payments"),
  affiliate_trial: t("Neue Testphasen", "New trials"),
  affiliate_refund: t("Rückerstattungen", "Refunds"),
  affiliate_statement: t("Abrechnungen", "Statements"),
};

/** Kennt diese App-Version eine neue Art noch nicht, steht dort die Bezeichnung vom Server. */
const kindLabel = (setting: { kind: string; label: string }) => KIND_LABELS[setting.kind] ?? setting.label;

export default function SettingsScreen() {
  const { user } = useSession();
  const router = useRouter();
  const { dataMissing } = useAffiliateData();
  const { signOut } = useAuth();
  const pushProblem = usePushProblem();
  const settings = useQuery(api.notifications.queries.getMySettings);
  const unregister = useMutation(api.notifications.mutations.unregisterToken);
  const setEnabled = useMutation(api.notifications.mutations.setEnabled).withOptimisticUpdate((store, args) => {
    const current = store.getQuery(api.notifications.queries.getMySettings, {});
    if (!current) return;
    store.setQuery(
      api.notifications.queries.getMySettings,
      {},
      current.map((s) => (s.kind === args.kind ? { ...s, enabled: args.enabled } : s)),
    );
  });
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      // Erst das Gerät abmelden, danach fehlt die Berechtigung dafür
      const token = await getSavedPushToken();
      if (token) {
        await unregister({ token });
        await clearSavedPushToken();
      }
      await signOut();
    } catch (error) {
      setSigningOut(false);
      Alert.alert(t("Abmelden fehlgeschlagen", "Sign-out failed"), errorMessage(error, t("Prüf deine Internetverbindung und versuch es nochmal.", "Check your internet connection and try again.")));
    }
  };

  return (
    <Screen>
      <Txt variant="title">{t("Einstellungen", "Settings")}</Txt>

      {user.type === "affiliate" && (
        <Card>
          <Row
            last
            title={t("Abrechnungsdaten", "Billing details")}
            subtitle={dataMissing ? t("Es fehlen noch Angaben", "Some details are missing") : undefined}
            onPress={() => router.push("/billing")}
            right={
              <>
                {dataMissing && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.yellow }} />}
                <Chevron />
              </>
            }
          />
        </Card>
      )}

      {settings && settings.length > 0 && (
        <View style={{ gap: 12 }}>
          <Txt variant="heading">{t("Benachrichtigungen", "Notifications")}</Txt>
          {pushProblem === "denied" && (
            <Card style={{ padding: 16, gap: 12 }}>
              <Txt>{t("Mitteilungen sind für diese App ausgeschaltet.", "Notifications are turned off for this app.")}</Txt>
              <Button title={t("Einstellungen öffnen", "Open settings")} onPress={() => void Linking.openSettings()} />
            </Card>
          )}
          {pushProblem === "unavailable" && (
            <Txt variant="small" color={colors.yellow}>{t("Dieses Gerät kann gerade keine Pushes empfangen.", "This device can't receive push notifications right now.")}</Txt>
          )}
          <Card>
            {settings.map((setting, index) => (
              <Row
                key={setting.kind}
                last={index === settings.length - 1}
                title={kindLabel(setting)}
                right={
                  <Switch
                    accessibilityLabel={kindLabel(setting)}
                    value={setting.enabled}
                    onValueChange={(enabled) => {
                      setEnabled({ kind: setting.kind, enabled }).catch((error) =>
                        Alert.alert(t("Nicht gespeichert", "Not saved"), errorMessage(error, t("Bitte versuch es nochmal.", "Please try again."))),
                      );
                    }}
                    trackColor={{ true: colors.accent, false: colors.surface2 }}
                  />
                }
              />
            ))}
          </Card>
        </View>
      )}

      <View style={{ gap: 12 }}>
        <Txt variant="heading">Account</Txt>
        <Card>
          <Row title={user.email ?? "–"} subtitle={ROLES[user.type]} last />
        </Card>
        <Button kind="danger" title={t("Abmelden", "Sign out")} loading={signingOut} onPress={() => void handleSignOut()} />
      </View>
    </Screen>
  );
}
