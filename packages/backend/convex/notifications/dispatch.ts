import { internalAction, internalMutation, MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { v, Infer } from "convex/values";
import { Doc, Id } from "../_generated/dataModel";
import { commissionForPayment } from "../affiliate_profiles/stats";
import { formatEur, formatMonth } from "../affiliate_statements/mailText";
import { kindsForRole, NotificationKind } from "./kinds";

/**
 * Zentrale Stelle für alle Pushes. Mutationen melden nur, was passiert ist:
 *   await ctx.scheduler.runAfter(0, internal.notifications.dispatch.notify, { event: … })
 * Hier wird entschieden, wer es bekommt und was drinsteht. Fehler betreffen nie die auslösende Mutation.
 */
const eventValidator = v.union(
  v.object({ type: v.literal("new_bug"), bugId: v.id("bugs"), actorId: v.optional(v.id("users")) }),
  v.object({ type: v.literal("new_feature"), featureId: v.id("features"), actorId: v.optional(v.id("users")) }),
  v.object({ type: v.literal("new_ticket"), ticketId: v.id("tickets") }),
  v.object({ type: v.literal("ticket_reply"), ticketId: v.id("tickets") }),
  v.object({
    type: v.union(v.literal("affiliate_payment"), v.literal("affiliate_refund")),
    payment: v.union(v.id("affiliate_referral"), v.id("affiliate_renewal")),
    isRenewal: v.boolean(),
  }),
  v.object({ type: v.literal("affiliate_trial"), referralId: v.id("affiliate_referral") }),
  // Gemeldet nur aus affiliate_statements/events.ts, dort steht auch, wie oft
  v.object({
    type: v.literal("affiliate_statement"),
    what: v.union(
      v.literal("issued"), v.literal("paid"), v.literal("cancelled"), v.literal("data_missing"), v.literal("bank_changed"),
      v.literal("run_done"), v.literal("run_failed"), v.literal("pdf_failed"), v.literal("mail_failed"),
    ),
    profileId: v.optional(v.id("affiliate_profiles")),
    statementId: v.optional(v.id("affiliate_statement")),
    // Ergebnis des Laufs; fehlt es bei "run_failed", war der Kurs nicht abrufbar
    summary: v.optional(v.object({ issued: v.number(), drafts: v.number(), failed: v.number(), grossEurCents: v.number() })),
  }),
);
export type NotificationEvent = Infer<typeof eventValidator>;

const messageValidator = v.object({
  to: v.string(),
  title: v.string(),
  body: v.string(),
  data: v.object({ url: v.string() }),
});
type Message = Infer<typeof messageValidator>;

const THROTTLE_MS = 60_000;

/** Text in der Sprache des jeweiligen Geräts. */
type Translate = (de: string, en: string) => string;
const formatUsd = (amount: number, t: Translate) =>
  t(`${amount.toFixed(2).replace(".", ",")} $`, `$${amount.toFixed(2)}`);
const shorten = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}…` : text);

export const notify = internalMutation({
  args: { event: eventValidator },
  handler: async (ctx, { event }) => {
    const messages = await buildMessages(ctx, event);
    if (messages.length > 0) {
      await ctx.scheduler.runAfter(0, internal.notifications.dispatch.send, { messages });
    }
  },
});

async function buildMessages(ctx: MutationCtx, event: NotificationEvent): Promise<Message[]> {
  switch (event.type) {
    case "new_bug":
    case "new_feature": {
      const isBug = event.type === "new_bug";
      const item = event.type === "new_bug" ? await ctx.db.get(event.bugId) : await ctx.db.get(event.featureId);
      if (!item) return [];
      // Öffentlich anlegbar: höchstens ein Push pro App und Minute
      if (await isThrottled(ctx, `${event.type}:${item.appId}`)) return [];
      const appName = await getAppName(ctx, item.appId);
      const admins = (await usersOfType(ctx, "admin")).filter((u) => u._id !== event.actorId);
      return await toUsers(ctx, event.type, admins, {
        text: (t) => ({
          title: `${isBug ? t("🐞 Neuer Bug", "🐞 New bug") : t("💡 Neuer Feature-Wunsch", "💡 New feature request")} · ${appName}`,
          body: shorten(item.title),
        }),
        data: { url: isBug ? `/bug/${item._id}` : `/feature/${item._id}` },
      });
    }

    case "new_ticket":
    case "ticket_reply": {
      const ticket = await ctx.db.get(event.ticketId);
      if (!ticket) return [];
      const appName = await getAppName(ctx, ticket.appId);
      const assignments = await ctx.db
        .query("user_app_assignments")
        .withIndex("by_app", (q) => q.eq("appId", ticket.appId))
        .collect();
      const assigned = await Promise.all(assignments.map((a) => ctx.db.get(a.userId)));
      const support = assigned.filter((u): u is Doc<"users"> => u?.type === "support");
      return await toUsers(ctx, event.type, [...(await usersOfType(ctx, "admin")), ...support], {
        text: (t) => ({
          title: `${
            event.type === "new_ticket"
              ? t("🎫 Neues Ticket", "🎫 New ticket")
              : t(`💬 Antwort auf Ticket #${ticket.ticketNumber}`, `💬 Reply to ticket #${ticket.ticketNumber}`)
          } · ${appName}`,
          body: shorten(ticket.title),
        }),
        data: { url: `/ticket/${ticket._id}` },
      });
    }

    case "affiliate_payment":
    case "affiliate_refund": {
      const payment = await ctx.db.get(event.payment);
      if (!payment || isSilentSandbox(payment.environment)) return [];
      // Verlängerungen ohne Provision (auch deaktivierte Affiliates) melden wir nicht;
      // Erstzahlungen erfahren die Admins weiterhin
      if (event.isRenewal && "commissionable" in payment && !payment.commissionable) return [];
      const profile = await ctx.db.get(payment.affiliateId);
      if (!profile) return [];

      const commission = commissionForPayment(profile, payment);
      const appName = await getAppName(ctx, payment.appId);
      const affiliate = profile.userId ? await ctx.db.get(profile.userId) : null;
      const data = { url: "/" };

      if (event.type === "affiliate_refund") {
        if (!affiliate || commission <= 0) return [];
        return await toUsers(ctx, event.type, [affiliate], {
          text: (t) => ({
            title: t("Zahlung erstattet", "Payment refunded"),
            body: t(
              `Ein Kunde von ${appName} hat sein Geld zurückbekommen. ${formatUsd(commission, t)} Provision entfallen.`,
              `A ${appName} customer got their money back. ${formatUsd(commission, t)} commission was removed.`,
            ),
          }),
          data,
        });
      }

      // Deaktiviert oder gesperrt: der Affiliate bekommt dafür nichts und erfährt davon auch nichts
      const earner = payment.commissionable !== false && !payment.blocked ? affiliate : null;
      const own = earner
        ? await toUsers(ctx, event.type, [earner], {
            text: (t) =>
              commission > 0
                ? {
                    title: t(`💸 ${formatUsd(commission, t)} verdient!`, `💸 You earned ${formatUsd(commission, t)}!`),
                    body: event.isRenewal
                      ? t(`Ein Kunde hat sein ${appName}-Abo verlängert.`, `A customer renewed their ${appName} subscription.`)
                      : t(
                          `Neuer zahlender Kunde für ${appName} über deinen Code.`,
                          `New paying customer for ${appName} through your code.`,
                        ),
                  }
                : {
                    title: t("🎉 Neuer Verkauf!", "🎉 New sale!"),
                    body: t(`Jemand hat ${appName} über deinen Code gekauft.`, `Someone bought ${appName} through your code.`),
                  },
            data,
          })
        : [];
      const admins = await toUsers(
        ctx,
        event.type,
        (await usersOfType(ctx, "admin")).filter((u) => u._id !== earner?._id),
        {
          text: (t) => ({
            title: `💸 ${formatUsd(payment.price ?? 0, t)} · ${appName}`,
            body: `${event.isRenewal ? t("Verlängerung", "Renewal") : t("Neuer Kunde", "New customer")} ${t("über", "via")} ${profile.affiliateCode}${commission > 0 ? `, ${t("Provision", "commission")} ${formatUsd(commission, t)}` : ""}`,
          }),
          data: { url: "/affiliates" },
        },
      );
      return [...own, ...admins];
    }

    case "affiliate_trial": {
      const referral = await ctx.db.get(event.referralId);
      if (!referral || isSilentSandbox(referral.environment)) return [];
      const profile = await ctx.db.get(referral.affiliateId);
      // Bringt keine Provision, wie bei den Zahlungen
      if (!profile?.isActive || referral.blocked) return [];
      const affiliate = profile.userId ? await ctx.db.get(profile.userId) : null;
      if (!affiliate) return [];
      const appName = await getAppName(ctx, referral.appId);
      return await toUsers(ctx, event.type, [affiliate], {
        text: (t) => ({
          title: t("👀 Neue Testphase", "👀 New trial"),
          body: t(`Jemand testet ${appName} über deinen Code.`, `Someone is trying ${appName} through your code.`),
        }),
        data: { url: "/" },
      });
    }

    case "affiliate_statement":
      return await statementMessages(ctx, event);
  }
}

// Ziele in der App. Ältere Versionen kennen /payout, /billing und /payments nicht und öffnen sich dann nur (OpenFromNotification in _layout.tsx).
const BILLING_URL = "/billing";
const payoutUrl = (statementId: Id<"affiliate_statement">) => `/payout/${statementId}`;
const ADMIN_URL = "/payments";

async function statementMessages(
  ctx: MutationCtx,
  { what, profileId, statementId, summary }: Extract<NotificationEvent, { type: "affiliate_statement" }>,
): Promise<Message[]> {
  const statement = statementId ? await ctx.db.get(statementId) : null;
  const profile = profileId ? await ctx.db.get(profileId) : null;
  const affiliate = profile?.userId ? await ctx.db.get(profile.userId) : null;
  type Text = (t: Translate) => { title: string; body: string };
  const toAffiliate = async (url: string, text: Text) =>
    affiliate ? await toUsers(ctx, "affiliate_statement", [affiliate], { text, data: { url } }) : [];
  // Ein Affiliate, der selbst Admin ist, bekommt nur seine eigene Nachricht
  const toAdmins = async (text: Text) =>
    await toUsers(ctx, "affiliate_statement", (await usersOfType(ctx, "admin")).filter((u) => u._id !== affiliate?._id), { text, data: { url: ADMIN_URL } });
  const eur = (cents: number, t: Translate) => t(formatEur(cents, "de"), formatEur(cents, "en"));
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  switch (what) {
    case "issued":
    case "paid": {
      // Inzwischen storniert oder zurückgesetzt
      if (!statement || (what === "paid" ? statement.status !== "paid" : statement.status === "cancelled")) return [];
      const { periodYear, periodMonth, grossEurCents } = statement;
      const month = (t: Translate) => t(formatMonth(periodYear, periodMonth, "de"), formatMonth(periodYear, periodMonth, "en"));
      return await toAffiliate(payoutUrl(statement._id), (t) =>
        what === "paid"
          ? {
              title: t(`💸 ${eur(grossEurCents, t)} ausgezahlt`, `💸 ${eur(grossEurCents, t)} paid out`),
              body: t(`Deine Provision für ${month(t)} ist unterwegs.`, `Your commission for ${month(t)} is on its way.`),
            }
          : statement.status === "paid" // das PDF kam erst nach der Zahlung
            ? {
                title: t("PDF zur Abrechnung ist da", "Your statement PDF is ready"),
                body: t(`Das PDF zu deiner Abrechnung für ${month(t)} ist jetzt da.`, `The PDF for your ${month(t)} statement is now ready.`),
              }
            : { title: t("Neue Abrechnung", "New statement"), body: `${month(t)}: ${eur(grossEurCents, t)}` });
    }

    case "cancelled": {
      const original = statement?.cancels && (await ctx.db.get(statement.cancels));
      if (!original) return [];
      // Das Storno-Dokument, es nennt die Nummer des Originals
      return await toAffiliate(payoutUrl(statement._id), (t) => ({
        title: t("Abrechnung storniert", "Statement cancelled"),
        body: t(`Die Abrechnung ${original.number} gilt nicht mehr.`, `Statement ${original.number} is no longer valid.`),
      }));
    }

    case "data_missing":
      return await toAffiliate(BILLING_URL, (t) => ({
        title: t("Abrechnungsdaten fehlen", "Billing details missing"),
        body: t("Ergänze sie, damit wir dich auszahlen können.", "Add them so we can pay you."),
      }));

    case "bank_changed": {
      if (!profile) return [];
      const own = await toAffiliate(BILLING_URL, (t) => ({
        title: t("Bankverbindung geändert", "Payout account changed"),
        body: t("Warst du das nicht? Dann melde dich sofort bei uns.", "Wasn't you? Contact us right away."),
      }));
      const pending = await ctx.db
        .query("affiliate_statement")
        .withIndex("by_affiliate", (q) => q.eq("affiliateId", profile._id))
        .filter((q) => q.eq(q.field("status"), "pending"))
        .first();
      if (!pending) return own;
      const name = affiliate?.name ?? profile.name ?? profile.affiliateCode;
      const admins = await toAdmins((t) => ({
        title: `${t("Bankverbindung geändert", "Payout account changed")} · ${name}`,
        body: t("Es gibt eine offene Abrechnung. Prüf das Konto vor dem Überweisen.", "There is an open statement. Check the account before you pay."),
      }));
      return [...own, ...admins];
    }

    case "run_done": {
      if (!summary) return [];
      const { issued, drafts, failed, grossEurCents } = summary;
      return await toAdmins((t) => ({
        title: failed > 0
          ? t("Abrechnungslauf mit Fehlern beendet", "Statement run finished with errors")
          : t("Abrechnungslauf fertig", "Statement run finished"),
        body: t(
          `${count(issued, "Abrechnung", "Abrechnungen")}, ${eur(grossEurCents, t)}. ${count(drafts, "Entwurf", "Entwürfe")}, ${failed} fehlgeschlagen.${failed > 0 ? " Den Grund findest du in den Convex-Logs." : ""}`,
          `${count(issued, "statement", "statements")}, ${eur(grossEurCents, t)}. ${count(drafts, "draft", "drafts")}, ${failed} failed.${failed > 0 ? " See the Convex logs for the reason." : ""}`,
        ),
      }));
    }

    case "run_failed":
      return await toAdmins((t) =>
        summary
          ? {
              title: t("Abrechnung fehlgeschlagen", "Statements failed"),
              body: t(
                `${count(summary.failed, "Affiliate konnte", "Affiliates konnten")} nicht abgerechnet werden. Den Grund findest du in den Convex-Logs.`,
                `${count(summary.failed, "affiliate", "affiliates")} could not be processed. See the Convex logs for the reason.`,
              ),
            }
          : {
              title: t("Abrechnungslauf verschoben", "Statement run delayed"),
              body: t(
                "Der EZB-Wechselkurs ist nicht abrufbar. Wir versuchen es jede Stunde erneut.",
                "The ECB exchange rate is unavailable. We'll retry every hour.",
              ),
            });

    case "pdf_failed":
      if (!statement || statement.pdfStorageId) return [];
      return await toAdmins((t) => ({
        title: `${t("PDF fehlgeschlagen", "PDF failed")} · ${statement.number}`,
        body: t("Das PDF konnte nicht erstellt werden. Der Affiliate wurde nicht benachrichtigt.", "The PDF could not be created. The affiliate has not been notified."),
      }));

    case "mail_failed": {
      if (!profile) return [];
      const name = affiliate?.name ?? profile.name ?? profile.affiliateCode;
      // An alle Admins, auch wenn es die eigene E-Mail ist
      return await toUsers(ctx, "affiliate_statement", await usersOfType(ctx, "admin"), {
        text: (t) => ({
          title: `${t("E-Mail nicht verschickt", "Email not sent")} · ${name}`,
          body: `${
            statement
              ? t("Du kannst sie auf der Seite „Payments“ erneut senden.", "You can send it again on the Payments page.")
              : t("Es ging um fehlende oder geänderte Abrechnungsdaten. Sag am besten selbst Bescheid.", "It was about missing or changed billing details. Best let them know yourself.")
          } ${t("Es können weitere E-Mails betroffen sein.", "Other emails may be affected too.")}`,
        }),
        data: { url: ADMIN_URL },
      });
    }
  }
}

/** Testkäufe lösen nur dort Pushes aus, wo es ausdrücklich eingeschaltet ist (Dev). */
function isSilentSandbox(environment: string | undefined) {
  return environment === "SANDBOX" && process.env.PUSH_SANDBOX_EVENTS !== "true";
}

async function isThrottled(ctx: MutationCtx, key: string) {
  const now = Date.now();
  const row = await ctx.db
    .query("notification_throttle")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (row && now - row.lastAt < THROTTLE_MS) return true;
  if (row) await ctx.db.patch(row._id, { lastAt: now });
  else await ctx.db.insert("notification_throttle", { key, lastAt: now });
  return false;
}

async function getAppName(ctx: MutationCtx, appId: Id<"apps">) {
  return (await ctx.db.get(appId))?.name ?? "Unbekannte App";
}

async function usersOfType(ctx: MutationCtx, type: Doc<"users">["type"]) {
  return (await ctx.db.query("users").collect()).filter((u) => u.type === type);
}

/** Eine Nachricht an alle Geräte der User, die diese Art bekommen dürfen und nicht abgeschaltet haben. */
async function toUsers(
  ctx: MutationCtx,
  kind: NotificationKind,
  users: Doc<"users">[],
  message: { text: (t: Translate) => { title: string; body: string }; data: Message["data"] },
): Promise<Message[]> {
  const result: Message[] = [];
  for (const user of users) {
    if (!kindsForRole(user.type).includes(kind)) continue;
    const settings = await ctx.db
      .query("notification_settings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (settings?.disabled.includes(kind)) continue;
    const tokens = await ctx.db
      .query("push_tokens")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    for (const { token, language = "de" } of tokens) {
      const text = message.text((de, en) => (language === "de" ? de : en));
      result.push({ to: token, ...text, data: message.data });
    }
  }
  return result;
}

// ── Versand über den Expo Push Service ───────────────────────────────────

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push";
const RECEIPT_DELAY_MS = 15 * 60_000;

type ExpoResult = { status: "ok" | "error"; id?: string; message?: string; details?: { error?: string } };

async function postToExpo(path: string, body: unknown) {
  const res = await fetch(`${EXPO_PUSH_URL}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Expo Push ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).data;
}

