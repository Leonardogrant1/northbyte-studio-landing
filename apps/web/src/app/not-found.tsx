import Link from "next/link";
import { PageShell } from "@/components/layout/PageShell";

export default function NotFound() {
    return (
        <PageShell title="Page not found" intro="This page doesn't exist or has moved.">
            <Link href="/" className="text-lg font-semibold text-[#0a5bd0] underline decoration-2 underline-offset-4 hover:no-underline">Go to the start page</Link>
        </PageShell>
    );
}
