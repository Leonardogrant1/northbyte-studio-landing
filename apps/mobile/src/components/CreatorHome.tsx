import { View } from "react-native";
import { useQuery } from "convex/react";
import { api } from "@backend/api";
import { Loading, Screen, Stat, Txt } from "./ui";
import { formatInt } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

export function CreatorHome() {
  const { user } = useSession();
  const stats = useQuery(api.posts.queries.getMyPostStats);
  if (stats === undefined) return <Loading />;
  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Txt variant="title">Hey{user.name ? `, ${user.name}` : ""} 👋</Txt>
        <Txt color={colors.secondary}>{t("Deine Inhalte im Überblick. Bearbeiten kannst du sie im Web.", "Your content at a glance. You can edit it on the web.")}</Txt>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <Stat label={t("Bereit", "Ready")} value={formatInt(stats?.ready_to_post ?? 0)} />
        <Stat label={t("Geplant", "Planned")} value={formatInt(stats?.scheduled ?? 0)} />
        <Stat label={t("Veröffentlicht", "Published")} value={formatInt(stats?.posted ?? 0)} />
        <Stat label={t("Fehlgeschlagen", "Failed")} value={formatInt(stats?.failed ?? 0)} />
      </View>
    </Screen>
  );
}
