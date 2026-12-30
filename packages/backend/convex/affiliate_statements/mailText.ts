// Texte der E-Mails an Affiliates, dazu Betrag und Monat, wie sie auch im Push stehen.
// Reine Funktionen ohne Convex- und Node-Importe. Vollständige Kontodaten kommen hier nie an.

import { isMailAddress } from "../affiliate_billing/email";
import { mailLayout, singleLine } from "../lib/mailLayout";

export { LOGO_CID } from "../lib/mailLayout";

export type Language = "de" | "en";
export type MaskedAccount = { method: "iban"; last4: string } | { method: "paypal"; maskedEmail: string };
type Statement = { number: string; year: number; month: number; grossEurCents: number };

/** contact: neue Kontaktadresse, gekürzt; null: entfernt. loginGetsMail: ohne sie geht die Post an die Login-Adresse. */
type ContactChange = { contact: string | null; loginGetsMail?: boolean };

export type MailInput =
  /** isPaid: das PDF kam erst nach der Zahlung, sie wird dann nicht mehr angekündigt. */
  | ({ what: "issued"; isPaid?: boolean } & Statement)
  | ({ what: "paid"; account?: MaskedAccount } & Statement)
  /** number und Betrag gehören zum stornierten Original. */
  | ({ what: "cancelled"; cancellationNumber: string } & Statement)
  | { what: "data_missing" }
  | ({ what: "bank_changed"; at: number; account: MaskedAccount } & Partial<ContactChange>)
  /** isFirst: beim allerersten Speichern der Abrechnungsdaten eingetragen. */
  | ({ what: "contact_changed"; at: number; isFirst?: boolean } & ContactChange);

type MailOptions = {
  language: Language;
  name?: string;
  /** null ohne Login: dann gibt es keinen Link, Dokumente liegen der E-Mail bei. */
  dashboardUrl: string | null; // Seite des Affiliates, der Knopf führt auf eine ihrer Unterseiten
};

const MONTHS = {
  de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

/** month 1-12 */
export const formatMonth = (year: number, month: number, language: Language) => `${MONTHS[language][month - 1]} ${year}`;

export function formatEur(cents: number, language: Language): string {
  const [whole, fraction] = (Math.abs(cents) / 100).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, language === "de" ? "." : ",");
  const sign = cents < 0 ? "-" : "";
  return language === "de" ? `${sign}${grouped},${fraction} €` : `${sign}€${grouped}.${fraction}`;
}

/** Kontakt-E-Mail, sonst die des Logins; null ohne brauchbare. Nie mehrere Empfänger oder Zeilenumbrüche. */
export function mailAddress(contactEmail: string | undefined, userEmail: string | undefined): string | null {
  return [contactEmail, userEmail].find((address) => address !== undefined && isMailAddress(address)) ?? null;
}

function accountText(account: MaskedAccount, t: Translate): string {
  return account.method === "iban"
    ? t(`Konto mit den Endziffern ${account.last4}`, `account ending in ${account.last4}`)
    : t(`PayPal-Konto ${account.maskedEmail}`, `PayPal account ${account.maskedEmail}`);
}

type Translate = (de: string, en: string) => string;

/** Schluss jeder Warnung: was zu tun ist, wenn die Änderung nicht vom Affiliate kam. */
const ownChange = (t: Translate, hasLogin: boolean, reason: string): string[] => [
  t("Warst du das oder hast du uns darum gebeten? Dann musst du nichts tun.",
    "Did you do this yourself or ask us to? Then there is nothing you need to do."),
  hasLogin
    ? t(`Falls nicht, antworte bitte sofort auf diese E-Mail und ändere dein Passwort, ${reason}.`,
        `If not, please reply to this email right away and change your password, ${reason}.`)
    : t(`Falls nicht, antworte bitte sofort auf diese E-Mail, ${reason}.`, `If not, please reply to this email right away, ${reason}.`),
];

const withoutContact = (t: Translate, loginGetsMail: boolean | undefined) =>
  loginGetsMail
    ? t("E-Mails dazu gehen ab jetzt an die Adresse, mit der du dich anmeldest.", "These emails will go to the address you sign in with from now on.")
    : t("Wir haben jetzt keine Adresse mehr für diese E-Mails.", "We no longer have an address for these emails.");

/** 1. März 2027 bzw. 1 March 2027 */
function berlinDate(ms: number, language: Language): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", year: "numeric", month: "numeric", day: "numeric" })
    .formatToParts(new Date(ms));
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return `${part("day")}${language === "de" ? "." : ""} ${formatMonth(part("year"), part("month"), language)}`;
}

/** Der erste Absatz folgt auf „Hallo …,“ und beginnt im Deutschen deshalb klein. */
type Content = { subject: string; heading: string; paragraphs: string[]; button: { label: string; path: string }; /** im HTML hervorgehoben */ amount?: string };

