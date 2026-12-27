import { language, t } from "./i18n";

// Ohne Intl: Hermes formatiert "de-DE" nicht auf jedem Gerät gleich.
const DECIMAL = t(",", ".");
const THOUSANDS = t(".", ",");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatUsd(amount: number) {
  const [whole, cents] = Math.abs(amount).toFixed(2).split(".");
  return `${amount < 0 && Number(amount.toFixed(2)) !== 0 ? "-" : ""}$${formatInt(Number(whole))}${DECIMAL}${cents}`;
}

export function formatInt(value: number) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS);
}

export function formatPercent(value: number) {
  return `${value.toFixed(1).replace(".", DECIMAL)}${t(" %", "%")}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatDateTime(ms: number) {
  const d = new Date(ms);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `${t("Heute", "Today")}, ${time}`;
  today.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `${t("Gestern", "Yesterday")}, ${time}`;
  return `${formatDate(d.getFullYear(), d.getMonth() + 1, d.getDate())}, ${time}`;
}

export function errorMessage(error: unknown, fallback: string) {
  // Convex hängt bei Servermeldungen Request-ID und Stacktrace an, das hilft Nutzern nicht
  if (!(error instanceof Error)) return fallback;
  return /Uncaught Error: (.+?)(\n|$)/.exec(error.message)?.[1] ?? fallback;
}

function formatDate(year: number, month: number, day: number) {
  return language === "de" ? `${pad(day)}.${pad(month)}.${year}` : `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** "2026-12-27" → "27.12.2026" bzw. "Dec 27, 2026", ohne Umweg über Zeitzonen. */
export function formatDay(day: string) {
  const [year, month, date] = day.slice(0, 10).split("-").map(Number);
  return formatDate(year, month, date);
}
