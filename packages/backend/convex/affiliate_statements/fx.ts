// EZB-Referenzkurs EUR/USD. Läuft in der Convex-Standardlaufzeit (fetch vorhanden).

const TIMEOUT_MS = 15_000;
const ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

/** Liest Kurs (USD je 1 EUR) und Datum aus dem EZB-XML. Wirft ohne gültigen USD-Kurs. */
export function parseEcbXml(xml: string): { rate: number; date: string } {
  const date = /<Cube[^>]*\btime=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  const raw = /<Cube[^>]*\bcurrency=['"]USD['"][^>]*\brate=['"]([^'"]+)['"]/.exec(xml)?.[1];
  if (!date || !raw) throw new Error("EZB-Antwort enthält keinen USD-Kurs");
  // Nur einfache Dezimalzahlen, und nur in plausiblem Bereich für EUR/USD
  const rate = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isFinite(rate) || rate < 0.5 || rate > 2.5) throw new Error("EZB-Kurs ist ungültig oder unplausibel");
  return { rate, date };
}

export async function fetchEcbRate(): Promise<{ rate: number; date: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ECB_URL, { signal: controller.signal });
    if (!res.ok) throw new Error(`EZB-Abruf fehlgeschlagen (HTTP ${res.status})`);
    return parseEcbXml(await res.text());
  } finally {
    clearTimeout(timer);
  }
}
