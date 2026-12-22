import { NextRequest, NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@repo/backend/convex/_generated/api";
import { Id } from "@repo/backend/convex/_generated/dataModel";
import { auth } from "@clerk/nextjs/server";
import { encrypt } from "@/lib/encryption";

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ appId: string }> }
) {
    const { userId, getToken } = await auth();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    const token = await getToken({ template: "convex" });
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

    // apps.mutations.update ist Admin-only — mit dem Clerk-Token des Aufrufers.
    const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
    convex.setAuth(token);

    const { appId } = await params;
    const body = await request.json();
    const {
        revenueCatProjectId,
        revenueCatApiKey,
        revenueCatAppStoreId,
        revenueCatPlayStoreId,
        postHogProjectId,
        postHogApiKey,
        postHogInstallEvent,
        postHogTrialEvent,
    } = body;

    const updates: Record<string, string> = {};

    if (revenueCatProjectId !== undefined)  updates.revenueCatProjectId  = revenueCatProjectId;
    if (revenueCatApiKey)                   updates.revenueCatApiKeyEncrypted = encrypt(revenueCatApiKey);
    if (revenueCatAppStoreId !== undefined) updates.revenueCatAppStoreId  = revenueCatAppStoreId;
    if (revenueCatPlayStoreId !== undefined) updates.revenueCatPlayStoreId = revenueCatPlayStoreId;
    if (postHogProjectId !== undefined) updates.postHogProjectId = postHogProjectId;
    if (postHogApiKey)       updates.postHogApiKeyEncrypted = encrypt(postHogApiKey);
    if (postHogInstallEvent !== undefined) updates.postHogInstallEvent = postHogInstallEvent;
    if (postHogTrialEvent !== undefined)   updates.postHogTrialEvent   = postHogTrialEvent;

    try {
        await convex.mutation(api.apps.mutations.update, {
            appId: appId as Id<"apps">,
            ...updates,
        });
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (message.includes("Unauthorized") || message.includes("Unauthenticated")) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
        }
        throw e;
    }

    return NextResponse.json({ success: true });
}
