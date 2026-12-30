// @vitest-environment node
// Pushes und E-Mails rund um Abrechnungen. Es wird nie wirklich etwas verschickt: nodemailer und fetch sind ersetzt.
// Mit MAIL_PREVIEW_DIR=<Ordner> werden alle E-Mails zum Ansehen gespeichert. Alle Personen und Konten sind erfunden.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import nodemailer from "nodemailer";
import { api, internal } from "../convex/_generated/api";
import { Doc, Id } from "../convex/_generated/dataModel";
import { BillingInput, validateBilling } from "../convex/affiliate_billing/validate";
import { LOGO_PNG } from "../convex/affiliate_statements/mailLogo";
import { LOGO_CID, mailAddress, MailInput, renderMail } from "../convex/affiliate_statements/mailText";
import { kindsForRole, NOTIFICATION_KINDS } from "../convex/notifications/kinds";
import schema from "../convex/schema";
import { modules, useConvexTestEnv } from "./helpers";

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: vi.fn(() => ({ sendMail })) } }));
vi.mock("../convex/affiliate_statements/render", async (original) => ({
  ...(await original<typeof import("../convex/affiliate_statements/render")>()),
  renderStatement: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
}));

useConvexTestEnv();

const at = (iso: string) => Date.parse(iso);
const MIN = 60_000;
const HOUR = 60 * MIN;
const RUN_MAR = at("2027-03-01T05:00Z");
const JAN_SALE = at("2027-01-10T10:00Z");
const IBAN = "DE89370400440532013000";
const NEW_IBAN = "AT611904300234573201";
const billing: BillingInput = {
  name: "Lena Muster", street: "Weg 1", zip: "10115", city: "Berlin", country: "DE",
  taxStatus: "regular", taxNumber: "12/345/67890", payoutMethod: "iban", accountHolder: "Lena Muster", iban: IBAN,
};
const paypal: BillingInput = { ...billing, payoutMethod: "paypal", accountHolder: undefined, iban: undefined, paypalEmail: "lena@pay.example" };
const ecbXml = `<Cube><Cube time='2027-02-26'><Cube currency='USD' rate='1.25'/></Cube></Cube>`;

const adminApi = api.affiliate_statements.admin;
const run = internal.affiliate_statements.run;

type Push = { to: string; title: string; body: string; data: { url: string } };
type Mail = {
  from: string; to: { address: string }; subject: string; html: string; text: string; messageId: string;
  attachments: { filename: string; content: Buffer; contentType: string; cid?: string; contentDisposition?: string }[];
};
let pushes: Push[];
let mails: Mail[];
let logs: unknown[][];
let ecbDown: boolean;
let now: { mockReturnValue(ms: number): unknown };

