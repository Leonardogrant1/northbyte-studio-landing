import type { Metadata } from "next";
import { fetchQuery } from "convex/nextjs";
import { api } from "@repo/backend/convex/_generated/api";
import { LinkRows, PageShell } from "@/components/layout/PageShell";

export const metadata: Metadata = { title: "Privacy Policy | NorthByte Studio" };

export default async function PrivacyPolicyOverview() {
    const apps = await fetchQuery(api.apps.queries.getAllForPublic);

    return (
        <PageShell title="Privacy Policy" intro="How NorthByte Studio and its apps handle your data. Each app has its own policy.">
            <LinkRows
                rows={[
                    ...apps.map((a) => ({ href: `/privacy-policy/${a.slug}`, name: a.name, text: `Privacy policy for the ${a.name} app`, logoUrl: a.logoUrl })),
                    { href: "/privacy-policy/general", name: "This website", text: "Privacy policy for northbyte.studio" },
                    { href: "/privacy-policy/mypostiz", name: "MyPostiz", text: "Privacy policy for the self-hosted Postiz instance" },
                ]}
            />
        </PageShell>
    );
}
