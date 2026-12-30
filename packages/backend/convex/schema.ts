import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// NOTE: Existing users documents without a `type` field must be backfilled
// via the Convex dashboard to `type: "admin"` before deployment.

// Felder von BillingInput (affiliate_billing/validate.ts), genutzt von Tabelle und Mutations-Argumenten
export const billingFields = {
    name: v.string(),
    street: v.string(),
    zip: v.string(),
    city: v.string(),
    country: v.string(), // ISO-2
    taxStatus: v.union(
        v.literal("regular"),
        v.literal("small_business"),
        v.literal("foreign_business"),
        v.literal("private"),
    ),
    taxNumber: v.optional(v.string()),
    vatId: v.optional(v.string()),
    noVatId: v.optional(v.boolean()),
    payoutMethod: v.union(v.literal("iban"), v.literal("paypal")),
    accountHolder: v.optional(v.string()),
    iban: v.optional(v.string()),
    bic: v.optional(v.string()),
    paypalEmail: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
};

// Name, Adresse und Steuerangaben, wie sie auf dem Dokument stehen
const partyFields = {
    name: v.string(),
    street: v.string(),
    zip: v.string(),
    city: v.string(),
    country: v.string(), // ISO-2
    taxNumber: v.optional(v.string()),
    vatId: v.optional(v.string()),
};

export const issuerFields = {
    ...partyFields,
    numberPrefix: v.string(),   // z.B. "GS" → GS-2027-0001
    validFromMs: v.number(),    // Monatsanfang in Berlin
};

// Vom Admin gesperrte Zahlung, z.B. bei Betrug: keine Provision
const blocked = v.optional(v.object({ at: v.number(), by: v.id("users"), reason: v.string() }));
// Wer die letzte Sperre wann aufgehoben hat
const unblocked = v.optional(v.object({ at: v.number(), by: v.id("users") }));

// Gekürzte Bankverbindung, wie sie der Affiliate und das PDF zeigen
const maskedPayout = v.optional(v.union(
    v.object({ method: v.literal("iban"), last4: v.string() }),
    v.object({ method: v.literal("paypal"), maskedEmail: v.string() }),
));

