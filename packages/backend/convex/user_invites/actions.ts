"use node";

import { action } from "../_generated/server";
import { v } from "convex/values";
import { api } from "../_generated/api";
import { Id } from "../_generated/dataModel";
import { randomUUID } from "crypto";
import nodemailer from "nodemailer";
import { LOGO } from "../affiliate_statements/mail";
import { REPLY_TO } from "../lib/mailLayout";
import { renderInvite } from "./mailText";

export const createAndSend = action({
  args: {
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("creator"), v.literal("affiliate"), v.literal("support")),
    affiliateCode: v.optional(v.string()),
    commissionType: v.optional(v.union(v.literal("percentage"), v.literal("fixed"))),
    commissionAmount: v.optional(v.number()),
    appIds: v.optional(v.array(v.id("apps"))),
    aiLabVisible: v.optional(v.boolean()),
    commissionOnRenewals: v.optional(v.boolean()),
    language: v.optional(v.union(v.literal("de"), v.literal("en"))),
  },
  handler: async (ctx, args): Promise<{ inviteId: Id<"user_invites">; emailSent: boolean }> => {
    const token = randomUUID();

    // Delegate auth + duplicate check + DB insert to the existing mutation
    const inviteId = (await ctx.runMutation(api.user_invites.mutations.create, {
      email: args.email,
      role: args.role,
      token,
      affiliateCode: args.affiliateCode,
      commissionType: args.commissionType,
      commissionAmount: args.commissionAmount,
      appIds: args.appIds,
      aiLabVisible: args.aiLabVisible,
      commissionOnRenewals: args.commissionOnRenewals,
      language: args.language,
    })) as Id<"user_invites">;

    const emailUser = process.env.EMAIL_USER;
    const emailPass = process.env.EMAIL_PASS;
    const appUrl = (process.env.APP_URL ?? "https://northbyte.studio").replace(/\/+$/, "");

    if (!emailUser || !emailPass) {
      console.error("EMAIL_USER or EMAIL_PASS not set in Convex environment.");
      return { inviteId, emailSent: false };
    }

    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: emailUser,
        pass: emailPass,
      },
    });

    const magicLink = `${appUrl}/admin/signup?token=${token}`;
    const message = renderInvite({ role: args.role, link: magicLink, language: args.language ?? "de" });

    try {
      await transporter.sendMail({
        from: emailUser,
        replyTo: REPLY_TO,
        to: args.email.toLowerCase(),
        ...message,
        attachments: [LOGO],
      });
    } catch (err) {
      console.error("Failed to send invite email:", err);
      return { inviteId, emailSent: false };
    }

    return { inviteId, emailSent: true };
  },
});