beforeEach(() => {
  pushes = [];
  mails = [];
  logs = [];
  ecbDown = false;
  now = vi.spyOn(Date, "now").mockReturnValue(RUN_MAR);
  vi.stubEnv("EMAIL_USER", "studio@example.org");
  vi.stubEnv("EMAIL_PASS", "test");
  vi.stubEnv("APP_URL", "https://studio.example");
  sendMail.mockReset().mockImplementation(async (mail: Mail) => { mails.push(mail); });
  vi.mocked(nodemailer.createTransport).mockClear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body: string }) => {
    if (String(url).includes("ecb.europa.eu")) return ecbDown ? new Response("", { status: 503 }) : new Response(ecbXml);
    if (String(url).endsWith("/push/getReceipts")) return Response.json({ data: {} });
    if (!String(url).endsWith("/push/send")) throw new Error("unerwarteter Aufruf");
    const messages: Push[] = JSON.parse(init!.body);
    pushes.push(...messages);
    return Response.json({ data: messages.map((_, i) => ({ status: "ok", id: `r${i}` })) });
  }));
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { logs.push(args); });
});
afterEach(() => {
  // Gilt für alles: nie ein vollständiges Konto, kein Speicher-Link, nichts Persönliches in Logs
  const texts = JSON.stringify([pushes, mails.map(({ attachments: _a, ...m }) => m)]);
  for (const secret of [IBAN, NEW_IBAN, "lena@pay.example", "neu@pay.example", "/api/storage/"]) expect(texts).not.toContain(secret);
  expect(JSON.stringify(logs)).not.toMatch(/@|Lena|Muster|13[.,]59|3000|Error when running/);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

type Opts = { billing?: Partial<BillingInput> | false; login?: boolean; ownerEmail?: string | null; ownerType?: Doc<"users">["type"] };

// Preis 102, 70 % nach Gebühr, 20 % Provision = 11,42 EUR netto, 13,59 EUR brutto (Kurs 1,25)
async function setup(opts: Opts = {}) {
  const t = convexTest({ schema, modules });
  const ids = await t.run(async (ctx) => {
    const user = async (clerkId: string, type: Doc<"users">["type"], name: string, email?: string) => {
      const id = await ctx.db.insert("users", { clerkId, type, name, email, createdAt: 1, updatedAt: 1 });
      await ctx.db.insert("push_tokens", { userId: id, token: clerkId, platform: "ios", language: "de", updatedAt: 1 });
      return id;
    };
    const admin = await user("admin", "admin", "Leo", "leo@example.org");
    await user("support", "support", "Sam", "sam@example.org");
    await user("creator", "creator", "Cora", "cora@example.org");
    await user("other", "affiliate", "Tom", "tom@example.org");
    const owner = opts.login === false
      ? undefined
      : await user("owner", opts.ownerType ?? "affiliate", "Lena", opts.ownerEmail === null ? undefined : (opts.ownerEmail ?? "lena@example.org"));
    const profileId = await ctx.db.insert("affiliate_profiles", {
      userId: owner, name: owner ? undefined : "Lena", affiliateCode: "LENA", commissionType: "percentage", commissionAmount: 20, isActive: true,
    });
    const appId = await ctx.db.insert("apps", { name: "Testapp", tagline: "", slug: "app", description: "", status: "live" });
    await ctx.db.insert("billing_issuer", {
      name: "NorthByte", street: "Allee 2", zip: "20095", city: "Hamburg", country: "DE",
      taxNumber: "11/222/33333", numberPrefix: "GS", validFromMs: at("2026-12-31T23:00Z"),
    });
    if (opts.billing !== false) {
      await ctx.db.insert("affiliate_billing", { affiliateId: profileId, ...billing, ...opts.billing, consentAt: 1, updatedAt: 1 });
    }
    return { admin, owner, profileId, appId };
  });
  const as = (subject: string) => t.withIdentity({ subject });
  const addSale = (patch: Partial<Doc<"affiliate_referral">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("affiliate_referral", {
        affiliateId: ids.profileId, appId: ids.appId, status: "converted", hasConverted: true, convertedAt: JAN_SALE, price: 102,
        takehomePercentage: 0.7, commissionType: "percentage", commissionAmount: 20, createdAt: 1, ...patch,
      }));
  const patchRow = (id: Id<any>, patch: object) => t.run((ctx) => ctx.db.patch(id, patch as any));
  /** Führt alles aus, was in den nächsten `ms` fällig ist, samt sofort Nachgeplantem. */
  const elapse = async (ms = 1) => {
    vi.advanceTimersByTime(ms);
    for (let i = 0; i < 6; i++) {
      await t.finishInProgressScheduledFunctions();
      vi.advanceTimersByTime(1);
    }
  };
  const statements = () => t.run((ctx) => ctx.db.query("affiliate_statement").collect());
  /** Das eine Dokument dieser Art, für die Ziele der Pushes. */
  const idOf = async (kind: "statement" | "cancellation") => (await statements()).find((x) => x.kind === kind)!._id;
  /** Das PDF kommt oft erst im zweiten Versuch: convex-test kann keine Datei speichern, während eine Mutation läuft. */
  const finishPdf = async () => {
    await elapse();
    await elapse(5 * MIN);
  };
  /** Lauf bis zum fertigen PDF. */
  const monthlyRun = async () => {
    await t.action(run.monthlyRun, {});
    await finishPdf();
  };
  /** Ausgestellte Abrechnung; bis dahin Verschicktes ist vergessen. */
  const issued = async () => {
    await addSale();
    await monthlyRun();
    clear();
    return (await statements())[0]._id;
  };
  const markPaid = async (statementId: Id<"affiliate_statement">) => {
    const row = await t.run((ctx) => ctx.db.query("affiliate_billing").first());
    await as("admin").mutation(adminApi.markPaid, { statementId, billingUpdatedAt: row!.updatedAt, reference: "intern-77" });
  };
  const saveMine = async (patch: Partial<BillingInput>, base = billing) => {
    await as("owner").mutation(api.affiliate_billing.mutations.saveMine, { billing: { ...base, ...patch }, consent: false });
    await elapse();
  };
  const notify = async (event: any) => {
    await t.mutation(internal.notifications.dispatch.notify, { event });
    await elapse();
  };
  return { t, ...ids, as, addSale, patchRow, elapse, finishPdf, statements, idOf, monthlyRun, issued, markPaid, saveMine, notify };
}
const clear = () => { pushes.length = 0; mails.length = 0; };
const recipients = () => mails.map((m) => m.to.address);
const to = (token: string) => pushes.filter((p) => p.to === token);
const refusal = (p: Promise<unknown>) => p.then(() => { throw new Error("nicht abgelehnt"); }, (e) => String(e.data));
/** Anhänge, die der Empfänger sieht; das Logo im Text gehört nicht dazu. */
const visibleAttachments = (m: Mail) => m.attachments.filter((a) => a.cid === undefined);
const smtpError = (fields: object) => Object.assign(new Error("Fehler für lena@example.org"), fields);

describe("Art „Abrechnungen“", () => {
  test("für Admins und Affiliates, in den Einstellungen abschaltbar", async () => {
    expect(NOTIFICATION_KINDS.affiliate_statement).toEqual({ label: "Abrechnungen", roles: ["admin", "affiliate"] });
    expect(kindsForRole("support")).not.toContain("affiliate_statement");
    expect(kindsForRole("creator")).not.toContain("affiliate_statement");

    const s = await setup();
    await s.addSale();
    for (const who of ["owner", "admin"]) {
      await s.as(who).mutation(api.notifications.mutations.setEnabled, { kind: "affiliate_statement", enabled: false });
    }
    await s.monthlyRun();
    expect(pushes).toEqual([]);
    expect(recipients()).toEqual(["lena@example.org"]); // E-Mails hängen nicht an den Push-Einstellungen
  });
});

describe("neue Abrechnung", () => {
  test("nach fertigem PDF, nur an den betroffenen Affiliate", async () => {
    const s = await setup();
    await s.addSale();
    await s.monthlyRun();
    expect(to("owner")).toEqual([expect.objectContaining({ title: "Neue Abrechnung", data: { url: `/payout/${await s.idOf("statement")}` } })]);
    expect(to("owner")[0].body).toBe("Januar 2027: 13,59 €");
    expect([...new Set(pushes.map((p) => p.to))].sort()).toEqual(["admin", "owner"]);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ from: "studio@example.org", to: { address: "lena@example.org" } });
    expect(mails[0].subject).toBe("Deine Abrechnung GS-2027-0001 für Januar 2027");
    expect(mails[0].text).toContain("13,59 €");
    expect(mails[0].html).toContain('href="https://studio.example/admin/affiliate/documents"');
    expect(visibleAttachments(mails[0])).toEqual([]);
  });

  test("ohne PDF keine Meldung; erneutes Erzeugen meldet nicht noch einmal", async () => {
    const s = await setup();
    await s.addSale();
    await s.t.action(run.monthlyRun, {});
    expect(mails).toEqual([]);
    await s.finishPdf();
    expect(mails).toHaveLength(1);
    const [st] = await s.statements();
    await s.t.action(internal.affiliate_statements.pdf.generate, { statementId: st._id });
    await s.monthlyRun();
    await s.elapse(HOUR);
    expect(mails).toHaveLength(1);
    expect(to("owner")).toHaveLength(1);
  });

  test("vor dem PDF storniert: nur das Storno wird gemeldet", async () => {
    const s = await setup();
    const saleId = await s.addSale();
    await s.t.action(run.monthlyRun, {});
    const [st] = await s.statements();
    await s.patchRow(saleId, { hasConverted: false, refundedAt: 5 }); // keine neue Abrechnung
    await s.as("admin").mutation(adminApi.cancel, { statementId: st._id });
    await s.finishPdf();
    await s.finishPdf();
    expect(mails.map((m) => m.subject)).toEqual(["Storno deiner Abrechnung GS-2027-0001"]);
    expect(to("owner").map((p) => p.title)).toEqual(["Abrechnung storniert"]);
  });

  test("zwischen PDF und Versand storniert: keine Meldung", async () => {
    const s = await setup();
    const statementId = await s.issued();
    await s.patchRow(statementId, { status: "cancelled" });
    await s.notify({ type: "affiliate_statement", what: "issued", profileId: s.profileId, statementId });
    await s.t.action(internal.affiliate_statements.mail.send, { what: "issued", profileId: s.profileId, statementId });
    expect([...pushes, ...mails]).toEqual([]);
  });

  test("PDF erst nach der Zahlung: Hinweis auf das PDF, keine zweite Ankündigung", async () => {
    for (const login of [true, false]) {
      const s = await setup({ login, billing: { contactEmail: "lena@example.org" } });
      await s.addSale();
      await s.t.action(run.monthlyRun, {});
      await s.markPaid((await s.statements())[0]._id);
      await s.finishPdf();
      expect(mails.map((m) => m.subject).sort()).toEqual(["Das PDF zu deiner Abrechnung GS-2027-0001", "Deine Auszahlung für Januar 2027"]);
      const mail = mails.find((m) => m.subject.startsWith("Das PDF"))!;
      expect(mail.text).toContain("ist jetzt da");
      expect(mail.text).not.toMatch(/bekommst du 13|überwiesen/);
      expect(visibleAttachments(mail)).toHaveLength(login ? 0 : 1);
      if (login) {
        expect(to("owner").map((p) => p.body)).toContain("Das PDF zu deiner Abrechnung für Januar 2027 ist jetzt da.");
        expect(to("owner").map((p) => p.title)).not.toContain("Neue Abrechnung");
      }
      clear();
    }
  });

  test("zwischen zwei Versuchen bezahlt: der neue Versuch kündigt keine Zahlung mehr an", async () => {
    const s = await setup();
    await s.addSale();
    sendMail.mockRejectedValueOnce(smtpError({ code: "ETIMEDOUT" }));
    await s.monthlyRun();
    expect(mails).toEqual([]);
    await s.markPaid((await s.statements())[0]._id);
    await s.elapse(HOUR);
    expect(mails.map((m) => m.subject).sort()).toEqual(["Das PDF zu deiner Abrechnung GS-2027-0001", "Deine Auszahlung für Januar 2027"]);
  });

  test("Kontakt-E-Mail hat Vorrang vor der des Logins", async () => {
    const s = await setup({ billing: { contactEmail: "buchhaltung@example.org" } });
    await s.addSale();
    await s.monthlyRun();
    expect(recipients()).toEqual(["buchhaltung@example.org"]);
    // Antworten kommen im Postfach an, das jemand liest; Absender unverändert
    expect(mails[0]).toMatchObject({ from: "studio@example.org", replyTo: "info@northbyte.studio" });
  });

  test("ohne Login: PDF als Anhang, kein Link zum Dashboard", async () => {
    const s = await setup({ login: false, billing: { contactEmail: "lena@example.org" } });
    await s.addSale();
    await s.monthlyRun();
    expect(mails).toHaveLength(1);
    expect(visibleAttachments(mails[0])).toEqual([expect.objectContaining({ filename: "GS-2027-0001.pdf" })]);
    expect([...visibleAttachments(mails[0])[0].content]).toEqual([37, 80, 68, 70]);
    expect(mails[0].html + mails[0].text).not.toContain("/admin/");
    expect(mails[0].html).not.toContain("studio.example");
    expect(pushes.map((p) => p.to)).toEqual(["admin"]);
  });

  test("ohne jede Adresse: kein Versand, kein Fehler", async () => {
    const s = await setup({ ownerEmail: null });
    await s.addSale();
    await s.monthlyRun();
    expect(mails).toEqual([]);
    expect(to("owner")).toHaveLength(1);
  });

  test("Sprache: E-Mail nach Land, Push nach Gerät", async () => {
    const s = await setup({ billing: { country: "US", taxStatus: "foreign_business", taxNumber: undefined } });
    await s.addSale();
    await s.t.run(async (ctx) => {
      const row = (await ctx.db.query("push_tokens").collect()).find((x) => x.token === "owner")!;
      await ctx.db.patch(row._id, { language: "en" });
    });
    await s.monthlyRun();
    expect(mails[0].subject).toBe("Your statement GS-2027-0001 for January 2027");
    expect(mails[0].text).toContain("€11.42");
    expect(to("owner")[0]).toMatchObject({ title: "New statement", body: "January 2027: €11.42" });
  });
});

