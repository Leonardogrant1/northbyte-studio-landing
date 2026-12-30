// @vitest-environment node
// Erzeugen und Ablegen der PDFs aus gespeicherten Abrechnungen. Der Renderer selbst wird in pdf.test.ts geprüft.
// Alle Personen, Nummern und Konten sind erfunden. Mit PDF_E2E_DIR=<Ordner> werden die Beispiele zum Ansehen gespeichert.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import { Doc, Id } from "../convex/_generated/dataModel";
import crons from "../convex/crons";
import { onCancellationPdfReady, onPdfFailed, onStatementPdfReady } from "../convex/affiliate_statements/events";
import { buildPdfData } from "../convex/affiliate_statements/pdfData";
import { renderStatement } from "../convex/affiliate_statements/render";
import schema from "../convex/schema";
import { modules, useConvexTestEnv } from "./helpers";
import { extract } from "./pdf-text";

vi.mock("../convex/affiliate_statements/render", async (original) => {
  const actual = await original<typeof import("../convex/affiliate_statements/render")>();
  return { ...actual, renderStatement: vi.fn(actual.renderStatement) };
});
vi.mock("../convex/affiliate_statements/events", async (original) => ({
  ...(await original<typeof import("../convex/affiliate_statements/events")>()),
  onStatementPdfReady: vi.fn(async () => {}), onCancellationPdfReady: vi.fn(async () => {}), onPdfFailed: vi.fn(async () => {}),
}));

useConvexTestEnv();

const at = (iso: string) => Date.parse(iso);
const RUN_MAR = at("2027-03-01T05:00Z");
const JAN_SALE = at("2027-01-10T10:00Z");
const MIN = 60_000;
const IBAN = "DE89370400440532013000";
const ecbXml = `<Cube><Cube time='2027-02-26'><Cube currency='USD' rate='1.25'/></Cube></Cube>`;

const render = vi.mocked(renderStatement);
const pdf = internal.affiliate_statements.pdf;
const pdfData = internal.affiliate_statements.pdfData;
const adminApi = api.affiliate_statements.admin;
const mineApi = api.affiliate_statements.mine;
type StatementId = Id<"affiliate_statement">;

