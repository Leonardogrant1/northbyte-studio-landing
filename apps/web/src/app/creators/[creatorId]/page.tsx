import CreatorPostClient from "@/components/creators/CreatorPostClient";
import { PageShell } from "@/components/layout/PageShell";

export default async function CreatorPostPage({ params }: { params: Promise<{ creatorId: string }> }) {
    const paramsData = await params;
    return (
        <PageShell tone="dark" title="Schedule a post">
            <div className="max-w-4xl">
                <CreatorPostClient creatorId={paramsData.creatorId} />
            </div>
        </PageShell>
    );
}