describe("storniert und bezahlt", () => {
  test("Storno: einmal, nach dem PDF des Storno-Dokuments", async () => {
    const s = await setup();
    const statementId = await s.issued();
    await s.t.run(async (ctx) => { // Sale erstattet, damit keine neue Abrechnung folgt
      await ctx.db.patch((await ctx.db.query("affiliate_referral").first())!._id, { hasConverted: false, refundedAt: 5 });
    });
    await s.as("admin").mutation(adminApi.cancel, { statementId });
    expect(mails).toEqual([]);
    await s.finishPdf();
    await s.elapse(HOUR);
    expect(mails.map((m) => m.subject)).toEqual(["Storno deiner Abrechnung GS-2027-0001"]);
    expect(mails[0].text).toContain("GS-2027-0002");
    expect(pushes).toEqual([expect.objectContaining({ to: "owner", title: "Abrechnung storniert", data: { url: `/payout/${await s.idOf("cancellation")}` } })]);
  });

  test("bezahlt: je Zahlung einmal; zurücksetzen meldet nichts, erneut bezahlen schon", async () => {
    const s = await setup();
    const statementId = await s.issued();
    await s.markPaid(statementId);
    await s.elapse();
    expect(pushes).toEqual([expect.objectContaining({ to: "owner", title: "💸 13,59 € ausgezahlt", data: { url: `/payout/${statementId}` } })]);
    expect(mails.map((m) => m.subject)).toEqual(["Deine Auszahlung für Januar 2027"]);
    expect(mails[0].text).toContain("Konto mit den Endziffern 3000");
    expect(mails[0].text + mails[0].html).not.toContain("intern-77"); // Referenz ist nur für Admins
    clear();

    await s.as("admin").mutation(adminApi.markUnpaid, { statementId });
    await s.elapse(HOUR);
    expect([...pushes, ...mails]).toEqual([]);

    now.mockReturnValue(RUN_MAR + HOUR);
    await s.markPaid(statementId);
    await s.elapse();
    expect([pushes.length, mails.length]).toEqual([1, 1]);
  });

  test("ein wartender Versuch der ersten Zahlung schickt nach erneutem Bezahlen nichts doppelt", async () => {
    const s = await setup();
    const statementId = await s.issued();
    sendMail.mockRejectedValueOnce(smtpError({ code: "ECONNECTION" }));
    await s.markPaid(statementId);
    await s.elapse();
    await s.as("admin").mutation(adminApi.markUnpaid, { statementId });
    now.mockReturnValue(RUN_MAR + MIN);
    await s.markPaid(statementId);
    await s.elapse();
    await s.elapse(HOUR);
    expect(mails).toHaveLength(1);
  });
});

describe("Daten fehlen", () => {
  test("Lauf, Speichern und Neuberechnung erinnern zusammen höchstens einmal am Tag", async () => {
    const s = await setup({ billing: false });
    await s.addSale();
    await s.monthlyRun();
    expect(to("owner")).toEqual([expect.objectContaining({ title: "Abrechnungsdaten fehlen", data: { url: "/billing" } })]);
    expect(mails.map((m) => m.subject)).toEqual(["Für deine Auszahlung fehlen noch Daten"]);

    await s.saveMine({}); // ohne Zustimmung weiter unvollständig
    await s.t.action(run.issueForAffiliate, { profileId: s.profileId, reissue: true });
    await s.monthlyRun();
    expect([to("owner").length, mails.length]).toEqual([1, 1]);

    now.mockReturnValue(at("2027-03-01T22:59Z")); // noch 1. März in Berlin
    await s.monthlyRun();
    expect(mails).toHaveLength(1);
    now.mockReturnValue(at("2027-03-01T23:01Z")); // 2. März in Berlin
    await s.monthlyRun();
    expect([to("owner").length, mails.length]).toEqual([2, 2]);
  });

  test("andere Gründe für einen Entwurf gehen den Affiliate nichts an", async () => {
    const s = await setup({ billing: { country: "FR", taxStatus: "foreign_business", taxNumber: undefined, noVatId: true } });
    await s.addSale();
    await s.monthlyRun();
    expect((await s.statements())[0].status).toBe("draft");
    expect(to("owner")).toEqual([]);
    expect(mails).toEqual([]);
    expect(to("admin")[0].body).toContain("1 Entwurf");
  });

  test("Erinnern durch den Admin: am selben Tag nur einmal, mit lesbarer Meldung", async () => {
    const s = await setup({ billing: false });
    const remind = () => s.as("admin").mutation(adminApi.remind, { profileId: s.profileId });
    await remind();
    await s.elapse();
    expect([to("owner").length, mails.length]).toEqual([1, 1]);
    expect(await refusal(remind())).toContain("Heute");
    await s.addSale();
    await s.monthlyRun();
    expect(mails).toHaveLength(1);
    now.mockReturnValue(RUN_MAR + 24 * HOUR);
    await remind();
  });

  test("Erinnern: Login ohne E-Mail und ohne Gerät ist auch nicht erreichbar", async () => {
    const s = await setup({ billing: false, ownerEmail: null });
    const remind = () => s.as("admin").mutation(adminApi.remind, { profileId: s.profileId });
    const token = (await s.t.run((ctx) => ctx.db.query("push_tokens").collect())).find((x) => x.token === "owner")!;
    await s.t.run((ctx) => ctx.db.delete(token._id));
    expect(await refusal(remind())).toContain("nicht erreichbar");
    await s.t.run((ctx) => ctx.db.insert("push_tokens", { userId: s.owner!, token: "owner", platform: "ios", updatedAt: 1 }));
    await remind();
  });

  test("Erinnern ohne Login und ohne E-Mail wird abgelehnt", async () => {
    const s = await setup({ billing: false, login: false });
    expect(await refusal(s.as("admin").mutation(adminApi.remind, { profileId: s.profileId }))).toContain("nicht erreichbar");
  });
});

