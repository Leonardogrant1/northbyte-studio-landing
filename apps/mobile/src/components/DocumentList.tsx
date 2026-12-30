import { Pressable, StyleSheet, View } from "react-native";
import { EmptyBox } from "./Notice";
import { Chevron } from "./OpenItems";
import { Card, Status, Txt } from "./ui";
import { describeStatement, emptyInboxText, formatEurCents, formatPeriod, type PreparingStatement, type StatementSummary } from "@/lib/statements";
import { colors, fonts } from "@/lib/theme";
import { language, t } from "@/lib/i18n";

export const STATUS_COLORS = { pending: colors.yellow, paid: colors.green, cancelled: colors.muted } as const;

/** Postfach mit Gutschriften und Stornierungen, neueste zuerst. Reine Anzeige. */
export function DocumentList({ documents, preparing, onOpen }: {
  documents: StatementSummary[];
  preparing: PreparingStatement[];
  onOpen: (statement: StatementSummary) => void;
}) {
  if (documents.length === 0 && preparing.length === 0) {
    return <EmptyBox title={t("Noch keine Dokumente", "No documents yet")}>{emptyInboxText(Date.now(), language)}</EmptyBox>;
  }
  return (
    <Card>
      {preparing.map((p, index) => (
        <View key={`preparing-${index}`} accessible style={[styles.row, styles.content, (index < preparing.length - 1 || documents.length > 0) && styles.border]}>
          <Txt style={styles.title}>{formatPeriod(p.periodYear, p.periodMonth, language)}</Txt>
          <Txt variant="small" color={colors.secondary}>{t("in Vorbereitung", "In preparation")}</Txt>
        </View>
      ))}
      {documents.map((statement, index) => (
        <DocumentRow key={statement._id} statement={statement} last={index === documents.length - 1} onPress={() => onOpen(statement)} />
      ))}
    </Card>
  );
}

function DocumentRow({ statement, last, onPress }: { statement: StatementSummary; last: boolean; onPress: () => void }) {
  const { title, subtitle, status } = describeStatement(statement, language);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, !last && styles.border, pressed && { backgroundColor: colors.surface2 }]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        {/* Passt beides nicht nebeneinander, rutscht der Betrag unter den Titel */}
        <View style={styles.content}>
          <View style={styles.titleLine}>
            <Txt style={styles.title}>{title}</Txt>
            {statement.openedAt === undefined && (
              <View style={styles.new}>
                <View style={styles.dot} />
                <Txt variant="small" color={colors.accent} style={{ fontFamily: fonts.semibold }}>{t("Neu", "New")}</Txt>
              </View>
            )}
          </View>
          <Amount statement={statement} />
        </View>
        <Txt variant="small" color={colors.secondary}>{subtitle}</Txt>
        {status && <Status label={status.label} color={STATUS_COLORS[status.tone]} />}
      </View>
      <Chevron />
    </Pressable>
  );
}

function Amount({ statement }: { statement: StatementSummary }) {
  const isCancelled = statement.kind === "statement" && statement.status === "cancelled";
  return (
    <Txt
      style={[{ marginLeft: "auto", fontFamily: fonts.bold, fontVariant: ["tabular-nums"] }, isCancelled && { textDecorationLine: "line-through" }]}
      color={isCancelled ? colors.muted : undefined}
    >
      {formatEurCents(statement.grossEurCents, language)}
    </Txt>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14, minHeight: 56 },
  border: { borderBottomWidth: 1, borderBottomColor: colors.border },
  content: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 12, rowGap: 2 },
  titleLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10, flexShrink: 1 },
  title: { fontFamily: fonts.semibold, flexShrink: 1 },
  new: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
});
