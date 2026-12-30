import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Button, Card, Loading, Txt } from "./ui";
import { useOffline } from "@/lib/useOffline";
import { colors, fonts } from "@/lib/theme";
import { t } from "@/lib/i18n";

/** Kasten mit einem Satz, wenn es nichts zu zeigen gibt. */
export function EmptyBox({ title, children }: { title: string; children: string }) {
  return (
    <Card style={{ paddingHorizontal: 20, paddingVertical: 36, gap: 6 }}>
      <Txt style={{ textAlign: "center", fontFamily: fonts.semibold }}>{title}</Txt>
      <Txt color={colors.secondary} style={{ textAlign: "center" }}>{children}</Txt>
    </Card>
  );
}

/** Angemeldet, aber noch ohne Affiliate-Profil. */
export function NoProfile() {
  return (
    <EmptyBox title={t("Noch kein Affiliate-Profil", "No affiliate profile yet")}>
      {t("Für deinen Account gibt es noch kein Affiliate-Profil. Bitte melde dich bei uns.", "Your account doesn't have an affiliate profile yet. Please get in touch with us.")}
    </EmptyBox>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card style={{ padding: 20, gap: 16 }}>
      <Txt accessibilityLiveRegion="polite">{message}</Txt>
      <Button kind="secondary" title={t("Erneut versuchen", "Try again")} onPress={onRetry} />
    </Card>
  );
}

/** Ladeanzeige innerhalb eines Bildschirms; ohne Verbindung ein Satz statt eines endlosen Kreises. */
export function LoadingArea() {
  const offline = useOffline();
  if (!offline) return <View style={{ height: 240 }}><Loading /></View>;
  return (
    <Txt accessibilityLiveRegion="polite" color={colors.secondary} style={{ textAlign: "center", paddingVertical: 32 }}>
      {t("Keine Verbindung. Wir laden weiter, sobald du online bist.", "No connection. Loading continues as soon as you are online.")}
    </Txt>
  );
}

const TONES = {
  warning: { backgroundColor: "rgba(250, 204, 21, 0.1)", borderColor: "rgba(250, 204, 21, 0.35)" },
  info: { backgroundColor: "rgba(128, 218, 254, 0.1)", borderColor: "rgba(128, 218, 254, 0.35)" },
  success: { backgroundColor: "rgba(74, 222, 128, 0.1)", borderColor: "rgba(74, 222, 128, 0.35)" },
  error: { backgroundColor: "rgba(248, 113, 113, 0.1)", borderColor: "rgba(248, 113, 113, 0.45)" },
} as const;

/** Farbiger Kasten für Hinweise und Meldungen. */
export function Notice({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <View style={[styles.notice, TONES[tone]]}>{children}</View>;
}

const styles = StyleSheet.create({
  notice: { borderWidth: 1, borderRadius: 16, borderCurve: "continuous", padding: 16, gap: 12 },
});