describe("Bankverbindung geändert", () => {
  test("nur bei echter Änderung eines vorhandenen Kontos", async () => {
    const s = await setup({ billing: false });
    await s.saveMine({}); // erster Eintrag
    await s.saveMine({ iban: "de89 3704-0044 0532 0130 00", city: "Köln" });
    expect([...pushes, ...mails]).toEqual([]);
    await s.saveMine({ iban: NEW_IBAN });
    expect(pushes.map((p) => p.to)).toEqual(["owner"]);
    expect(mails.map((m) => m.subject)).toEqual(["Deine Bankverbindung wurde geändert"]);
    expect(mails[0].text).toContain("Endziffern 3201");
    expect(mails[0].text).toContain("antworte bitte sofort");
  });

  test("PayPal: Groß- und Kleinschreibung zählt nicht, eine andere Adresse und ein anderer Zahlungsweg schon", async () => {
    const s = await setup({ billing: paypal });
    await s.saveMine({ paypalEmail: " Lena@Pay.example " }, paypal);
    expect(mails).toEqual([]);
    await s.saveMine({ paypalEmail: "neu@pay.example" }, paypal);
    expect(mails).toHaveLength(1);
    await s.saveMine({});
    expect(mails).toHaveLength(2);
  });

  test("an Login-Adresse, bisherige und gleichzeitig neue Kontaktadresse, jede einzeln und nur einmal", async () => {
    const s = await setup({ billing: { contactEmail: "alt@example.org" } });
    await s.saveMine({ iban: NEW_IBAN, contactEmail: "neu@example.org" });
    expect(recipients().sort()).toEqual(["alt@example.org", "lena@example.org", "neu@example.org"]);
    // Nur eine Art E-Mail, sie nennt beides; niemand sieht eine volle Adresse eines anderen
    expect(new Set(mails.map((m) => m.subject))).toEqual(new Set(["Deine Bankverbindung wurde geändert"]));
    for (const m of mails) {
      expect(m.text).toContain("Endziffern 3201");
      expect(m.text).toContain("Kontaktadresse");
      expect(m.text).toContain("n•••@example.org");
      expect(m.text + m.html).not.toMatch(/(alt|neu|lena)@example\.org/);
    }
    clear();
    await s.saveMine({ contactEmail: "NEU@example.org" }); // Konto zurück, Adresse nur anders geschrieben
    expect(recipients().map((a) => a.toLowerCase()).sort()).toEqual(["lena@example.org", "neu@example.org"]);
    expect(mails[0].text).not.toContain("Kontaktadresse");
    clear();
    await s.saveMine({ iban: NEW_IBAN, contactEmail: "LENA@example.org" }); // neue Adresse ist die des Logins
    expect(recipients().map((a) => a.toLowerCase()).sort()).toEqual(["lena@example.org", "neu@example.org"]);
  });

  test("Angriff in zwei Schritten: erst die Kontaktadresse, dann die IBAN", async () => {
    const s = await setup({ billing: { contactEmail: "alt@example.org" } });
    await s.saveMine({ contactEmail: "dieb@example.org" });
    expect(recipients().sort()).toEqual(["alt@example.org", "lena@example.org"]);
    expect(new Set(mails.map((m) => m.subject))).toEqual(new Set(["Deine Kontaktadresse für Abrechnungen wurde geändert"]));
    expect(mails[0].text).toContain("d•••@example.org");
    expect(mails[0].text + mails[0].html).not.toContain("dieb@");
    clear();
    await s.saveMine({ iban: NEW_IBAN, contactEmail: "dieb@example.org" });
    expect(recipients().sort()).toEqual(["dieb@example.org", "lena@example.org"]);
    expect(mails.every((m) => m.subject === "Deine Bankverbindung wurde geändert")).toBe(true);
  });

  test("Kontaktadresse direkt nach der IBAN geändert, vor dem Versand: die bisherige bekommt beide Warnungen", async () => {
    const s = await setup({ billing: { contactEmail: "alt@example.org" } });
    for (const contactEmail of ["alt@example.org", "dieb@example.org"]) {
      await s.as("owner").mutation(api.affiliate_billing.mutations.saveMine, { billing: { ...billing, iban: NEW_IBAN, contactEmail }, consent: false });
    }
    await s.elapse();
    const both = ["Deine Bankverbindung wurde geändert", "Deine Kontaktadresse für Abrechnungen wurde geändert"];
    for (const address of ["alt@example.org", "lena@example.org"]) {
      expect(mails.filter((m) => m.to.address === address).map((m) => m.subject).sort()).toEqual(both);
    }
    expect(mails).toHaveLength(4);
  });

  test("Kontaktadresse: Entfernen warnt und nennt die Folge, andere Schreibweise zählt nicht", async () => {
    const s = await setup({ billing: { contactEmail: "alt@example.org" } });
    await s.saveMine({ contactEmail: " ALT@example.org" });
    expect(mails).toEqual([]);
    await s.saveMine({});
    expect(recipients().map((a) => a.toLowerCase()).sort()).toEqual(["alt@example.org", "lena@example.org"]);
    expect(mails[0].text).toContain("entfernt");
    expect(mails[0].text).toContain("gehen ab jetzt an die Adresse, mit der du dich anmeldest");
    expect(pushes).toEqual([]);
  });

  test("Kontaktadresse neu bei vorhandenen Daten: Warnung an das Login, auch nach Entfernen und erneutem Eintragen", async () => {
    const s = await setup();
    await s.saveMine({ contactEmail: "LENA@example.org" }); // dieselbe wie beim Login
    await s.saveMine({});
    clear();
    await s.saveMine({ contactEmail: "dieb@example.org" });
    expect(recipients()).toEqual(["lena@example.org"]);
    expect(mails[0].subject).toBe("Deine Kontaktadresse für Abrechnungen wurde geändert");
    expect(mails[0].text).toContain("d•••@example.org");
    await s.saveMine({});
    clear();
    await s.saveMine({ contactEmail: "dieb@example.org" });
    expect(recipients()).toEqual(["lena@example.org"]);
  });

  test("Kontaktadresse neu zusammen mit der IBAN: eine Art E-Mail, die beides nennt", async () => {
    const s = await setup();
    await s.saveMine({ iban: NEW_IBAN, contactEmail: "dieb@example.org" });
    expect(recipients().sort()).toEqual(["dieb@example.org", "lena@example.org"]);
    for (const m of mails) {
      expect(m.subject).toBe("Deine Bankverbindung wurde geändert");
      expect(m.text).toContain("d•••@example.org");
    }
  });

  test("allererstes Speichern mit anderer Kontaktadresse: neutraler Hinweis an das Login", async () => {
    const s = await setup({ billing: false });
    await s.saveMine({ contactEmail: "buero@example.org" });
    expect(recipients()).toEqual(["lena@example.org"]);
    expect(mails[0].subject).toBe("Kontaktadresse für deine Abrechnungen eingetragen");
    expect(mails[0].text).toContain("b•••@example.org");
    expect(mails[0].text).not.toContain("geändert");
    expect(pushes).toEqual([]);
  });

  test("allererstes Speichern ohne oder mit der Adresse des Logins: kein Hinweis", async () => {
    for (const patch of [{}, { contactEmail: "Lena@example.org" }]) {
      const s = await setup({ billing: false });
      await s.saveMine(patch);
      expect(mails).toEqual([]);
    }
  });

  test("höchstens fünf Änderungen am Tag durch den Affiliate; anderes Speichern und Admins sind nicht begrenzt", async () => {
    const s = await setup({ billing: { contactEmail: "alt@example.org" } });
    const save = (patch: Partial<BillingInput>) =>
      s.as("owner").mutation(api.affiliate_billing.mutations.saveMine, { billing: { ...billing, contactEmail: "alt@example.org", ...patch }, consent: false });
    const current = async () => (await s.t.run((ctx) => ctx.db.query("affiliate_billing").first()))!;
    for (let i = 0; i < 5; i++) await save({ iban: i % 2 ? IBAN : NEW_IBAN });
    expect((await current()).iban).toBe(NEW_IBAN);
    clear();
    const error = await save({}).then(() => null, (e) => e.data);
    expect(error).toMatchObject({ message: expect.stringMatching(/^Heute .*oder melde dich bei uns\.$/), fields: [{ field: "iban", message: { en: expect.stringMatching(/today.*or contact us\.$/) } }] });
    expect((await save({ iban: NEW_IBAN, contactEmail: "neu@example.org" }).then(() => null, (e) => e.data)).fields[0].field).toBe("contactEmail");
    expect((await current()).iban).toBe(NEW_IBAN);
    await save({ iban: NEW_IBAN, city: "Köln" });
    expect((await current()).city).toBe("Köln");
    await s.as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: s.profileId, billing });
    now.mockReturnValue(RUN_MAR + 24 * HOUR);
    await save({ iban: NEW_IBAN });
  });

  test("im Versandauftrag steht höchstens die bisherige Adresse; Message-ID je Empfänger verschieden", async () => {
    const s = await setup({ billing: { contactEmail: "alt@example.org" } });
    await s.saveMine({ iban: NEW_IBAN, contactEmail: "neu@example.org" });
    expect(new Set(mails.map((m) => m.messageId)).size).toBe(3);
    expect(mails.map((m) => m.messageId).join()).not.toContain("example.org");
    const jobs = await s.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    const args = JSON.stringify(jobs.map((j) => j.args));
    expect(args).toContain("alt@example.org");
    expect(args).not.toMatch(/(neu|lena)@example/);
  });

  test("Kontaktadresse ohne Login: nur an die bisherige Adresse", async () => {
    const s = await setup({ login: false, billing: { contactEmail: "alt@example.org" } });
    await s.as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, {
      profileId: s.profileId, billing: { ...billing, contactEmail: "neu@example.org" },
    });
    await s.elapse();
    expect(recipients()).toEqual(["alt@example.org"]);
  });

  test("auch wenn der Admin speichert; Admins nur bei offener Abrechnung", async () => {
    const s = await setup();
    const save = async (iban: string) => {
      await s.as("admin").mutation(api.affiliate_billing.mutations.saveForProfile, { profileId: s.profileId, billing: { ...billing, iban } });
      await s.elapse();
    };
    await save(NEW_IBAN);
    expect(pushes.map((p) => p.to)).toEqual(["owner"]);
    await s.issued();
    await save(IBAN);
    expect(pushes.map((p) => p.to).sort()).toEqual(["admin", "owner"]);
    expect(to("owner")[0]).toMatchObject({ title: "Bankverbindung geändert", data: { url: "/billing" } });
    expect(to("admin")[0]).toMatchObject({ title: "Bankverbindung geändert · Lena", data: { url: "/affiliates" } });
    expect(mails).toHaveLength(1);
  });
});

