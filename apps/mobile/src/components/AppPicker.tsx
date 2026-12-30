import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "convex/react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@backend/api";
import { AppIcon } from "./AppIcon";
import { Row, Txt } from "./ui";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

/** App-Auswahl in der Kopfzeile. Gilt gemeinsam für alle Seiten, die nach App filtern. */
export function AppPicker({ edgeInset = 16 }: { edgeInset?: number }) {
  const { appId, setAppId } = useSession();
  const apps = useQuery(api.apps.queries.getAccessibleApps);
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  // Bei nur einer App gibt es nichts auszuwählen
  if (!apps || apps.length < 2) return null;
  const options = [
    { id: null, name: t("Alle Apps", "All apps"), logoUrl: null },
    ...apps.map((app) => ({ id: app._id, name: app.name, logoUrl: app.logoUrl })).sort((a, b) => a.name.localeCompare(b.name)),
  ];
  const label = options.find((option) => option.id === appId)?.name ?? t("Alle Apps", "All apps");

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(`App auswählen, aktuell ${label}`, `Select app, currently ${label}`)}
        hitSlop={6}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.trigger, { marginRight: edgeInset }, appId !== null && { borderColor: colors.accent }, pressed && { opacity: 0.7 }]}
      >
        <Txt variant="label" numberOfLines={1} style={{ flexShrink: 1 }} color={appId === null ? colors.secondary : colors.accent}>
          {label}
        </Txt>
        <Ionicons name="chevron-down" size={14} color={appId === null ? colors.muted : colors.accent} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setOpen(false)}>
        <View style={styles.modal}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel={t("Schließen", "Close")} onPress={() => setOpen(false)} />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]} accessibilityViewIsModal>
            <Txt variant="heading" style={{ paddingHorizontal: 16, paddingVertical: 16 }}>{t("App auswählen", "Select app")}</Txt>
            <ScrollView bounces={false}>
              {options.map((option, index) => (
                <Row
                  key={option.id ?? "all"}
                  last={index === options.length - 1}
                  title={option.name}
                  left={<AppIcon name={option.name} logoUrl={option.logoUrl} all={option.id === null} />}
                  onPress={() => {
                    setAppId(option.id);
                    setOpen(false);
                  }}
                  right={option.id === appId ? <Ionicons name="checkmark" size={20} color={colors.accent} /> : undefined}
                />
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    maxWidth: 200,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  modal: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 8, 24, 0.6)" },
  sheet: {
    maxHeight: "70%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderCurve: "continuous",
    overflow: "hidden",
  },
});
