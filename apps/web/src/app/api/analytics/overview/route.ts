import { NextRequest, NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@repo/backend/convex/_generated/api";
import { auth } from "@clerk/nextjs/server";
import { decrypt } from "@/lib/encryption";
import { getRangeDates, Range } from "../apps/[appId]/helpers/dates";
import { rcFetch } from "../apps/[appId]/helpers/revenuecat";

export interface OverviewResult {
    currency: string;
    totalRevenue: number;
    totalProceeds: number;
    appCount: number;
    /** Aufschlüsselung pro App mit RevenueCat; null = Abruf fehlgeschlagen, fehlt also in den Summen. */
    apps: { id: string; name: string; revenue: number | null; proceeds: number | null }[];
}

export async function GET(request: NextRequest) {
    const { userId, getToken } = await auth();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

    const token = await getToken({ template: "convex" });
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

    // Mit dem Clerk-Token des Admins abfragen: Ohne Login liefert Convex Apps ohne
    // RevenueCat-Daten und lehnt Ausgaben ab (packages/backend/convex/lib/auth.ts).
    const convexAuth = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
    convexAuth.setAuth(token);
    const currentUser = await convexAuth.query(api.users.queries.getCurrentUser, {});
    if (!currentUser || currentUser.type !== "admin") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const sp = request.nextUrl.searchParams;
    const range = (sp.get("range") ?? "7d") as Range;
    const fromParam = sp.get("from") ?? undefined;
    const toParam = sp.get("to") ?? undefined;
    const currency = sp.get("currency") ?? "USD";

    const apps = await convexAuth.query(api.apps.queries.getAll);
    const { startDate, endDate } = getRangeDates(range, fromParam, toParam);

    const proceedsSelector = `&selectors=${encodeURIComponent(JSON.stringify({ revenue_type: "proceeds" }))}`;

    const results = await Promise.all(
        apps.map(async (app) => {
            if (!app.revenueCatProjectId || !app.revenueCatApiKeyEncrypted) {
                console.warn(`[Analytics] overview: app "${app.name}" hat keine RC-Konfiguration, übersprungen`);
                return null;
            }

            let rcKey: string;
            try {
                rcKey = decrypt(app.revenueCatApiKeyEncrypted);
            } catch (e) {
                console.error(`[Analytics] overview: decrypt failed for app "${app.name}"`, e);
                return { id: app._id, name: app.name, gross: null, proceeds: null };
            }
            const baseParams = `?start_date=${startDate}&end_date=${endDate}&period=day&currency=USD&realtime=false`;

            const [metricsData, proceedsData] = await Promise.all([
                rcFetch(`/projects/${app.revenueCatProjectId}/charts/revenue${baseParams}`, rcKey).catch(() => null),
                rcFetch(`/projects/${app.revenueCatProjectId}/charts/revenue${baseParams}${proceedsSelector}`, rcKey).catch(() => null),
            ]);

            if (!metricsData) {
                console.error(`[Analytics] overview: RC revenue call failed for app "${app.name}" (project ${app.revenueCatProjectId}) — siehe [RevenueCat]-Log darüber`);
                return { id: app._id, name: app.name, gross: null, proceeds: null };
            }

            return {
                id: app._id,
                name: app.name,
                gross: (metricsData?.summary?.total?.Revenue ?? 0) as number,
                // null statt 0, damit ein fehlgeschlagener Abruf nicht wie "nichts verdient" aussieht
                proceeds: proceedsData ? ((proceedsData.summary?.total?.Proceeds ?? 0) as number) : null,
            };
        })
    );

    const configured = results.filter((r) => r !== null);
    const totalRevenueUsd = configured.reduce((sum, r) => sum + (r.gross ?? 0), 0);
    const totalProceedsUsd = configured.reduce((sum, r) => sum + (r.proceeds ?? 0), 0);

    let rate = 1;
    if (currency !== "USD") {
        const fx = await fetch(`https://api.frankfurter.app/latest?from=USD&to=${currency}`);
        const fxData = await fx.json() as { rates: Record<string, number> };
        rate = fxData.rates[currency] ?? 1;
    }
    const convert = (usd: number) => (rate === 1 ? usd : Math.round(usd * rate * 100) / 100);

    return NextResponse.json({
        currency,
        totalRevenue: convert(totalRevenueUsd),
        totalProceeds: convert(totalProceedsUsd),
        appCount: configured.filter((r) => r.gross !== null).length,
        apps: configured.map((r) => ({
            id: r.id,
            name: r.name,
            revenue: r.gross === null ? null : convert(r.gross),
            proceeds: r.proceeds === null ? null : convert(r.proceeds),
        })),
    } satisfies OverviewResult);
}