const logs: unknown[][] = [];
let realRender: typeof renderStatement;
beforeEach(async () => {
  realRender = (await vi.importActual<typeof import("../convex/affiliate_statements/render")>("../convex/affiliate_statements/render")).renderStatement;
  render.mockReset().mockImplementation(realRender);
  for (const hook of [onStatementPdfReady, onCancellationPdfReady, onPdfFailed]) vi.mocked(hook).mockClear();
  vi.spyOn(Date, "now").mockReturnValue(RUN_MAR);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(ecbXml)));
  logs.length = 0;
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { logs.push(args); });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Preis 102, Steuern 16 %, Gebühr 14 %, 20 % Provision = 14,28 USD = 11,42 EUR netto, 13,59 EUR brutto (Kurs 1,25)
async function setup() {
  const t = convexTest({ schema, modules });
  const ids = await t.run(async (ctx) => {
    const user = (clerkId: string, type: Doc<"users">["type"]) => ctx.db.insert("users", { clerkId, type, createdAt: 1, updatedAt: 1 });
    await user("admin", "admin");
    await user("other", "affiliate");
    const owner = await user("owner", "affiliate");
    const profileId = await ctx.db.insert("affiliate_profiles", {
      userId: owner, affiliateCode: "A", commissionType: "percentage", commissionAmount: 20, isActive: true,
    });
    const appId = await ctx.db.insert("apps", { name: "Testapp", tagline: "", slug: "app", description: "", status: "live" });
    const issuerId = await ctx.db.insert("billing_issuer", {
      name: "NorthByte", street: "Allee 2", zip: "20095", city: "Hamburg", country: "DE",
      taxNumber: "11/222/33333", numberPrefix: "GS", validFromMs: at("2026-12-31T23:00Z"),
    });
    const billingId = await ctx.db.insert("affiliate_billing", {
      affiliateId: profileId, name: "Lena Muster", street: "Weg 1", zip: "10115", city: "Berlin", country: "DE", taxStatus: "regular",
      taxNumber: "12/345/67890", payoutMethod: "iban", accountHolder: "Lena Muster", iban: IBAN, consentAt: 1, updatedAt: 1,
    });
    return { profileId, appId, issuerId, billingId };
  });
  const as = (subject: string) => t.withIdentity({ subject });
  const addSale = (patch: Partial<Doc<"affiliate_referral">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("affiliate_referral", {
        affiliateId: ids.profileId, appId: ids.appId, status: "converted", hasConverted: true, convertedAt: JAN_SALE, price: 102,
        taxPercentage: 0.16, storeCommissionPercentage: 0.14, commissionType: "percentage", commissionAmount: 20, createdAt: 1, ...patch,
      }));
  const patchRow = (id: Id<any>, patch: object) => t.run((ctx) => ctx.db.patch(id, patch as any));
  const get = async (id: StatementId) => (await t.run((ctx) => ctx.db.get(id)))!;
  const itemsOf = (id: StatementId) =>
    t.run((ctx) => ctx.db.query("affiliate_statement_item").withIndex("by_statement", (q) => q.eq("statementId", id)).collect());
  const files = () => t.run((ctx) => ctx.db.system.query("_storage").collect());
  const pdfJobs = async () =>
    (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect()))
      .filter((j) => j.state.kind === "pending" && /pdf(\.js)?:generate$/.test(j.name));
  /** Ausstellen, ohne schon das geplante PDF zu erzeugen. */
  const issue = async () =>
    (await t.mutation(internal.affiliate_statements.issue.issueForProfile, {
      profileId: ids.profileId, endMs: at("2027-01-31T23:00Z"), year: 2027, month: 1, fxRate: 1.25, fxDate: "2027-02-26",
    })).issued[0];
  const cancel = (statementId: StatementId) => as("admin").mutation(adminApi.cancel, { statementId });
  const retry = (statementId: StatementId) => as("admin").mutation(adminApi.retryPdf, { statementId });
  /** Wartet auf p; pdf-lib macht beim Speichern Pausen mit setTimeout, die hier von Hand weiterlaufen. */
  const pump = async <T>(p: Promise<T>): Promise<T> => {
    let done = false;
    const settled = p.finally(() => { done = true; });
    settled.catch(() => {});
    while (!done) {
      vi.advanceTimersByTime(1);
      await new Promise((resolve) => setImmediate(resolve));
    }
    return await settled;
  };
  /** Direkter Aufruf. Das beim Ausstellen Geplante entfällt, sonst liefe es beim Warten nebenher mit. */
  const generate = (statementId: StatementId) => {
    vi.clearAllTimers();
    return pump(t.action(pdf.generate, { statementId }));
  };
  /** Führt alles aus, was in den nächsten `ms` fällig ist, samt sofort Nachgeplantem. */
  const elapse = async (ms = 1) => {
    vi.advanceTimersByTime(ms);
    for (let i = 0; i < 5; i++) {
      await pump(t.finishInProgressScheduledFunctions());
      vi.advanceTimersByTime(1);
    }
  };
  const read = async (id: StatementId) => {
    const { pdfStorageId } = await get(id);
    const { buffer, type } = await t.run(async (ctx) => {
      const blob = (await ctx.storage.get(pdfStorageId!))!;
      return { buffer: await blob.arrayBuffer(), type: blob.type };
    });
    expect(type).toBe("application/pdf");
    return new Uint8Array(buffer);
  };
  const textOf = async (id: StatementId) => (await extract(await read(id))).text;
  return { t, ...ids, as, addSale, patchRow, get, itemsOf, files, pdfJobs, issue, cancel, retry, pump, generate, elapse, read, textOf };
}
type Setup = Awaited<ReturnType<typeof setup>>;

