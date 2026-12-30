// @vitest-environment node
// Einladungsmail in beiden Sprachen. Es wird nie wirklich etwas verschickt: nodemailer ist ersetzt.
// Mit MAIL_PREVIEW_DIR=<Ordner> werden die E-Mails zum Ansehen gespeichert.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import { LOGO_PNG } from "../convex/affiliate_statements/mailLogo";
import { LOGO_CID, type MailInput, renderMail } from "../convex/affiliate_statements/mailText";
import schema from "../convex/schema";
import { convexErrorText } from "../../../apps/web/src/lib/convex/error-text";
import { modules, useConvexTestEnv } from "./helpers";

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: vi.fn(() => ({ sendMail })) } }));
useConvexTestEnv();
beforeEach(() => {
  sendMail.mockReset();
  vi.stubEnv("EMAIL_USER", "studio@x.de");
  vi.stubEnv("EMAIL_PASS", "geheim");
  vi.stubEnv("APP_URL", "https://studio.example");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ROLES = { admin: "Admin", creator: "Creator", affiliate: "Affiliate", support: "Support" } as const;
type Role = keyof typeof ROLES;
type Mail = { from: string; to: string; subject: string; html: string; text: string; attachments: { cid: string; content: Buffer }[] };

async function invite(role: Role, language?: "de" | "en") {
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("users", { clerkId: "admin", email: "a@x.de", type: "admin", createdAt: 1, updatedAt: 1 }));
  const result = await t.withIdentity({ subject: "admin" }).action(api.user_invites.actions.createAndSend, {
    email: "Lena@X.de", role, ...(role === "affiliate" ? { affiliateCode: "LENA", commissionOnRenewals: true } : {}), ...(language ? { language } : {}),
  });
  const stored = await t.run((ctx) => ctx.db.get(result.inviteId));
  return { result, stored: stored!, mail: sendMail.mock.lastCall?.[0] as Mail };
}

describe("Einladungsmail", () => {
  test.each(Object.keys(ROLES).flatMap((role) => (["de", "en"] as const).map((language) => [role as Role, language] as const)))("%s auf %s", async (role, language) => {
    const { result, stored, mail } = await invite(role, language);
    expect(result.emailSent).toBe(true);
    expect(stored).toMatchObject({ email: "lena@x.de", role, language });
    expect(mail).toMatchObject({ from: "studio@x.de", to: "lena@x.de", replyTo: "info@northbyte.studio" });
    const link = `https://studio.example/admin/signup?token=${stored.token}`;
    expect(mail.subject).toBe(language === "de" ? "Du wurdest zu NorthByte Studio eingeladen" : "You have been invited to NorthByte Studio");
    // Link im Knopf und zum Kopieren
    expect(mail.html.split(`href="${link}"`)).toHaveLength(3);
    expect(mail.text).toContain(link);
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain(language === "de" ? `Deine zugewiesene Rolle ist ${ROLES[role]}.` : `Your assigned role is ${ROLES[role]}.`);
      expect(body).toContain(language === "de" ? "Der Link ist einmalig verwendbar." : "The link can only be used once.");
      // Kein Affiliate-Satz in der Fußzeile, nichts aus der anderen Sprache
      expect(body).not.toMatch(/weil du Affiliate|because you are a NorthByte/);
      expect(body).not.toMatch(language === "de" ? /\b(You|Your|the link)\b/ : /[äöüß]|\b(Du|Dein|Rolle|Konto|Einladung)\b/);
    }
    // Gestaltung der Affiliate-Mails
    expect(mail.html).toContain(`<html lang="${language}">`);
    expect(mail.html).toContain(`src="cid:${LOGO_CID}"`);
    expect(mail.html).toContain("prefers-color-scheme: dark");
    expect(mail.attachments).toHaveLength(1);
    expect(mail.attachments[0].cid).toBe(LOGO_CID);
    expect(mail.attachments[0].content.toString("base64")).toBe(LOGO_PNG);
    if (process.env.MAIL_PREVIEW_DIR) {
      const html = mail.html.replace(`cid:${LOGO_CID}`, `data:image/png;base64,${LOGO_PNG}`);
      writeFileSync(join(process.env.MAIL_PREVIEW_DIR, `invite-${role}-${language}.html`), html);
      writeFileSync(join(process.env.MAIL_PREVIEW_DIR, `invite-${role}-${language}.txt`), `${mail.subject}\n\n${mail.text}`);
    }
  });

  test("ohne Sprache wie bisher Deutsch, das Feld fehlt dann", async () => {
    const { stored, mail } = await invite("affiliate");
    expect(stored.language).toBeUndefined();
    expect(stored.commissionOnRenewals).toBe(true);
    expect(mail.subject).toBe("Du wurdest zu NorthByte Studio eingeladen");
  });
  test("andere Sprachen werden abgelehnt", async () => {
    await expect(invite("creator", "fr" as "en")).rejects.toThrow();
    expect(sendMail).not.toHaveBeenCalled();
  });
  test("wer schon einen Zugang hat: der Grund kommt im Formular an, keine E-Mail", async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) => ctx.db.insert("users", { clerkId: "admin", email: "A@x.de", type: "admin", createdAt: 1, updatedAt: 1 }));
    const error = await t.withIdentity({ subject: "admin" }).action(api.user_invites.actions.createAndSend, { email: "a@x.de", role: "support" }).catch((e: unknown) => e);
    expect(convexErrorText(error)).toBe("Diese Person hat schon einen Zugang als Admin. Eine neue Einladung kann sie nicht annehmen.");
    expect(sendMail).not.toHaveBeenCalled();
    expect(await t.run((ctx) => ctx.db.query("user_invites").collect())).toEqual([]);
  });
  test("Versand schlägt fehl: Einladung bleibt mit ihrer Sprache bestehen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValue(new Error("x"));
    const { result, stored } = await invite("support", "en");
    expect(result.emailSent).toBe(false);
    expect(stored.language).toBe("en");
  });
});

