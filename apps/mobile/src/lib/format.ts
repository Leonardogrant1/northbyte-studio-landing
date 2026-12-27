// Ohne Intl: Hermes formatiert "de-DE" nicht auf jedem Gerät gleich.
export function formatUsd(amount: number) {
  const [whole, cents] = Math.abs(amount).toFixed(2).split(".");
  return `${amount < 0 && Number(amount.toFixed(2)) !== 0 ? "-" : ""}$${formatInt(Number(whole))},${cents}`;
}

export function formatInt(value: number) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatPercent(value: number) {
  return `${value.toFixed(1).replace(".", ",")} %`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatDateTime(ms: number) {
  const d = new Date(ms);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `Heute, ${time}`;
  today.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `Gestern, ${time}`;
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${time}`;
}

export function errorMessage(error: unknown, fallback: string) {
  // Convex hängt bei Servermeldungen Request-ID und Stacktrace an, das hilft Nutzern nicht
  if (!(error instanceof Error)) return fallback;
  return /Uncaught Error: (.+?)(\n|$)/.exec(error.message)?.[1] ?? fallback;
}

/** "2026-12-27" → "27.12.2026", ohne Umweg über Zeitzonen. */
export function formatDay(day: string) {
  return day.slice(0, 10).split("-").reverse().join(".");
}