function save(name: string, bytes: Uint8Array) {
  if (!process.env.PDF_E2E_DIR) return;
  mkdirSync(process.env.PDF_E2E_DIR, { recursive: true });
  writeFileSync(join(process.env.PDF_E2E_DIR, `${name}.pdf`), bytes);
}

/** Alle Arten von Zeilen auf einer Abrechnung, dazu alter Kurs und alter Satz; danach storniert. */
async function withCorrections(s: Setup) {
  await s.addSale();
  const id = await s.issue();
  const [sale] = await s.itemsOf(id);
  const { _id, _creationTime, ...row } = sale;
  const old = { fxRate: 1.1, vatRate: 0, taxNoteKey: "small_business", usdCents: 1428, eurCents: 1298 };
  await s.t.run(async (ctx) => {
    await ctx.db.insert("affiliate_statement_item", { ...row, isRenewal: true, price: 19.999, proceedsUsd: 14.005, usdCents: 280, eurCents: 224 });
    await ctx.db.insert("affiliate_statement_item", { ...row, kind: "refund", usdCents: -1428, eurCents: -1142 });
    await ctx.db.insert("affiliate_statement_item", { ...row, ...old, kind: "reversal" });
    await ctx.db.insert("affiliate_statement_item", { ...row, ...old, kind: "reversal", usdCents: -1428, eurCents: -1298 });
    await ctx.db.insert("affiliate_statement_item", { ...row, ...old, kind: "blocked", usdCents: -1428, eurCents: -1298, taxPercentage: undefined });
    await ctx.db.insert("affiliate_statement_item", { ...row, kind: "sale", rateType: "fixed", rateAmount: 30, usdCents: 3000, eurCents: 2400 });
  });
  const vat = [{ rate: 0, netCents: -1298, vatCents: 0 }, { rate: 0.19, netCents: 2624, vatCents: 499 }];
  await s.patchRow(id, { usdCents: 1852, netEurCents: 1326, vat, grossEurCents: 1825 });
  return id;
}

