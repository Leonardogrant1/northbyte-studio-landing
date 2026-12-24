import type { Metadata } from "next";
import { PageShell } from "@/components/layout/PageShell";
import { fetchQuery } from "convex/nextjs";
import { api } from "@repo/backend/convex/_generated/api";
import { keevioTermsOfUse } from "@/lib/privacy-policies/keevio-terms";
import { memolibTermsOfUse } from "@/lib/privacy-policies/memolib-terms";
import { generalTermsOfUse } from "@/lib/privacy-policies/general-terms";
import { mypostizTermsOfUse } from "@/lib/privacy-policies/mypostiz-terms";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";

export const metadata: Metadata = { title: "Terms of Use | NorthByte Studio" };

interface PageProps {
    params: Promise<{ app: string }>;
}

// Der Titel steht im Kopf der Seite; .legal-doc blendet die gleichlautende erste h1 aus (globals.css)
const articleClass = "legal-doc prose prose-lg max-w-3xl";

export default async function TermsDetail({ params }: PageProps) {
    const { app: appSlug } = await params;

    const appData = await fetchQuery(api.apps.queries.getBySlug, { slug: appSlug }).catch(() => null);

    const isGeneral = appSlug === "general";
    const title = isGeneral ? "NorthByte Studio Website" : appData?.name || (appSlug === "mypostiz" ? "MyPostiz" : appSlug);
    const isKeevio = appSlug === "keevio";
    const isMemoLib = appSlug === "memolib";
    const isMyPostiz = appSlug === "mypostiz";

    return (
        <PageShell title={`Terms of Use for ${title}`} back={{ href: "/terms-of-use", label: "All terms" }}>
                {appData?.termsOfUse ? (
                    <article className={articleClass}>
                        <ReactMarkdown rehypePlugins={[rehypeSanitize]}>
                            {appData.termsOfUse}
                        </ReactMarkdown>
                    </article>
                ) : isKeevio ? (
                    <article
                        className={articleClass}
                        dangerouslySetInnerHTML={{ __html: keevioTermsOfUse }}
                    />
                ) : isMemoLib ? (
                    <article
                        className={articleClass}
                        dangerouslySetInnerHTML={{ __html: memolibTermsOfUse }}
                    />
                ) : isMyPostiz ? (
                    <article
                        className={articleClass}
                        dangerouslySetInnerHTML={{ __html: mypostizTermsOfUse }}
                    />
                ) : isGeneral ? (
                    <article
                        className={articleClass}
                        dangerouslySetInnerHTML={{ __html: generalTermsOfUse }}
                    />
                ) : (
                    <article className={articleClass}>
                        <h1>Terms of Use for {title}</h1>
                        <p className="lead">Last updated: {new Date().toLocaleDateString()}</p>

                        <h2>1. Scope</h2>
                        <p>These terms apply to the usage of {title}. By using our services, you agree to these terms.</p>

                        <h2>2. Usage Rules</h2>
                        <p>You agree not to misuse the service or attempt to access it using unauthorized methods.</p>

                        <h2>3. Subscriptions</h2>
                        <p>If the app offers paid subscriptions, they are billed in advance on a recurring basis.</p>

                        <h2>4. Termination</h2>
                        <p>We reserve the right to terminate or suspend access to our service immediately, without prior notice.</p>

                        <h2>5. Liability</h2>
                        <p>NorthByte Studio shall not be held liable for indirect, incidental, or consequential damages.</p>

                        <h2>6. Governing Law</h2>
                        <p>These terms shall be governed by the laws of the jurisdiction in which NorthByte Studio operates.</p>
                    </article>
                )}
        </PageShell>
    );
}
