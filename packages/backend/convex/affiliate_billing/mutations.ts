import { mutation, MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { Id } from "../_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { requireAdmin, requireUser } from "../lib/auth";
import { billingFields, issuerFields } from "../schema";
import { onBillingSaved, withinDailyLimit } from "../affiliate_statements/events";
import { maskedPayout } from "../affiliate_statements/issue";
import { berlinMonth, isBerlinMonthStart } from "../affiliate_statements/period";
import { getBilling, hasDraft, isIssuerUsed, issuerForPayment } from "./queries";
import { BILLING_CHANGED, BillingInput, GERMANY, ISO_COUNTRIES, isValidVatIdFormat, normalizeBilling, validateBilling } from "./validate";

type FieldError = { field: string; message: { de: string; en: string } };

// message für einfache Anzeigen, fields für die Meldung direkt am Feld. Enthält nie die eingegebenen Werte.
function throwIfInvalid(fields: FieldError[]) {
  if (fields.length === 0) return;
  throw new ConvexError({ message: fields.map((f) => f.message.de).join(" "), fields });
}

/** Ablehnung ohne Feldbezug; `message` bleibt für einfache Anzeigen deutsch. */
const refusal = (messages: { de: string; en: string }) => new ConvexError({ message: messages.de, messages, fields: [] });

/** Änderungen an Konto oder Kontaktadresse, die ein Affiliate am Tag selbst speichern kann: jede verschickt Warnungen. */
const MAX_CHANGES_PER_DAY = 5;

/** Vergleichswert für das Konto, auf das ausgezahlt wird; null ohne Konto. */
function payoutKey(input: BillingInput): string | null {
  const { payoutMethod, iban, paypalEmail } = normalizeBilling(input);
  const account = payoutMethod === "iban" ? iban : paypalEmail?.toLowerCase();
  return account ? `${payoutMethod}:${account}` : null;
}

/** Stand (updatedAt), mit dem das Formular geöffnet wurde; null: es gab noch keine Daten. Ohne Angabe keine Prüfung. */
const expectedUpdatedAt = v.optional(v.union(v.number(), v.null()));

/**
 * Zustimmung wird nur eingetragen, wenn es noch keine gibt; eine vorhandene bleibt unverändert. `limited`: MAX_CHANGES_PER_DAY gilt.
 * Liefert den neuen Stand (updatedAt).
 */
async function saveBilling(
  ctx: MutationCtx,
  profileId: Id<"affiliate_profiles">,
  input: BillingInput,
  consent: { by: Id<"users">; note?: string } | null,
  limited: boolean,
  expected: number | null | undefined,
): Promise<number> {
  const existing = await getBilling(ctx, profileId);
  if (expected !== undefined && expected !== (existing?.updatedAt ?? null)) {
    throw refusal(BILLING_CHANGED);
  }
  const billing = normalizeBilling(input);
  throwIfInvalid(validateBilling(billing));

  const now = Date.now();
  const oldAccount = existing && payoutKey(existing);
  const accountChanged = oldAccount !== null && oldAccount !== payoutKey(billing);
  const row = {
    // Entfallene Felder stehen hier als undefined, patch entfernt sie damit aus der Zeile
    ...billing,
    updatedAt: now,
    ...(accountChanged ? { accountChangedAt: now } : {}),
    ...(consent && existing?.consentAt === undefined
      ? { consentAt: now, consentBy: consent.by, consentNote: consent.note }
      : {}),
  };
  if (existing) await ctx.db.patch(existing._id, row);
  else await ctx.db.insert("affiliate_billing", { affiliateId: profileId, ...row });

  const changed = await onBillingSaved(ctx, {
    profileId, isFirst: !existing, oldContact: existing?.contactEmail, newContact: billing.contactEmail,
    account: accountChanged ? maskedPayout(billing) : undefined,
  });
  // Der Fehler macht auch das Speichern und die geplanten Nachrichten rückgängig
  if (changed && existing && limited && !(await withinDailyLimit(ctx, `affiliate_billing:changes:${profileId}`, MAX_CHANGES_PER_DAY))) {
    const field = changed === "contact" ? "contactEmail" : billing.payoutMethod === "iban" ? "iban" : "paypalEmail";
    throwIfInvalid([{
      field,
      message: {
        de: "Heute wurden Konto oder Kontaktadresse schon zu oft geändert. Bitte versuch es morgen noch einmal oder melde dich bei uns.",
        en: "Your account or contact address was changed too many times today. Please try again tomorrow or contact us.",
      },
    }]);
  }

  // Was bisher an fehlenden Daten hing, sofort ausstellen
  if (await hasDraft(ctx, profileId)) {
    await ctx.scheduler.runAfter(0, internal.affiliate_statements.run.issueForAffiliate, { profileId });
  }
  return now;
}

// Eingeloggter Affiliate speichert seine eigenen Daten. Ohne consent bleiben sie unvollständig.
export const saveMine = mutation({
  args: { billing: v.object(billingFields), consent: v.boolean(), expectedUpdatedAt },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const profile = await ctx.db
      .query("affiliate_profiles")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (!profile) throw refusal({ de: "Affiliate-Profil nicht gefunden.", en: "Affiliate profile not found." });
    const consent = args.consent ? { by: user._id } : null;
    return await saveBilling(ctx, profile._id, args.billing, consent, user.type !== "admin", args.expectedUpdatedAt);
  },
});

// Admin-only — Daten eines Profils speichern. Eine anderswo erteilte Zustimmung braucht eine Notiz.
export const saveForProfile = mutation({
  args: {
    profileId: v.id("affiliate_profiles"),
    billing: v.object(billingFields),
    consentNote: v.optional(v.string()),
    expectedUpdatedAt,
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    if (!(await ctx.db.get(args.profileId))) throw new ConvexError("Affiliate-Profil nicht gefunden.");
    const note = args.consentNote?.trim();
    return await saveBilling(ctx, args.profileId, args.billing, note ? { by: admin._id, note } : null, false, args.expectedUpdatedAt);
  },
});

