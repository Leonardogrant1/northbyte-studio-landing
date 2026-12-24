import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { fetchQuery } from "convex/nextjs";
import { api } from "@repo/backend/convex/_generated/api";
import { SupportForm } from "@/components/forms/SupportForm";
import { PageShell } from "@/components/layout/PageShell";

interface PageProps {
    params: Promise<{ slug: string }>;
}

const getApp = cache((slug: string) => fetchQuery(api.apps.queries.getBySlugForPublic, { slug }));

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const app = await getApp((await params).slug);
    return { title: app ? `${app.name} Support | NorthByte Studio` : "Support | NorthByte Studio" };
}

export default async function SupportPage({ params }: PageProps) {
    const app = await getApp((await params).slug);
    if (!app) notFound();

    return (
        <PageShell
            tone="dark"
            title={`${app.name} Support`}
            intro={`Questions about ${app.name}, a technical problem or feedback? Describe it below and you'll get a reply by email.`}
            back={{ href: "/support", label: "All apps" }}
            icon={
                // eslint-disable-next-line @next/next/no-img-element -- Logo aus dem Convex-Speicher
                app.logoUrl && <img src={app.logoUrl} alt="" width={72} height={72} className="h-16 w-16 flex-none rounded-[22%] object-cover md:h-[72px] md:w-[72px]" />
            }
        >
            <div className="max-w-3xl">
                <SupportForm appSlug={app.slug} appName={app.name} />
            </div>
        </PageShell>
    );
}
