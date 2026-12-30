import { memo, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Card, Txt } from "./ui";
import {
  appLabel, formatDay, formatEurCents, formatFx, formatPercent, formatUsdCents, itemFigures, itemLabel, vatLines, type StatementDetails, type StatementItem,
} from "@/lib/statements";
import { colors, fonts } from "@/lib/theme";
import { language, t } from "@/lib/i18n";

const FIRST = 5;
const STEP = 50;

/** Erst wenige Zeilen, nach „Alle anzeigen“ der Rest in Schritten: Hunderte auf einmal würden die App spürbar anhalten. */
function useVisibleItems(items: StatementItem[]) {
  const [count, setCount] = useState(FIRST);
  const [all, setAll] = useState(false);
  const pending = all && count < items.length;
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setCount((current) => current + STEP), 16);
    return () => clearTimeout(timer);
  }, [pending, count]);
  return { visible: items.slice(0, count), showAll: !all && items.length > FIRST ? () => setAll(true) : null };
}

/** Zuerst die Summen, die immer alle Zeilen umfassen, dann jede Zahlung als kurze Zeile. Reine Anzeige, gleiche Angaben wie im Web. */
export function StatementBreakdown({ statement }: { statement: StatementDetails }) {
  // Bei fester Provision liefert das Backend keinen Umsatz
  const showRevenue = statement.items.some((item) => item.rateType === "percentage");
  const hasOldRate = statement.items.some((item) => item.fxRate !== statement.fxRate);
  const { visible, showAll } = useVisibleItems(statement.items);
  return (
    <View style={{ gap: 12 }}>
      <Txt variant="heading" accessibilityRole="header">{t("Aufschlüsselung", "Breakdown")}</Txt>
      <Card style={[styles.block, { gap: 6 }]}>
        <Line label={t("Provision netto", "Commission, net")} value={formatEurCents(statement.netEurCents, language)} />
        {vatLines(statement.vat, language).map(({ label, vatCents }) => <Line key={label} label={label} value={formatEurCents(vatCents, language)} />)}
        <Line strong label={t("Gesamtbetrag", "Total amount")} value={formatEurCents(statement.grossEurCents, language)} />
      </Card>
      <Txt variant="small" color={colors.secondary}>
        {t("Umgerechnet mit", "Converted at")} {formatFx(statement.fxRate, statement.fxDate, language)}.
        {hasOldRate && t(" Zeilen zu früheren Abrechnungen nutzen den Kurs von damals.", " Lines from earlier statements use the exchange rate of the original statement.")}
      </Txt>
      {statement.kind === "statement" && statement.status !== "cancelled" && <Payout statement={statement} />}
      {statement.items.length > 0 && (
        <>
          <Txt variant="heading" accessibilityRole="header" style={{ marginTop: 12 }}>{t("Zahlungen", "Payments")} ({statement.items.length})</Txt>
          {showRevenue && (
            <Txt variant="small" color={colors.secondary}>
              {t(
                "Tippe auf eine Zahlung, um die Rechnung zu sehen. Umsatz minus Steuern und Store-Gebühr ergibt das Netto. Davon bekommst du deinen Satz als Provision. Steuern und Store-Gebühr sind geschätzt.",
                "Tap a payment to see the calculation. Revenue minus taxes and the store fee gives the net amount. Your commission is your rate applied to it. Taxes and the store fee are estimated.",
              )}
            </Txt>
          )}
          <Card>
            {visible.map((item, index) => <Item key={item.key} item={item} docKind={statement.kind} last={!showAll && index === statement.items.length - 1} />)}
            {showAll && (
              <Pressable accessibilityRole="button" onPress={showAll} style={({ pressed }) => [styles.block, styles.showAll, pressed && { backgroundColor: colors.surface2 }]}>
                <Txt color={colors.accent} style={{ fontFamily: fonts.semibold, textAlign: "center" }}>
                  {t(`Alle ${statement.items.length} Zahlungen anzeigen`, `Show all ${statement.items.length} payments`)}
                </Txt>
              </Pressable>
            )}
          </Card>
        </>
      )}
    </View>
  );
}

