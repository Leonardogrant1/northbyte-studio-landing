import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@backend/api";
import { Card, Empty, Row, Segmented, Txt } from "./ui";
import { formatInt, formatPercent, formatUsd } from "@/lib/format";
import { colors, fonts } from "@/lib/theme";
import { t } from "@/lib/i18n";

type AffiliateRow = NonNullable<FunctionReturnType<typeof api.affiliate_profiles.queries.getAllWithStats>>[number];

const METRICS = [
  { value: "revenue", label: t("Umsatz", "Revenue") },
  { value: "referredUsers", label: t("Nutzer", "Users") },
  { value: "convertedUsers", label: t("Kunden", "Customers") },
] as const;
type Metric = (typeof METRICS)[number]["value"];

// Wie im Admin-Panel (AffiliateShareChart): auf Kontrast und Farbsehschwächen geprüft, Reihenfolge nicht ändern.
const SLICE_COLORS = ["#0D9FBE", "#D55181", "#C98500", "#5B8DF2", "#D95926"];
const OTHER_COLOR = "#8496B5";

const SIZE = 200;
const CENTER = SIZE / 2;
const RADIUS = 84;
const STROKE = 24;
const GAP = 0.03; // Lücke zwischen zwei Stücken im Bogenmaß

function arcPath(from: number, to: number) {
  // Start oben (12 Uhr), im Uhrzeigersinn
  const point = (angle: number) => `${CENTER + RADIUS * Math.sin(angle)} ${CENTER - RADIUS * Math.cos(angle)}`;
  return `M ${point(from)} A ${RADIUS} ${RADIUS} 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to)}`;
}

/** Donut: wer bringt wie viel. */
export function AffiliateShare({ rows, onSelect }: { rows: AffiliateRow[]; onSelect: (row: AffiliateRow) => void }) {
  const [metric, setMetric] = useState<Metric>("revenue");

  // Rangfolge unabhängig von der gewählten Kennzahl, damit jeder Affiliate beim Umschalten seine Farbe behält
  const rankBy: Metric = rows.some((row) => row.stats.revenue > 0) ? "revenue" : "referredUsers";
  const ranked = [...rows].sort(
    (a, b) => b.stats[rankBy] - a.stats[rankBy] || b.stats.referredUsers - a.stats.referredUsers || a.name.localeCompare(b.name),
  );
  const rest = ranked.slice(SLICE_COLORS.length);
  const slices = [
    ...ranked.slice(0, SLICE_COLORS.length).map((row, index) => ({
      key: row.profileId as string,
      label: row.name,
      color: SLICE_COLORS[index],
      value: row.stats[metric],
      onPress: () => onSelect(row),
    })),
    {
      key: "other",
      label: `${t("Andere", "Others")} (${rest.length})`,
      color: OTHER_COLOR,
      value: rest.reduce((sum, row) => sum + row.stats[metric], 0),
      onPress: undefined,
    },
  ].filter((slice) => slice.value > 0);

  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const format = metric === "revenue" ? formatUsd : formatInt;

  let angle = 0;
  const arcs = slices.map((slice) => {
    const from = angle;
    angle += (slice.value / total) * 2 * Math.PI;
    // Sehr kleine Stücke bleiben als schmaler Strich sichtbar
    return { ...slice, path: arcPath(from + GAP / 2, Math.max(angle - GAP / 2, from + GAP / 2 + 0.01)) };
  });

  return (
    <View style={{ gap: 12 }}>
      <Txt variant="heading">{t("Wer bringt am meisten?", "Who brings in the most?")}</Txt>
      <Segmented label={t("Kennzahl", "Metric")} options={METRICS} value={metric} onChange={setMetric} />
      <Card>
        {total === 0 ? (
          <Empty>{t("Keine Daten in diesem Zeitraum.", "No data for this period.")}</Empty>
        ) : (
          <>
            <View style={{ alignItems: "center", justifyContent: "center", paddingVertical: 20 }}>
              <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
                {arcs.length === 1 ? (
                  <Circle cx={CENTER} cy={CENTER} r={RADIUS} fill="none" stroke={arcs[0].color} strokeWidth={STROKE} />
                ) : (
                  arcs.map((arc) => <Path key={arc.key} d={arc.path} fill="none" stroke={arc.color} strokeWidth={STROKE} />)
                )}
              </Svg>
              <View pointerEvents="none" style={{ position: "absolute", width: 2 * RADIUS - STROKE - 16, alignItems: "center" }}>
                <Txt variant="heading" numberOfLines={1} adjustsFontSizeToFit>{format(total)}</Txt>
                <Txt variant="small" color={colors.secondary}>{t("Gesamt", "Total")}</Txt>
              </View>
            </View>
            {slices.map((slice, index) => (
              <Row
                key={slice.key}
                last={index === slices.length - 1}
                title={slice.label}
                subtitle={format(slice.value)}
                onPress={slice.onPress}
                left={<View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: slice.color }} />}
                right={
                  <Txt style={{ fontFamily: fonts.bold, fontVariant: ["tabular-nums"] }}>
                    {formatPercent((slice.value / total) * 100)}
                  </Txt>
                }
              />
            ))}
          </>
        )}
      </Card>
    </View>
  );
}