describe("buildPdfData", () => {
  async function stored(s: Setup, id: StatementId, cancelledNumber?: string) {
    return buildPdfData(await s.get(id), await s.itemsOf(id), { appNames: new Map([[s.appId, "Testapp"]]), cancelledNumber });
  }

  test("Preis und Netto in Cent, Satz und Anteile unverändert, alle Arten von Zeilen", async () => {
    const s = await setup();
    const data = await stored(s, await withCorrections(s));
    expect(data).toMatchObject({
      kind: "statement", documentType: "credit_note", language: "de", number: "GS-2027-0001", issuedAt: RUN_MAR,
      period: { year: 2027, month: 1 }, fxRate: 1.25, fxDate: "2027-02-26", payout: { method: "iban", last4: "3000" },
      issuer: { name: "NorthByte", taxNumber: "11/222/33333" }, recipient: { name: "Lena Muster", taxNumber: "12/345/67890" },
      totals: { usdCents: 1852, netEurCents: 1326, grossEurCents: 1825 },
    });
    expect(data.lines[0]).toEqual({
      appName: "Testapp", paidAt: JAN_SALE, isRenewal: false, kind: "sale", rateType: "percentage", rateAmount: 20,
      priceUsdCents: 10200, proceedsUsdCents: 7140, taxShare: 0.16, storeFeeShare: 0.14,
      usdCents: 1428, eurCents: 1142, vatRate: 0.19, taxNoteKey: "regular", fxRate: 1.25,
    });
    // 19,999 und 14,005 USD: kaufmännisch gerundet, ohne Gleitkomma-Fehler
    expect(data.lines[1]).toMatchObject({ priceUsdCents: 2000, proceedsUsdCents: 1401 });
    for (const l of data.lines.filter((l) => l.kind !== "sale")) expect(l).toMatchObject({ priceUsdCents: 10200, proceedsUsdCents: 7140 });
    // Bei fester Provision geht kein Umsatz an den Renderer
    expect(data.lines[6]).toMatchObject({ rateType: "fixed", rateAmount: 30 });
    expect(data.lines[6].priceUsdCents).toBeUndefined();
    expect(data.lines[6].proceedsUsdCents).toBeUndefined();
  });

  test("Storno: genau die negierten Beträge des Originals, in den Daten und auf dem Papier", async () => {
    const s = await setup();
    const id = await withCorrections(s);
    const original = await stored(s, id);
    const cancellation = await stored(s, await s.cancel(id), "GS-2027-0001");

    const neg = (n: number) => 0 - n;
    expect(cancellation.lines).toEqual(original.lines.map((l) => ({ ...l, usdCents: neg(l.usdCents), eurCents: neg(l.eurCents) })));
    expect(cancellation.totals).toEqual({
      usdCents: -1852, netEurCents: -1326, grossEurCents: -1825,
      vat: original.totals.vat.map((x) => ({ rate: x.rate, netCents: neg(x.netCents), vatCents: neg(x.vatCents) })),
    });
    expect(cancellation).toMatchObject({ kind: "cancellation", number: "GS-2027-0002", cancelledNumber: "GS-2027-0001" });

    // Gedruckte Beträge der Reihe nach (Zusammenfassung, Summen, Anlage) und je einmal in der Fußzeile
    const amounts = async (data: typeof original) => {
      const { items } = await extract(await s.pump(realRender(data)));
      return items.filter((i) => /^−?[\d.]+,\d\d( EUR)?$/.test(i.text)).map((i) => Number(i.text.replace("−", "-").replace(" EUR", "").replace(".", "").replace(",", ".")));
    };
    const before = await amounts(original);
    expect(before.length).toBeGreaterThan(40);
    expect(await amounts(cancellation)).toEqual(before.map(neg));
  });

  test("Sprache nach dem kopierten Empfängerland; PayPal nur gekürzt", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    await s.patchRow(id, {
      recipient: { ...(await s.get(id)).recipient, country: "GB" }, payout: { method: "paypal", maskedEmail: "l•••@example.org" },
    });
    expect(await stored(s, id)).toMatchObject({ language: "en", payout: { method: "paypal", maskedEmail: "l•••@example.org" } });
  });

  test("fehlende Angaben werfen mit lesbarem Grund", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    const [st, items] = [await s.get(id), await s.itemsOf(id)];
    const live = { appNames: new Map([[s.appId, "Testapp"]]) };
    for (const key of ["number", "documentType", "issuer", "recipient", "payout", "issuedAt"] as const) {
      expect(() => buildPdfData({ ...st, [key]: undefined }, items, live), key).toThrow("Angaben fehlen");
    }
    expect(() => buildPdfData(st, [], live)).toThrow("Zeilen");
    expect(() => buildPdfData(st, items, { appNames: new Map() })).toThrow("App");
    expect(() => buildPdfData(st, items, { appNames: new Map([[s.appId, "Spaß 🎉"]]) })).toThrow("Zeichen");
    expect(() => buildPdfData(st, [{ ...items[0], taxNoteKey: "neu" }], live)).toThrow("Steuerhinweis");
    expect(() => buildPdfData({ ...st, kind: "cancellation" }, items, live)).toThrow("Original");
  });
});

