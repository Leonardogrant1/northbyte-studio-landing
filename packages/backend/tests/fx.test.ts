import { afterEach, describe, expect, test, vi } from "vitest";
import { fetchEcbRate, parseEcbXml } from "../convex/affiliate_statements/fx";

const xml = (rate: string) =>
  `<gesmes:Envelope><Cube><Cube time='2027-03-01'><Cube currency='JPY' rate='160.1'/><Cube currency='USD' rate='${rate}'/></Cube></Cube></gesmes:Envelope>`;

describe("parseEcbXml", () => {
  test("liest USD und Datum", () => expect(parseEcbXml(xml("1.2500"))).toEqual({ rate: 1.25, date: "2027-03-01" }));
  test("wirft ohne USD", () =>
    expect(() => parseEcbXml("<Cube time='2027-03-01'><Cube currency='JPY' rate='1'/></Cube>")).toThrow());
  test("wirft bei ungültigem Kurs", () => {
    expect(() => parseEcbXml(xml("0"))).toThrow();
    expect(() => parseEcbXml(xml("abc"))).toThrow();
  });
  test("nur einfache Dezimalzahlen zwischen 0.5 und 2.5", () => {
    for (const r of ["1e0", "1,2", "0x1", " 1.2", "-1.2", "0.49", "2.51", "Infinity", "100"])
      expect(() => parseEcbXml(xml(r))).toThrow();
    expect(parseEcbXml(xml("0.5")).rate).toBe(0.5);
    expect(parseEcbXml(xml("2.5")).rate).toBe(2.5);
  });
});

describe("fetchEcbRate", () => {
  afterEach(() => vi.unstubAllGlobals());
  test("holt und parst", async () => {
    const f = vi.fn().mockResolvedValue(new Response(xml("1.1"), { status: 200 }));
    vi.stubGlobal("fetch", f);
    expect(await fetchEcbRate()).toEqual({ rate: 1.1, date: "2027-03-01" });
    expect(f.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(f.mock.calls[0][0]).toBe("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml");
  });
  test("Timeout nach 15 Sekunden", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn((_u: string, init: RequestInit) =>
          new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(new Error("aborted")))),
        ),
      );
      const p = expect(fetchEcbRate()).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(15_000);
      await p;
    } finally {
      vi.useRealTimers();
    }
  });
  test("wirft bei Nicht-2xx", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("x", { status: 503 })));
    await expect(fetchEcbRate()).rejects.toThrow();
  });
});
