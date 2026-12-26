import { figtree } from "@/lib/fonts";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
    return <div className={`${figtree.className} admin-theme min-h-svh bg-background`}>{children}</div>;
}