describe("generate: vom Lauf bis zum fertigen PDF", () => {
  test("Lauf, PDF, Link; danach Storno mit eigenem PDF und neuer Abrechnung", async () => {
    const s = await setup();
    await s.addSale();
    await s.t.action(internal.affiliate_statements.run.monthlyRun, {});
    const id = (await s.t.run((ctx) => ctx.db.query("affiliate_statement").first()))!._id;
    expect(await s.as("owner").query(mineApi.getPdfUrl, { statementId: id })).toBeNull();
    expect((await s.pdfJobs()).map((j) => j.args[0])).toEqual([{ statementId: id }]);
    await s.elapse();

    const st = await s.get(id);
    expect(st.pdfError).toBeUndefined();
    const text = await s.textOf(id);
    for (const part of ["Gutschrift", "GS-2027-0001", "01.03.2027", "Januar 2027", "Lena Muster", "NorthByte", "Testapp", "102,00", "20 %", "14,28", "13,59 EUR", "Endziffern 3000"]) {
      expect(text).toContain(part);
    }
    expect(onStatementPdfReady).toHaveBeenCalledTimes(1);
    expect(vi.mocked(onStatementPdfReady).mock.calls[0][1]).toBe(id);

    // Link für Eigentümer und Admin, für niemand sonst; die allgemeinen Storage-Funktionen verweigern
    for (const who of ["owner", "admin"]) expect(await s.as(who).query(mineApi.getPdfUrl, { statementId: id })).toBeTypeOf("string");
    expect(await s.as("other").query(mineApi.getPdfUrl, { statementId: id })).toBeNull();
    for (const who of ["owner", "admin"]) {
      expect(await s.as(who).query(api.storage.queries.getUrl, { storageId: st.pdfStorageId! })).toBeNull();
      await expect(s.as(who).mutation(api.storage.mutations.deleteFile, { storageId: st.pdfStorageId! })).rejects.toThrow("Abrechnung");
    }

    const cancellationId = await s.cancel(id);
    await s.elapse();
    const cancelled = await s.textOf(cancellationId);
    for (const part of ["Stornierung zu GS-2027-0001", "GS-2027-0002", "−13,59 EUR", "−102,00", "−14,28", "hebt die Abrechnung GS-2027-0001"]) {
      expect(cancelled).toContain(part);
    }
    expect(cancelled).not.toContain("Auszahlung");
    expect(vi.mocked(onCancellationPdfReady).mock.calls.map((c) => c[1])).toEqual([cancellationId]);
    expect(onStatementPdfReady).toHaveBeenCalledTimes(2); // Original und neue Abrechnung
    expect(await s.files()).toHaveLength(3);

    for (const t of [text, cancelled, JSON.stringify(logs)]) expect(t.replace(/\s/g, "")).not.toContain(IBAN);
  });

  test("Beispiele: regular, fixed und Storno aus gespeicherten Daten", async () => {
    const s = await setup();
    const app2 = await s.t.run((ctx) => ctx.db.insert("apps", { name: "Habit Garden", tagline: "", slug: "b", description: "", status: "live" }));
    await s.addSale();
    await s.addSale({ convertedAt: JAN_SALE + 1e8, price: 9.99, appId: app2 });
    await s.addSale({ convertedAt: JAN_SALE + 2e8, price: 49.99, taxPercentage: undefined, storeCommissionPercentage: undefined, takehomePercentage: 0.85 });
    await s.addSale({ convertedAt: JAN_SALE + 3e8, price: 29.99, hasConverted: false, refundedAt: JAN_SALE + 4e8 });
    const regular = await s.issue();
    await s.generate(regular);
    const cancellation = await s.cancel(regular);
    await s.generate(cancellation);
    save("regular", await s.read(regular));
    save("cancellation", await s.read(cancellation));

    const f = await setup();
    for (let i = 0; i < 3; i++) await f.addSale({ convertedAt: JAN_SALE + i * 1e8, commissionType: "fixed", commissionAmount: 1.5 });
    const fixed = await f.issue();
    await f.generate(fixed);
    save("fixed", await f.read(fixed));
    const text = await f.textOf(fixed);
    expect(text).toContain("1,50 USD");
    expect(text).not.toContain("102,00");
  });

  test("vor dem fertigen PDF storniert: dasselbe PDF wie ohne Storno, auch bei geänderten Stammdaten", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    await s.generate(id);
    const before = await s.read(id);
    await s.patchRow(id, { pdfStorageId: undefined });
    await s.cancel(id);
    await s.patchRow(s.billingId, { name: "Neuer Name", iban: "AT611904300234573201", country: "GB" });
    await s.patchRow(s.issuerId, { name: "Neue LLC", country: "US" });
    await s.generate(id);
    expect(Buffer.from(await s.read(id)).equals(Buffer.from(before))).toBe(true);
  });
});

