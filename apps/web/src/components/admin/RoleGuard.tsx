"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useConvexAuth } from "convex/react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { redirectFor } from "@/lib/admin-routes";
import { ClaimInvite } from "./ClaimInvite";

interface RoleGuardProps {
    children: React.ReactNode;
}

export function RoleGuard({ children }: RoleGuardProps) {
    const pathname = usePathname();
    const router = useRouter();
    const user = useCurrentUser();
    const { isAuthenticated } = useConvexAuth();
    const target = user ? redirectFor(pathname, user) : null;

    useEffect(() => {
        // Lädt noch, oder kein User in der DB: dann übernimmt unten ClaimInvite
        if (target) router.replace(target);
    }, [target, router]);

    // Show nothing while redirecting to avoid flash
    if (target) return null;

    // Angemeldet, aber ohne Rolle: offene Einladung annehmen, sonst "Kein Zugang"
    if (isAuthenticated && user === null) return <ClaimInvite />;

    return <>{children}</>;
}