describe("Admins: Lauf und PDF", () => {
  test("Lauf fertig: Anzahl, Summe, Entwürfe und Fehler, nur an Admins", async () => {
    const s = await setup();
    await s.addSale();
    await s.monthlyRun();
    expect(pushes.filter((p) => p.title === "Abrechnungslauf fertig")).toEqual([
      expect.objectContaining({ to: "admin", body: "1 Abrechnung, 13,59 €. 0 Entwürfe, 0 fehlgeschlagen.", data: { url: "/affiliates" } }),
    ]);
    clear();
    await s.monthlyRun(); // nichts mehr offen
    expect([...pushes, ...mails]).toEqual([]);
  });

  test("Kurs fehlt: einmal je Lauf, nicht bei jedem stündlichen Versuch", async () => {
    const s = await setup();
    await s.addSale();
    ecbDown = true;
    await s.monthlyRun();
    expect(pushes).toEqual([expect.objectContaining({ to: "admin", title: "Abrechnungslauf verschoben", data: { url: "/affiliates" } })]);
    for (let i = 1; i <= 3; i++) {
      now.mockReturnValue(RUN_MAR + i * 12 * HOUR);
      await s.elapse(HOUR);
    }
    expect(pushes).toHaveLength(1);
    ecbDown = false;
    await s.elapse(HOUR);
    expect(to("admin").map((p) => p.title)).toEqual(["Abrechnungslauf verschoben", "Abrechnungslauf fertig"]);
  });

  test("Kurs fehlt bei einzelnen Affiliates: zusammen einmal am Tag, unabhängig vom Lauf", async () => {
    const s = await setup();
    ecbDown = true;
    await s.t.action(run.issueForAffiliate, { profileId: s.profileId, reissue: true });
    await s.t.action(run.issueForAffiliate, { profileId: s.profileId, reissue: true });
    await s.elapse();
    expect(pushes).toHaveLength(1);
    await s.monthlyRun();
    expect(pushes).toHaveLength(2);
  });

  test("fehlgeschlagene Affiliates werden gemeldet, auch außerhalb des Laufs", async () => {
    const s = await setup();
    const statementId = await s.issued();
    await s.patchRow(statementId, { issuerId: undefined });
    await s.monthlyRun();
    expect(pushes).toEqual([expect.objectContaining({ to: "admin", title: "Abrechnung fehlgeschlagen" })]);
    expect(pushes[0].body).toMatch(/^1 Affiliate konnte nicht abgerechnet werden/);
    // Einzelne Neuberechnungen: je Affiliate einmal am Tag
    for (const expected of [2, 2]) {
      await s.t.action(run.issueForAffiliate, { profileId: s.profileId, reissue: true });
      await s.elapse();
      expect(pushes).toHaveLength(expected);
    }
    now.mockReturnValue(RUN_MAR + 24 * HOUR);
    await s.t.action(run.issueForAffiliate, { profileId: s.profileId, reissue: true });
    await s.elapse();
    expect(pushes).toHaveLength(3);
  });

  test("Abrechnungen und Fehler im selben Lauf: ein Push mit beidem", async () => {
    const s = await setup();
    const statementId = await s.issued();
    await s.patchRow(statementId, { issuerId: undefined }); // dieser Affiliate schlägt fehl
    await s.t.run(async (ctx) => {
      const affiliateId = await ctx.db.insert("affiliate_profiles", { affiliateCode: "B", commissionType: "percentage", commissionAmount: 20, isActive: true });
      await ctx.db.insert("affiliate_billing", { affiliateId, ...billing, consentAt: 1, updatedAt: 1 });
      await ctx.db.insert("affiliate_referral", {
        affiliateId, appId: s.appId, status: "converted", hasConverted: true, convertedAt: JAN_SALE, price: 102,
        takehomePercentage: 0.7, commissionType: "percentage", commissionAmount: 20, createdAt: 1,
      });
    });
    await s.monthlyRun();
    expect(pushes).toEqual([expect.objectContaining({
      to: "admin", title: "Abrechnungslauf mit Fehlern beendet",
      body: "1 Abrechnung, 13,59 €. 0 Entwürfe, 1 fehlgeschlagen. Den Grund findest du in den Convex-Logs.",
    })]);
  });

  test("PDF fehlgeschlagen: Admins erst nach dem letzten Versuch, keine Meldung an den Affiliate", async () => {
    const { renderStatement } = await import("../convex/affiliate_statements/render");
    vi.mocked(renderStatement).mockRejectedValueOnce(new Error("x")).mockRejectedValueOnce(new Error("x")).mockRejectedValueOnce(new Error("x"));
    const s = await setup();
    await s.addSale();
    await s.t.action(run.monthlyRun, {});
    await s.elapse();
    clear();
    await s.elapse(5 * MIN);
    expect(pushes).toEqual([]);
    await s.elapse(5 * MIN);
    expect(pushes).toEqual([expect.objectContaining({ to: "admin", title: "PDF fehlgeschlagen · GS-2027-0001", data: { url: "/affiliates" } })]);
    expect(mails).toEqual([]);
  });
});

