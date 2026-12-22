import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@repo/backend/convex/_generated/api";
import { convexServerSecret } from "@/lib/convex/server-secret";

const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

export const revalidate = 0;

export async function GET() {
    try {
        const categories = await convex.query(api.categories.queries.getAll, { serverSecret: convexServerSecret() });

        return NextResponse.json(
            { success: true, categories },
            { status: 200 }
        );
    } catch (error) {
        console.error("Error fetching categories:", error);
        return NextResponse.json(
            { error: "Internal server error" },
            { status: 500 }
        );
    }
}
