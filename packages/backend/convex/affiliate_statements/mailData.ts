// Datenseite von mail.ts: prüft beim Versand, ob die Nachricht noch stimmt, und lädt Empfänger und Inhalt.
import { internalQuery } from "../_generated/server";
import { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { getBilling, isBillingComplete } from "../affiliate_billing/queries";
import { Language, mailAddress, MailInput } from "./mailText";
import { statementLanguage } from "./render";

const account = v.union(
  v.object({ method: v.literal("iban"), last4: v.string() }),
  v.object({ method: v.literal("paypal"), maskedEmail: v.string() }),
);

/** Eine E-Mail an einen Empfänger. */
export const mailFields = {
  what: v.union(v.literal("issued"), v.literal("paid"), v.literal("cancelled"), v.literal("data_missing"), v.literal("bank_changed"),
    v.literal("contact_changed")),
  profileId: v.id("affiliate_profiles"),
  statementId: v.optional(v.id("affiliate_statement")),
  /** Zeitpunkt des Ereignisses; bei "paid" muss er zur heutigen Zahlung passen. */
  at: v.optional(v.number()),
  /** Fehlt: Kontaktadresse, sonst die des Logins. Als Text nur die vor dem Speichern gültige Kontaktadresse, sie kann beim Versand schon ersetzt sein. */
  to: v.optional(v.union(v.literal("login"), v.literal("contact"), v.object({ previous: v.string() }))),
  // Nur bei "bank_changed" und "contact_changed"
  account: v.optional(account),
  /** Neue Kontaktadresse, gekürzt; null: entfernt. */
  contact: v.optional(v.union(v.string(), v.null())),
  isFirst: v.optional(v.boolean()),
};

export type LoadedMail = {
  to: string;
  language: Language;
  name?: string;
  hasLogin: boolean;
  input: MailInput;
  attachment?: { filename: string; storageId: Id<"_storage"> };
};

/** null, wenn es nichts (mehr) zu schicken gibt. "no_address": der Affiliate ist per E-Mail nicht erreichbar. */
export const load = internalQuery({
  args: mailFields,
  handler: async (ctx, { what, profileId, statementId, at, to, account, contact, isFirst }): Promise<LoadedMail | "no_address" | null> => {
    const profile = await ctx.db.get(profileId);
    if (!profile) return null;
    const user = profile.userId ? await ctx.db.get(profile.userId) : null;
    const billing = await getBilling(ctx, profileId);
    const loginGetsMail = mailAddress(undefined, user?.email) !== null;
    const statement = statementId ? await ctx.db.get(statementId) : null;

    let input: MailInput;
    let storageId: Id<"_storage"> | undefined;
    if (what === "data_missing") {
      if (isBillingComplete(billing)) return null;
      input = { what };
    } else if (what === "bank_changed") {
      if (!account || at === undefined) return null;
      input = { what, at, account, contact, loginGetsMail };
    } else if (what === "contact_changed") {
      if (contact === undefined || at === undefined) return null;
      input = { what, at, contact, loginGetsMail, isFirst };
    } else {
      if (!statement?.number || statement.affiliateId !== profileId) return null;
      const original = what === "cancelled" ? statement.cancels && (await ctx.db.get(statement.cancels)) : statement;
      if (!original?.number) return null;
      const doc = {
        number: original.number, year: original.periodYear, month: original.periodMonth, grossEurCents: original.grossEurCents,
      };
      if (what === "issued") {
        if (statement.kind !== "statement" || statement.status === "cancelled" || !statement.pdfStorageId) return null;
        input = { what, ...doc, isPaid: statement.status === "paid" };
        storageId = statement.pdfStorageId;
      } else if (what === "cancelled") {
        if (!statement.pdfStorageId) return null;
        input = { what, ...doc, cancellationNumber: statement.number };
        storageId = statement.pdfStorageId;
      } else {
        // Zurückgesetzt oder inzwischen erneut bezahlt: dafür gibt es eine eigene E-Mail
        if (statement.status !== "paid" || statement.paidAt !== at) return null;
        input = { what, ...doc, account: statement.paidTo };
      }
    }

    const address = typeof to === "object"
      ? mailAddress(to.previous, undefined)
      : mailAddress(to === "login" ? undefined : billing?.contactEmail, to === "contact" ? undefined : user?.email);
    if (!address) return "no_address";
    // Wie das PDF nach dem Land auf dem Dokument; ohne Abrechnungsdaten zählt die Sprache der App
    const country = statement?.recipient?.country ?? billing?.country;
    const device = country || !user
      ? null
      : await ctx.db.query("push_tokens").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").first();
    return {
      to: address,
      language: country ? statementLanguage(country) : (device?.language ?? "de"),
      name: user ? user.name : profile.name,
      hasLogin: user !== null,
      input,
      attachment: !user && storageId ? { filename: `${statement!.number}.pdf`, storageId } : undefined,
    };
  },
});
