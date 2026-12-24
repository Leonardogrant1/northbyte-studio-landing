import type { Metadata } from "next";
import { PageShell } from "@/components/layout/PageShell";
import { fetchQuery } from "convex/nextjs";
import { api } from "@repo/backend/convex/_generated/api";
import { keevioPrivacyPolicy } from "@/lib/privacy-policies/keevio";
import { memolibPrivacyPolicy } from "@/lib/privacy-policies/memolib";
import { generalPrivacyPolicy } from "@/lib/privacy-policies/general";
import { mypostizPrivacyPolicy } from "@/lib/privacy-policies/mypostiz";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";

export const metadata: Metadata = { title: "Privacy Policy | NorthByte Studio" };

interface PageProps {
    params: Promise<{ app: string }>;
}

// Der Titel steht im Kopf der Seite; .legal-doc blendet die gleichlautende erste h1 aus (globals.css)
const articleClass = "legal-doc prose prose-lg max-w-3xl";

export default async function PrivacyPolicyDetail({ params }: PageProps) {
    const { app: appSlug } = await params;

    const appData = await fetchQuery(api.apps.queries.getBySlug, { slug: appSlug }).catch(() => null);

    const isGeneral = appSlug === "general";
    const title = isGeneral ? "NorthByte Studio Website" : appData?.name || (appSlug === "mypostiz" ? "MyPostiz" : appSlug);
    const isKeevio = appSlug === "keevio";
    const isMemoLib = appSlug === "memolib";
    const isMyPostiz = appSlug === "mypostiz";

    return (
        <PageShell title={`Privacy Policy for ${title}`} back={{ href: "/privacy-policy", label: "All policies" }}>
                {appData?.privacyPolicy ? (
                    <article className={articleClass}>
                        <ReactMarkdown rehypePlugins={[rehypeSanitize]}>
                            {appData.privacyPolicy}
                        </ReactMarkdown>
                    </article>
                ) : isKeevio ? (
                    <article
                        className={articleClass}
                        dangerouslySetInnerHTML={{ __html: keevioPrivacyPolicy }}
                    />
                ) : isMemoLib ? (
                    <article
                        className={articleClass}
                        dangerouslySetInnerHTML={{ __html: memolibPrivacyPolicy }}
                    />
                ) : isMyPostiz ? (
                    <article
                        className={articleClass}
                        dangerouslySetInnerHTML={{ __html: mypostizPrivacyPolicy }}
                    />
                ) : isGeneral ? (
                    <article
                        className={articleClass}
                        dangerouslySetInnerHTML={{ __html: generalPrivacyPolicy }}
                    />
                ) : (
                    <article className={articleClass}>
                        <h1>Privacy Policy for {title}</h1>
                        <p className="lead">Last updated: {new Date().toLocaleDateString()}</p>

                        <h2>1. Responsible Entity</h2>
                        <p>NorthByte Studio is responsible for the data processing on this {isGeneral ? "website" : "application"}.</p>

                        <h2>2. Data Collection</h2>
                        <p>We collect minimal data necessary to provide our services. {isGeneral ? "For website visitors, this may include IP addresses and standard web logs." : "For app users, this depends on the specific features used."}</p>

                        <h2>3. Analytics</h2>
                        <p>We may use anonymous analytics to improve our products. No personally identifiable information is traded.</p>

                        <h2>4. Third Parties</h2>
                        <p>We do not share data with third parties unless required by law or for core functional services (e.g. hosting).</p>

                        <h2>5. User Rights</h2>
                        <p>You have the right to request information about your stored data at any time.</p>

                        <h2>6. Contact</h2>
                        <p>If you have questions, reach out via our contact form.</p>
                    </article>
                )}
        </PageShell>
    );
}
