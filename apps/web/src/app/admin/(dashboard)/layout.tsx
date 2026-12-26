import { redirect } from "next/navigation";
import { getAuthenticatedUserId } from "@/lib/auth";
import { AdminShell } from "@/components/admin/AdminShell";
import { RoleGuard } from "@/components/admin/RoleGuard";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
    const userId = await getAuthenticatedUserId();

    if (!userId) {
        redirect("/admin/login");
    }

    return (
        <AdminShell>
            <RoleGuard>{children}</RoleGuard>
        </AdminShell>
    );
}