test("die E-Mails an Affiliates sind nach dem Umzug des Layouts Byte für Byte gleich", () => {
  const statement = { number: "GS-2027-0001", year: 2027, month: 1, grossEurCents: 123456 };
  const inputs: MailInput[] = [
    { what: "issued", ...statement }, { what: "paid", ...statement, account: { method: "iban", last4: "3000" } },
    { what: "cancelled", ...statement, cancellationNumber: "GS-2027-0002" },
  ];
  const others: MailInput[] = [
    { what: "data_missing" }, { what: "issued", ...statement, isPaid: true },
    { what: "bank_changed", at: 1_800_000_000_000, account: { method: "paypal", maskedEmail: "l•••@example.org" } },
    { what: "bank_changed", at: 1_800_000_000_000, account: { method: "iban", last4: "3201" }, contact: "n•••@example.org" },
    { what: "contact_changed", at: 1_800_000_000_000, contact: "n•••@example.org" },
    { what: "contact_changed", at: 1_800_000_000_000, contact: "n•••@example.org", isFirst: true },
    { what: "contact_changed", at: 1_800_000_000_000, contact: null, loginGetsMail: true },
  ];
  const hash = (list: MailInput[]) => createHash("sha256").update(JSON.stringify(list.flatMap((input) => (["de", "en"] as const).flatMap((language) =>
    ["https://studio.example/admin/affiliate", null].map((dashboardUrl) => renderMail(input, { language, name: "Lena <b>&", dashboardUrl })))))).digest("hex");
  // Stand vor dem Umzug. Nur bei gewollten Änderungen an Texten oder Layout neu setzen.
  expect(hash(others)).toBe("dea15b13185a11fe4e57ed06024ffd416aa68d965ca9a7f9d0bdda69a79f11e4");
  expect(hash(inputs)).toBe("668bd51368ca2ee86e39ca045ce9f04c65b453ae8808457fb8da814fae811a6f");
});

test("APP_URL mit Schrägstrich am Ende: der Link bleibt gültig", async () => {
  vi.stubEnv("APP_URL", "https://studio.example//");
  sendMail.mockResolvedValue({});
  const { mail } = await invite("support");
  expect(mail.text).toContain("https://studio.example/admin/signup?token=");
});