const Item = memo(function Item({ item, docKind, last }: { item: StatementItem; docKind: StatementDetails["kind"]; last: boolean }) {
  const [open, setOpen] = useState(false);
  const figures = itemFigures(item, docKind);
  const usd = (cents: number) => formatUsdCents(cents, language);
  return (
    <Pressable
      accessible
      accessibilityRole={figures ? "button" : undefined}
      accessibilityState={figures ? { expanded: open } : undefined}
      disabled={!figures}
      onPress={() => setOpen(!open)}
      style={({ pressed }) => [styles.block, !last && styles.border, pressed && { backgroundColor: colors.surface2 }]}
    >
      <View style={styles.line}>
        <View style={styles.name}>
          <Txt style={{ fontFamily: fonts.semibold, flexShrink: 1 }}>{appLabel(item.appName, language)}</Txt>
          {figures && <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={colors.muted} />}
        </View>
        <Txt style={styles.amount}>{formatEurCents(item.eurCents, language)}</Txt>
      </View>
      <View style={styles.line}>
        <Txt variant="small" color={colors.secondary} style={{ flexShrink: 1 }}>
          {itemLabel(item, language)} · {formatDay(item.paidAt, language)}
          {item.isBlocked && item.kind !== "blocked" && <Txt variant="small" color={colors.red}> · {t("Gesperrt", "Blocked")}</Txt>}
        </Txt>
        <Txt variant="small" color={colors.secondary} style={styles.figure}>{usd(item.usdCents)}</Txt>
      </View>
      {figures && open && (
        <View style={{ marginTop: 6, gap: 2 }}>
          <Line small label={t("Umsatz", "Revenue")} value={usd(figures.revenue)} />
          {figures.tax !== null && figures.fee !== null ? (
            <>
              <Line small label={t("Steuern", "Taxes")} value={usd(figures.tax)} />
              <Line small label={t("Store-Gebühr", "Store fee")} value={usd(figures.fee)} />
            </>
          ) : (
            <Line small label={t("Abzüge", "Deductions")} value={usd(figures.deductions)} />
          )}
          <Line small label={t("Netto", "Net")} value={usd(figures.net)} />
          <Line small label={t("Satz", "Rate")} value={formatPercent(item.rateAmount, language)} />
        </View>
      )}
    </Pressable>
  );
});

/** Beschriftung und Betrag; bei großer Schrift rutscht der Betrag in die nächste Zeile. */
function Line({ label, value, small, strong }: { label: string; value: string; small?: boolean; strong?: boolean }) {
  const variant = small ? "small" : "body";
  return (
    <View accessible={!small} style={[styles.line, strong && styles.total]}>
      <Txt variant={variant} color={strong ? undefined : small ? colors.muted : colors.secondary} style={[{ flexShrink: 1 }, strong && { fontFamily: fonts.bold }]}>{label}</Txt>
      <Txt variant={variant} color={small ? colors.secondary : undefined} style={[styles.figure, strong && { fontFamily: fonts.bold }]}>{value}</Txt>
    </View>
  );
}

/** Wohin das Geld geht oder ging, immer gekürzt. */
function Payout({ statement }: { statement: StatementDetails }) {
  const account = statement.paidTo ?? statement.payout;
  if (!account) return null;
  const target = account.method === "iban" ? t(`das Konto mit den Endziffern ${account.last4}`, `the account ending in ${account.last4}`) : `PayPal ${account.maskedEmail}`;
  return (
    <Txt variant="small" color={colors.secondary}>
      {statement.status === "paid" ? t("Ausgezahlt an", "Paid out to") : t("Auszahlung an", "Payout to")} {target}.
    </Txt>
  );
}

const styles = StyleSheet.create({
  block: { paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
  border: { borderBottomWidth: 1, borderBottomColor: colors.border },
  showAll: { minHeight: 50, justifyContent: "center" },
  line: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 16 },
  name: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  total: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 2 },
  // Umgebrochen bleibt der Betrag rechts
  amount: { marginLeft: "auto", fontFamily: fonts.bold, fontVariant: ["tabular-nums"] },
  figure: { marginLeft: "auto", fontVariant: ["tabular-nums"] },
});
