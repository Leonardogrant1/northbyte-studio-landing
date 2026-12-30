"use node";
// Verschickt eine E-Mail an einen Affiliate. Aufgerufen wird nur über den Scheduler (events.ts):
// ein Fehler hier ändert nie einen Status und erreicht nie die auslösende Mutation.
// Empfänger und Inhalt: mailData.ts, Texte: mailText.ts. Logs enthalten keine Adressen, Namen oder Beträge.
import { ActionCtx, internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import nodemailer from "nodemailer";
import { LoadedMail, mailFields } from "./mailData";
import { LOGO_PNG } from "./mailLogo";
import { LOGO_CID, renderMail } from "./mailText";
import { REPLY_TO } from "../lib/mailLayout";

const MAX_ATTEMPTS = 3;
const RETRY_MS = 10 * 60_000;
const NETWORK_ERRORS = ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ETLS", "ECONNRESET", "ECONNREFUSED"];

/** Antwortet der Mailserver, zählt sein Code: 4xx ist vorübergehend, 5xx endgültig. Sonst helfen neue Versuche nur bei Netzfehlern. */
function isTemporary(e: unknown): boolean {
  const { code, responseCode } = (e ?? {}) as { code?: string; responseCode?: number };
  if (responseCode) return responseCode >= 400 && responseCode < 500;
  return code !== undefined && NETWORK_ERRORS.includes(code);
}

/** Gehört zum HTML und erscheint nicht als Anhang. */
export const LOGO = {
  filename: "logo.png", content: Buffer.from(LOGO_PNG, "base64"), contentType: "image/png", cid: LOGO_CID, contentDisposition: "inline" as const,
};

/** Lädt den Anhang und baut die Nachricht. */
async function compose(ctx: ActionCtx, mail: LoadedMail) {
  const appUrl = (process.env.APP_URL ?? "https://northbyte.studio").replace(/\/+$/, "");
  const content = renderMail(mail.input, {
    language: mail.language, name: mail.name, dashboardUrl: mail.hasLogin ? `${appUrl}/admin/affiliate` : null,
  });
  if (!mail.attachment) return { ...content, attachments: [LOGO] };
  const blob = await ctx.storage.get(mail.attachment.storageId);
  if (!blob) throw new Error("PDF fehlt");
  const attachment = { filename: mail.attachment.filename, content: Buffer.from(await blob.arrayBuffer()), contentType: "application/pdf" };
  return { ...content, attachments: [LOGO, attachment] };
}

/** Kurzer Grund für Admins; der Text des Mailservers kann die Adresse enthalten. */
export type MailErrorCode = "not_configured" | "login_rejected" | "unreachable" | "rejected" | "failed";

function errorCode(e: unknown): MailErrorCode {
  const { code, responseCode } = (e ?? {}) as { code?: string; responseCode?: number };
  if (code === "EAUTH") return "login_rejected";
  if (isTemporary(e)) return "unreachable";
  return responseCode ? "rejected" : "failed";
}

export const send = internalAction({
  args: { ...mailFields, attempt: v.optional(v.number()) },
  handler: async (ctx, { attempt = 1, ...args }): Promise<void> => {
    const { what, profileId, statementId, at } = args;
    const subject = `${what} für ${statementId ?? profileId}`;
    const recipient = typeof args.to === "object" ? "previous" : (args.to ?? "default");
    let error: MailErrorCode | null = null;
    let composed = false;
    try {
      const mail = await ctx.runQuery(internal.affiliate_statements.mailData.load, args);
      if (mail === null) return;
      if (mail === "no_address") {
        console.warn(`[affiliate] E-Mail ${subject} nicht verschickt: keine Adresse`);
        return;
      }
      const emailUser = process.env.EMAIL_USER;
      const emailPass = process.env.EMAIL_PASS;
      if (!emailUser || !emailPass) {
        console.error(`[affiliate] E-Mail ${subject} nicht verschickt: EMAIL_USER oder EMAIL_PASS fehlt`);
        error = "not_configured";
      } else {
        const message = await compose(ctx, mail);
        composed = true;
        const transporter = nodemailer.createTransport({
          host: "smtp.gmail.com",
          port: 465,
          secure: true,
          auth: { user: emailUser, pass: emailPass },
          connectionTimeout: 30_000,
          socketTimeout: 60_000,
        });
        await transporter.sendMail({
          ...message,
          from: emailUser,
          replyTo: REPLY_TO,
          to: { name: "", address: mail.to },
          // Für alle Versuche an denselben Empfänger gleich: ging nur die Antwort des Servers verloren, erkennen Postfächer die Kopie
          messageId: `<affiliate-${what}-${statementId ?? profileId}-${at ?? 0}-${recipient}@northbyte.studio>`,
        });
      }
    } catch (e) {
      // Fehler beim Laden sind meist vorübergehend. Die Meldung selbst kann die Adresse enthalten, deshalb nur der Code.
      const code = (e as { code?: unknown } | null)?.code;
      const retry = (!composed || isTemporary(e)) && attempt < MAX_ATTEMPTS;
      console.error(`[affiliate] E-Mail ${subject}, Versuch ${attempt}: ${typeof code === "string" ? code : "Fehler"}${retry ? "" : ", kein weiterer Versuch"}`);
      if (retry) {
        await ctx.scheduler.runAfter(RETRY_MS, internal.affiliate_statements.mail.send, { ...args, attempt: attempt + 1 });
        return;
      }
      error = errorCode(e);
    }

    // Außerhalb des Versuchs oben: Scheitert nur das Festhalten, darf die E-Mail nicht noch einmal rausgehen
    if (error === null && !statementId) return;
    try {
      await ctx.runMutation(internal.affiliate_statements.events.mailFinished, { what, profileId, statementId, at, code: error });
    } catch (e) {
      console.error(`[affiliate] E-Mail ${subject}: Ergebnis nicht gespeichert: ${e instanceof Error ? e.name : "unbekannter Fehler"}`);
    }
  },
});
