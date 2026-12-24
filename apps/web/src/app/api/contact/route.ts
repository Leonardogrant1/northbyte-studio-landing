import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@repo/backend/convex/_generated/api";
import { convexServerSecret } from "@/lib/convex/server-secret";

const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

export async function POST(request: NextRequest) {
  try {
    const { name, email, message, app, type } = await request.json();

    // Validate required fields
    if (!name || !email || !message) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // Support-Anfragen mit App-Bezug landen zusätzlich als Ticket in Convex,
    // damit sie im Admin-Panel auftauchen (vorher nur E-Mail — Tickets über
    // das Webformular waren im Panel unsichtbar). Fehler hier sind non-fatal:
    // die E-Mail unten geht immer raus.
    let ticketNumber: number | null = null;
    let ticketMessageId: string | undefined;
    if (type === "support" && app) {
      try {
        const appDoc = await convex.query(api.apps.queries.getBySlug, { slug: app });
        if (appDoc) {
          const created = await convex.mutation(api.tickets.mutations.create, {
            serverSecret: convexServerSecret(),
            appId: appDoc._id,
            externalUserId: `web:${email}`,
            email,
            title: message.length > 60 ? `${message.slice(0, 57)}…` : message,
            description: `${message}\n\n— via northbyte.studio Support-Formular (Name: ${name})`,
          });
          ticketNumber = created.ticketNumber;
          ticketMessageId = created.messageId;
        }
      } catch (convexError) {
        console.error("Convex ticket creation failed, email-only fallback:", convexError);
      }
    }

    // Create transporter with Gmail SMTP
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });

    // Determine subject based on type and app selection
    const isSupport = type === "support";
    let subject = isSupport ? "New Support Request!" : "New Contact Request!";

    if (app) {
      const appNames: { [key: string]: string } = {
        memolib: "MemoLib",
        keevio: "Keevio",
      };
      const appName = appNames[app] || app;
      subject = isSupport
        ? `Support Request - ${appName}`
        : `New Contact Request - ${appName}`;
    }
    if (ticketNumber !== null) {
      subject += ` [Ticket #${ticketNumber}]`;
    }

    // Send email
    await transporter.sendMail({
      from: email,
      to: process.env.EMAIL_TO,
      replyTo: email,
      messageId: ticketMessageId,
      subject: subject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #333; border-bottom: 2px solid #4F46E5; padding-bottom: 10px;">
            ${isSupport ? "New Support Request" : "New Contact Request"}
          </h2>
          
          <div style="margin: 20px 0;">
            <h4 style="color: #555; margin-bottom: 5px;">Name:</h4>
            <p style="margin: 0; padding: 10px; background-color: #f5f5f5; border-radius: 5px;">
              ${name}
            </p>
          </div>
          
          <div style="margin: 20px 0;">
            <h4 style="color: #555; margin-bottom: 5px;">Email:</h4>
            <p style="margin: 0; padding: 10px; background-color: #f5f5f5; border-radius: 5px;">
              <a href="mailto:${email}" style="color: #4F46E5; text-decoration: none;">
                ${email}
              </a>
            </p>
          </div>
          
          ${app
          ? `
          <div style="margin: 20px 0;">
            <h4 style="color: #555; margin-bottom: 5px;">Interested in App:</h4>
            <p style="margin: 0; padding: 10px; background-color: #f5f5f5; border-radius: 5px;">
              ${app}
            </p>
          </div>
          `
          : ""
        }
          
          <div style="margin: 20px 0;">
            <h4 style="color: #555; margin-bottom: 5px;">Message:</h4>
            <div style="margin: 0; padding: 15px; background-color: #f5f5f5; border-radius: 5px; white-space: pre-wrap;">
              ${message}
            </div>
          </div>
          
          <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; color: #888; font-size: 12px;">
            <p>This message was sent via the ${isSupport ? "support form" : "contact form"} on northbyte.studio.</p>
          </div>
        </div>
      `,
    });

    return NextResponse.json(
      { success: true, message: "Email sent successfully" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error sending email:", error);
    return NextResponse.json(
      { error: "Failed to send email" },
      { status: 500 }
    );
  }
}
