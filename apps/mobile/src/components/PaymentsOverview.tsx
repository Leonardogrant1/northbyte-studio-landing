import { useMemo, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { RequestForQueries } from "convex/react";
import { useRouter } from "expo-router";
import { api } from "@backend/api";
import { EmptyBox, LoadError, LoadingArea } from "./Notice";
import { Chevron } from "./OpenItems";
import { Button, Card, Screen, Segmented, Status, Txt } from "./ui";
import {
  describePayment, isPayable, latestPeriod, shiftPeriod, sortRows, sumPending, type PaymentRow, type PaymentsOverview as Overview, type Period, type Tone,
} from "@/lib/adminPayments";
import { formatEurCents, formatPeriod } from "@/lib/statements";
import { colors, fonts } from "@/lib/theme";
import { useRetryableQueries } from "@/lib/useRetryableQueries";
import { webUrl } from "@/lib/webApi";
import { language, t } from "@/lib/i18n";

export const TONE_COLORS: Record<Tone, string> = { draft: colors.blue, pending: colors.yellow, paid: colors.green, cancelled: colors.muted };

const VIEWS = [
  { value: "open", label: t("Offen", "Open") },
  { value: "month", label: t("Nach Monat", "By month") },
] as const;

/** Aussteller, Stornos, Sperren und Entwürfe gibt es nur im Web. Öffnet den Browser, dort ist der Admin schon angemeldet. */
export function WebButton({ title, statementId }: { title: string; statementId?: string }) {
  return <Button kind="secondary" title={title} onPress={() => void Linking.openURL(`${webUrl()}/admin/payments${statementId ? `?doc=${statementId}` : ""}`)} />;
}

/** Wem wir was schulden: alles Offene oder ein Monat. */
export function PaymentsOverview() {
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("open");
  const latest = latestPeriod(Date.now());
  const [selected, setSelected] = useState<Period | null>(null);
  const { year, month } = selected ?? latest;
  const requests = useMemo(
    (): RequestForQueries => ({
      rows: view === "open"
        ? { query: api.affiliate_statements.admin.listOpen, args: {} }
        : { query: api.affiliate_statements.admin.list, args: { year, month } },
    }),
    [view, year, month],
  );
  const { results, retry } = useRetryableQueries(requests);
  const overview = results.rows as Overview | undefined | Error;

  const content = () => {
    if (overview instanceof Error) return <LoadError message={t("Die Abrechnungen konnten nicht geladen werden.", "The statements could not be loaded.")} onRetry={retry} />;
    if (overview === undefined) return <LoadingArea />;
    return (
      <>
        <Total rows={overview.documents} />
        {overview.documents.length > 0 ? (
          <PaymentList rows={sortRows(overview.documents)} />
        ) : view === "open" ? (
          <EmptyBox title={t("Nichts offen", "Nothing open")}>{t("Neue Abrechnungen entstehen automatisch am 1. jedes Monats, zum ersten Mal am 1. März 2027.", "New statements are created automatically on the 1st of each month, starting on 1 March 2027.")}</EmptyBox>
        ) : (
          <EmptyBox title={t("Keine Abrechnungen", "No statements")}>{t("Für diesen Monat gibt es keine Abrechnungen.", "There are no statements for this month.")}</EmptyBox>
        )}
        {overview.openBalances.length > 0 && (
          <Txt variant="small" color={colors.secondary}>
            {t("Minusbeträge ohne Abrechnung hier", "Outstanding balances without a statement here")}: {overview.openBalances.map((b) => `${b.affiliateName} ${formatEurCents(b.openBalanceEurCents, language)}`).join(", ")}. {t("Mehr dazu im Web.", "See the web for details.")}
          </Txt>
        )}
      </>
    );
  };

  return (
    <Screen>
      <Txt variant="title">Payments</Txt>
      <Segmented options={VIEWS} value={view} onChange={setView} label={t("Ansicht", "View")} />
      {view === "month" && <MonthPicker period={{ year, month }} latest={latest} onChange={setSelected} />}
      {content()}
      <WebButton title={t("Aussteller und mehr im Web", "Issuers and more on the web")} />
    </Screen>
  );
}

function Total({ rows }: { rows: PaymentRow[] }) {
  const { count, eurCents } = sumPending(rows);
  return (
    <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
      <Txt variant="label">{t("Noch zu überweisen", "Still to pay")}</Txt>
      <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>{formatEurCents(eurCents, language)}</Txt>
      <Txt variant="small" color={colors.secondary}>
        {count === 1 ? t("1 Abrechnung", "1 statement") : `${count} ${t("Abrechnungen", "statements")}`}
      </Txt>
    </Card>
  );
}

function MonthPicker({ period, latest, onChange }: { period: Period; latest: Period; onChange: (period: Period) => void }) {
  const arrow = (by: 1 | -1, label: string) => {
    const target = shiftPeriod(period, by, latest);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !target }}
        disabled={!target}
        onPress={() => target && onChange(target)}
        style={({ pressed }) => [styles.arrow, !target && { opacity: 0.3 }, pressed && { opacity: 0.6 }]}
      >
        <Ionicons name={by === 1 ? "chevron-forward" : "chevron-back"} size={22} color={colors.accent} />
      </Pressable>
    );
  };
  return (
    <View style={styles.month}>
      {arrow(-1, t("Vorheriger Monat", "Previous month"))}
      <Txt accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold }}>{formatPeriod(period.year, period.month, language)}</Txt>
      {arrow(1, t("Nächster Monat", "Next month"))}
    </View>
  );
}

function PaymentList({ rows }: { rows: PaymentRow[] }) {
  const router = useRouter();
  return (
    <Card>
      {rows.map((row, index) => {
        const { subtitle, tone, label } = describePayment(row, language);
        const check = isPayable(row) && (row.hasBlockedLines || row.openBalanceEurCents !== undefined);
        const isCancelled = row.kind === "statement" && row.status === "cancelled";
        return (
          <Pressable
            key={row._id}
            accessibilityRole="button"
            onPress={() => router.push({ pathname: "/payment/[id]", params: { id: row._id } })}
            style={({ pressed }) => [styles.row, index < rows.length - 1 && styles.border, pressed && { backgroundColor: colors.surface2 }]}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <View style={styles.head}>
                <Txt style={{ fontFamily: fonts.semibold, flexShrink: 1 }}>{row.affiliateName}</Txt>
                <Txt style={[styles.amount, isCancelled && { textDecorationLine: "line-through" }]} color={isCancelled ? colors.muted : undefined}>
                  {formatEurCents(row.grossEurCents, language)}
                </Txt>
              </View>
              <Txt variant="small" color={colors.secondary}>{subtitle}</Txt>
              <Status label={label} color={TONE_COLORS[tone]} />
              {check && <Txt variant="small" color={colors.yellow}>{t("Vor dem Überweisen prüfen", "Check before paying")}</Txt>}
            </View>
            <Chevron />
          </Pressable>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  month: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  arrow: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  border: { borderBottomWidth: 1, borderBottomColor: colors.border },
  // Passt beides nicht nebeneinander, rutscht der Betrag unter den Namen
  head: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 12, rowGap: 2 },
  amount: { marginLeft: "auto", fontFamily: fonts.bold, fontVariant: ["tabular-nums"] },
});
