import { useState } from "react";
import { Alert, Linking, Switch, View } from "react-native";
import { useAuth } from "@clerk/expo";
import { useMutation, useQuery } from "convex/react";
import { api } from "@backend/api";
import { Button, Card, Row, Screen, Txt } from "@/components/ui";
import { errorMessage } from "@/lib/format";
import { clearSavedPushToken, getSavedPushToken } from "@/lib/push";
import { usePushProblem } from "@/lib/pushProblem";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

const ROLES = { admin: "Admin", affiliate: "Affiliate", support: "Support", creator: "Creator" };

export default function SettingsScreen() {
  const { user } = useSession();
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
      Alert.alert("Abmelden fehlgeschlagen", errorMessage(error, "Prüf deine Internetverbindung und versuch es nochmal."));
    }
  };

  return (
    <Screen>
      <Txt variant="title">Einstellungen</Txt>

      {settings && settings.length > 0 && (
        <View style={{ gap: 12 }}>
          <Txt variant="heading">Benachrichtigungen</Txt>
          {pushProblem === "denied" && (
            <Card style={{ padding: 16, gap: 12 }}>
              <Txt>Mitteilungen sind für diese App ausgeschaltet.</Txt>
              <Button title="Einstellungen öffnen" onPress={() => void Linking.openSettings()} />
            </Card>
          )}
          {pushProblem === "unavailable" && (
            <Txt variant="small" color={colors.yellow}>Dieses Gerät kann gerade keine Pushes empfangen.</Txt>
          )}
          <Card>
            {settings.map((setting, index) => (
              <Row
                key={setting.kind}
                last={index === settings.length - 1}
                title={setting.label}
                right={
                  <Switch
                    accessibilityLabel={setting.label}
                    value={setting.enabled}
                    onValueChange={(enabled) => {
                      setEnabled({ kind: setting.kind, enabled }).catch((error) =>
                        Alert.alert("Nicht gespeichert", errorMessage(error, "Bitte versuch es nochmal.")),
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
        <Button kind="danger" title="Abmelden" loading={signingOut} onPress={() => void handleSignOut()} />
      </View>
    </Screen>
  );
}