describe("generate: genau ein PDF", () => {
  test("schon vorhanden oder Entwurf oder gelöscht: nichts", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    await s.generate(id);
    const { pdfStorageId } = await s.get(id);
    await s.generate(id);
    expect((await s.get(id)).pdfStorageId).toBe(pdfStorageId);
    expect(render).toHaveBeenCalledTimes(1);

    await s.patchRow(id, { status: "draft", pdfStorageId: undefined });
    await s.generate(id);
    await s.t.run((ctx) => ctx.db.delete(id));
    await s.generate(id);
    expect(render).toHaveBeenCalledTimes(1);
    expect(onStatementPdfReady).toHaveBeenCalledTimes(1);
    expect(onPdfFailed).not.toHaveBeenCalled();
  });

  test("zwei gleichzeitige Läufe: eine Datei, eine Meldung", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    // Beide rendern, bevor einer speichert
    let waiting = 0;
    let release!: () => void;
    const both = new Promise<void>((resolve) => { release = resolve; });
    render.mockImplementation(async (data) => {
      if (++waiting === 2) release();
      await both;
      return await realRender(data);
    });
    await Promise.all([s.generate(id), s.generate(id)]);
    const files = await s.files();
    expect(files.map((f) => f._id)).toEqual([(await s.get(id)).pdfStorageId]);
    expect(onStatementPdfReady).toHaveBeenCalledTimes(1);
  });

  test("dieselbe Datei zweimal verknüpft: sie bleibt, keine zweite Meldung", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    const storageId = await s.t.run((ctx) => ctx.storage.store(new Blob(["pdf"])));
    for (let i = 0; i < 2; i++) await s.t.mutation(pdfData.attach, { statementId: id, storageId });
    expect(await s.files()).toHaveLength(1);
    expect(onStatementPdfReady).toHaveBeenCalledTimes(1);
  });
});