export const send = internalAction({
  args: { messages: v.array(messageValidator) },
  handler: async (ctx, { messages }) => {
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const results: ExpoResult[] = await postToExpo(
        "send",
        chunk.map((m) => ({ ...m, sound: "default", channelId: "default", priority: "high" })),
      );
      const invalid: string[] = [];
      const pending: { id: string; token: string }[] = [];
      results.forEach((result, index) => {
        const token = chunk[index].to;
        if (result.status === "ok" && result.id) pending.push({ id: result.id, token });
        else if (result.details?.error === "DeviceNotRegistered") invalid.push(token);
        else console.error("[push] abgelehnt:", result.details?.error ?? result.message);
      });
      if (invalid.length > 0) await ctx.runMutation(internal.notifications.dispatch.removeTokens, { tokens: invalid });
      if (pending.length > 0) {
        await ctx.scheduler.runAfter(RECEIPT_DELAY_MS, internal.notifications.dispatch.checkReceipts, { pending });
      }
    }
  },
});

/** Ob Apple/Google zugestellt haben, weiß Expo erst später. Abgemeldete Geräte fliegen raus. */
export const checkReceipts = internalAction({
  args: { pending: v.array(v.object({ id: v.string(), token: v.string() })) },
  handler: async (ctx, { pending }) => {
    const receipts: Record<string, ExpoResult> = await postToExpo("getReceipts", { ids: pending.map((p) => p.id) });
    const invalid: string[] = [];
    for (const { id, token } of pending) {
      const receipt = receipts[id];
      if (!receipt || receipt.status === "ok") continue;
      if (receipt.details?.error === "DeviceNotRegistered") invalid.push(token);
      else console.error("[push] nicht zugestellt:", receipt.details?.error ?? receipt.message);
    }
    if (invalid.length > 0) await ctx.runMutation(internal.notifications.dispatch.removeTokens, { tokens: invalid });
  },
});

export const removeTokens = internalMutation({
  args: { tokens: v.array(v.string()) },
  handler: async (ctx, { tokens }) => {
    for (const token of tokens) {
      const row = await ctx.db
        .query("push_tokens")
        .withIndex("by_token", (q) => q.eq("token", token))
        .first();
      if (row) await ctx.db.delete(row._id);
    }
  },
});