export default defineSchema({
    users: defineTable({
        clerkId: v.string(),
        email: v.optional(v.string()),
        name: v.optional(v.string()),
        lastName: v.optional(v.string()),
        type: v.union(v.literal("admin"), v.literal("creator"), v.literal("affiliate"), v.literal("support")),
        aiLabVisible: v.optional(v.boolean()), // Creator only: undefined/false = AI-Lab ausgeblendet
        createdAt: v.number(),
        updatedAt: v.number(),
    }).index("by_clerk", ["clerkId"]),

    affiliate_profiles: defineTable({
        userId: v.optional(v.id("users")),   // undefined = Standalone-Profil (Pauschal-Deal ohne Login)
        name: v.optional(v.string()),        // Anzeigename für Standalone-Profile; sonst kommt der Name aus users
        affiliateCode: v.string(),
        commissionType: v.union(v.literal("percentage"), v.literal("fixed"), v.literal("flat")),
        commissionAmount: v.number(),        // bei "flat": gezahlter Deal-Betrag (nur Info, keine Provisionsberechnung)
        // true = Provision auch auf Verlängerungen; undefined/false = nur auf die erste Zahlung
        commissionOnRenewals: v.optional(v.boolean()),
        isActive: v.boolean(),
        appIds: v.optional(v.array(v.id("apps"))), // Apps, in denen der Code gilt; undefined/leer = nirgends (strikt)
        // Offener Minusbetrag inkl. USt., wenn der letzte Lauf kein Dokument ergab (Summe ≤ 0)
        openBalanceEurCents: v.optional(v.number()),
        // Ende des Zeitraums (exklusiv), bis zu dem Verkäufe in openBalanceEurCents stecken; steht nur zusammen damit
        openBalanceEndMs: v.optional(v.number()),
    }).index("by_user", ["userId"]),

    // Bank- und Steuerdaten, höchstens eine Zeile pro Profil. Nur über affiliate_billing/* lesen und schreiben.
    affiliate_billing: defineTable({
        affiliateId: v.id("affiliate_profiles"),
        ...billingFields,
        // Zustimmung zum Gutschriftverfahren; einmal erteilt, bleibt sie stehen
        consentAt: v.optional(v.number()),
        consentBy: v.optional(v.id("users")),    // Affiliate selbst oder Admin
        consentNote: v.optional(v.string()),     // nur bei Eintrag durch den Admin
        accountChangedAt: v.optional(v.number()), // letzter Wechsel des Kontos; fehlt, solange es das erste ist
        updatedAt: v.number(),
    }).index("by_affiliate", ["affiliateId"]),

    // Aussteller der Abrechnungen; zuständig ist der mit dem spätesten validFromMs vor der Zahlung
    billing_issuer: defineTable(issuerFields).index("by_valid_from", ["validFromMs"]),

    affiliate_statement: defineTable({
        affiliateId: v.id("affiliate_profiles"),
        issuerId: v.optional(v.id("billing_issuer")), // fehlt nur bei Entwürfen ohne zuständigen Aussteller
        kind: v.union(v.literal("statement"), v.literal("cancellation")),
        // Alles außer "draft" gilt als ausgestellt
        status: v.union(v.literal("draft"), v.literal("pending"), v.literal("paid"), v.literal("cancelled")),
        draftReason: v.optional(v.string()),
        periodYear: v.number(),
        periodMonth: v.number(),                      // 1-12
        number: v.optional(v.string()),
        documentType: v.optional(v.union(v.literal("credit_note"), v.literal("commission_statement"))),
        // Kopien zum Zeitpunkt der Ausstellung
        issuer: v.optional(v.object(partyFields)),
        recipient: v.optional(v.object(partyFields)),
        taxStatus: v.optional(billingFields.taxStatus),
        // Nur gekürzt; das vollständige Konto steht erst beim Bezahlen in paidAccount
        payout: maskedPayout,
        usdCents: v.number(),
        netEurCents: v.number(),
        // rate ist ein Bruch: 0.19 = 19 %
        vat: v.array(v.object({ rate: v.number(), netCents: v.number(), vatCents: v.number() })),
        grossEurCents: v.number(),
        fxRate: v.number(),                           // USD je EUR
        fxDate: v.string(),                           // YYYY-MM-DD
        issuedAt: v.optional(v.number()),
        pdfStorageId: v.optional(v.id("_storage")),
        pdfError: v.optional(v.string()),
        // E-Mails an den Affiliate, die auch nach dem letzten Versuch nicht rausgingen, je Art höchstens eine. Nur für Admins
        mailError: v.optional(v.array(v.object({
            what: v.union(v.literal("issued"), v.literal("paid"), v.literal("cancelled")),
            code: v.string(),                         // MailErrorCode, nie Adresse, Name oder Text des Mailservers
            at: v.optional(v.number()),               // wie im ursprünglichen Auftrag, für dieselbe Message-ID
            failedAt: v.number(),
        }))),
        paidAt: v.optional(v.number()),
        paidMethod: v.optional(v.literal("manual")),
        paidReference: v.optional(v.string()),
        // Beim Bezahlen verwendete Bankverbindung: vollständig nur für Admins, gekürzt für den Affiliate
        paidTo: maskedPayout,
        paidAccount: v.optional(v.object({
            payoutMethod: billingFields.payoutMethod,
            accountHolder: billingFields.accountHolder,
            iban: billingFields.iban,
            bic: billingFields.bic,
            paypalEmail: billingFields.paypalEmail,
        })),
        cancelledAt: v.optional(v.number()),
        // Bei "cancellation": das stornierte Dokument. Ein Storno-Dokument hat selbst immer den Status "cancelled".
        cancels: v.optional(v.id("affiliate_statement")),
        // Jeder Statuswechsel nach dem Ausstellen; by fehlt nur, wenn kein Mensch ihn ausgelöst hat
        statusLog: v.optional(v.array(v.object({
            status: v.union(v.literal("pending"), v.literal("paid"), v.literal("cancelled")),
            at: v.number(),
            by: v.optional(v.id("users")),
            // Nur bei "paid": bleibt hier auch nach „doch nicht bezahlt“ stehen
            reference: v.optional(v.string()),
            account: maskedPayout,
        }))),
        openedAt: v.optional(v.number()),             // vom Affiliate zum ersten Mal geöffnet
        createdAt: v.number(),
    })
        .index("by_affiliate", ["affiliateId"])
        .index("by_status", ["status"])
        .index("by_period", ["periodYear", "periodMonth"])
        .index("by_issuer", ["issuerId"])
        // Verknüpfte Datei finden; ausgestellte Dokumente ohne PDF und ohne Fehler, älteste zuerst
        .index("by_pdf", ["pdfStorageId", "pdfError", "issuedAt"]),

    // Eingefrorene Zeilen. Eine Zahlung kann mehrere gleiche Zeilen haben (siehe computeLines).
    affiliate_statement_item: defineTable({
        statementId: v.id("affiliate_statement"),
        affiliateId: v.id("affiliate_profiles"),
        paymentId: v.union(v.id("affiliate_referral"), v.id("affiliate_renewal")),
        // Felder aus Line (affiliate_statements/calc.ts)
        paymentKey: v.string(),
        kind: v.union(v.literal("sale"), v.literal("refund"), v.literal("reversal"), v.literal("blocked")),
        usdCents: v.number(),
        eurCents: v.number(),
        fxRate: v.number(),
        vatRate: v.number(),
        taxNoteKey: v.string(),
        // Angaben zur Zahlung
        appId: v.id("apps"),
        paidAt: v.number(),
        isRenewal: v.boolean(),
        price: v.number(),                            // USD
        taxPercentage: v.optional(v.number()),
        storeCommissionPercentage: v.optional(v.number()),
        proceedsUsd: v.number(),
        rateType: v.union(v.literal("percentage"), v.literal("fixed")),
        rateAmount: v.number(),
    })
        .index("by_statement", ["statementId"])
        .index("by_payment", ["paymentId"])
        .index("by_affiliate", ["affiliateId"]),

    // Letzte vergebene Nummer pro Präfix und Jahr
    affiliate_statement_counter: defineTable({
        prefix: v.string(),
        year: v.number(),
        value: v.number(),
    }).index("by_prefix_year", ["prefix", "year"]),

    // Letzter fertiger Lauf je Abrechnungsmonat; Anzahl der Abrechnungen dieses Monats, Entwürfe und Fehler des Laufs
    affiliate_statement_run: defineTable({
        periodYear: v.number(),
        periodMonth: v.number(),                      // 1-12
        finishedAt: v.number(),
        issued: v.number(),
        drafts: v.number(),
        failed: v.number(),
    }).index("by_period", ["periodYear", "periodMonth"]),

    creator_application: defineTable({
        name: v.string(),
        email: v.string(),
        phone: v.string(),
        social_accounts: v.optional(v.array(v.string())),
        app_id: v.id("apps"),
        video_link: v.optional(v.string()),
        description: v.optional(v.string()),
        country: v.string(),
        status: v.union(
            v.literal("pending"),
            v.literal("contacted"),
            v.literal("rejected"),
        ),
    }),

    affiliate_referral: defineTable({
        affiliateId: v.id("affiliate_profiles"),
        appId: v.id("apps"),
        appUserId: v.optional(v.string()),
        revenueCatUserId: v.optional(v.string()),
        status: v.union(
            v.literal("pending"),
            v.literal("on_trial"),
            v.literal("converted"),
            v.literal("cancelled"),
            v.literal("refunded"),
        ),
        productId: v.optional(v.string()),
        subscriptionId: v.optional(v.string()),
        price: v.optional(v.number()),
        priceInPurchasedCurrency: v.optional(v.number()),
        currency: v.optional(v.string()),
        priceUsd: v.optional(v.number()),
        countryCode: v.optional(v.string()),
        store: v.optional(v.union(
            v.literal("APP_STORE"),
            v.literal("PLAY_STORE"),
            v.literal("AMAZON"),
            v.literal("STRIPE"),
            v.literal("MAC_APP_STORE"),
            v.literal("PROMOTIONAL"),
        )),
        takehomePercentage: v.optional(v.number()), // e.g. 0.85 — nur nach Store-Gebühr, ohne Steuerabzug; Fallback für alte Zahlungen
        // Geschätzte Anteile am Preis laut RevenueCat, z.B. 0.16 Mehrwertsteuer und 0.126 Store-Gebühr
        taxPercentage: v.optional(v.number()),
        storeCommissionPercentage: v.optional(v.number()),
        // Provisionssatz zum Zeitpunkt der Zahlung; fehlt er, gilt der aktuelle Satz des Profils
        commissionType: v.optional(v.union(v.literal("percentage"), v.literal("fixed"), v.literal("flat"))),
        commissionAmount: v.optional(v.number()),
        // false = Affiliat war bei der Zahlung deaktiviert, die Zahlung bringt keine Provision; fehlt = ja
        commissionable: v.optional(v.boolean()),
        hasConverted: v.optional(v.boolean()),       // true = first payment received, false = refunded
        environment: v.optional(v.union(
            v.literal("PRODUCTION"),
            v.literal("SANDBOX"),
        )),
        trialStartedAt: v.optional(v.number()),
        convertedAt: v.optional(v.number()),
        cancelledAt: v.optional(v.number()),
        uncancelledAt: v.optional(v.number()),
        refundedAt: v.optional(v.number()),
        blocked,
        unblocked,
        createdAt: v.number(),
    })
        .index("by_affiliate", ["affiliateId"])
        .index("by_app", ["appId"])
        .index("by_blocked", ["blocked.at"])
        .index("by_rc_user", ["revenueCatUserId"]),

    // Eine Zeile pro Abo-Verlängerung eines geworbenen Users (die erste Zahlung steht in affiliate_referral).
    // Wird immer gespeichert, damit Rückerstattungen der richtigen Zahlung zugeordnet werden können.
    affiliate_renewal: defineTable({
        referralId: v.id("affiliate_referral"),
        affiliateId: v.id("affiliate_profiles"),
        appId: v.id("apps"),
        transactionId: v.string(),
        // Einstellung des Affiliates zum Zeitpunkt der Zahlung — späteres Umschalten ändert Altes nicht
        commissionable: v.boolean(),
        // Provisionssatz zum Zeitpunkt der Zahlung; fehlt er, gilt der aktuelle Satz des Profils
        commissionType: v.optional(v.union(v.literal("percentage"), v.literal("fixed"), v.literal("flat"))),
        commissionAmount: v.optional(v.number()),
        productId: v.optional(v.string()),
        price: v.number(),                          // USD
        takehomePercentage: v.optional(v.number()),
        taxPercentage: v.optional(v.number()),
        storeCommissionPercentage: v.optional(v.number()),
        environment: v.optional(v.union(
            v.literal("PRODUCTION"),
            v.literal("SANDBOX"),
        )),
        refundedAt: v.optional(v.number()),
        blocked,
        unblocked,
        createdAt: v.number(),
    })
        .index("by_affiliate", ["affiliateId"])
        .index("by_app", ["appId"])
        .index("by_blocked", ["blocked.at"])
        .index("by_referral", ["referralId"])
        .index("by_transaction", ["transactionId"]),

    // Link-Funnel: ein Lead pro (Web-Session, Affiliate, App).
    // viewed        → Landing-Page-Hit über /c/[code]
    // store_clicked → dieselbe Session ging danach Richtung App/Play Store
    // Keine IPs. Keine Verknüpfung zu affiliate_referral — Attribution über
    // den App-Store-Bruch hinweg nur aggregiert (pro Code).
    affiliate_lead: defineTable({
        affiliateId: v.id("affiliate_profiles"),
        appId: v.id("apps"),
        sessionId: v.string(),
        status: v.union(v.literal("viewed"), v.literal("store_clicked")),
        platform: v.optional(v.string()),   // "ios" | "android" | "desktop"
        referer: v.optional(v.string()),
        country: v.optional(v.string()),
        viewCount: v.number(),
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_affiliate", ["affiliateId"])
        .index("by_session", ["sessionId"]),

    user_invites: defineTable({
        email: v.string(),
        role: v.union(v.literal("admin"), v.literal("creator"), v.literal("affiliate"), v.literal("support")),
        invitedBy: v.id("users"),
        createdAt: v.number(),
        usedAt: v.optional(v.number()),
        token: v.optional(v.string()),
        affiliateCode: v.optional(v.string()),
        commissionType: v.optional(v.union(v.literal("percentage"), v.literal("fixed"))),
        commissionAmount: v.optional(v.number()),
        appIds: v.optional(v.array(v.id("apps"))),
        aiLabVisible: v.optional(v.boolean()),
        // Provision auch auf Verlängerungen; fehlt = nur erste Zahlung (wie bisher)
        commissionOnRenewals: v.optional(v.boolean()),
        // Sprache der Einladungsmail; fehlt = Deutsch (ältere Einladungen)
        language: v.optional(v.union(v.literal("de"), v.literal("en"))),
    })
        .index("by_email", ["email"])
        .index("by_token", ["token"]),

    user_app_assignments: defineTable({
        userId: v.id("users"),
        appId: v.id("apps"),
    })
        .index("by_user", ["userId"])
        .index("by_app", ["appId"]),

    user_attachments: defineTable({
        userId: v.id("users"),
        fileName: v.string(),      // Original-Dateiname, z.B. "affiliate-vertrag-signiert.pdf"
        fileKey: v.string(),       // R2-Objekt-Key: user-attachments/{userId}/{timestamp}-{safeName}
        fileUrl: v.string(),       // Public-Download-URL (media.northbyte.studio)
        fileType: v.string(),      // MIME-Type
        fileSize: v.number(),      // Bytes
        uploadedAt: v.number(),
    }).index("by_user", ["userId"]),

    media: defineTable({
        title: v.string(),
        type: v.union(v.literal("video"), v.literal("image")),
        fileUrl: v.string(),
        thumbnailUrl: v.string(),
        appId: v.optional(v.id("apps")),
        avatarId: v.optional(v.id("ai_avatars")),
        gender: v.optional(v.union(
            v.literal("male"),
            v.literal("female"),
            v.literal("diverse")
        )),
        skinTone: v.optional(v.union(
            v.literal("white"),
            v.literal("black"),
            v.literal("light-skin"),
            v.literal("asian"),
            v.literal("indian"),
            v.literal("brown")
        )),
        contentType: v.optional(v.union(v.literal("creator"), v.literal("demo"))),
        language: v.optional(v.string()),
        uploadedBy: v.id("users"),
        createdAt: v.number(),
    })
        .index("by_app", ["appId"])
        .index("by_type", ["type"])
        .index("by_uploader", ["uploadedBy"])
        .index("by_avatar", ["avatarId"]),

    apps: defineTable({
        name: v.string(),
        domain: v.optional(v.string()),
        tagline: v.string(),
        logoStorageId: v.optional(v.id("_storage")),
        thumbnailStorageId: v.optional(v.id("_storage")),
        slug: v.string(),
        description: v.string(),
        status: v.string(),
        revenueCatProjectId: v.optional(v.string()),
        revenueCatApiKeyEncrypted: v.optional(v.string()),
        revenueCatAppStoreId: v.optional(v.string()),
        revenueCatPlayStoreId: v.optional(v.string()),
        postHogProjectId: v.optional(v.string()),
        postHogApiKeyEncrypted: v.optional(v.string()),
        postHogInstallEvent: v.optional(v.string()),
        postHogTrialEvent: v.optional(v.string()),
        termsOfUse: v.optional(v.string()),
        privacyPolicy: v.optional(v.string()),
    })
        .index("by_rc_appstore_id", ["revenueCatAppStoreId"])
        .index("by_rc_playstore_id", ["revenueCatPlayStoreId"]),

    bugs: defineTable({
        appId: v.id("apps"),
        title: v.string(),
        description: v.string(),
        upvotes: v.number(),
        status: v.string(),
    }).index("by_app", ["appId"]),

    features: defineTable({
        appId: v.id("apps"),
        title: v.string(),
        description: v.string(),
        upvotes: v.number(),
        status: v.string(),
    }).index("by_app", ["appId"]),

    bugSubscribers: defineTable({
        email: v.string(),
        bugId: v.id("bugs"),
    })
        .index("by_bug", ["bugId"])
        .index("by_email_bug", ["email", "bugId"]),

    featureSubscribers: defineTable({
        email: v.string(),
        featureId: v.id("features"),
    })
        .index("by_feature", ["featureId"])
        .index("by_email_feature", ["email", "featureId"]),

    ai_avatars: defineTable({
        name: v.string(),
        imageUrl: v.string(),
        description: v.string(),
        gender: v.optional(v.union(v.literal("male"), v.literal("female"), v.literal("diverse"))),
        ethnicity: v.optional(v.union(
            v.literal("white"),
            v.literal("black"),
            v.literal("light-skin"),
            v.literal("asian"),
            v.literal("indian"),
            v.literal("brown")
        )),
        country: v.optional(v.union(v.literal("de"), v.literal("br"), v.literal("us"))),
        language: v.optional(v.string()),
        createdAt: v.number(),
    }),

    social_accounts: defineTable({
        platform: v.union(v.literal("tiktok"), v.literal("instagram"), v.literal("x")),
        isAI: v.boolean(),
        username: v.string(),
        platformId: v.optional(v.string()),
        postizId: v.optional(v.string()),
        timezone: v.optional(v.string()),
        postingTimes: v.optional(v.array(v.string())),
        bio: v.optional(v.string()),
        followers: v.optional(v.number()),
        following: v.optional(v.number()),
        likes: v.optional(v.number()),
        profileImageUrl: v.optional(v.string()),
        assignedTo: v.optional(v.id("users")),
        avatarId: v.optional(v.id("ai_avatars")),
        createdAt: v.number(),
    })
        .index("by_platform", ["platform"])
        .index("by_assigned", ["assignedTo"]),

    kling_tasks: defineTable({
        taskId: v.string(),
        prompt: v.string(),
        imageUrl: v.string(),
        videoUrl: v.string(),
        status: v.union(
            v.literal("submitted"),
            v.literal("processing"),
            v.literal("succeed"),
            v.literal("failed")
        ),
        resultUrl: v.optional(v.string()),
        createdBy: v.id("users"),
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_task", ["taskId"])
        .index("by_creator", ["createdBy"]),

    posts: defineTable({
        title: v.string(),
        platform: v.optional(v.union(v.literal("tiktok"), v.literal("instagram"), v.literal("facebook"), v.literal("youtube"), v.literal("linkedin"), v.literal("x"))),
        description: v.optional(v.string()),
        hashtags: v.optional(v.array(v.string())),
        videoUrl: v.optional(v.string()),
        mediaUrls: v.optional(v.array(v.string())),
        accountId: v.id("social_accounts"),
        status: v.union(v.literal("scheduled"), v.literal("posted"), v.literal("failed"), v.literal("ready_to_post")),
        scheduledAt: v.optional(v.number()),
        releaseUrl: v.optional(v.string()),
        postizPostId: v.optional(v.string()),
        likes: v.optional(v.number()),
        comments: v.optional(v.number()),
        shares: v.optional(v.number()),
        views: v.optional(v.number()),
        reposts: v.optional(v.number()),
        createdBy: v.id("users"),
        createdAt: v.number(),
    })
        .index("by_creator", ["createdBy"])
        .index("by_status", ["status"])
        .index("by_account", ["accountId"]),

    vendors: defineTable({
        name: v.string(),
    }).index("by_name", ["name"]),

    categories: defineTable({
        name: v.string(),
    }).index("by_name", ["name"]),

    expenses: defineTable({
        description: v.string(),
        vendor_invoice_id: v.optional(v.string()),
        vendor_receipt_id: v.optional(v.string()),
        vendor_id: v.id("vendors"),
        category_id: v.id("categories"),
        original_amount: v.number(),
        original_currency: v.string(),
        amount_usd: v.number(),
        tax_amount: v.optional(v.number()),
        date: v.string(),
        urls: v.optional(v.array(v.string())),
    })
        .index("by_vendor", ["vendor_id"])
        .index("by_category", ["category_id"])
        .index("by_vendor_invoice", ["vendor_id", "vendor_invoice_id"])
        .index("by_vendor_receipt", ["vendor_id", "vendor_receipt_id"]),

    // Geräte für Push-Benachrichtigungen der Studio-App
    push_tokens: defineTable({
        userId: v.id("users"),
        token: v.string(),
        platform: v.union(v.literal("ios"), v.literal("android")),
        // Sprache der App auf diesem Gerät; fehlt bei alten App-Versionen, dann Deutsch
        language: v.optional(v.union(v.literal("de"), v.literal("en"))),
        updatedAt: v.number(),
    })
        .index("by_user", ["userId"])
        .index("by_token", ["token"]),

    // Nur Abweichungen: Alles, was nicht in disabled steht, ist an
    notification_settings: defineTable({
        userId: v.id("users"),
        disabled: v.array(v.string()),
    }).index("by_user", ["userId"]),

    notification_throttle: defineTable({
        key: v.string(),
        lastAt: v.number(),
        count: v.optional(v.number()), // nur bei Tageslimits: Anzahl am Tag von lastAt; fehlt = 1
    }).index("by_key", ["key"]),

    ticket_counter: defineTable({
        value: v.number(),
    }),

    tickets: defineTable({
        ticketNumber: v.number(),
        appId: v.id("apps"),
        externalUserId: v.string(),
        email: v.optional(v.string()),
        title: v.string(),
        description: v.string(),
        status: v.union(v.literal("open"), v.literal("closed")),
        waitingOn: v.union(v.literal("support"), v.literal("user")),
        messageId: v.optional(v.string()),
        assets: v.optional(v.array(v.string())),
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_app", ["appId"])
        .index("by_status", ["status"])
        .index("by_number", ["ticketNumber"]),

    ticket_messages: defineTable({
        ticketId: v.id("tickets"),
        authorId: v.optional(v.id("users")),   // set for support/admin replies
        externalAuthorId: v.optional(v.string()),       // set for app-user replies
        body: v.string(),
        assets: v.optional(v.array(v.string())),
        createdAt: v.number(),
    })
        .index("by_ticket", ["ticketId"]),
});