const fieldError = (field: keyof typeof issuerFields, de: string, en: string): FieldError => ({ field, message: { de, en } });

// Admin-only — Aussteller anlegen oder ändern. Sobald ein Dokument ausgestellt ist, geht nur noch ein neuer.
export const saveIssuer = mutation({
  args: { issuerId: v.optional(v.id("billing_issuer")), ...issuerFields },
  handler: async (ctx, { issuerId, ...input }) => {
    await requireAdmin(ctx);

    const existing = issuerId ? await ctx.db.get(issuerId) : null;
    if (issuerId) {
      if (!existing) throw new ConvexError("Aussteller nicht gefunden.");
      if (await isIssuerUsed(ctx, issuerId)) {
        throw new ConvexError("Mit diesem Aussteller gibt es bereits Abrechnungen. Bitte einen neuen Aussteller anlegen.");
      }
    }

    const issuer = {
      name: input.name.trim(),
      street: input.street.trim(),
      zip: input.zip.trim(),
      city: input.city.trim(),
      country: input.country.trim().toUpperCase(),
      taxNumber: input.taxNumber?.trim() || undefined,
      vatId: input.vatId?.replace(/\s+/g, "").toUpperCase() || undefined,
      numberPrefix: input.numberPrefix.trim(),
      validFromMs: input.validFromMs,
    };

    const errors: FieldError[] = [];
    if (!issuer.name) errors.push(fieldError("name", "Name oder Firma fehlt.", "Name or company is missing."));
    if (!issuer.street) errors.push(fieldError("street", "Straße fehlt.", "Street is missing."));
    if (!issuer.zip) errors.push(fieldError("zip", "Postleitzahl fehlt.", "Postal code is missing."));
    if (!issuer.city) errors.push(fieldError("city", "Ort fehlt.", "City is missing."));
    if (!ISO_COUNTRIES.includes(issuer.country)) {
      errors.push(fieldError("country", "Land fehlt oder ist unbekannt.", "Country is missing or unknown."));
    }
    if (issuer.country === GERMANY && !issuer.taxNumber && !issuer.vatId) {
      errors.push(fieldError("taxNumber", "Steuernummer oder USt-IdNr. fehlt.", "Tax number or VAT ID is missing."));
    }
    if (issuer.vatId && !isValidVatIdFormat(issuer.vatId)) {
      errors.push(fieldError("vatId", "Das Format der USt-IdNr. ist ungültig.", "The VAT ID format is invalid."));
    }

    const others = (await ctx.db.query("billing_issuer").collect()).filter((i) => i._id !== issuerId);
    if (!/^[A-Z]{2,5}$/.test(issuer.numberPrefix)) {
      errors.push(fieldError("numberPrefix", "Das Präfix muss aus 2 bis 5 Großbuchstaben bestehen.", "The prefix must be 2 to 5 capital letters."));
    } else if (others.some((i) => i.numberPrefix === issuer.numberPrefix)) {
      errors.push(fieldError("numberPrefix", "Dieses Präfix ist schon vergeben.", "This prefix is already in use."));
    }

    if (!isBerlinMonthStart(issuer.validFromMs)) {
      errors.push(fieldError("validFromMs", "„Gilt ab“ muss ein Monatsanfang sein.", "“Valid from” must be the start of a month."));
    } else if (others.some((i) => i.validFromMs === issuer.validFromMs)) {
      errors.push(fieldError("validFromMs", "Für diesen Monat gibt es schon einen Aussteller.", "There is already an issuer for this month."));
    } else if (
      issuer.validFromMs !== existing?.validFromMs
      && issuerForPayment(others, issuer.validFromMs) !== null
      && (await hasIssuedSince(ctx, issuer.validFromMs))
    ) {
      // Sonst wechselte für schon abgerechnete Monate nachträglich der zuständige Aussteller.
      // Vor dem ersten Aussteller ist nichts abgerechnet: ein noch früherer gilt nur bis zu dessen Beginn.
      errors.push(fieldError("validFromMs", "Ab diesem Monat gibt es bereits Abrechnungen. Bitte einen späteren Monat wählen.", "Statements already exist from this month on. Please choose a later month."));
    }
    throwIfInvalid(errors);

    let savedId = existing?._id;
    if (savedId) await ctx.db.patch(savedId, issuer);
    else savedId = await ctx.db.insert("billing_issuer", issuer);
    await recalculateDrafts(ctx);
    return savedId;
  },
});

/** Vom Aussteller hängen auch Steuerregel und druckbare Zeichen ab, deshalb alle Entwürfe, je Affiliate einmal. */
async function recalculateDrafts(ctx: MutationCtx) {
  const drafts = await ctx.db.query("affiliate_statement").withIndex("by_status", (q) => q.eq("status", "draft")).collect();
  for (const profileId of new Set(drafts.map((d) => d.affiliateId))) {
    await ctx.scheduler.runAfter(0, internal.affiliate_statements.run.issueForAffiliate, { profileId });
  }
}

/** Gibt es ausgestellte Dokumente für den Monat von `ms` oder einen späteren? */
async function hasIssuedSince(ctx: MutationCtx, ms: number): Promise<boolean> {
  const latest = await ctx.db
    .query("affiliate_statement")
    .withIndex("by_period")
    .order("desc")
    .filter((q) => q.neq(q.field("status"), "draft"))
    .first();
  if (!latest) return false;
  const start = berlinMonth(ms);
  return latest.periodYear * 12 + latest.periodMonth >= start.year * 12 + start.month;
}
