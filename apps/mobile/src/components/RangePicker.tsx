import { useState } from "react";
import { Segmented } from "./ui";

const RANGES = [
  { value: "7", label: "7 Tage" },
  { value: "30", label: "30 Tage" },
  { value: "90", label: "90 Tage" },
  { value: "all", label: "Gesamt" },
] as const;
type Range = (typeof RANGES)[number]["value"];

function startOf(range: Range): number | undefined {
  if (range === "all") return undefined;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (Number(range) - 1));
  return d.getTime();
}

/** Zeitraum bis jetzt; ohne Obergrenze, damit neue Zahlungen sofort erscheinen. */
export function useRange() {
  const [range, setRange] = useState<Range>("30");
  return {
    fromMs: startOf(range),
    picker: <Segmented label="Zeitraum" options={RANGES} value={range} onChange={setRange} />,
  };
}

const DAY_RANGES = [
  { value: "7", label: "7 Tage" },
  { value: "30", label: "30 Tage" },
  { value: "90", label: "90 Tage" },
  { value: "365", label: "1 Jahr" },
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
    picker: <Segmented label="Zeitraum" options={DAY_RANGES} value={days} onChange={setDays} />,
  };
}