describe("generate: Fehler", () => {
  // Ein fremder Fehler könnte Abrechnungsdaten enthalten
  const flaky = () => { throw new TypeError(`Netzwerk weg, Konto ${IBAN} von Lena Muster`); };

  test("vorübergehend: drei Versuche im Abstand von 5 Minuten, dann pdfError und Meldung", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    render.mockImplementation(flaky);
    await s.elapse();
    for (const attempt of [2, 3]) {
      expect((await s.pdfJobs()).map((j) => [j.args[0], j.scheduledTime])).toEqual([[{ statementId: id, attempt }, RUN_MAR + 5 * MIN]]);
      expect((await s.get(id)).pdfError).toBeUndefined();
      expect(onPdfFailed).not.toHaveBeenCalled();
      await s.elapse(5 * MIN);
    }
    expect(render).toHaveBeenCalledTimes(3);
    expect(await s.pdfJobs()).toEqual([]);
    const { pdfError } = await s.get(id);
    expect(pdfError).toBe("Das PDF konnte auch nach 3 Versuchen nicht erstellt werden.");
    expect(vi.mocked(onPdfFailed).mock.calls.map((c) => c.slice(1))).toEqual([[id, pdfError]]);
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of [IBAN, "Lena"]) expect(JSON.stringify(logs)).not.toContain(secret);
  });

  test("zweiter Versuch gelingt: kein Fehler, keine Fehlermeldung", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    render.mockImplementationOnce(flaky);
    await s.elapse();
    await s.elapse(5 * MIN);
    expect(await s.get(id)).toMatchObject({ pdfStorageId: expect.any(String) });
    expect(onPdfFailed).not.toHaveBeenCalled();
    expect(onStatementPdfReady).toHaveBeenCalledTimes(1);
  });

  test("Verknüpfen scheitert einmal: die Datei bleibt nicht liegen, danach genau eine, verknüpfte", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    vi.mocked(onStatementPdfReady).mockRejectedValueOnce(new Error("weg")); // lässt attach scheitern
    await s.elapse();
    expect(await s.files()).toEqual([]);
    expect(await s.get(id)).not.toHaveProperty("pdfStorageId");
    await s.elapse(5 * MIN);
    expect((await s.files()).map((f) => f._id)).toEqual([(await s.get(id)).pdfStorageId]);
    expect((await s.get(id)).pdfStorageId).toBeTypeOf("string");
  });

  test("discard: löscht nur eine unverknüpfte Datei; war das Verknüpfen doch erfolgreich, bleibt sie", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    const store = () => s.t.run((ctx) => ctx.storage.store(new Blob(["pdf"])));
    const [linked, loose] = [await store(), await store()];
    await s.t.mutation(pdfData.attach, { statementId: id, storageId: linked });
    for (const storageId of [linked, loose, loose]) await s.t.mutation(pdfData.discard, { storageId }); // schon gelöscht: kein Fehler
    expect((await s.files()).map((f) => f._id)).toEqual([linked]);
  });

  test("dauerhaft: falsche Summen oder fehlende App sofort in pdfError, kein neuer Versuch", async () => {
    const cases: [(s: Setup, id: StatementId) => Promise<unknown>, string][] = [
      [(s, id) => s.patchRow(id, { grossEurCents: 1 }), "Das PDF konnte nicht erstellt werden: Summen passen nicht zu den Zeilen (GS-2027-0001)"],
      [(s) => s.t.run((ctx) => ctx.db.delete(s.appId)), "Das PDF konnte nicht erstellt werden: Eine App dieser Abrechnung fehlt."],
    ];
    for (const [damage, message] of cases) {
      vi.mocked(onPdfFailed).mockClear();
      const s = await setup();
      await s.addSale();
      const id = await s.issue();
      await damage(s, id);
      await s.elapse();
      expect((await s.get(id)).pdfError).toBe(message);
      expect(await s.pdfJobs()).toEqual([]);
      expect(await s.files()).toEqual([]);
      expect(onPdfFailed).toHaveBeenCalledTimes(1);
    }
  });

  test("ein später Fehler überschreibt kein fertiges PDF und meldet nicht doppelt", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    const fail = () => s.t.mutation(pdfData.recordFailure, { statementId: id, attempt: 3 });
    await fail();
    await fail();
    expect(onPdfFailed).toHaveBeenCalledTimes(1);
    await s.generate(id);
    expect(await s.get(id)).not.toHaveProperty("pdfError");
    await fail();
    await s.t.mutation(pdfData.recordFailure, { statementId: id, attempt: 1 });
    expect(await s.get(id)).not.toHaveProperty("pdfError");
    expect(onPdfFailed).toHaveBeenCalledTimes(1);
  });
});

describe("retryPdf", () => {
  test("löscht pdfError, beginnt bei Versuch 1; mit fertigem PDF passiert nichts", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    await s.patchRow(id, { grossEurCents: 1 });
    await s.elapse();
    expect((await s.get(id)).pdfError).toBeTypeOf("string");

    await s.patchRow(id, { grossEurCents: 1359 });
    await s.retry(id);
    expect(await s.get(id)).not.toHaveProperty("pdfError");
    expect((await s.pdfJobs()).map((j) => j.args[0])).toEqual([{ statementId: id }]);
    await s.elapse();
    const done = await s.get(id);
    expect(done.pdfStorageId).toBeTypeOf("string");

    await s.retry(id);
    expect(await s.pdfJobs()).toEqual([]);
    expect(await s.get(id)).toEqual(done);
  });

  test("solange ein Versuch wartet oder läuft: Meldung statt zweiter Kette", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    const refused = () => expect(s.retry(id)).rejects.toMatchObject({ data: expect.stringContaining("schon") });
    await refused(); // gerade erst ausgestellt
    render.mockImplementationOnce(() => { throw new TypeError("weg"); });
    await s.elapse();
    await refused(); // wartet auf Versuch 2
    expect(await s.pdfJobs()).toHaveLength(1);

    let release!: () => void;
    render.mockImplementationOnce(async (data) => {
      await new Promise<void>((resolve) => { release = resolve; });
      return await realRender(data);
    });
    vi.advanceTimersByTime(5 * MIN);
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    await refused(); // läuft
    release();
    await s.elapse();
    expect((await s.get(id)).pdfStorageId).toBeTypeOf("string");
  });
});

