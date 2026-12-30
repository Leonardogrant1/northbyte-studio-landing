// Gemeinsame Gestaltung der E-Mails: Kopf mit Logo, Farben der Marke, Knopf und Fußzeile, hell und dunkel.
// Reine Funktionen ohne Convex- und Node-Importe.

/** Einzeilig, ohne Steuer- und unsichtbare Zeichen. */
export const singleLine = (text: string) => text.replace(/[\s\p{Cc}]+/gu, " ").replace(/\p{Cf}/gu, "").trim();

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Antworten auf automatische E-Mails (Affiliates, Einladungen). Verschickt wird weiter von EMAIL_USER. */
export const REPLY_TO = "info@northbyte.studio";

/** Kennung, unter der das Logo mitgeschickt wird (LOGO in affiliate_statements/mail.ts). */
export const LOGO_CID = "logo@northbyte.studio";
const WEBSITE = "northbyte.studio";

// Farben der Marke wie .admin-theme in apps/web/src/app/globals.css. #021230 ist auch der Hintergrund des Logos.
// Die Klassen gelten nur für den Dunkelmodus und schmale Displays; ohne sie bleibt die helle Fassung mit den Angaben im style.
const STYLES = `
  @media (max-width: 480px) { .outer { padding: 0 !important; } .pad { padding-left: 20px !important; padding-right: 20px !important; } }
  @media (prefers-color-scheme: dark) {
    .page { background-color: #010a1c !important; }
    .card { background-color: #051d47 !important; }
    .title, .amount { color: #ffffff !important; }
    .text { color: #cde1f8 !important; }
    .foot, .foot a { color: #9fb6d3 !important; }
    .line { border-top-color: #1d4070 !important; }
  }`;
const FONT = "font-family: Arial, Helvetica, sans-serif;";

/** Alle Texte müssen einzeilig sein; maskiert wird hier. */
export function mailLayout(mail: {
  language: "de" | "en"; subject: string; heading: string; paragraphs: string[]; amount?: string; footer: string;
  button: { label: string; url: string } | null;
  /** Satz unter dem Knopf, dahinter der Link zum Kopieren. */
  copyLink?: string;
}): string {
  const p = (value: string) =>
    `<p class="text" style="${FONT} color: #33435f; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">${value}</p>`;
  const [greeting, first, ...rest] = mail.paragraphs.map(escapeHtml);
  // Der Betrag steht immer im ersten Absatz nach der Anrede
  const main = mail.amount
    ? first.replace(escapeHtml(mail.amount), (x) => `<strong class="amount" style="color: #021230; font-size: 18px; white-space: nowrap;">${x}</strong>`)
    : first;
  const button = mail.button && `
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 8px 0 8px 0;"><tr>
            <td bgcolor="#80dafe" style="background-color: #80dafe; border-radius: 8px;">
              <a href="${escapeHtml(mail.button.url)}" style="${FONT} display: inline-block; color: #021230; font-size: 16px; font-weight: 700; line-height: 20px; padding: 14px 28px; text-decoration: none;">${escapeHtml(mail.button.label)}</a>
            </td>
          </tr></table>`;
  const copyLink = mail.button && mail.copyLink && `
          <p class="foot" style="${FONT} color: #586a86; font-size: 13px; line-height: 1.5; margin: 24px 0 0 0;">${escapeHtml(mail.copyLink)}<br><a href="${escapeHtml(mail.button.url)}" style="color: #586a86; text-decoration: underline; word-break: break-all;">${escapeHtml(mail.button.url)}</a></p>`;

  return `<!doctype html>
<html lang="${mail.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(mail.subject)}</title>
<style>${STYLES}
</style>
</head>
<body class="page" style="margin: 0; padding: 0; background-color: #eaf2fb;">
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eaf2fb" style="background-color: #eaf2fb;"><tr>
  <td class="outer" align="center" style="padding: 24px 12px;">
    <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
    <table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden;">
      <tr>
        <td class="pad" bgcolor="#021230" style="background-color: #021230; border-bottom: 3px solid #80dafe; padding: 24px 32px;">
          <img src="cid:${LOGO_CID}" width="180" height="57" alt="NorthByte Studio" style="${FONT} display: block; border: 0; width: 180px; height: 57px; color: #ffffff; font-size: 16px; font-weight: 700; line-height: 57px;">
        </td>
      </tr>
      <tr>
        <td class="pad" align="left" style="padding: 32px 32px 24px 32px;">
          <h1 class="title" style="${FONT} color: #021230; font-size: 24px; font-weight: 700; line-height: 1.3; margin: 0 0 20px 0;">${escapeHtml(mail.heading)}</h1>
          ${[greeting, main, ...rest].map(p).join("\n          ")}${button ?? ""}${copyLink || ""}
        </td>
      </tr>
      <tr>
        <td class="pad" align="left" style="padding: 0 32px 28px 32px;">
          <div class="line" style="border-top: 1px solid #d5e1ef; font-size: 0; line-height: 0; margin: 0 0 16px 0;">&nbsp;</div>
          <p class="foot" style="${FONT} color: #586a86; font-size: 13px; line-height: 1.5; margin: 0;">NorthByte Studio &middot; <a href="https://${WEBSITE}" style="color: #586a86; text-decoration: underline;">${WEBSITE}</a><br>${escapeHtml(mail.footer)}</p>
        </td>
      </tr>
    </table>
    <!--[if mso]></td></tr></table><![endif]-->
  </td>
</tr></table>
</body>
</html>`;
}
