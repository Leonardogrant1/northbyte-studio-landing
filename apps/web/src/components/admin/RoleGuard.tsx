"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useConvexAuth } from "convex/react";
import { SignOutButton } from "@clerk/nextjs";
import { useCurrentUser } from "@/hooks/useCurrentUser";

// Routes that only admins can access (matched as prefix)
const ADMIN_ONLY_PREFIXES = ["/admin/bugs", "/admin/features", "/admin/apps", "/admin/users", "/admin/social-accounts", "/admin/ai-avatars"];
// /admin root is an exact match to avoid false positives on /admin/media, /admin/ai-lab, etc.
const ADMIN_ONLY_EXACT = ["/admin"];

function isAdminOnlyRoute(pathname: string): boolean {
    if (ADMIN_ONLY_EXACT.includes(pathname)) return true;
    return ADMIN_ONLY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix + "/"));
}

// Affiliates can only access their own dashboard
function isAffiliateAllowedRoute(pathname: string): boolean {
    return pathname === "/admin/affiliate" || pathname.startsWith("/admin/affiliate/");
}

// Support users can only access the support section (admins can too)
function isSupportAllowedRoute(pathname: string): boolean {
    return pathname === "/admin/support" || pathname.startsWith("/admin/support/");
}

// Creators never see support; AI-Lab only when the admin enabled it for them
function isCreatorBlockedRoute(pathname: string, aiLabVisible: boolean | undefined): boolean {
    if (isAdminOnlyRoute(pathname)) return true;
    if (pathname === "/admin/support" || pathname.startsWith("/admin/support/")) return true;
    if ((pathname === "/admin/ai-lab" || pathname.startsWith("/admin/ai-lab/")) && aiLabVisible !== true) return true;
    return false;
}

interface RoleGuardProps {
    children: React.ReactNode;
}

export function RoleGuard({ children }: RoleGuardProps) {
    const pathname = usePathname();
    const router = useRouter();
    const user = useCurrentUser();
    const { isAuthenticated } = useConvexAuth();

    useEffect(() => {
        // Wait until user is loaded
        if (user === undefined) return;

        // Kein User in der DB: unten wird "Kein Zugang" angezeigt
        if (user === null) return;

        if (user.type === "creator" && isCreatorBlockedRoute(pathname, user.aiLabVisible)) {
            router.replace("/admin/creator-dashboard");
        }

        if (user.type === "affiliate" && !isAffiliateAllowedRoute(pathname)) {
            router.replace("/admin/affiliate");
        }

        if (user.type === "support" && !isSupportAllowedRoute(pathname)) {
            router.replace("/admin/support");
        }
    }, [user, pathname, router]);

    // Show nothing while redirecting to avoid flash
    if (user?.type === "creator" && isCreatorBlockedRoute(pathname, user.aiLabVisible)) return null;
    if (user?.type === "affiliate" && !isAffiliateAllowedRoute(pathname)) return null;
    if (user?.type === "support" && !isSupportAllowedRoute(pathname)) return null;

    // Angemeldet, aber nie eingeladen
    if (isAuthenticated && user === null) {
        return (
            <div className="mx-auto max-w-md py-16 text-center">
                <h1 className="text-2xl font-bold">Kein Zugang</h1>
                <p className="mt-2 text-secondary">Für diesen Account gibt es keine Einladung. Bitte wende dich an einen Admin.</p>
                <SignOutButton redirectUrl="/admin/login">
                    <button className="mt-6 rounded-xl bg-accent px-5 py-3 font-semibold text-background transition-opacity hover:opacity-90">Abmelden</button>
                </SignOutButton>
            </div>
        );
    }

    return <>{children}</>;
}
