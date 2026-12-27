import { useState } from "react";
import { Card, Empty, Loading, Row, Screen, Segmented, Txt } from "./ui";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

interface Report {
  _id: string;
  _creationTime: number;
  appId: string;
  title: string;
  status: string;
  upvotes: number;
  appName: string;
}

/** Liste für Bugs und Feature-Wünsche, nach Status gefiltert. */
export function ReportList({
  title,
  items: allItems,
  statuses,
  onOpen,
}: {
  title: string;
  items: Report[] | undefined;
  statuses: { id: string; label: string }[];
  onOpen: (id: string) => void;
}) {
  const { appId } = useSession();
  const [status, setStatus] = useState(statuses[0].id);
  if (allItems === undefined) return <Loading />;
  const items = appId === null ? allItems : allItems.filter((item) => item.appId === appId);
  const visible = items.filter((item) => item.status === status);
  return (
    <Screen>
      <Txt variant="title">{title}</Txt>
      <Segmented
        label="Status"
        value={status}
        onChange={setStatus}
        options={statuses.map((s) => ({
          value: s.id,
          label: `${s.label} (${items.filter((item) => item.status === s.id).length})`,
        }))}
      />
      {visible.length === 0 ? (
        <Empty>{t("Hier ist gerade nichts.", "Nothing here right now.")}</Empty>
      ) : (
        <Card>
          {visible.map((item, index) => (
            <Row
              key={item._id}
              last={index === visible.length - 1}
              title={item.title}
              subtitle={`${item.appName} · ${formatDateTime(item._creationTime)}`}
              right={item.upvotes > 0 ? <Txt variant="small" color={colors.muted}>▲ {item.upvotes}</Txt> : undefined}
              onPress={() => onOpen(item._id)}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
