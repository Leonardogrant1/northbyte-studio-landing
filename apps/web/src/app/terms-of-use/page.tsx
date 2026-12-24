import type { Metadata } from "next";
import { fetchQuery } from "convex/nextjs";
import { api } from "@repo/backend/convex/_generated/api";
import { LinkRows, PageShell } from "@/components/layout/PageShell";

export const metadata: Metadata = { title: "Terms of Use | NorthByte Studio" };

export default async function TermsOverview() {
    const apps = await fetchQuery(api.apps.queries.getAllForPublic);

    return (
        <PageShell title="Terms of Use" intro="The terms for NorthByte Studio and its apps. Each app has its own version.">
            <LinkRows
                rows={[
                    ...apps.map((a) => ({ href: `/terms-of-use/${a.slug}`, name: a.name, text: `Terms for the ${a.name} app`, logoUrl: a.logoUrl })),
                    { href: "/terms-of-use/general", name: "This website", text: "Terms for northbyte.studio" },
                    { href: "/terms-of-use/mypostiz", name: "MyPostiz", text: "Terms for the self-hosted Postiz instance" },
                ]}
            />
        </PageShell>
    );
}
