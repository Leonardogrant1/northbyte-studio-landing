// Text der Einladungsmail, für alle Rollen. Reine Funktion ohne Convex- und Node-Importe.
import { mailLayout } from "../lib/mailLayout";

/** Namen der Rollen, in beiden Sprachen gleich. */
export const ROLES = { admin: "Admin", creator: "Creator", affiliate: "Affiliate", support: "Support" };

/** Betreff, HTML und Klartext. Außer dem Link steht nichts darin, was von außen kommt. */
export function renderInvite({ role, link, language }: { role: keyof typeof ROLES; link: string; language: "de" | "en" }) {
  const t = (de: string, en: string) => (language === "de" ? de : en);
  const subject = t("Du wurdest zu NorthByte Studio eingeladen", "You have been invited to NorthByte Studio");
  const heading = t("Du wurdest eingeladen", "You have been invited");
  const paragraphs = [
    t(`Du hast eine Einladung für das NorthByte Studio Dashboard erhalten. Deine zugewiesene Rolle ist ${ROLES[role]}.`,
      `You have received an invitation to the NorthByte Studio dashboard. Your assigned role is ${ROLES[role]}.`),
    t("Klicke auf den Button unten, um dein Konto zu erstellen. Der Link ist einmalig verwendbar.",
      "Click the button below to create your account. The link can only be used once."),
  ];
  const button = { label: t("Konto erstellen", "Create account"), url: link };
  const copyLink = t("Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser:", "If the button does not work, copy this link into your browser:");
  const footer = t(
    "Du erhältst diese E-Mail, weil ein Admin dich in das NorthByte Studio Dashboard eingeladen hat. Falls du diese Einladung nicht erwartet hast, kannst du diese E-Mail ignorieren.",
    "You are receiving this email because an admin invited you to the NorthByte Studio dashboard. If you were not expecting this invitation, you can ignore this email.",
  );
  // Im Klartext gibt es keinen Knopf, deshalb ein anderer Satz
  const plain = [
    paragraphs[0],
    t("Öffne den Link unten, um dein Konto zu erstellen. Der Link ist einmalig verwendbar.", "Open the link below to create your account. The link can only be used once."),
    `${button.label}: ${link}`, "NorthByte Studio", footer,
  ];
  return { subject, html: mailLayout({ language, subject, heading, paragraphs, button, copyLink, footer }), text: plain.join("\n\n") };
}
