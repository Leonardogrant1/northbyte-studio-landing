import { useState } from "react";
import { useRouter } from "expo-router";
import { useQuery } from "convex/react";
import { api } from "@backend/api";
import { Card, Empty, Loading, Row, Screen, Segmented, Status, Txt } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

type Filter = "support" | "user" | "closed";

export default function TicketsScreen() {
  const router = useRouter();
  const { appId } = useSession();
  const allTickets = useQuery(api.tickets.queries.getForSupportUser);
  const [filter, setFilter] = useState<Filter>("support");
  if (allTickets === undefined) return <Loading />;
  const tickets = appId === null ? allTickets : allTickets.filter((ticket) => ticket.appId === appId);

  const matches = (ticket: (typeof tickets)[number], f: Filter) =>
    f === "closed" ? ticket.status === "closed" : ticket.status === "open" && ticket.waitingOn === f;
  const count = (f: Filter) => tickets.filter((ticket) => matches(ticket, f)).length;
  const visible = tickets.filter((ticket) => matches(ticket, filter)).sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <Screen>
      <Txt variant="title">Tickets</Txt>
      <Segmented
        label="Tickets filtern"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "support", label: `Offen (${count("support")})` },
          { value: "user", label: `Wartet (${count("user")})` },
          { value: "closed", label: "Erledigt" },
        ]}
      />
      {visible.length === 0 ? (
        <Empty>{filter === "support" ? "Alles beantwortet 🎉" : "Hier ist gerade nichts."}</Empty>
      ) : (
        <Card>
          {visible.map((ticket, index) => (
            <Row
              key={ticket._id}
              last={index === visible.length - 1}
              title={ticket.title}
              subtitle={`#${ticket.ticketNumber} · ${ticket.appName} · ${formatDateTime(ticket.updatedAt)}`}
              right={filter === "support" ? <Status label="" color={colors.accent} /> : undefined}
              onPress={() => router.push({ pathname: "/ticket/[id]", params: { id: ticket._id } })}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