describe("resumeMissing: täglicher Nachlauf", () => {
  const HOUR = 60 * MIN;
  const resume = (s: Setup) => s.t.mutation(pdfData.resumeMissing, {});
  /** Alles, was gerade geplant ist, hart abgebrochen: weder PDF noch pdfError. */
  const abortJobs = (s: Setup) =>
    s.t.run(async (ctx) => {
      vi.clearAllTimers();
      for (const j of await ctx.db.system.query("_scheduled_functions").collect()) await ctx.scheduler.cancel(j._id);
    });
  const started = async (s: Setup) => (await s.pdfJobs()).map((j) => (j.args[0] as { statementId: StatementId }).statementId);

  test("täglich, nicht zur Zeit des Monatslaufs", () => {
    const all = JSON.parse((crons as any).export());
    expect(all["affiliate statement pdfs"]).toMatchObject({ schedule: { type: "cron", cron: "30 3 * * *" }, name: "affiliate_statements/pdfData:resumeMissing" });
  });

  test("abgebrochene Abrechnung und ihr Storno bekommen nach einer Stunde ihr PDF", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    const cancellationId = await s.cancel(id);
    await abortJobs(s);
    vi.mocked(Date.now).mockReturnValue(RUN_MAR + HOUR);
    await resume(s);
    expect(await started(s)).toEqual([]); // erst nach mehr als einer Stunde
    vi.mocked(Date.now).mockReturnValue(RUN_MAR + HOUR + 1);
    await resume(s);
    expect(new Set(await started(s))).toEqual(new Set([id, cancellationId]));
    await resume(s); // wartet schon
    expect(await started(s)).toHaveLength(2);
    await s.elapse();
    await s.elapse(5 * MIN); // convex-test kann nicht zwei Dateien gleichzeitig speichern, die zweite kommt im nächsten Versuch
    for (const x of [id, cancellationId]) expect((await s.get(x)).pdfStorageId).toBeTypeOf("string");
    await resume(s);
    expect(await started(s)).toEqual([]);
  });

  test("weder Entwürfe noch Dokumente mit PDF oder pdfError; höchstens 20 je Lauf, älteste zuerst", async () => {
    const s = await setup();
    await s.addSale();
    const id = await s.issue();
    await abortJobs(s);
    const { _id, _creationTime, ...row } = await s.get(id);
    const insert = (patch: Partial<typeof row>) => s.t.run((ctx) => ctx.db.insert("affiliate_statement", { ...row, ...patch }));
    await s.patchRow(id, { pdfError: "kaputt" });
    await insert({ pdfStorageId: await s.t.run((ctx) => ctx.storage.store(new Blob(["pdf"]))) });
    await insert({ status: "draft", issuedAt: undefined, number: undefined });
    vi.mocked(Date.now).mockReturnValue(RUN_MAR + 3 * HOUR);
    await resume(s);
    expect(await started(s)).toEqual([]);

    const ids: StatementId[] = [];
    for (let i = 0; i < 25; i++) ids.push(await insert({ issuedAt: RUN_MAR - i }));
    await resume(s);
    expect(await started(s)).toEqual([...ids].reverse().slice(0, 20));
    await resume(s); // die wartenden belegen keinen Platz
    expect(new Set(await started(s))).toEqual(new Set(ids));
    expect(await started(s)).toHaveLength(25);
  });
});