describe("E-Mail-Versand", () => {
  const send = async (s: Awaited<ReturnType<typeof setup>>) => {
    const statementId = await s.issued();
    sendMail.mockClear();
    return () => s.t.action(internal.affiliate_statements.mail.send, { what: "issued", profileId: s.profileId, statementId });
  };

  test("vorübergehender Fehler: neuer Versuch, nach dem Erfolg keiner mehr, gleiche Message-ID", async () => {
    const s = await setup();
    const go = await send(s);
    sendMail.mockRejectedValueOnce(smtpError({ code: "EENVELOPE", responseCode: 451 }));
    await go();
    expect(mails).toEqual([]);
    await s.elapse(HOUR);
    await s.elapse(HOUR);
    expect(mails).toHaveLength(1);
    expect(sendMail).toHaveBeenCalledTimes(2);
    const [first, second] = sendMail.mock.calls.map(([m]) => (m as Mail).messageId);
    expect(first).toBe(second);
    expect((await s.statements())[0].status).toBe("pending");
  });

  test("höchstens drei Versuche", async () => {
    const s = await setup();
    const go = await send(s);
    sendMail.mockRejectedValue(smtpError({ code: "ETIMEDOUT" }));
    await go();
    for (let i = 0; i < 5; i++) await s.elapse(HOUR);
    expect(sendMail).toHaveBeenCalledTimes(3);
  });

  test.each([{ code: "EAUTH", responseCode: 535 }, { code: "EENVELOPE", responseCode: 550 }, { code: "EMESSAGE" }])(
    "dauerhafter Fehler %o: kein neuer Versuch", async (fields) => {
      const s = await setup();
      const go = await send(s);
      sendMail.mockRejectedValue(smtpError(fields));
      await go();
      await s.elapse(HOUR);
      expect(sendMail).toHaveBeenCalledTimes(1);
    });

  test("Logo steckt im Text der E-Mail, sichtbarer Anhang ist nur das PDF", async () => {
    const actual = (await vi.importActual<{ default: typeof nodemailer }>("nodemailer")).default;
    for (const login of [true, false]) {
      const s = await setup({ login, billing: { contactEmail: "lena@example.org" } });
      await s.addSale();
      await s.monthlyRun();
      const [mail] = mails;
      const logo = mail.attachments.filter((a) => a.cid !== undefined);
      expect(logo).toEqual([expect.objectContaining({ filename: "logo.png", contentType: "image/png", contentDisposition: "inline" })]);
      expect([...logo[0].content.subarray(1, 4)]).toEqual([80, 78, 71]); // PNG
      expect(logo[0].content.length).toBeLessThan(15_000);
      expect(mail.html.split(`src="cid:${logo[0].cid}"`)).toHaveLength(2);
      expect(mail.html).toMatch(/<img[^>]* alt="NorthByte Studio"/);
      expect(mail.html).not.toMatch(/<img[^>]* src="(?!cid:)/); // nichts wird nachgeladen

      // Die fertige Nachricht, ohne sie zu verschicken
      const built = await actual.createTransport({ streamTransport: true, buffer: true }).sendMail(mail as any);
      const raw = String(built.message);
      expect(raw).toContain("multipart/related");
      expect(raw).toMatch(/Content-Disposition: inline; filename=logo\.png/);
      expect(raw.match(/Content-Disposition: attachment; filename=\S+/g) ?? []).toEqual(login ? [] : ["Content-Disposition: attachment; filename=GS-2027-0001.pdf"]);
      clear();
    }
  });

  test("ohne EMAIL_USER oder EMAIL_PASS wird nichts verschickt", async () => {
    const s = await setup();
    const go = await send(s);
    vi.mocked(nodemailer.createTransport).mockClear();
    vi.stubEnv("EMAIL_PASS", "");
    await go();
    await s.elapse(HOUR);
    expect(nodemailer.createTransport).not.toHaveBeenCalled();
  });

  test("das Formular lehnt ab, was der Versand nicht annimmt", () => {
    const fields = (contactEmail: string) => validateBilling({ ...billing, contactEmail }).map((e) => e.field);
    for (const bad of ["a@example.org,b@example.org", "a,b@example.org", "<a@example.org>", "a;b@example.org", "a\u200b@example.org", "a\u0007@example.org", "a@b@example.org"]) {
      expect(fields(bad)).toEqual(["contactEmail"]);
      expect(mailAddress(bad, undefined)).toBeNull();
    }
    for (const good of ["lena.muster+x@mail.example.org", "jörg@müller.example"]) {
      expect(fields(good)).toEqual([]);
      expect(mailAddress(good, undefined)).toBe(good);
    }
  });

  test("Adresse mit Zeilenumbruch oder mehreren Empfängern wird nie verwendet", async () => {
    for (const bad of ["a@example.org\r\nBcc: b@example.org", "a@example.org,b@example.org", "<a@example.org>"]) {
      const s = await setup({ billing: { contactEmail: bad } });
      await s.addSale();
      await s.monthlyRun();
      expect(recipients()).toEqual(["lena@example.org"]);
      clear();
    }
  });
});

describe("Letzter Lauf und Wiederholung um 11 Uhr", () => {
  const REPEAT = RUN_MAR + 6 * HOUR;
  type S = Awaited<ReturnType<typeof setup>>;
  const lastRun = async (s: S) => await s.as("admin").query(adminApi.lastRun, {});
  /** Die Wiederholung am selben Tag, samt PDFs. */
  const repeat = async (s: S) => {
    now.mockReturnValue(REPEAT);
    await s.t.action(run.monthlyRun, { isRepeat: true });
    await s.finishPdf();
  };
  /** Ein Lauf, der nach dem Ausstellen abgebrochen ist: Dokumente ja, Ergebnis nein. */
  const crashed = (s: S) =>
    s.t.mutation(internal.affiliate_statements.issue.issueForProfile, {
      profileId: s.profileId, year: 2027, month: 1, endMs: at("2027-01-31T23:00Z"), fxRate: 1.25, fxDate: "2027-02-26",
    });

  test("erster Lauf fertig, nichts Neues: die Wiederholung meldet nichts, die Anzahl bleibt", async () => {
    const s = await setup();
    expect(await lastRun(s)).toEqual({ last: null, isActive: false });
    await s.addSale();
    await s.monthlyRun();
    const counts = { period: { year: 2027, month: 1 }, issued: 1, drafts: 0, failed: 0 };
    expect((await lastRun(s)).last).toEqual({ ...counts, finishedAt: RUN_MAR });
    clear();
    await repeat(s);
    expect([...pushes, ...mails]).toEqual([]);
    expect((await lastRun(s)).last).toEqual({ ...counts, finishedAt: REPEAT });
    expect(await s.t.run((ctx) => ctx.db.query("affiliate_statement_run").collect())).toHaveLength(1);
  });

  test("ein bekannter Entwurf wird nicht noch einmal gemeldet, ein neuer schon", async () => {
    const s = await setup({ billing: false });
    await s.addSale();
    await s.monthlyRun();
    expect(to("admin")).toHaveLength(1);
    await repeat(s);
    expect(to("admin")).toHaveLength(1);
    const affiliateId = await s.t.run((ctx) => ctx.db.insert("affiliate_profiles", { affiliateCode: "B", commissionType: "percentage", commissionAmount: 20, isActive: true }));
    await s.addSale({ affiliateId });
    await repeat(s);
    expect(to("admin")).toHaveLength(2);
    expect((await lastRun(s)).last).toMatchObject({ issued: 0, drafts: 2 });
  });

  test("erster Lauf abgebrochen: Admins erfahren von allem, was er schon ausgestellt hat", async () => {
    const s = await setup();
    await s.addSale();
    await crashed(s);
    await s.finishPdf();
    clear();
    expect((await lastRun(s)).last).toBeNull();
    await repeat(s);
    expect(pushes).toEqual([expect.objectContaining({ to: "admin", title: "Abrechnungslauf fertig", body: "1 Abrechnung, 13,59 €. 0 Entwürfe, 0 fehlgeschlagen." })]);
    expect((await lastRun(s)).last).toMatchObject({ issued: 1 });
  });

  test("erster Lauf abgebrochen und nichts zu tun: gemeldet wird trotzdem einmal", async () => {
    const s = await setup();
    await repeat(s);
    await repeat(s);
    expect(pushes.map((p) => p.title)).toEqual(["Abrechnungslauf fertig"]);
  });

  test("fehlgeschlagene Affiliates bekommen einen neuen Versuch; Erfolg und erneuter Fehler werden gemeldet", async () => {
    for (const isRepaired of [true, false]) {
      const s = await setup();
      const statementId = await s.issued();
      const issuerId = (await s.statements())[0].issuerId;
      await s.addSale();
      await s.patchRow(statementId, { issuerId: undefined });
      await s.monthlyRun();
      expect((await lastRun(s)).last).toMatchObject({ issued: 1, failed: 1 });
      clear();
      if (isRepaired) await s.patchRow(statementId, { issuerId });
      await repeat(s);
      expect(to("admin").map((p) => p.title)).toEqual([isRepaired ? "Abrechnungslauf fertig" : "Abrechnung fehlgeschlagen"]);
      expect((await lastRun(s)).last).toMatchObject(isRepaired ? { issued: 2, failed: 0 } : { issued: 1, failed: 1 });
      clear();
      now.mockReturnValue(RUN_MAR);
    }
  });

  test("Kurs fehlt morgens und um 11: eine Meldung, ein Versuch; erst danach gilt der Lauf als fertig", async () => {
    const s = await setup();
    await s.addSale();
    ecbDown = true;
    await s.monthlyRun();
    await repeat(s);
    expect(pushes.map((p) => p.title)).toEqual(["Abrechnungslauf verschoben"]);
    expect(await lastRun(s)).toEqual({ last: null, isActive: true });
    ecbDown = false;
    await s.elapse(HOUR);
    expect((await lastRun(s)).last).toMatchObject({ issued: 1, finishedAt: REPEAT });
    expect(to("admin").map((p) => p.title)).toEqual(["Abrechnungslauf verschoben", "Abrechnungslauf fertig"]);
  });

  test("Kurs fehlt nur um 11: gemeldet, wenn morgens nichts fertig wurde, sonst nicht", async () => {
    for (const isFinished of [true, false]) {
      const s = await setup();
      if (isFinished) await s.monthlyRun();
      ecbDown = true;
      await repeat(s);
      expect(pushes.map((p) => p.title)).toEqual(isFinished ? [] : ["Abrechnungslauf verschoben"]);
      ecbDown = false;
      clear();
      now.mockReturnValue(RUN_MAR);
    }
  });

  test("von Hand gestartet: zählt als letzter Lauf, mit allen Abrechnungen des Monats ohne Storniertes", async () => {
    const s = await setup();
    await s.issued();
    await s.addSale();
    now.mockReturnValue(RUN_MAR + 14 * 24 * HOUR);
    await s.as("admin").mutation(adminApi.rerun, {});
    expect((await lastRun(s)).isActive).toBe(true);
    await s.finishPdf();
    const { last, isActive } = await lastRun(s);
    expect(isActive).toBe(false);
    expect(last).toEqual({ period: { year: 2027, month: 1 }, finishedAt: RUN_MAR + 14 * 24 * HOUR, issued: 2, drafts: 0, failed: 0 });
  });
});

describe("Verlorene E-Mails", () => {
  type S = Awaited<ReturnType<typeof setup>>;
  const errors = async (s: S, id: Id<"affiliate_statement">) => (await s.as("admin").query(adminApi.get, { statementId: id }))!.mailError.map((e) => [e.what, e.code]);
  const resend = (s: S, statementId: Id<"affiliate_statement">) => s.as("admin").mutation(adminApi.resendMail, { statementId });
  const FAILED = "E-Mail nicht verschickt · Lena";
  /** Abrechnung, deren E-Mail am Mailserver gescheitert ist. */
  const failed = async (error: object = { code: "EENVELOPE", responseCode: 550 }, opts: Opts = {}) => {
    const s = await setup(opts);
    await s.addSale();
    sendMail.mockRejectedValue(smtpError(error));
    await s.monthlyRun();
    return { s, id: await s.idOf("statement") };
  };
  const works = () => sendMail.mockReset().mockImplementation(async (mail: Mail) => { mails.push(mail); });

  test("erst nach dem letzten Versuch: Fehler am Dokument und Push an die Admins", async () => {
    const { s, id } = await failed({ code: "ETIMEDOUT" });
    await s.elapse(10 * MIN);
    expect(await errors(s, id)).toEqual([]);
    expect(pushes.map((p) => p.title)).not.toContain(FAILED);
    await s.elapse(10 * MIN);
    expect(await errors(s, id)).toEqual([["issued", "unreachable"]]);
    expect(pushes.filter((p) => p.title === FAILED)).toEqual([expect.objectContaining({ to: "admin", data: { url: "/affiliates" } })]);
    expect((await s.as("admin").query(adminApi.listOpen, {})).documents[0].hasMailError).toBe(true);
  });

  test.each([
    [{ code: "EAUTH", responseCode: 535 }, "login_rejected"], [{ code: "EENVELOPE", responseCode: 550 }, "rejected"], [{ code: "EMESSAGE" }, "failed"],
  ])("kurzer Code ohne Text des Servers: %o", async (error, code) => {
    const { s, id } = await failed(error);
    expect(await errors(s, id)).toEqual([["issued", code]]);
    expect(JSON.stringify(await s.statements())).not.toMatch(/Fehler für|lena@/);
  });

  test("Zugangsdaten fehlen: gespeichert und gemeldet, aber nicht ohne Adresse", async () => {
    vi.stubEnv("EMAIL_PASS", "");
    const s = await setup();
    await s.addSale();
    await s.monthlyRun();
    expect(await errors(s, await s.idOf("statement"))).toEqual([["issued", "not_configured"]]);
    expect(pushes.map((p) => p.title)).toContain(FAILED);
    clear();
    const without = await setup({ ownerEmail: null });
    await without.addSale();
    await without.monthlyRun();
    expect(await errors(without, await without.idOf("statement"))).toEqual([]);
    expect(pushes.map((p) => p.title)).not.toContain(FAILED);
  });

  test("höchstens ein Push pro Stunde; E-Mails ohne Dokument melden nur per Push", async () => {
    const s = await setup();
    sendMail.mockRejectedValue(smtpError({ code: "EAUTH", responseCode: 535 }));
    await s.saveMine({ iban: NEW_IBAN, contactEmail: "neu@example.org" }); // zwei E-Mails
    const count = () => to("admin").filter((p) => p.title === FAILED).length;
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(count()).toBe(1);
    now.mockReturnValue(RUN_MAR + 59 * MIN);
    await s.saveMine({});
    expect(count()).toBe(1);
    now.mockReturnValue(RUN_MAR + HOUR);
    await s.saveMine({ iban: NEW_IBAN });
    expect(count()).toBe(2);
    expect(JSON.stringify(pushes)).not.toMatch(/@/);
  });

  test("auch ein Affiliate, der selbst Admin ist, erfährt davon als Admin", async () => {
    await failed({ code: "EMESSAGE" }, { ownerType: "admin" });
    expect(to("owner").map((p) => p.title)).toContain(FAILED);
  });

  test("erneut senden: dieselbe E-Mail, Doppelklick zählt einmal, Erfolg löscht den Fehler", async () => {
    const { s, id } = await failed();
    const firstId = (sendMail.mock.lastCall![0] as Mail).messageId;
    works();
    now.mockReturnValue(RUN_MAR + 24 * HOUR);
    await resend(s, id);
    expect(await refusal(resend(s, id))).toContain("schon");
    await s.elapse();
    await s.elapse(HOUR);
    expect(mails.map((m) => [m.subject, m.messageId])).toEqual([["Deine Abrechnung GS-2027-0001 für Januar 2027", firstId]]);
    expect(await errors(s, id)).toEqual([]);
    expect((await s.statements())[0]).not.toHaveProperty("mailError");
    expect(await refusal(resend(s, id))).toContain("keine E-Mail");
  });

  test("erneut senden scheitert: der Fehler bleibt, wartende Versuche verhindern einen zweiten Auftrag", async () => {
    const { s, id } = await failed();
    sendMail.mockRejectedValue(smtpError({ code: "ETIMEDOUT" }));
    await resend(s, id);
    await s.elapse();
    expect(await errors(s, id)).toEqual([["issued", "rejected"]]);
    expect(await refusal(resend(s, id))).toContain("schon");
    await s.elapse(10 * MIN);
    await s.elapse(10 * MIN);
    expect(await errors(s, id)).toEqual([["issued", "unreachable"]]);
    await resend(s, id);
  });

  test("Storno-Dokument und Auszahlung gehen auch; Überholtes ist nicht mehr offen", async () => {
    const { s, id } = await failed();
    await s.t.run(async (ctx) => { await ctx.db.patch((await ctx.db.query("affiliate_referral").first())!._id, { hasConverted: false, refundedAt: 5 }); });
    await s.markPaid(id);
    await s.elapse();
    expect(await errors(s, id)).toEqual([["issued", "rejected"], ["paid", "rejected"]]);
    await s.as("admin").mutation(adminApi.markUnpaid, { statementId: id });
    expect(await errors(s, id)).toEqual([["issued", "rejected"]]);
    await s.as("admin").mutation(adminApi.cancel, { statementId: id });
    await s.finishPdf();
    expect(await errors(s, id)).toEqual([]);
    expect(await refusal(resend(s, id))).toContain("keine E-Mail");
    const storno = await s.idOf("cancellation");
    expect(await errors(s, storno)).toEqual([["cancelled", "rejected"]]);
    works();
    await resend(s, storno);
    await s.elapse();
    expect(mails.map((m) => m.subject)).toEqual(["Storno deiner Abrechnung GS-2027-0001"]);
    expect(await errors(s, storno)).toEqual([]);
  });

  test("ohne Adresse abgelehnt; der Affiliate sieht den Fehler nie", async () => {
    const { s, id } = await failed();
    const mine = JSON.stringify([
      await s.as("owner").query(api.affiliate_statements.mine.get, { statementId: id }), await s.as("owner").query(api.affiliate_statements.mine.list, {}),
    ]);
    expect(mine).toContain("GS-2027-0001");
    expect(mine).not.toMatch(/mailError|rejected/i);
    await s.patchRow(s.owner!, { email: undefined });
    expect(await refusal(resend(s, id))).toContain("nicht per E-Mail erreichbar");
  });
});

describe("E-Mail-Texte", () => {
  const evil = `<img src=x onerror="alert('1')">&\r\nBcc: x`;
  const doc = { number: "GS-2027-0001", year: 2027, month: 1, grossEurCents: 123_456 };
  const inputs: Record<string, MailInput> = {
    issued: { what: "issued", ...doc },
    issued_after_payment: { what: "issued", ...doc, isPaid: true },
    paid: { what: "paid", ...doc, account: { method: "iban", last4: "3000" } },
    cancelled: { what: "cancelled", ...doc, cancellationNumber: "GS-2027-0002" },
    data_missing: { what: "data_missing" },
    bank_changed: { what: "bank_changed", at: RUN_MAR, account: { method: "paypal", maskedEmail: "l•••@example.org" } },
    bank_and_contact_changed: { what: "bank_changed", at: RUN_MAR, account: { method: "iban", last4: "3201" }, contact: "n•••@example.org" },
    contact_changed: { what: "contact_changed", at: RUN_MAR, contact: "n•••@example.org" },
    contact_removed: { what: "contact_changed", at: RUN_MAR, contact: null, loginGetsMail: true },
    contact_first: { what: "contact_changed", at: RUN_MAR, contact: "n•••@example.org", isFirst: true },
  };

  test("Namen sind im HTML maskiert, Betreff einzeilig, Klartext vorhanden", () => {
    for (const language of ["de", "en"] as const) {
      for (const input of Object.values(inputs)) {
        const mail = renderMail(
          { ...input, ...("number" in input ? { number: `GS\r\nBcc: ${evil}` } : {}) } as MailInput,
          { language, name: evil, dashboardUrl: "https://studio.example/admin/affiliate" },
        );
        expect(mail.html).not.toContain("<img src=x");
        expect(mail.html).toContain("&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp; Bcc: x");
        expect(mail.subject).not.toMatch(/[\r\n]/);
        expect(mail.text).toContain("https://studio.example/admin/affiliate/");
        expect(mail.text).not.toMatch(/<\/?(p|div|a)\b/);
      }
    }
  });

  test("Betrag hervorgehoben, nur bei neuer Abrechnung und Auszahlung; ein Name mit demselben Text bleibt unberührt", () => {
    const strong = (input: MailInput, language: "de" | "en") =>
      renderMail(input, { language, name: "1.234,56 €", dashboardUrl: null }).html.match(/<strong[^>]*>[^<]*/g)?.map((x) => x.replace(/<[^>]*>/, "")) ?? [];
    for (const [name, input] of Object.entries(inputs)) {
      const shown = name === "issued" || name === "paid";
      expect(strong(input, "de")).toEqual(shown ? ["1.234,56 €"] : []);
      expect(strong(input, "en")).toEqual(shown ? ["€1,234.56"] : []);
    }
    expect(renderMail(inputs.issued, { language: "de", name: "1.234,56 €", dashboardUrl: null }).html).toContain("Hallo 1.234,56 €,");
  });

  test("Knopf führt auf die passende Seite; ohne Login gibt es keinen", () => {
    const documents = ["/documents", "Dokument ansehen", "View document"];
    const settings = ["/settings", "Einstellungen öffnen", "Open settings"];
    const expected: Record<MailInput["what"], string[]> = {
      issued: documents, paid: documents, cancelled: documents,
      data_missing: ["/settings", "Daten ergänzen", "Add your details"], bank_changed: settings, contact_changed: settings,
    };
    for (const input of Object.values(inputs)) {
      const [path, de, en] = expected[input.what];
      for (const [language, label] of [["de", de], ["en", en]] as const) {
        const url = `https://studio.example/admin/affiliate${path}`;
        const mail = renderMail(input, { language, name: "Lena", dashboardUrl: "https://studio.example/admin/affiliate" });
        expect(mail.text).toContain(`\n\n${label}: ${url}\n\n`);
        expect(mail.html).toMatch(new RegExp(`<a href="${url}"[^>]*>${label}</a>`));
        const without = renderMail(input, { language, name: "Lena", dashboardUrl: null });
        expect(without.text + without.html).not.toMatch(new RegExp(`${label}|/admin/|Dokumente“|“Documents”`));
      }
    }
  });

  test("nach „Hallo Lena,“ geht es klein weiter, im Englischen groß", () => {
    for (const input of Object.values(inputs)) {
      for (const dashboardUrl of ["https://studio.example", null]) {
        const de = renderMail(input, { language: "de", name: "Lena", dashboardUrl });
        expect(de.text).toMatch(/^Hallo Lena,\n\n[a-zäöü]/);
        expect(de.html).toMatch(/Hallo Lena,<\/p>\s*<p[^>]*>[a-zäöü]/);
        const en = renderMail(input, { language: "en", name: "Lena", dashboardUrl });
        expect(en.text).toMatch(/^Hi Lena,\n\n[A-Z]/);
      }
    }
  });

  test("ohne Namen und mit Tausenderpunkt", () => {
    const options = { name: undefined, dashboardUrl: null };
    expect(renderMail(inputs.issued, { ...options, language: "de" }).text).toMatch(/^Hallo,\n[^]*1\.234,56 €/);
    expect(renderMail(inputs.issued, { ...options, language: "en" }).text).toMatch(/^Hi,\n[^]*€1,234\.56/);
  });

  test("Vorschau speichern", () => {
    const dir = process.env.MAIL_PREVIEW_DIR;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    for (const language of ["de", "en"] as const) {
      for (const [name, input] of Object.entries(inputs)) {
        for (const login of [true, false]) {
          if (!login && name === "contact_first") continue; // geht nur an ein Login
          const shown = login || !("loginGetsMail" in input) ? input : { ...input, loginGetsMail: false };
          const mail = renderMail(shown, { language, name: "Lena", dashboardUrl: login ? "https://northbyte.studio/admin/affiliate" : null });
          const file = join(dir, `${name}-${language}${login ? "" : "-ohne-login"}`);
          writeFileSync(`${file}.html`, mail.html.replace(`cid:${LOGO_CID}`, `data:image/png;base64,${LOGO_PNG}`));
          writeFileSync(`${file}.txt`, `${mail.subject}\n\n${mail.text}`);
        }
      }
    }
  });
});

describe("Pushes zu Verkäufen", () => {
  const blocked = (by: Id<"users">) => ({ blocked: { at: 1, by, reason: "Betrug" } });

  test("gesperrte Zahlung: nichts an den Affiliate, Admins sehen den Umsatz ohne Provision", async () => {
    const s = await setup();
    const id = await s.addSale(blocked(s.admin));
    await s.notify({ type: "affiliate_payment", payment: id, isRenewal: false });
    expect(pushes).toEqual([expect.objectContaining({ to: "admin", title: "💸 102,00 $ · Testapp", body: "Neuer Kunde über LENA" })]);
    clear();
    await s.notify({ type: "affiliate_refund", payment: id, isRenewal: false });
    await s.notify({ type: "affiliate_trial", referralId: id });
    expect(pushes).toEqual([]);
  });

  test("Testphase: nur an aktive Affiliates", async () => {
    const s = await setup();
    const id = await s.addSale({ hasConverted: undefined, convertedAt: undefined, status: "on_trial" });
    await s.notify({ type: "affiliate_trial", referralId: id });
    expect(to("owner")).toHaveLength(1);
    clear();
    await s.patchRow(s.profileId, { isActive: false });
    await s.notify({ type: "affiliate_trial", referralId: id });
    expect(pushes).toEqual([]);
  });

  test("deaktivierter Affiliate, der auch Admin ist, bekommt den Admin-Push zur Erstzahlung", async () => {
    const s = await setup({ ownerType: "admin" });
    await s.notify({ type: "affiliate_payment", payment: await s.addSale({ commissionable: false }), isRenewal: false });
    expect(to("owner").map((p) => p.title)).toEqual(["💸 102,00 $ · Testapp"]);
    clear();
    await s.notify({ type: "affiliate_payment", payment: await s.addSale(), isRenewal: false }); // aktiv: nur der eigene
    expect(to("owner").map((p) => p.title)).toEqual(["💸 14,28 $ verdient!"]);
  });
});
