import { useState } from "react";
import { Alert, View } from "react-native";
import { Card, Empty, Loading, Screen, Segmented, Txt } from "./ui";
import { errorMessage, formatDateTime } from "@/lib/format";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

/** Detail zu einem Bug oder Feature-Wunsch mit Statuswechsel. */
export function ReportDetail({
  item,
  statuses,
  finalStatusHint,
  onChangeStatus,
}: {
  item: { _creationTime: number; title: string; description: string; status: string; upvotes: number } | null | undefined;
  statuses: { id: string; label: string }[];
  /** Wird vor dem Wechsel in den letzten Status gezeigt, weil dann Abonnenten eine Mail bekommen. */
  finalStatusHint: string;
  onChangeStatus: (status: string) => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  if (item === undefined) return <Loading />;
  if (item === null) return <Screen><Empty>{t("Den Eintrag gibt es nicht mehr.", "This item no longer exists.")}</Empty></Screen>;

  const save = async (status: string) => {
    setSaving(true);
    try {
      await onChangeStatus(status);
    } catch (error) {
      Alert.alert(t("Nicht gespeichert", "Not saved"), errorMessage(error, t("Bitte versuch es nochmal.", "Please try again.")));
    } finally {
      setSaving(false);
    }
  };
  const change = (status: string) => {
    if (saving || status === item.status) return;
    const target = statuses.find((s) => s.id === status);
    if (status !== statuses[statuses.length - 1].id) return void save(status);
    Alert.alert(t(`Auf „${target?.label}“ setzen?`, `Change to “${target?.label}”?`), finalStatusHint, [
      { text: t("Abbrechen", "Cancel"), style: "cancel" },
      { text: t("Setzen", "Change"), onPress: () => void save(status) },
    ]);
  };

  return (
    <Screen>
      <View style={{ gap: 6 }}>
        <Txt variant="title" selectable>{item.title}</Txt>
        <Txt variant="small" color={colors.muted}>
          {formatDateTime(item._creationTime)}{item.upvotes > 0 ? ` · ${item.upvotes} ${t("Stimmen", "votes")}` : ""}
        </Txt>
      </View>
      <Segmented
        label="Status"
        value={item.status}
        onChange={change}
        options={statuses.map((s) => ({ value: s.id, label: s.label }))}
      />
      <Card style={{ padding: 20 }}>
        <Txt selectable>{item.description || t("Keine Beschreibung.", "No description.")}</Txt>
      </Card>
    </Screen>
  );
}
