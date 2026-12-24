import type { Metadata } from "next";
import Link from "next/link";
import { fetchQuery } from "convex/nextjs";
import { api } from "@repo/backend/convex/_generated/api";
import { LinkRows, PageShell } from "@/components/layout/PageShell";

export const metadata: Metadata = { title: "Support | NorthByte Studio" };

export default async function SupportOverviewPage() {
    const apps = await fetchQuery(api.apps.queries.getAllForPublic);

    return (
        <PageShell title="Support" intro="Pick the app you need help with, and your message goes straight to the right place.">
            <LinkRows rows={apps.map((a) => ({ href: `/support/${a.slug}`, name: a.name, text: a.tagline, logoUrl: a.logoUrl }))} />
            <p className="mt-10 text-[17px] leading-relaxed">
                Something else, or not sure which app it is about?{" "}
                <Link href="/contact" className="font-semibold text-[#0a5bd0] underline decoration-2 underline-offset-4 hover:no-underline">Use the contact form</Link>.
            </p>
        </PageShell>
    );
}