function content(input: MailInput, language: Language, hasLogin: boolean): Content {
  const t: Translate = (de, en) => (language === "de" ? de : en);
  const documentsButton = { label: t("Dokument ansehen", "View document"), path: "/documents" };
  const settingsButton = { label: t("Einstellungen öffnen", "Open settings"), path: "/settings" };

  switch (input.what) {
    case "issued": {
      const month = formatMonth(input.year, input.month, language);
      const amount = formatEur(input.grossEurCents, language);
      const where = hasLogin
        ? t("Du findest es in deinem Dashboard unter „Dokumente“.", "You can find it in your dashboard under “Documents”.")
        : t("Es hängt an dieser E-Mail.", "It is attached to this email.");
      if (input.isPaid) {
        return {
          subject: t(`Das PDF zu deiner Abrechnung ${input.number}`, `The PDF for your statement ${input.number}`),
          heading: t("Das PDF zu deiner Abrechnung ist da", "The PDF for your statement is ready"),
          paragraphs: [
            t(`das PDF zu deiner Abrechnung ${input.number} für ${month} ist jetzt da. ${where}`,
              `The PDF for your statement ${input.number} for ${month} is now ready. ${where}`),
          ],
          button: documentsButton,
        };
      }
      return {
        subject: t(`Deine Abrechnung ${input.number} für ${month}`, `Your statement ${input.number} for ${month}`),
        heading: t("Deine neue Abrechnung ist da", "Your new statement is ready"),
        amount,
        paragraphs: [
          t(`für ${month} bekommst du ${amount}. Deine Abrechnung hat die Nummer ${input.number}.`,
            `You will receive ${amount} for ${month}. Your statement number is ${input.number}.`),
          hasLogin
            ? t("Das PDF findest du in deinem Dashboard unter „Dokumente“.", "You can find the PDF in your dashboard under “Documents”.")
            : t("Das PDF hängt an dieser E-Mail.", "The PDF is attached to this email."),
          t("Du musst nichts weiter tun. Sobald wir das Geld überwiesen haben, schreiben wir dir noch einmal.",
            "There is nothing else you need to do. We will email you again once we have sent the money."),
        ],
        button: documentsButton,
      };
    }
    case "paid": {
      const month = formatMonth(input.year, input.month, language);
      const amount = formatEur(input.grossEurCents, language);
      const target = input.account ? accountText(input.account, t) : null;
      return {
        subject: t(`Deine Auszahlung für ${month}`, `Your payout for ${month}`),
        heading: t("Dein Geld ist unterwegs", "Your money is on its way"),
        amount,
        paragraphs: [
          t(`wir haben dir ${amount} für ${month} ausgezahlt (Abrechnung ${input.number}).`,
            `We have paid out ${amount} for ${month} (statement ${input.number}).`),
          ...(target ? [t(`Empfänger: ${target}.`, `Sent to: ${target}.`)] : []),
          t("Es kann ein paar Tage dauern, bis das Geld bei dir ankommt.", "It may take a few days for the money to arrive."),
        ],
        button: documentsButton,
      };
    }
    case "cancelled": {
      const month = formatMonth(input.year, input.month, language);
      return {
        subject: t(`Storno deiner Abrechnung ${input.number}`, `Your statement ${input.number} was cancelled`),
        heading: t("Deine Abrechnung wurde storniert", "Your statement was cancelled"),
        paragraphs: [
          t(`wir haben die Abrechnung ${input.number} für ${month} storniert. Sie gilt damit nicht mehr. Das Storno-Dokument hat die Nummer ${input.cancellationNumber}.`,
            `We have cancelled statement ${input.number} for ${month}, so it is no longer valid. The cancellation document has the number ${input.cancellationNumber}.`),
          hasLogin
            ? t("Das PDF dazu findest du in deinem Dashboard unter „Dokumente“.", "You can find the PDF in your dashboard under “Documents”.")
            : t("Das PDF dazu hängt an dieser E-Mail.", "The PDF is attached to this email."),
          t("Falls du eine neue Abrechnung bekommst, schicken wir dir dazu eine eigene E-Mail. Bei Fragen antworte einfach auf diese E-Mail.",
            "If you are getting a new statement, we will send you a separate email about it. If you have any questions, just reply to this email."),
        ],
        button: documentsButton,
      };
    }
    case "data_missing":
      return {
        subject: t("Für deine Auszahlung fehlen noch Daten", "We need a few details before we can pay you"),
        heading: t("Ergänze deine Abrechnungsdaten", "Complete your billing details"),
        paragraphs: [
          t("damit wir dir deine Provision auszahlen können, brauchen wir noch deine vollständigen Abrechnungsdaten.",
            "Before we can pay out your commission, we need your complete billing details."),
          hasLogin
            ? t("Dazu gehören deine Adresse, deine Steuerangaben, dein Konto und deine Zustimmung, dass wir die Abrechnung für dich erstellen. Du trägst alles in deinen Einstellungen ein.",
                "This includes your address, your tax details, your payout account and your consent to us creating the statement for you. You can enter everything in your settings.")
            : t("Antworte einfach auf diese E-Mail, dann klären wir gemeinsam, was noch fehlt.",
                "Just reply to this email and we will sort out what is missing."),
          t("Sobald alles da ist, können wir deine Provision abrechnen.",
            "Once we have everything, we can settle your commission."),
        ],
        button: { ...settingsButton, label: t("Daten ergänzen", "Add your details") },
      };
    case "bank_changed": {
      const date = berlinDate(input.at, language);
      const account = accountText(input.account, t);
      return {
        subject: t("Deine Bankverbindung wurde geändert", "Your payout account was changed"),
        heading: t("Neue Bankverbindung für deine Auszahlungen", "New account for your payouts"),
        paragraphs: [
          t(`am ${date} wurde das Konto geändert, auf das wir deine Provision auszahlen. Neu ist: ${account}.`,
            `On ${date}, the account we pay your commission to was changed. The new one is: ${account}.`),
          ...(input.contact === undefined ? [] : [
            input.contact === null
              ? t(`Gleichzeitig wurde deine Kontaktadresse für Abrechnungen entfernt. ${withoutContact(t, input.loginGetsMail)}`,
                  `Your contact address for statements was removed at the same time. ${withoutContact(t, input.loginGetsMail)}`)
              : t(`Gleichzeitig wurde deine Kontaktadresse für Abrechnungen geändert. Neu ist: ${input.contact}.`,
                  `Your contact address for statements was changed at the same time. The new one is: ${input.contact}.`),
          ]),
          ...ownChange(t, hasLogin, t("damit kein Geld auf ein falsches Konto geht", "so that no money goes to the wrong account")),
        ],
        button: settingsButton,
      };
    }
    case "contact_changed": {
      const date = berlinDate(input.at, language);
      const reason = t("damit deine Abrechnungen nicht an jemand anderen gehen", "so that your statements do not go to someone else");
      if (input.isFirst && input.contact !== null) {
        return {
          subject: t("Kontaktadresse für deine Abrechnungen eingetragen", "Contact address for your statements added"),
          heading: t("Kontaktadresse eingetragen", "Contact address added"),
          paragraphs: [
            t(`am ${date} wurde mit deinen Abrechnungsdaten auch eine Kontaktadresse eingetragen: ${input.contact}. E-Mails zu deinen Abrechnungen gehen ab jetzt dorthin.`,
              `On ${date}, a contact address was added together with your billing details: ${input.contact}. Emails about your statements will go there from now on.`),
            ...ownChange(t, hasLogin, reason),
          ],
          button: settingsButton,
        };
      }
      return {
        subject: t("Deine Kontaktadresse für Abrechnungen wurde geändert", "Your contact address for statements was changed"),
        heading: t("Deine Kontaktadresse wurde geändert", "Your contact address was changed"),
        paragraphs: [
          input.contact === null
            ? t(`am ${date} wurde die Adresse entfernt, an die wir E-Mails zu deinen Abrechnungen schicken. ${withoutContact(t, input.loginGetsMail)}`,
                `On ${date}, the address we send emails about your statements to was removed. ${withoutContact(t, input.loginGetsMail)}`)
            : t(`am ${date} wurde die Adresse geändert, an die wir E-Mails zu deinen Abrechnungen schicken. Neu ist: ${input.contact}.`,
                `On ${date}, the address we send emails about your statements to was changed. The new one is: ${input.contact}.`),
          ...ownChange(t, hasLogin, reason),
        ],
        button: settingsButton,
      };
    }
  }
}

/** Betreff, HTML und Klartext. Alles, was hineinfließt, wird hier einzeilig gemacht und im HTML maskiert. */
export function renderMail(input: MailInput, { language, name, dashboardUrl }: MailOptions): { subject: string; html: string; text: string } {
  const c = content(input, language, dashboardUrl !== null);
  const subject = singleLine(c.subject);
  const paragraphs = c.paragraphs.map(singleLine);
  const person = singleLine(name ?? "").slice(0, 80);
  const greeting = `${language === "de" ? "Hallo" : "Hi"}${person ? ` ${person}` : ""},`;
  const footer = language === "de"
    ? "Du bekommst diese E-Mail, weil du Affiliate bei NorthByte Studio bist."
    : "You are receiving this email because you are a NorthByte Studio affiliate.";

  const button = dashboardUrl ? { label: c.button.label, url: dashboardUrl + c.button.path } : null;
  const text = [greeting, ...paragraphs, ...(button ? [`${button.label}: ${button.url}`] : []), "NorthByte Studio", footer].join("\n\n");

  const html = mailLayout({
    language, subject, heading: singleLine(c.heading), paragraphs: [greeting, ...paragraphs], amount: c.amount, footer,
    button,
  });

  return { subject, html, text };
}
