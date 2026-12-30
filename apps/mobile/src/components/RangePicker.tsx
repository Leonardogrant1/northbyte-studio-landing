import { useState } from "react";
import { Segmented } from "./ui";
import { t } from "@/lib/i18n";

const RANGES = [
  { value: "7", label: t("7 Tage", "7 days") },
  { value: "30", label: t("30 Tage", "30 days") },
  { value: "90", label: t("90 Tage", "90 days") },
  { value: "all", label: t("Gesamt", "All time") },
] as const;
export type Range = (typeof RANGES)[number]["value"];

export const isRange = (value: unknown): value is Range => RANGES.some((range) => range.value === value);

function startOf(range: Range): number | undefined {
  if (range === "all") return undefined;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (Number(range) - 1));
  return d.getTime();
}

/** Zeitraum bis jetzt; ohne Obergrenze, damit neue Zahlungen sofort erscheinen. */
export function useRange(initial: Range = "30") {
  const [range, setRange] = useState<Range>(initial);
  return {
    range,
    fromMs: startOf(range),
    picker: <Segmented label={t("Zeitraum", "Period")} options={RANGES} value={range} onChange={setRange} />,
  };
}

const DAY_RANGES = [
  { value: "7", label: t("7 Tage", "7 days") },
  { value: "30", label: t("30 Tage", "30 days") },
  { value: "90", label: t("90 Tage", "90 days") },
  { value: "365", label: t("1 Jahr", "1 year") },
] as const;

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Zeitraum als Kalendertage (JJJJ-MM-TT), so wie ihn die Analytics der Website erwarten. */
export function useDayRange() {
  const [days, setDays] = useState<(typeof DAY_RANGES)[number]["value"]>("30");
  const from = new Date();
  from.setDate(from.getDate() - (Number(days) - 1));
  return {
    query: `range=custom&currency=USD&from=${isoDay(from)}&to=${isoDay(new Date())}`,
    picker: <Segmented label={t("Zeitraum", "Period")} options={DAY_RANGES} value={days} onChange={setDays} />,
  };
}
