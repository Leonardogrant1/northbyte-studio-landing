import { View } from "react-native";
import { useRouter } from "expo-router";
import { OpenItems } from "./OpenItems";
import { Card, Empty, Row, Screen, Txt } from "./ui";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useTeamInbox } from "@/lib/useTeamInbox";
import { t } from "@/lib/i18n";

export function SupportHome() {
  const { user, appId } = useSession();
  const router = useRouter();
  const { tickets } = useTeamInbox(appId);
  const recent = [...(tickets ?? [])].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6);
  return (
    <Screen>
      <Txt variant="title">Hey{user.name ? `, ${user.name}` : ""} 👋</Txt>
      <OpenItems />
      {tickets && (
        <View style={{ gap: 12 }}>
          <Txt variant="heading">{t("Zuletzt reingekommen", "Latest")}</Txt>
          {recent.length === 0 ? (
            <Empty>{t("Alles beantwortet 🎉", "All caught up 🎉")}</Empty>
          ) : (
            <Card>
              {recent.map((ticket, index) => (
                <Row
                  key={ticket._id}
                  last={index === recent.length - 1}
                  title={ticket.title}
                  subtitle={`${ticket.appName} · ${formatDateTime(ticket.updatedAt)}`}
                  onPress={() => router.push({ pathname: "/ticket/[id]", params: { id: ticket._id } })}
                />
              ))}
            </Card>
          )}
        </View>
      )}
    </Screen>
  );
}
