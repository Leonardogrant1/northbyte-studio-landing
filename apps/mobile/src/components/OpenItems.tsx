import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { Card, Row, Txt } from "./ui";
import { formatInt } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { useTeamInbox } from "@/lib/useTeamInbox";
import { t } from "@/lib/i18n";

/** Was gerade auf uns wartet, je nach Rolle und gewählter App. */
export function OpenItems() {
  const { user, appId } = useSession();
  const router = useRouter();
  const inbox = useTeamInbox(appId);
  const items = [
    { label: t("Tickets zu beantworten", "Tickets to answer"), count: inbox.tickets?.length, href: "/tickets" as const },
    ...(user.type === "admin"
      ? [
          { label: t("Offene Bugs", "Open bugs"), count: inbox.bugs?.length, href: "/bugs" as const },
          { label: t("Geplante Features", "Planned features"), count: inbox.features?.length, href: "/features" as const },
        ]
      : []),
  ];
  return (
    <Card>
      {items.map((item, index) => (
        <Row
          key={item.label}
          last={index === items.length - 1}
          title={item.label}
          onPress={() => router.navigate(item.href)}
          right={
            <>
              <Txt variant="heading" color={item.count ? colors.accent : colors.muted}>
                {item.count === undefined ? "–" : formatInt(item.count)}
              </Txt>
              <Chevron />
            </>
          }
        />
      ))}
    </Card>
  );
}

export function Chevron() {
  return <Ionicons name="chevron-forward" size={18} color={colors.muted} />;
}
