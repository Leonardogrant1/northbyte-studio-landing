import type { ComponentProps } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Txt } from "./ui";
import { useAffiliateData } from "@/lib/affiliateData";
import { useSession, type CurrentUser } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";
import { usePendingPayments } from "@/lib/usePendingPayments";
import { useTeamInbox } from "@/lib/useTeamInbox";
import { t } from "@/lib/i18n";

type Path = "/" | "/documents" | "/affiliates" | "/payments" | "/tickets" | "/bugs" | "/features" | "/settings";
type Role = CurrentUser["type"];

const ITEMS: { path: Path; label: string; icon: ComponentProps<typeof Ionicons>["name"]; roles?: Role[] }[] = [
  { path: "/", label: t("Übersicht", "Overview"), icon: "home" },
  { path: "/documents", label: t("Dokumente", "Documents"), icon: "document-text", roles: ["affiliate"] },
  { path: "/affiliates", label: "Affiliates", icon: "stats-chart", roles: ["admin"] },
  { path: "/payments", label: "Payments", icon: "card", roles: ["admin"] },
  { path: "/tickets", label: "Tickets", icon: "chatbubbles", roles: ["admin", "support"] },
  { path: "/bugs", label: "Bugs", icon: "bug", roles: ["admin"] },
  { path: "/features", label: "Features", icon: "bulb", roles: ["admin"] },
  { path: "/settings", label: t("Einstellungen", "Settings"), icon: "settings" },
];

/** Inhalt des seitlichen Menüs, je nach Rolle. */
export function Menu({ onClose }: { onClose: () => void }) {
  const { user } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const inbox = useTeamInbox(null);
  const pendingPayments = usePendingPayments();
  const { newDocuments, dataMissing } = useAffiliateData();
  const badges: Partial<Record<Path, number>> = {
    "/tickets": inbox.tickets?.length,
    "/bugs": inbox.bugs?.length,
    "/documents": newDocuments,
    "/payments": pendingPayments,
  };

  return (
    <View style={[styles.menu, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <Image source={require("../../assets/logo.png")} style={styles.logo} alt="NorthByte Studio" />
      <ScrollView contentContainerStyle={{ gap: 4 }}>
        {ITEMS.filter((item) => !item.roles || item.roles.includes(user.type)).map((item) => {
          const active = pathname === item.path;
          const badge = badges[item.path];
          const missing = item.path === "/settings" && dataMissing;
          return (
            <Pressable
              key={item.path}
              accessibilityRole="link"
              accessibilityState={{ selected: active }}
              accessibilityLabel={badge ? `${item.label}, ${badge} ${item.path === "/documents" ? t("ungeöffnet", "unopened") : t("offen", "open")}` : missing ? `${item.label}, ${t("Abrechnungsdaten fehlen", "Billing details missing")}` : item.label}
              onPress={() => {
                onClose();
                router.navigate(item.path);
              }}
              style={({ pressed }) => [styles.item, (active || pressed) && { backgroundColor: colors.surface2 }]}
            >
              <Ionicons name={item.icon} size={20} color={active ? colors.accent : colors.muted} />
              <Txt style={{ flex: 1, fontFamily: fonts.semibold }} color={active ? colors.text : colors.secondary}>
                {item.label}
              </Txt>
              {badge ? (
                <View style={styles.badge}>
                  <Txt variant="small" color={colors.background} style={{ fontFamily: fonts.bold }}>{badge}</Txt>
                </View>
              ) : null}
              {missing && <View style={styles.dot} />}
            </Pressable>
          );
        })}
      </ScrollView>
      <Txt variant="small" color={colors.muted} numberOfLines={1} style={{ paddingHorizontal: 12 }}>{user.email}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: { flex: 1, paddingHorizontal: 12, gap: 20 },
  logo: { width: 139, height: 44, marginLeft: 10 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 50, paddingHorizontal: 14, borderRadius: 14, borderCurve: "continuous" },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 7, backgroundColor: colors.yellow },
  badge: { minWidth: 24, minHeight: 24, borderRadius: 12, paddingHorizontal: 7, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
});
