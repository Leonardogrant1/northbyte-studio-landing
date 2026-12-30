// Abrechnungszeitraum: Monatsgrenzen gelten in Europe/Berlin, unabhängig von der Zeitzone der Maschine.
const TZ = "Europe/Berlin";

/** Erster Abrechnungsmoment: 1. Januar 2027, 00:00 Berlin (= 31.12.2026 23:00 UTC). */
export const START_MS = Date.UTC(2026, 11, 31, 23);

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", minute: "numeric", second: "numeric",
});

function berlinParts(ms: number) {
  const o: Record<string, number> = {};
  for (const p of fmt.formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o;
}

/** Berliner Wandzeit zu einem Zeitpunkt minus der UTC-Zeit = Offset in ms. */
function berlinOffset(ms: number): number {
  const p = berlinParts(ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** Beginn eines Monats (month 1-12, darf über 12 hinauslaufen) um 00:00 Berlin als UTC-ms. */
export function monthStartMs(year: number, month: number): number {
  const wall = Date.UTC(year, month - 1, 1);
  // Zwei Durchläufe, damit der Offset am Zielzeitpunkt gilt (Zeitumstellung liegt nie am 1.).
  let ms = wall - berlinOffset(wall);
  ms = wall - berlinOffset(ms);
  return ms;
}

/** Berliner Monat (month 1-12), in dem ein Zeitpunkt liegt. */
export function berlinMonth(ms: number): { year: number; month: number } {
  const { year, month } = berlinParts(ms);
  return { year, month };
}

/** Berliner Kalendertag, nur zum Vergleichen. */
export function berlinDay(ms: number): string {
  const { year, month, day } = berlinParts(ms);
  return `${year}-${month}-${day}`;
}

/** Liegt der Zeitpunkt genau auf dem 1. eines Monats, 00:00 Berlin? */
export function isBerlinMonthStart(ms: number): boolean {
  if (!Number.isFinite(ms)) return false;
  const { year, month } = berlinMonth(ms);
  return ms === monthStartMs(year, month);
}

/** Fälliger Zeitraum: der vorletzte Monat (Berlin). `endMs` ist exklusiv. */
export function duePeriod(nowMs: number): { year: number; month: number; startMs: number; endMs: number } {
  const p = berlinParts(nowMs);
  let year = p.year;
  let month = p.month - 2;
  if (month < 1) {
    month += 12;
    year -= 1;
  }
  return { year, month, startMs: monthStartMs(year, month), endMs: monthStartMs(year, month + 1) };
}

/**
 * Einmalige Ausnahme nach altem Vertrag: Diese Affiliates bekommen ihre Verkäufe aus Januar 2027 schon im Februar abgerechnet.
 * Ab März gilt für sie dasselbe wie für alle, die Verkäufe aus Februar kommen also am 1. April.
 */
const EARLY_CODES: readonly string[] = ["AP10", "BARON47"];
export const isEarly = (affiliateCode: string, nowMs: number) =>
  EARLY_CODES.includes(affiliateCode) && nowMs >= monthStartMs(2027, 2) && nowMs < monthStartMs(2027, 3);

/** Fälliger Zeitraum eines bestimmten Affiliates. */
export const duePeriodFor = (affiliateCode: string, nowMs: number): ReturnType<typeof duePeriod> =>
  isEarly(affiliateCode, nowMs)
    ? { year: 2027, month: 1, startMs: monthStartMs(2027, 1), endMs: monthStartMs(2027, 2) }
    : duePeriod(nowMs);
