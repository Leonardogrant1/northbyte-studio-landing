import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { Card, Row, Txt } from "./ui";
import { formatInt } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { useTeamInbox } from "@/lib/useTeamInbox";

/** Was gerade auf uns wartet, je nach Rolle und gewählter App. */
export function OpenItems() {
  const { user, appId } = useSession();
  const router = useRouter();
  const inbox = useTeamInbox(appId);
  const items = [
    { label: "Tickets zu beantworten", count: inbox.tickets?.length, href: "/tickets" as const },
    ...(user.type === "admin"
      ? [
          { label: "Offene Bugs", count: inbox.bugs?.length, href: "/bugs" as const },
          { label: "Geplante Features", count: inbox.features?.length, href: "/features" as const },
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
